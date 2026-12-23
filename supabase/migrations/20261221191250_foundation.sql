create schema if not exists private;
do $$ begin
 if not exists(select from pg_roles where rolname='kroma_api') then
   create role kroma_api nologin noinherit nobypassrls;
 end if;
end $$;
grant kroma_api to postgres;
grant usage on schema public to kroma_api;

do $$
declare t text;
begin
 foreach t in array array['profiles','devices','projects','media_assets','presets','templates','user_preferences'] loop
 execute format('create table public.%I (
   id uuid primary key default gen_random_uuid(),
   owner_id uuid not null references auth.users on delete cascade,
   revision integer not null default 1 check(revision>0),
   document jsonb not null check(jsonb_typeof(document)=''object'' and document @> ''{"schemaVersion":1}'' and octet_length(document::text)<=262144),
   created_at timestamptz not null default now(),
   updated_at timestamptz not null default now(),
   deleted_at timestamptz
 )',t);
 execute format('create index on public.%I(owner_id,id)',t);
 end loop;
end $$;

alter table profiles add check(id=owner_id);
alter table user_preferences add check(id=owner_id);
alter table media_assets add column uploaded boolean not null default false,
 add unique(owner_id,id),
 add check(document ?& array['bytes','mime','width','height']
 and (document->>'mime') in ('image/png','image/webp','image/jpeg','video/mp4')
 and (document->>'bytes')::bigint between 1 and 52428800
 and (document->>'width')::integer between 1 and 65536
 and (document->>'height')::integer between 1 and 65536
 and not (document @> '{"bytes":null}' or document @> '{"mime":null}' or document @> '{"width":null}' or document @> '{"height":null}'));
alter table projects add unique(owner_id,id);

create table project_members(
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references projects on delete cascade,
 user_id uuid not null references auth.users on delete cascade,
 role text not null check(role='viewer'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(project_id,user_id)
);
create index on project_members(user_id,project_id);

create table project_assets(
 id uuid primary key default gen_random_uuid(), owner_id uuid not null, project_id uuid not null, asset_id uuid not null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(owner_id,project_id) references projects(owner_id,id) on delete cascade,
 foreign key(owner_id,asset_id) references media_assets(owner_id,id) on delete cascade,
 unique(project_id,asset_id)
);
create index on project_assets(asset_id);
create table project_revisions(
 id uuid primary key default gen_random_uuid(), owner_id uuid not null, project_id uuid not null,
 revision integer not null check(revision>0), document jsonb not null check(document @> '{"schemaVersion":1}'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(owner_id,project_id) references projects(owner_id,id) on delete cascade,
 unique(project_id,revision)
);
create index on project_revisions(owner_id,project_id,revision);
create table sync_changes(
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users on delete cascade,
 cursor bigint generated always as identity unique,
 resource text not null, resource_id uuid not null, revision integer not null check(revision>0),
 document jsonb, deleted boolean not null, uploaded boolean,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(owner_id,resource,resource_id,revision), check(deleted=(document is null))
);
create index on sync_changes(owner_id,cursor);
create table idempotency_keys(
 id uuid not null, owner_id uuid not null references auth.users on delete cascade,
 fingerprint text not null, result jsonb not null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 primary key(owner_id,id)
);

do $$
declare t text;
begin
 foreach t in array array['profiles','devices','projects','project_members','media_assets','project_assets','project_revisions','presets','templates','user_preferences','sync_changes','idempotency_keys'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to kroma_api',t);
 if t <> 'idempotency_keys' then
   execute format('grant select on public.%I to authenticated',t);
 end if;
 if t='project_members' then
   create policy self on project_members for select to authenticated,kroma_api using(user_id=(select auth.uid()));
   continue;
 end if;
 execute format('create policy own on public.%I for select to authenticated,kroma_api using(owner_id=(select auth.uid()))',t);
 execute format('grant insert on public.%I to kroma_api',t);
 execute format('create policy append on public.%I for insert to kroma_api with check(owner_id=(select auth.uid()))',t);
 if t not in ('project_revisions','project_assets','sync_changes','idempotency_keys') then
   execute format('grant update(document,revision,updated_at,deleted_at) on public.%I to kroma_api',t);
   execute format('create policy edit on public.%I for update to kroma_api using(owner_id=(select auth.uid()) and deleted_at is null) with check(owner_id=(select auth.uid()))',t);
 end if;
 end loop;
end $$;
grant update(uploaded) on media_assets to kroma_api;
grant usage on sequence sync_changes_cursor_seq to kroma_api;
grant delete on project_assets to kroma_api;
create policy unlink on project_assets for delete to kroma_api using(owner_id=(select auth.uid()));
alter policy own on projects using(owner_id=(select auth.uid()) or (deleted_at is null and id in(select project_id from project_members where user_id=(select auth.uid()))));

create function private.record_edit() returns trigger language plpgsql set search_path='' as $$
begin
 -- Serialize each owner's cursor allocation until commit, including initial profile inserts.
 perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text,0));
 insert into public.sync_changes(owner_id,resource,resource_id,revision,document,deleted,uploaded)
 values(new.owner_id,tg_table_name,new.id,new.revision,case when new.deleted_at is null then new.document end,new.deleted_at is not null,(to_jsonb(new)->>'uploaded')::boolean);
 if tg_table_name='projects' and new.deleted_at is null then
   insert into public.project_revisions(project_id,owner_id,revision,document) values(new.id,new.owner_id,new.revision,new.document);
 end if;
 return new;
end $$;
do $$ declare t text;
begin
 foreach t in array array['profiles','devices','projects','media_assets','presets','templates','user_preferences'] loop
 execute format('create trigger record after insert or update on public.%I for each row execute function private.record_edit()',t);
 end loop;
end $$;

create function private.signup() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.profiles(id,owner_id,document) values(new.id,new.id,'{"schemaVersion":1,"displayName":""}');
 insert into public.user_preferences(id,owner_id,document) values(new.id,new.id,'{"schemaVersion":1,"theme":"system"}');
 return new;
end $$;
revoke all on function private.signup() from public;
create trigger signup after insert on auth.users for each row execute function private.signup();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('originals','originals',false,52428800,array['image/jpeg','image/png','image/webp','video/mp4']);
