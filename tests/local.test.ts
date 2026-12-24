import {customize} from "./styles-probe.ts"
import {lighting} from "./styles-fixture.ts"
import {suggest} from "../packages/offline/styles/auto.ts"
import {artwork} from './graphics-probe.ts'
import { changes, entity, Mutation } from "../packages/contracts/api.ts";
import { pullPage } from "../packages/database/sync.ts";
import postgres from "postgres";
import { createHash, createHmac } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { expect, it, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { createApp } from "../apps/api/app.ts";
import {
	local,
	mailbox,
	signup,
	status,
} from "../packages/test-utils/local.ts";
import { database, get, write } from "../packages/database/store.ts";
const env = local();
const { app, close } = createApp(env, 500, () => {});
const uuid = () => crypto.randomUUID();
const v = { schemaVersion: 1 };
const project = { ...v, name: "test", layers: [] };
let a: Awaited<ReturnType<typeof signup>>, b: typeof a;
const deviceId = uuid();
const device = {
	id: deviceId,
	document: { ...v, platform: "android", name: "test" },
};
async function call(
	method: string,
	path: string,
	body?: unknown,
	token = a.token,
	code = 200,
) {
	const res = await app.request(path.startsWith("/") ? path : `/v1/${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(body),
	});
	const data = await res.json();
	expect(res.status, `${path} ${data.error?.code}`).toBe(code);
	return data;
}
function client(token: string) {
	return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
		global: { headers: { Authorization: `Bearer ${token}` } },
		auth: { autoRefreshToken: false, persistSession: false },
	});
}
beforeAll(async () => {
	a = await signup();
	b = await signup();
	await call("POST", "devices", device);
}, 60000);
afterAll(close);
it("verifies health, readiness, session and private profile", async () => {
	await call("GET", "/health");
	await call("GET", "/ready");
	await call("GET", "me", undefined, "invalid", 401);
	const header = Buffer.from(
		JSON.stringify({ alg: "HS256", typ: "JWT" }),
	).toString("base64url");
	const expired = `${header}.${Buffer.from(JSON.stringify({ sub: a.user, role: "authenticated", aud: "authenticated", exp: 1 })).toString("base64url")}`;
	const key = status().JWT_SECRET;
	const token = `${expired}.${createHmac("sha256", key).update(expired).digest("base64url")}`;
	await call("GET", "me", undefined, token, 401);
	expect((await call("GET", "me")).id).toBe(a.user);
	await call("PATCH", "me", {
		baseRevision: 1,
		document: { ...v, displayName: "A" },
	});
	await call("GET", "preferences");
	await call("PATCH", "preferences", {
		baseRevision: 1,
		document: { ...v, theme: "dark" },
	});
	expect((await call("GET", "devices")).items[0].id).toBe(deviceId);
}, 20000);
it("recovers password, refreshes and revokes refresh token", async () => {
	const { auth, email } = await signup();
	await new Promise((resolve) => setTimeout(resolve, 1100));
	expect((await auth.reset(email)).error).toBeNull();
	expect(
		(await auth.verify(await mailbox(email, "recovery"), "recovery")).error,
	).toBeNull();
	const pass = uuid();
	expect((await auth.changePassword(pass)).error).toBeNull();
	expect((await auth.login(email, pass)).error).toBeNull();
	const refreshed = await auth.refresh();
	expect(refreshed.error).toBeNull();
	if (!refreshed.data.session) throw Error("No refreshed session");
	await call("GET", "me", undefined, refreshed.data.session?.access_token);
	expect((await auth.logout()).error).toBeNull();
	expect(
		(
			await client("").auth.refreshSession({
				refresh_token: refreshed.data.session?.refresh_token,
			})
		).error,
	).toBeTruthy();
}, 30000);
it("isolates reads and denies direct writes and role escalation via user JWTs", async () => {
	const id = uuid();
	await call("POST", "projects", { id, document: project });
	const own = await client(a.token).from("projects").select("id").eq("id", id);
	expect(own.data).toEqual([{ id }]);
	const other = client(b.token);
	expect((await other.from("projects").select().eq("id", id)).data).toEqual([]);
	expect(
		(await other.from("project_revisions").select().eq("project_id", id)).data,
	).toEqual([]);
	expect(
		(await other.from("projects").delete().eq("id", id)).error,
	).toBeTruthy();
	expect(
		(
			await other
				.from("project_members")
				.insert({ project_id: id, user_id: b.user, role: "viewer" })
		).error,
	).toBeTruthy();
	for (const [method, body] of [
		["GET", undefined],
		["PATCH", { baseRevision: 1, document: project }],
		["DELETE", { baseRevision: 1 }],
	] as const)
		await call(method, `projects/${id}`, body, b.token, 404);
});
it("enforces concurrent CAS, immutable history, deletion and keyset pages", async () => {
	const id = uuid(),
		path = `projects/${id}`;
	await call("POST", "projects", { id, document: project });
	expect((await call("GET", path)).revision).toBe(1);
	const responses = await Promise.all(
		["first", "second"].map((name) =>
			app.request(`/v1/${path}`, {
				method: "PATCH",
				headers: {
					Authorization: `Bearer ${a.token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					baseRevision: 1,
					document: { ...project, name },
				}),
			}),
		),
	);
	expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
	await call("POST", `${path}/revisions`, {
		baseRevision: 2,
		document: project,
	});
	expect((await call("GET", `${path}/revisions`)).items.length).toBe(3);
	await call("POST", "projects", { id: uuid(), document: project });
	const first = await call("GET", "projects?limit=1");
	expect(
		(await call("GET", `projects?limit=1&after=${first.next}`)).items[0].id,
	).not.toBe(first.items[0].id);
	await call("DELETE", path, { baseRevision: 3 });
	await call("GET", path, undefined, a.token, 404);
});
it("replays operations, detects conflicts, rolls back batches and propagates tombstones", async () => {
	const id = uuid();
	const op = {
		resource: "projects",
		action: "create",
		id,
		operationId: uuid(),
		document: project,
	};
	const push = (operations: unknown[], code = 200) =>
		call("POST", "sync/push", { deviceId, operations }, a.token, code);
	const [result, duplicate] = await Promise.all([push([op]), push([op])]);
	expect(duplicate).toEqual(result);
	expect(await push([op])).toEqual(result);
	await push([{ ...op, id: uuid() }], 409);
	const rolled = uuid();
	const rolledOp = { ...op, id: rolled, operationId: uuid() };
	await push(
		[
			rolledOp,
			{ ...op, operationId: uuid(), action: "update", baseRevision: 9 },
		],
		409,
	);
	await call("GET", `projects/${rolled}`, undefined, a.token, 404);
	await push([rolledOp]);
	await push([
		{
			resource: "projects",
			id,
			operationId: uuid(),
			action: "delete",
			baseRevision: 1,
		},
	]);
	let cursor = "0",
		deleted = false;
	for (let i = 0; i < 20; i++) {
		const page = await call(
			"GET",
			`sync/pull?deviceId=${deviceId}&limit=3&after=${cursor}`,
		);
		if (!page.items.length) break;
		for (const item of page.items) {
			expect(BigInt(item.cursor)).toBeGreaterThan(BigInt(cursor));
			if (item.id === id && item.deleted) deleted = item.document === null;
			cursor = item.cursor;
		}
	}
	expect(deleted).toBe(true);
	await call("GET", `sync/pull?deviceId=${deviceId}`, undefined, b.token, 404);
});
it("replays receipts written with the original v1 fingerprint",async()=>{
 const op=Mutation.parse({operationId:uuid(),id:uuid(),action:"create",resource:"projects",document:project});
 const db=database(env.DATABASE_URL);
 const receipt={id:op.id,operationId:op.operationId,revision:1};
 try{
 await db.run(a.user,async tx=>{
 await write(tx,"projects",op);
 const hash=createHash("sha256").update(JSON.stringify(op)).digest("hex");
 await tx`insert into idempotency_keys(owner_id,id,fingerprint,result) values(${a.user},${op.operationId},${hash},${tx.json(receipt)})`;
 });
 }finally{await db.close()}
 const replay={document:{layers:[],name:"test",...v},resource:op.resource,id:op.id,action:op.action,operationId:op.operationId};
 expect(await call("POST","sync/push",{deviceId,operations:[replay]})).toEqual({results:[receipt]});
});
it("rejects malformed input and handles library CRUD", async () => {
	const template = { ...project, width: 16, height: 9 };
	await call(
		"POST",
		"templates",
		{ id: uuid(), document: { ...template, script: "bad" } },
		a.token,
		400,
	);
	await call(
		"POST",
		"assets",
		{
			id: uuid(),
			document: { ...v, mime: "image/png", bytes: -1, width: 1, height: 1 },
		},
		a.token,
		400,
	);
	for (const [path, document] of [
		["templates", template],
		["presets", { ...v, name: "test", intensity: 1, edits: [] }],
	] as const) {
		const id = uuid();
		await call("POST", path, { id, document });
		expect((await call("GET", path)).items[0].id).toBe(id);
		await call("PATCH", `${path}/${id}`, { baseRevision: 1, document });
		await call("DELETE", `${path}/${id}`, { baseRevision: 2 });
	}
	const id = uuid();
	await call("POST", "devices", { ...device, id });
	await call("DELETE", `devices/${id}`, { baseRevision: 1 });
	await call("GET", "sync/pull?deviceId=" + id, undefined, a.token, 404);
});
function png() {
	const num = (n: number) => {
		const b = Buffer.alloc(4);
		b.writeUInt32BE(n);
		return b;
	};
	function chunk(name: string, data: Buffer) {
		const bytes = Buffer.concat([Buffer.from(name), data]);
		return Buffer.concat([num(data.length), bytes, num(crc32(bytes))]);
	}
	return Buffer.concat([
		Buffer.from("89504e470d0a1a0a", "hex"),
		chunk(
			"IHDR",
			Buffer.concat([num(1), num(1), Buffer.from([8, 2, 0, 0, 0])]),
		),
		chunk("IDAT", deflateSync(Buffer.from([0, 42, 123, 211]))),
		chunk("IEND", Buffer.alloc(0)),
	]);
}
it("signs only owned media and round trips an original PNG", async () => {
	const bytes = png(),
		id = uuid(),
		path = `assets/${id}`;
	await call("POST", "assets", {
		id,
		document: {
			...v,
			width: 1,
			height: 1,
			mime: "image/png",
			bytes: bytes.length,
		},
	});
	await call("GET", path);
	await call("POST", `${path}/upload-url`, undefined, b.token, 404);
	await call("POST", `${path}/complete`, { baseRevision: 1 }, a.token, 409);
	const upload = await call("POST", `${path}/upload-url`);
	const res = await fetch(upload.url, {
		method: "PUT",
		headers: { "Content-Type": "image/png" },
		body: bytes,
	});
	expect(res.ok).toBe(true);
	await call("POST", `${path}/complete`, { baseRevision: 1 });
	await call("GET", `${path}/download-url`, undefined, b.token, 404);
	const bucket = client(b.token).storage.from("originals");
	expect((await bucket.download(`${a.user}/${id}`)).error).toBeTruthy();
	expect(
		(
			await bucket.upload(`${a.user}/${uuid()}`, bytes, {
				contentType: "image/png",
			})
		).error,
	).toBeTruthy();
	const signed = await call("GET", `${path}/download-url`);
	expect(Buffer.from(await (await fetch(signed.url)).arrayBuffer())).toEqual(
		bytes,
	);
	await call("DELETE", path, { baseRevision: 2 });
	await call("GET", `${path}/download-url`, undefined, a.token, 404);
}, 15000);
it("checks database constraints under the restricted API role", async () => {
	const db = database(env.DATABASE_URL);
	try {
		await expect(
			db.run(
				a.user,
				(tx) =>
					tx`insert into presets(owner_id,document,revision) values(current_setting('request.jwt.claim.sub')::uuid,'{"schemaVersion":1}',0)`,
			),
		).rejects.toMatchObject({ code: "23514" });
	} finally {
		await db.close();
	}
});

