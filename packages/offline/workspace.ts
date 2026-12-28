import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { z } from "zod";
import {
	assetIds,
	id,
	imageMime,
	type ProjectDocument,
	type Template,
	type Preset,
} from "../contracts/media.ts";
import { documents } from "../contracts/api.ts";
import {
	part,
	type HostFiles,
	safeName,
	check,
	encode,
	read,
	scope,
	type Tx,
	type Database,
	type Files,
} from "./storage.ts";
export type Project = z.infer<typeof ProjectDocument>;
export type Doc = Project | z.infer<typeof Template> | z.infer<typeof Preset>;
export type Kind = "projects" | "presets" | "templates";
export const kinds: Kind[] = ["projects", "presets", "templates"];
export type Head = {
	id: string;
	kind: Kind;
	document: Doc;
	revision: number;
	server: number;
	deleted: boolean;
	created: number;
	modified: number;
};
export type Job = {
	seq: number;
	operationId: string;
	kind: Kind;
	id: string;
	revision: number;
	document: Doc | null;
	attempts: number;
	retryAfter: number;
	failed?: string;
	base?: number;
	owner?: string;
	device?: string;
};
export type Workspace = {
	schemaVersion: 1;
	id: string;
	owner: string | null;
	device: string;
	enabled: boolean;
	platform?: "web" | "ios" | "android";
	started?: boolean;
	consentGeneration?: number;
	sequence: number;
};
export const integrity = (doc: Doc) =>
	bytesToHex(sha256(new TextEncoder().encode(encode(doc))));
export const recent = (uuid: string, modified: number) =>
	"recent/" + pad(Number.MAX_SAFE_INTEGER - modified) + "/" + uuid;
