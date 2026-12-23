import postgres from "postgres";
import { documents, type Resource } from "../contracts/api.ts";
import { ProjectDocument, imageMime } from "../contracts/media.ts";
import { Failure, found } from "../domain/errors.ts";
import type { Tables } from "./generated.ts";
export type Tx = postgres.TransactionSql;
type Row = Pick<Tables<"projects">, "id" | "revision" | "document"> & {
	deleted: boolean;
	uploaded?: boolean;
};
export function database(url: string) {
	const pool = postgres(url, {
		max: 6,
		connect_timeout: 4,
		idle_timeout: 15,
		prepare: false,
	});
	return {
		close: () => pool.end(),
		ready: () => pool`select 1 from public.projects limit 0`,
		run: <T>(uid: string, work: (tx: Tx) => Promise<T>) =>
			pool.begin(async (tx) => {
				await tx`set local role kroma_api`;
				await tx`set local statement_timeout='5s'`;
				await tx`select set_config('request.jwt.claim.sub',${uid},true)`;
				return work(tx);
			}),
	};
}
function fields(tx: Tx, r: Resource) {
	return tx`id,revision,document,deleted_at is not null as deleted ${r === "media_assets" ? tx`,uploaded` : tx``}`;
}
export async function get(tx: Tx, r: Resource, id: string) {
	const [row] = await tx<
		Row[]
	>`select ${fields(tx, r)} from ${tx(r)} where id=${id} and deleted_at is null`;
	return found(row);
}
export async function list(
	tx: Tx,
	r: Resource,
	after: string | undefined,
	limit: number,
) {
	const rows = await tx<
		Row[]
	>`select ${fields(tx, r)} from ${tx(r)} where deleted_at is null ${after ? tx`and id>${after}` : tx``} order by id limit ${limit + 1}`;
	return {
		items: rows.slice(0, limit),
		next: rows.length > limit ? rows[limit - 1]?.id : null,
	};
}
export async function revisions(
	tx: Tx,
	id: string,
	after: string,
	limit: number,
) {
	const rows = await tx<
		Row[]
	>`select id,revision,document,false as deleted from project_revisions where project_id=${id} and revision>${after} order by revision limit ${limit + 1}`;
	return {
		items: rows.slice(0, limit),
		next: rows.length > limit ? String(rows[limit - 1]?.revision) : null,
	};
}
// Older documents can have static-looking layers backed by retired asset types.
async function requireImages(
	tx: Tx,
	layers: { content: { kind: string; assetId?: string } }[],
) {
	const ids = layers.flatMap(({ content }) =>
		content.assetId ? [content.assetId] : [],
	);
	if (!ids.length) return;
	const [legacy] =
		await tx`select 1 from media_assets where id in ${tx(ids)} and document->>'mime' not in ${tx(imageMime.options)} limit 1`;
	if (legacy) throw new Failure(409, "unsupported_document");
}
export type Write = { id: string; document?: unknown; baseRevision?: number };
export async function write(
	tx: Tx,
	r: Resource,
	input: Write,
	complete = false,
) {
	const { id, document, baseRevision } = input;
	if (
		baseRevision &&
		(r === "projects" || r === "templates" || r === "media_assets")
	) {
		const old = await get(tx, r, id);
		const parsed = documents[r].safeParse(old.document);
		if (!parsed.success) throw new Failure(409, "unsupported_document");
		if ("layers" in parsed.data) await requireImages(tx, parsed.data.layers);
	}
	if (r === "templates" && document)
		await requireImages(tx, documents.templates.parse(document).layers);
	if (r === "media_assets" && baseRevision && !complete) {
		const [link] =
			await tx`select 1 from project_assets where asset_id=${id} limit 1`;
		if (link) throw new Failure(409, "asset_in_use");
	}
	const payload = JSON.stringify(document);
	if (payload && Buffer.byteLength(payload) > 196608)
		throw new Failure(413, "document_too_large");
	let row: Row | undefined;
	if (!baseRevision) {
		if (!payload) throw new Failure(400, "missing_document");
		[row] = await tx<
			Row[]
		>`insert into ${tx(r)}(id,owner_id,document) values(${id},current_setting('request.jwt.claim.sub')::uuid,${payload}::text::jsonb) returning ${fields(tx, r)}`;
	} else {
		const edit = complete
			? tx`uploaded=true`
			: payload
				? tx`document=${payload}::text::jsonb`
				: tx`deleted_at=now()`;
		[row] = await tx<
			Row[]
		>`update ${tx(r)} set ${edit},revision=revision+1,updated_at=now() where id=${id} and owner_id=current_setting('request.jwt.claim.sub')::uuid and revision=${baseRevision} and deleted_at is null returning ${fields(tx, r)}`;
		if (!row) {
			await get(tx, r, id);
			throw new Failure(409, "revision_conflict");
		}
	}
	const saved = found(row);
	if (r === "projects") {
		await tx`delete from project_assets where project_id=${id}`;
		if (!saved.deleted) {
			const doc = ProjectDocument.parse(saved.document);
			const ids = [
				...new Set(
					doc.layers.flatMap((l) =>
						l.content.kind === "media" ? [l.content.assetId] : [],
					),
				),
			];
			if (ids.length) {
				const links =
					await tx`insert into project_assets(owner_id,project_id,asset_id) select current_setting('request.jwt.claim.sub')::uuid,${id},id from media_assets where id in ${tx(ids)} and document->>'mime' in ${tx(imageMime.options)} and deleted_at is null`;
				if (links.count !== ids.length) throw new Failure(409, "missing_asset");
			}
		}
	}
	return saved;
}