it("allows a provisioned viewer to read only current project metadata", async () => {
	const id = uuid();
	await call("POST", "projects", { id, document: project });
	// Only the test fixture provisions membership. All access checks use ordinary JWTs.
	const sql = postgres(env.DATABASE_URL);
	try {
		await sql`insert into project_members(project_id,user_id,role) values(${id},${b.user},'viewer')`;
	} finally {
		await sql.end();
	}
	expect((await call("GET", `projects/${id}`, undefined, b.token)).id).toBe(id);
	expect(
		(await client(b.token).from("projects").select("id").eq("id", id)).data,
	).toEqual([{ id }]);
	await call(
		"PATCH",
		`projects/${id}`,
		{ baseRevision: 1, document: project },
		b.token,
		409,
	);
	expect(
		(
			await client(b.token)
				.from("project_members")
				.update({ role: "owner" })
				.eq("project_id", id)
		).error,
	).toBeTruthy();
	await call("DELETE", `projects/${id}`, { baseRevision: 1 });
	await call("GET", `projects/${id}`, undefined, b.token, 404);
});

it("requires owned asset metadata and rolls back invalid links", async () => {
	const assetId = uuid(),
		id = uuid();
	const document = {
		...project,
		layers: [
			{
				...v,
				id: uuid(),
				opacity: 1,
				edits: [],
				content: { kind: "media", assetId },
			},
		],
	};
	await call("POST", "assets", {
		id: assetId,
		document: { ...v, mime: "image/jpeg", width: 1, height: 1, bytes: 20 },
	});
	await call("GET", "projects/invalid", undefined, a.token, 400);
	await call("POST", "projects", { id, document }, b.token, 409);
	await call("POST", "projects", { id, document });
	await call("DELETE", "assets/" + assetId, { baseRevision: 1 }, a.token, 409);
	expect(
		(
			await client(a.token)
				.from("project_assets")
				.select("asset_id")
				.eq("project_id", id)
		).data,
	).toEqual([{ asset_id: assetId }]);
	await call(
		"GET",
		`sync/pull?deviceId=${deviceId}&after=bad`,
		undefined,
		a.token,
		400,
	);
});