export const pad = (n: number) => String(n).padStart(16, "0");
export const key = (kind: Kind, uuid: string) => kind + "/" + id.parse(uuid);
export const queueKey = (job: Job) => "queue/" + pad(job.seq);
export function references(doc: Doc): string[] {
	return "layers" in doc ? assetIds(doc) : [];
}
export async function supported(tx: Tx, kind: Kind, doc: Doc) {
	return documents[kind].safeParse(doc).success && supportedAssets(tx, doc);
}
export async function supportedAssets(tx: Tx, doc: Doc) {
	for (const ref of references(doc)) {
		const asset = await read<{ info: { mime: string } }>(tx, "asset/" + ref);
		if (asset && !imageMime.safeParse(asset.info.mime).success) return false;
		if (await tx.get("unsupported/media_assets/" + ref)) return false;
		const known = await read<{ mime: string } | true>(tx, "known/" + ref);
		if ("scene" in doc && doc.scene && !asset && !known && !(await read(tx, "missing/" + ref))) return false;
		if (known && known !== true && !imageMime.safeParse(known.mime).success)
			return false;
	}
	return true;
}
export async function enqueue(
	tx: Tx,
	w: Workspace,
	h: Head,
	uuid: () => string,
) {
	const k = key(h.kind, h.id);
	const pendingSeq = await tx.get("pending/" + k);
	const seq =
		pendingSeq === undefined ? undefined : Number.parseInt(pendingSeq, 10);
	const latest =
		seq !== undefined && Number.isSafeInteger(seq) && seq > 0
			? await read<Job>(tx, "queue/" + pad(seq))
			: undefined;
	const base =
		!latest || latest.kind !== h.kind || latest.id !== h.id
			? h.server
			: latest.base === undefined
				? undefined
				: latest.base + 1;
	const job: Job = {
		seq: ++w.sequence,
		operationId: uuid(),
		id: h.id,
		kind: h.kind,
		revision: h.revision,
		document: h.deleted ? null : h.document,
		attempts: 0,
		retryAfter: 0,
		...(base === undefined ? {} : { base }),
		...(w.owner === null ? {} : { owner: w.owner }),
		device: w.device,
	};
	await tx.put(queueKey(job), encode(job));
	await tx.put("pending/" + key(h.kind, h.id), String(job.seq));
}
export async function save(
	tx: Tx,
	w: Workspace,
	h: Head,
	uuid: () => string,
	local = true,
) {
	const k = key(h.kind, h.id);
	const previous = await tx.get(k);
	if (!previous)
		check(!(await tx.get(`unsupported/${k}`)), "unsupported_document");
	check(await supported(tx, h.kind, h.document), "unsupported_document");
	if (previous) {
		check(
			await supported(tx, h.kind, JSON.parse(previous).document),
			"unsupported_document",
		);
		await tx.put("backup/" + k, previous);
	}
	const value = encode(h);
	await tx.put(k, value);
	if (h.kind === "projects") {
		const doc = h.document as Project;
		const summary = {
			id: h.id,
			name: doc.name,
			kind: doc.kind ?? "design",
			archived: !!doc.archived,
			favourite: !!doc.favourite,
			deleted: h.deleted,
			modified: h.modified,
			revision: h.revision,
		};
		if (previous) await tx.del(recent(h.id, JSON.parse(previous).modified));
		if (!h.deleted) await tx.put(recent(h.id, h.modified), encode(summary));
		const docHash = integrity(doc);
		await tx.put("hash/" + h.id, docHash);
		await tx.put("index/" + h.id, encode(summary));
		const revisionKey = "revision/" + h.id + "/" + pad(h.revision);
		check(!(await tx.get(revisionKey)), "revision exists");
		await tx.put(revisionKey, value);
		await tx.put("revhash/" + h.id + "/" + pad(h.revision), docHash);
	}
	if (h.deleted) await tx.put("tomb/" + k, encode(h.revision));
	else await tx.del("tomb/" + k);
	if (local && w.enabled) await enqueue(tx, w, h, uuid);
	else if (local) await tx.put("dirty/" + k, "true");
}
// Never hand a workspace the host's unrestricted file adapter.
function sessionFiles(session: Session, raw: Files): Files {
	async function authorize(name: string, mutation: boolean) {
		const file = id.parse(safeName(name).slice(0, 36));
		const part = Number(name.slice(37));
		await session.run(async (tx) => {
			const stage = await read<{ count: number }>(tx, `stage/${file}`);
			if (stage && part < stage.count) return;
			check(!mutation, "protected");
			if (part === 0 && (await tx.get(`cache/${file}`))) return;
			const index = `by-file/${file}`;
			let assetId = await tx.get(index);
			if (!assetId) {
				// Existing v1 descriptors predate this optional lookup index.
				for (const row of await tx.scan("asset/")) {
					if (JSON.parse(row.v).file === file) {
						assetId = row.k.slice(6);
						await tx.put(index, assetId);
						break;
					}
				}
			}
			const asset =
				assetId &&
				(await read<{ file: string; count: number }>(tx, `asset/${assetId}`));
			check(
				asset && asset.file === file && part < asset.count,
				"unowned media",
			);
		});
		session.valid();
	}
	return {
		async read(k) {
			await authorize(k, false);
			const result = await raw.read(k);
			session.valid();
			return result;
		},
		async write(k, v) {
			await authorize(k, true);
			await raw.write(k, v);
			session.valid();
		},
		async remove(k) {
			await authorize(k, true);
			await raw.remove(k);
			session.valid();
		},
		async available() {
			session.valid();
			const result = await raw.available();
			session.valid();
			return result;
		},
	};
}
export class Workspaces {
	private db: Database;
	private files: HostFiles;
	private platform: "web" | "android" | "ios";
	uuid: () => string;
	private principal: () => string | null;
	private generation = 0;
	constructor(
		db: Database,
		files: HostFiles,
		principal: () => string | null = () => null,
		uuid = () => crypto.randomUUID() as string,
		platform: "web" | "android" | "ios" = "web",
	) {
		this.platform = platform;
		this.db = db;
		this.files = files;
		this.principal = principal;
		this.uuid = () => id.parse(uuid());
	}
	async close() {
		this.lock();
		await this.db.close();
	}
	async guest(platform: "web" | "ios" | "android" = this.platform) {
		const generation = this.generation;
		const valid = () =>
			check(
				this.principal() === null && generation === this.generation,
				"locked",
			);
		valid();
		const wid = this.uuid();
		const w: Workspace = {
			schemaVersion: 1,
			id: wid,
			platform,
			owner: null,
			device: this.uuid(),
			enabled: false,
			sequence: 0,
		};
		await this.db.run(async (tx) => {
			valid();
			check(!(await tx.get("workspace/" + wid)), "duplicate");
			await tx.put("workspace/" + wid, encode(w));
			const local = scope(tx, wid + "/");
			await local.put(
				"preferences",
				encode({ schemaVersion: 1, theme: "system" }),
			);
			await local.put("profile", encode({ schemaVersion: 1, displayName: "" }));
			valid();
		});
		return wid;
	}
	async list() {
		const owner = this.principal(),
			generation = this.generation;
		const result = await this.db.run(async (tx) =>
			(await tx.scan("workspace/"))
				.map((r) => JSON.parse(r.v) as Workspace)
				.filter((w) => w.owner === owner)
				.map((w) => w.id),
		);
		check(
			owner === this.principal() && this.generation === generation,
			"locked",
		);
		return result;
	}
	lock() {
		this.generation++;
	}
	async open(wid: string) {
		const generation = ++this.generation;
		const owner = this.principal();
		const valid = () => {
			if (this.principal() !== owner && generation === this.generation)
				this.lock();
			check(generation === this.generation, "locked");
		};
		const s: Session = {
			id: id.parse(wid),
			uuid: this.uuid,
			files: this.files,
			valid,
			reserve: async () => {
				const file = this.uuid();
				valid();
				check(!(await this.files.exists(part(file, 0))), "file exists");
				await s.run(async (tx) => {
					for (const key of ["stage", "by-file", "cache"])
						check(!(await tx.get(`${key}/${file}`)), "file exists");
					await tx.put(`stage/${file}`, encode({ file, count: 0, size: 0 }));
				});
				return file;
			},
			run: (work) =>
				this.db.run(async (db) => {
					valid();
					const w = await read<Workspace>(db, "workspace/" + wid);
					check(
						w?.owner === owner && w.id === wid && w.schemaVersion === 1,
						"locked",
					);
					const before = encode(w);
					const result = await work(scope(db, wid + "/"), w);
					valid();
					check(w.owner === owner && w.id === wid, "locked");
					if (encode(w) !== before) await db.put("workspace/" + wid, encode(w));
					return result;
				}),
		};
		s.files = sessionFiles(s, this.files);
		await s.run(async () => {});
		return s;
	}
	async claim(wid: string, confirm: boolean, signal?: AbortSignal) {
		const owner = id.parse(this.principal());
		check(confirm, "consent");
		this.lock();
		const generation = this.generation;
		const valid = () =>
			check(
				generation === this.generation &&
					owner === this.principal() &&
					!signal?.aborted,
				"cancelled",
			);
		const k = "workspace/" + id.parse(wid);
		await this.db.run(async (tx) => {
			const w = await read<Workspace>(tx, k);
			valid();
			check(
				w &&
					w.id === wid &&
					w.schemaVersion === 1 &&
					(w.owner === null || w.owner === owner),
				"locked",
			);
			if (w.owner === owner) return;
			const local = scope(tx, wid + "/");
			for (const row of await tx.scan("workspace/")) {
				const other = JSON.parse(row.v) as Workspace;
				if (other.owner !== owner) continue;
				for (const prefix of [...kinds, "asset"]) {
					for (const item of await local.scan(prefix + "/"))
						check(!(await tx.get(other.id + "/" + item.k)), "duplicate");
				}
			}
			valid();
			await tx.put(k, encode({ ...w, owner }));
			valid();
		});
	}
}
export interface Session {
	id: string;
	uuid(): string;
	reserve(): Promise<string>;
	files: Files;
	valid(): void;
	run<T>(work: (tx: Tx, w: Workspace) => Promise<T>): Promise<T>;
}
export function settings(
	s: Session,
	type: "profile" | "preferences",
	value?: unknown,
) {
	return s.run((tx) => settingsInTransaction(tx, type, value));
}

