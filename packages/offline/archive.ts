import { z } from "zod";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ProjectDocument, Template, Preset, id } from "../contracts/media.ts";
import { check, active, read, encode } from "./storage.ts";
import {
	references,
	supported,
	save,
	pad,
	key,
	integrity,
	type Head,
	type Session,
} from "./workspace.ts";
import { current, readRevision } from "./projects.ts";
import {
	descriptor,
	stage,
	publish,
	stream,
	removeStage,
	type Asset,
	type Descriptor,
	type Source,
} from "./media.ts";

const manifest = z.strictObject({
	schemaVersion: z.literal(1),
	project: ProjectDocument,
	snapshots: z
		.array(
			z.strictObject({
				name: z.string().trim().min(1).max(120),
				document: ProjectDocument,
			}),
		)
		.max(100)
		.default([]),
	assets: z
		.array(
			z.strictObject({
				id,
				path: z.string().nullable(),
				info: descriptor.nullable(),
			}),
		)
		.max(1024),
	presets: z.array(Preset).max(100),
	templates: z.array(Template).max(100),
}).refine(({project, snapshots, assets}) => {
 const described = new Set(assets.filter(a=>a.info).map(a=>a.id));
 return [project, ...snapshots.map(s=>s.document)].every(doc =>
  !doc.scene || references(doc).every(ref=>described.has(ref))
 );
}, "missing scene descriptor");
type Limits = { bytes?: number; manifest?: number; signal?: AbortSignal };
const ascii = new TextEncoder();

function resolveLimit(value: number | undefined, fallback: number, name: string) {
	if (value === undefined) return fallback;
	check(Number.isSafeInteger(value) && value > 0, name);
	return value;
}

function sameDescriptor(a: Descriptor, b: Descriptor) {
	return (
		a.schemaVersion === b.schemaVersion &&
		a.mime === b.mime &&
		a.width === b.width &&
		a.height === b.height &&
		a.bytes === b.bytes &&
		a.digest === b.digest
	);
}

export async function* pack(
	s: Session,
	uuid: string,
	embed = false,
	limits: Limits & {
		snapshots?: boolean;
		presets?: string[];
		templates?: string[];
	} = {},
) {
	const manifestLimit = resolveLimit(limits.manifest, 2 ** 20, "manifest limit");
	const bytesLimit = resolveLimit(limits.bytes, 8 * 1024 ** 3, "archive limit");
	const { project, assets, snapshots, templates, presets } = await s.run(
		async (tx) => {
			const project = (await current(tx, uuid)).document;
			const snapshots = [];
			const presets = [],
				templates = [];
			if (limits.snapshots) {
				const rows = await tx.scan("snapshot/" + uuid + "/", "", 101);
				check(rows.length <= 100, "snapshot limit");
				for (const row of rows) {
					const { name, revision } = JSON.parse(row.v) as {
						name: string;
						revision: number;
					};
					const state = await readRevision(tx, uuid, revision);
					snapshots.push({
						name,
						document: ProjectDocument.parse(state.document),
					});
				}
			}
			for (const kind of ["presets", "templates"] as const) {
				const ids = [
					...new Set(z.array(id).max(100).parse(limits[kind] ?? [])),
				];
				for (const itemId of ids) {
					const entry = await read<Head>(tx, key(kind, itemId));
					check(entry && !entry.deleted, "missing library item");
					if (kind === "presets") presets.push(Preset.parse(entry.document));
					else templates.push(Template.parse(entry.document));
				}
			}
			const assets = [];
			for (const ref of new Set(
				[project, ...templates, ...snapshots.map((h) => h.document)].flatMap(
					references,
				),
			)) {
				const a = await read<Asset>(tx, "asset/" + ref);
				const info = a?.info ?? (await read<Descriptor | null>(tx, "missing/" + ref)) ?? null;
				assets.push({ ref, a, info });
			}
			return { project, assets, snapshots, templates, presets };
		},
	);
	const value = manifest.parse({
		schemaVersion: 1,
		project,
		assets: assets.map(({ ref, a, info }) => ({
			id: ref,
			path: embed && a ? "assets/" + ref : null,
			info,
		})),
		presets,
		templates,
		snapshots,
	});
	const json = ascii.encode(encode(value));
	check(json.length <= manifestLimit, "manifest limit");
	const header = ascii.encode(
		"KROMA1" + String(json.length).padStart(10, "0") + bytesToHex(sha256(json)),
	);
	const total =
		json.length +
		header.length +
		(embed ? assets.reduce((n, { a }) => n + (a?.info.bytes ?? 0), 0) : 0);
	check(total <= bytesLimit, "archive limit");
	active(limits.signal);
	s.valid();
	yield header;
	yield json;
	if (embed)
		for (const { a } of assets)
			if (a)
				for await (const block of stream(s, a)) {
					active(limits.signal);
					yield block;
				}
}

function reader(input: Source, signal?: AbortSignal) {
	const iterator = input[Symbol.asyncIterator]();
	let buffer: Uint8Array = new Uint8Array();
	async function more() {
		while (!buffer.length) {
			active(signal);
			const part = await iterator.next();
			if (part.done) return false;
			buffer = part.value;
		}
		return true;
	}
	async function* take(n: number) {
		while (n > 0) {
			active(signal);
			check(await more(), "truncated");
			const count = Math.min(n, buffer.length);
			const out = buffer.subarray(0, count);
			buffer = buffer.subarray(count);
			n -= count;
			yield out;
		}
	}
	async function readBytes(n: number) {
		const data = new Uint8Array(n);
		let offset = 0;
		for await (const part of take(n)) {
			data.set(part, offset);
			offset += part.length;
		}
		return data;
	}
	return {
		take,
		more,
		readBytes,
		close: () => iterator.return?.(),
		text: async (n: number) =>
			new TextDecoder("utf-8", { fatal: true }).decode(await readBytes(n)),
	};
}