it("rejects retired inputs and keeps historical rows and change payloads intact", async () => {
	const id = uuid(),
		assetId = uuid();
	const document = {
		...project,
		timeline: {
			schemaVersion: 1,
			tracks: [],
			fps: { numerator: 24, denominator: 1 },
		},
		future: { extra: [1, "stay"] },
	};
	const media = { ...v, mime: "video/mp4", width: 1, height: 1, bytes: 64 };
	await call("POST", "projects", { id, document }, a.token, 400);
	await call("POST", "assets", { id: assetId, document: media }, a.token, 400);
	await call(
		"POST",
		"sync/push",
		{
			deviceId,
			operations: [
				{
					operationId: uuid(),
					id,
					action: "create",
					resource: "projects",
					document,
				},
			],
		},
		a.token,
		400,
	);
	const db = database(env.DATABASE_URL);
	const rollback = new Error("rollback fixture");
	try {
		await expect(
			db.run(a.user, async (tx) => {
				const [prev] =
					await tx`select coalesce(max(cursor),0)::text as cursor from sync_changes where owner_id=${a.user}`;
				await tx`insert into projects(id,owner_id,document) values(${id},${a.user},${tx.json(document)})`;
				await tx`insert into media_assets(id,owner_id,document) values(${assetId},${a.user},${tx.json(media)})`;
				const page = changes.parse(
					await pullPage(tx, deviceId, prev?.cursor, 10),
				);
				expect(page.items.map((item) => item.document)).toEqual([
					document,
					media,
				]);
				for (const input of [
					{ id, baseRevision: 1, document: project },
					{ id, baseRevision: 1 },
				]) {
					await expect(write(tx, "projects", input)).rejects.toThrow(
						"unsupported_document",
					);
				}
				await expect(
					write(tx, "media_assets", { id: assetId, baseRevision: 1 }, true),
				).rejects.toThrow("unsupported_document");
				expect(
					entity("projects").parse(await get(tx, "projects", id)),
				).toMatchObject({ revision: 1, document });
				expect(
					entity("media_assets").parse(await get(tx, "media_assets", assetId))
						.document,
				).toEqual(media);
				const linked = uuid();
				const layers = [
					{
						...v,
						id: uuid(),
						opacity: 1,
						edits: [],
						content: { kind: "media", assetId },
					},
				];
				const previous = { ...project, layers };
				await tx`insert into projects(id,owner_id,document) values(${linked},${a.user},${tx.json(previous)})`;
				await expect(
					write(tx, "projects", {
						id: linked,
						baseRevision: 1,
						document: project,
					}),
				).rejects.toThrow("unsupported_document");
				await expect(
					write(tx, "templates", {
						id: uuid(),
						document: { ...previous, width: 1, height: 1 },
					}),
				).rejects.toThrow("unsupported_document");
				expect((await get(tx, "projects", linked)).document).toEqual(previous);
				throw rollback;
			}),
		).rejects.toBe(rollback);
	} finally {
		await db.close();
	}
	await call("GET", "projects/" + id, undefined, a.token, 404);
});