export async function settingsInTransaction(
	tx: Tx,
	type: "profile" | "preferences",
	value?: unknown,
) {
	const schema =
		type === "profile" ? documents.profiles : documents.user_preferences;
	const old = await read(tx, type);
	if (value === undefined) return schema.parse(old);
	check(old === undefined || schema.safeParse(old).success, "unsupported_document");
	const parsed = schema.parse(value);
	await tx.put(type, encode(parsed));
	return parsed;
}
export async function library(
	s: Session,
	kind: "presets" | "templates",
	uuid: string,
	document: unknown | null,
	expected = 0,
) {
	return s.run(async (tx, w) => {
		const old = await read<Head>(tx, key(kind, uuid));
		check((old?.revision ?? 0) === expected && !old?.deleted, "stale");
		check(document !== null || old, "missing");
		const doc = documents[kind].parse(document ?? old?.document);
		const h: Head = {
			kind,
			id: uuid,
			revision: expected + 1,
			server: old?.server ?? 0,
			created: old?.created ?? Date.now(),
			modified: Date.now(),
			deleted: document === null,
			document: doc,
		};
		await save(tx, w, h, s.uuid);
		return h;
	});
}
export async function consent(s: Session, enabled: boolean) {
	await s.run(async (tx, w) => {
		check(w.owner, "guest");
		if (enabled && !w.enabled) {
			for (const kind of kinds) {
				for (const row of await tx.scan(kind + "/")) {
					const h = JSON.parse(row.v) as Head;
					if (
						!(await tx.get("dirty/" + row.k)) ||
						!(await supported(tx, kind, h.document))
					)
						continue;
					if (!h.deleted || h.server || (await tx.get("pending/" + row.k)))
						await enqueue(tx, w, h, s.uuid);
					await tx.del("dirty/" + row.k);
				}
			}
		}
		if (enabled) w.started = true;
		if (enabled !== w.enabled) w.consentGeneration = (w.consentGeneration ?? 0) + 1;
		w.enabled = enabled;
	});
}