export async function unpack(
	s: Session,
	input: Source,
	limits: Limits = {},
) {
	const manifestLimit = resolveLimit(limits.manifest, 2 ** 20, "manifest limit");
	const bytesLimit = resolveLimit(limits.bytes, 8 * 1024 ** 3, "archive limit");
	const r = reader(input, limits.signal);
	const staged: Asset[] = [];
	try {
		const headerBytes = await r.readBytes(80);
		const header = new TextDecoder("utf-8", { fatal: true }).decode(headerBytes);
		check(/^KROMA1\d{10}[0-9a-f]{64}$/.test(header), "bad header");
		const n = Number(header.slice(6, 16));
		check(n >= 2 && n <= manifestLimit && n <= 16 * 1024 ** 2, "manifest limit");
		check(n + 80 <= bytesLimit, "archive limit");
		const jsonBytes = await r.readBytes(n);
		// Reject UTF-8 BOM explicitly before decoding so bytes match strict JSON.
		check(
			!(
				jsonBytes.length >= 3 &&
				jsonBytes[0] === 0xef &&
				jsonBytes[1] === 0xbb &&
				jsonBytes[2] === 0xbf
			),
			"invalid manifest",
		);
		check(bytesToHex(sha256(jsonBytes)) === header.slice(16), "checksum");
		const json = new TextDecoder("utf-8", { fatal: true }).decode(jsonBytes);
		const parsed = manifest.safeParse(JSON.parse(json));
		check(parsed.success, "unsupported or invalid archive");
		const m = parsed.data;
		const refs = new Set(
			[m.project, ...m.templates, ...m.snapshots.map((h) => h.document)].flatMap(
				references,
			),
		);
		const missing: string[] = [];
		let total = 80 + n;
		for (const item of m.assets) {
			check(
				refs.delete(item.id) &&
					(!item.path || item.path === "assets/" + item.id),
				"invalid reference",
			);
			if (item.path !== null) {
				check(item.path === "assets/" + item.id && item.info, "invalid name");
				total += item.info.bytes;
			}
		}
		check(!refs.size && total <= bytesLimit, "archive limit or missing descriptor");
		for (const item of m.assets)
			if (item.path && item.info) {
				const a = await stage(
					s,
					r.take(item.info.bytes),
					limits.signal,
					item.info.bytes,
				);
				staged.push(a);
				check(sameDescriptor(a.info, item.info), "asset mismatch");
				a.id = item.id;
			}
		check(!(await r.more()), "unexpected content");
		const state: Head & { document: typeof m.project } = {
			id: s.uuid(),
			kind: "projects",
			document: m.project,
			revision: 1,
			server: 0,
			created: Date.now(),
			modified: Date.now(),
			deleted: false,
		};
		await s.run(async (tx, w) => {
			check(
				!(await tx.get("projects/" + state.id)) &&
					!(await tx.get("tomb/projects/" + state.id)) &&
					!(await tx.get("unsupported/projects/" + state.id)),
				"duplicate",
			);
			for (const item of m.assets) {
				const existing = await read<Asset>(tx, "asset/" + item.id);
				if (existing)
					check(
						existing.info.digest === item.info?.digest,
						"asset collision",
					);
				const asset = staged.find((a) => a.id === item.id);
				const pending = await read<{ digest: string }>(
					tx,
					"missing/" + item.id,
				);
				check(
					!pending || pending.digest === item.info?.digest,
					"descriptor collision",
				);
				if (asset && !existing) {
					await publish(tx, asset);
					await tx.del("missing/" + item.id);
				}
				if (!asset && !existing) {
					missing.push(item.id);
					await tx.put("missing/" + item.id, encode(item.info));
				}
			}
			for (const kind of ["templates", "presets"] as const)
				for (const doc of m[kind]) {
					const uuid = s.uuid();
					check(
						!(await tx.get(kind + "/" + uuid)) &&
							!(await tx.get("tomb/" + kind + "/" + uuid)) &&
							!(await tx.get("unsupported/" + kind + "/" + uuid)),
						"duplicate",
					);
					await save(tx, w, { ...state, id: uuid, kind, document: doc }, s.uuid);
				}
			active(limits.signal);
			for (const snapshot of m.snapshots) {
				if (snapshot.document.scene) check(await supported(tx, "projects", snapshot.document), "unsupported_document");
				const revNum = state.revision;
				await tx.put(
					"revision/" + state.id + "/" + pad(revNum),
					encode({ ...state, document: snapshot.document }),
				);
				await tx.put(
					"revhash/" + state.id + "/" + pad(revNum),
					integrity(snapshot.document),
				);
				await tx.put(
					"snapshot/" + state.id + "/" + s.uuid(),
					encode({ name: snapshot.name, revision: revNum }),
				);
				state.revision++;
			}
			await save(tx, w, state, s.uuid);
		});
		return { state, missing };
	} finally {
		await r.close()?.catch(() => {});
		for (const a of staged) {
			const temp = await s
				.run((tx) => tx.get("stage/" + a.file))
				.catch(() => undefined);
			if (temp)
				await removeStage(s, { ...a, size: a.info.bytes }).catch(() => {});
		}
	}
}