it('links hidden nested scene media and rejects missing originals on the server',async()=>{
 const asset=uuid(),id=uuid(),document=artwork(asset,true)
 for(const n of document.scene!.nodes)n.hidden=true
 await call('POST','projects',{id,document},a.token,409)
 await call('POST','assets',{id:asset,document:{...v,width:1,height:1,mime:'image/png',bytes:png().length}})
 await call('POST','projects',{id,document})
 await call('DELETE','assets/'+asset,{baseRevision:1},a.token,409)
 await call('DELETE','projects/'+id,{baseRevision:1})
 await call('DELETE','assets/'+asset,{baseRevision:1})
})

it("round trips inert template and LUT metadata and rejects unsafe replacements", async () => {
 const {template,preset}=customize(suggest(lighting().mixed,{purpose:"launch",width:480,height:600}).suggestions[0]!.pack)
 const operations=[{resource:"presets",document:preset},{resource:"templates",document:template}].map(record=>({...record,action:"create",id:uuid(),operationId:uuid()}))
 await call("POST","sync/push",{deviceId,operations})
 for(const op of operations){
  const path=op.resource+"/"+op.id
  const saved=async()=> (await call("GET",op.resource)).items.find((item:{id:string})=>item.id===op.id)
  expect((await saved()).document).toEqual(op.document)
  const invalid=op.resource==="templates"?{...template,design:{...template.design,root:"unknown"}}:{...preset,look:{...preset.look,lut:{...preset.look!.lut,intensity:2}}}
  await call("PATCH",path,{baseRevision:1,document:invalid},a.token,400)
  expect(await saved()).toMatchObject({revision:1,document:op.document})
 }
})
