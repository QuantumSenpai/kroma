import { z } from "zod";
import { ProjectDocument, id as uuidSchema } from "../contracts/media.ts";
import { check, encode, read, type Tx } from "./storage.ts";
import {
	key,
	pad,
	recent,
	integrity,
	supported,
	type Project,
} from "./workspace.ts";
import { type Projects, current, type State } from "./projects.ts";

const MAX_REVISION = 2147483647;

const Draft = z.strictObject({
	expected: z.int().positive().max(MAX_REVISION),
	document: ProjectDocument,
	hash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
type DraftData = z.infer<typeof Draft>;

export type RecoveryAction =
	| "clean"
	| "flushed"
	| "recovered_head"
	| "recovered_and_flushed"
	| "quarantined_draft"
	| "recovered_head_quarantined_draft";

export type RecoveryReport = {
	action: RecoveryAction;
	state: State;
	quarantined: string[];
	restoredFrom?: "revision" | "backup" | "earlier_revision";
};

function looksUnsupportedDoc(doc: unknown): boolean {
	if (!doc || typeof doc !== "object" || Array.isArray(doc)) return false;
	const record = doc as Record<string, unknown>;
	if (
		typeof record.schemaVersion === "number" &&
		Number.isInteger(record.schemaVersion) &&
		record.schemaVersion > 0 &&
		record.schemaVersion !== 1
	)
		return true;
	if ("scene" in record && !ProjectDocument.safeParse(record).success) return true;
	if (record.kind === "video" || "timeline" in record || "clips" in record)
		return true;
	return false;
}

function isUnsupportedRaw(raw: string): boolean {
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
			return false;
		const doc = (parsed as Record<string, unknown>).document;
		return looksUnsupportedDoc(doc);
	} catch {
		return false;
	}
}

function parseRevisionKey(projectId: string, fullKey: string): number | undefined {
	const prefix = "revision/" + projectId + "/";
	if (!fullKey.startsWith(prefix)) return undefined;
	const suffix = fullKey.slice(prefix.length);
	if (!/^\d{16}$/.test(suffix)) return undefined;
	const n = Number(suffix);
	if (!Number.isSafeInteger(n) || n <= 0 || pad(n) !== suffix) return undefined;
	return n;
}

async function parseCandidate(
	tx: Tx,
	projectId: string,
	raw: string | undefined,
	requireHash: boolean,
	expectedRevision?: number,
): Promise<State | undefined> {
	if (raw === undefined) return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return undefined;
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
		return undefined;
	const candidate = parsed as Partial<State>;
	if (
		candidate.id !== projectId ||
		candidate.kind !== "projects" ||
		typeof candidate.revision !== "number" ||
		!Number.isSafeInteger(candidate.revision) ||
		candidate.revision <= 0 ||
		candidate.revision > MAX_REVISION ||
		(expectedRevision !== undefined && candidate.revision !== expectedRevision) ||
		typeof candidate.server !== "number" ||
		!Number.isSafeInteger(candidate.server) ||
		candidate.server < 0 ||
		typeof candidate.created !== "number" ||
		typeof candidate.modified !== "number" ||
		typeof candidate.deleted !== "boolean"
	)
		return undefined;
	const docResult = ProjectDocument.safeParse(candidate.document);
	if (!docResult.success) return undefined;
	if (!(await supported(tx, "projects", docResult.data))) return undefined;
	const docHash = integrity(docResult.data);
	const rh = await tx.get("revhash/" + projectId + "/" + pad(candidate.revision));
	if (rh && rh !== docHash) return undefined;
	if (requireHash) {
		const headHash = await tx.get("hash/" + projectId);
		if (headHash && headHash !== docHash) return undefined;
	}
	return {
		id: candidate.id,
		kind: "projects",
		revision: candidate.revision,
		server: candidate.server,
		created: candidate.created,
		modified: candidate.modified,
		deleted: candidate.deleted,
		document: docResult.data,
	};
}

async function quarantine(
	tx: Tx,
	projectId: string,
	raw: string,
	uuid: () => string,
) {
	const qid = uuid();
	await tx.put("quarantine/" + projectId + "/" + qid, raw);
	return qid;
}

async function syncIndexes(tx: Tx, restored: State) {
	const summary = {
		id: restored.id,
		name: restored.document.name,
		kind: restored.document.kind ?? "design",
		archived: !!restored.document.archived,
		favourite: !!restored.document.favourite,
		deleted: restored.deleted,
		modified: restored.modified,
		revision: restored.revision,
	};
	const existingIndex = await read<{ modified?: number }>(
		tx,
		"index/" + restored.id,
	).catch(() => undefined);
	if (typeof existingIndex?.modified === "number")
		await tx.del(recent(restored.id, existingIndex.modified));
	if (!restored.deleted)
		await tx.put(recent(restored.id, restored.modified), encode(summary));
	await tx.put("index/" + restored.id, encode(summary));
	await tx.put("hash/" + restored.id, integrity(restored.document));
}

async function reconcileHistory(
	tx: Tx,
	projectId: string,
	restoredRevision: number,
	allocatedRevision: number,
	uuid: () => string,
	quarantined: string[],
) {
	const hk = "history/" + projectId;
	const raw = await tx.get(hk);
	if (raw === undefined) return;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		quarantined.push(await quarantine(tx, projectId, raw, uuid));
		await tx.put(hk, encode({ past: [], future: [] }));
		return;
	}
	const pastIn =
		parsed &&
		typeof parsed === "object" &&
		Array.isArray((parsed as { past?: unknown }).past)
			? (parsed as { past: unknown[] }).past
			: [];
	const past: number[] = [];
	for (const entry of pastIn) {
		if (
			typeof entry !== "number" ||
			!Number.isSafeInteger(entry) ||
			entry <= 0 ||
			entry >= allocatedRevision ||
			entry === restoredRevision
		)
			continue;
		const rowRaw = await tx.get("revision/" + projectId + "/" + pad(entry));
		if (await parseCandidate(tx, projectId, rowRaw, false, entry))
			past.push(entry);
	}
	await tx.put(hk, encode({ past, future: [] }));
}

export class Autosave {
	projects: Projects;
	delay: number;
	private timers = new Map<string, ReturnType<typeof setTimeout>>();
	errors = new Map<string, unknown>();
	constructor(projects: Projects, delay = 350) {
		this.projects = projects;
		this.delay = delay;
	}
	dirty(id: string) {
		return this.projects.s.run(async (tx) => !!(await tx.get("journal/" + id)));
	}
	quarantined(id: string) {
		const target = uuidSchema.parse(id);
		return this.projects.s.run(async (tx) =>
			(await tx.scan("quarantine/" + target + "/")).map((row) => ({
				id: row.k.slice(("quarantine/" + target + "/").length),
				raw: row.v,
			})),
		);
	}
	async stage(
		id: string,
		expected: number,
		document: Project,
		immediate = false,
	) {
		const value = ProjectDocument.parse(document);
		await this.projects.s.run(async (tx) => {
			const h = await current(tx, id);
			check(h.revision === expected && !h.deleted, "stale");
			if (value.scene) check(await supported(tx, "projects", value), "unsupported_document");
			const existingRaw = await tx.get("journal/" + id);
			if (existingRaw !== undefined) {
				if (isUnsupportedRaw(existingRaw)) check(false, "unsupported_document");
				let existingParsed: unknown;
				try {
					existingParsed = JSON.parse(existingRaw);
				} catch {
					check(false, "unrecovered draft");
				}
				const existingDraft = Draft.safeParse(existingParsed);
				check(
					existingDraft.success &&
						(!existingDraft.data.hash ||
							existingDraft.data.hash === integrity(existingDraft.data.document)) &&
						(await supported(tx, "projects", existingDraft.data.document)),
					"unrecovered draft",
				);
				check(existingDraft.data.expected === expected, "unrecovered draft");
			}
			const entry: DraftData = {
				expected,
				document: value,
				hash: integrity(value),
			};
			await tx.put("journal/" + id, encode(entry));
		});
		this.cancelTimer(id);
		if (immediate) return this.flush(id);
		this.timers.set(
			id,
			setTimeout(() => {
				void this.flush(id).catch((e) => this.errors.set(id, e));
			}, this.delay),
		);
	}
	cancelTimer(id: string) {
		clearTimeout(this.timers.get(id));
		this.timers.delete(id);
	}
	cancelAll() {
		for (const timer of this.timers.values()) clearTimeout(timer);
		this.timers.clear();
	}
	async flush(id: string) {
		this.cancelTimer(id);
		const h = await this.projects.s.run(async (tx, w) => {
			const raw = await tx.get("journal/" + id);
			if (raw === undefined) return current(tx, id);
			if (isUnsupportedRaw(raw)) check(false, "unsupported_document");
			const parsed = Draft.safeParse(JSON.parse(raw));
			check(parsed.success, "corrupt draft");
			const draft = parsed.data;
			check(
				!draft.hash || draft.hash === integrity(draft.document),
				"corrupt draft",
			);
			await tx.del("journal/" + id);
			const result = await this.projects.commit(
				tx,
				w,
				id,
				draft.expected,
				(state) => {
					state.document = ProjectDocument.parse(draft.document);
				},
			);
			return result;
		});
		this.errors.delete(id);
		return h;
	}
	async recoverWithReport(id: string): Promise<RecoveryReport> {
		this.cancelTimer(id);
		const projectId = uuidSchema.parse(id);
		const k = key("projects", projectId);
		const report = await this.projects.s.run(async (tx, w) => {
			const quarantined: string[] = [];
			const seenQuarantine = new Set<string>();
			const saveQuarantine = async (raw: string) => {
				if (seenQuarantine.has(raw)) return;
				seenQuarantine.add(raw);
				quarantined.push(
					await quarantine(tx, projectId, raw, this.projects.s.uuid),
				);
			};
			let headRecovered = false;
			let restoredFrom: RecoveryReport["restoredFrom"];
			let headState: State;
			try {
				headState = await current(tx, projectId);
			} catch (error) {
				if (error instanceof Error && error.message === "unsupported_document")
					throw error;
				if (await tx.get("unsupported/" + k))
					check(false, "unsupported_document");
				const bad = await tx.get(k);
				if (bad !== undefined && isUnsupportedRaw(bad))
					check(false, "unsupported_document");
				const index = await read<{ revision?: number }>(
					tx,
					"index/" + projectId,
				).catch(() => undefined);
				const indexRevision =
					typeof index?.revision === "number" &&
					Number.isSafeInteger(index.revision) &&
					index.revision > 0 &&
					index.revision <= MAX_REVISION
						? index.revision
						: undefined;
				const latestRevRaw =
					indexRevision !== undefined
						? await tx.get("revision/" + projectId + "/" + pad(indexRevision))
						: undefined;
				const backupRaw = await tx.get("backup/" + k);
				if (latestRevRaw !== undefined && isUnsupportedRaw(latestRevRaw))
					check(false, "unsupported_document");
				if (backupRaw !== undefined && isUnsupportedRaw(backupRaw))
					check(false, "unsupported_document");
				const allRevs = await tx.scan("revision/" + projectId + "/");
				let maxOccupied = indexRevision ?? 0;
				const invalidRevRaws: string[] = [];
				let latestValid: State | undefined;
				for (const row of allRevs) {
					const keyRev = parseRevisionKey(projectId, row.k);
					if (keyRev === undefined) continue;
					if (keyRev > maxOccupied) maxOccupied = keyRev;
					if (isUnsupportedRaw(row.v)) continue;
					const candidate = await parseCandidate(
						tx,
						projectId,
						row.v,
						false,
						keyRev,
					);
					if (candidate) {
						latestValid = candidate;
					} else {
						invalidRevRaws.push(row.v);
					}
				}
				if (latestRevRaw !== undefined && indexRevision !== undefined) {
					const validLatest = await parseCandidate(
						tx,
						projectId,
						latestRevRaw,
						true,
						indexRevision,
					);
					if (!validLatest) invalidRevRaws.push(latestRevRaw);
				}
				let restored =
					indexRevision !== undefined
						? await parseCandidate(
								tx,
								projectId,
								latestRevRaw,
								true,
								indexRevision,
							)
						: undefined;
				if (restored) {
					restoredFrom = "revision";
				} else {
					const backupCandidate = await parseCandidate(
						tx,
						projectId,
						backupRaw,
						false,
					);
					if (
						backupCandidate &&
						(!latestValid || backupCandidate.revision >= latestValid.revision)
					) {
						restored = backupCandidate;
						restoredFrom = "backup";
					} else if (latestValid) {
						restored = latestValid;
						restoredFrom = "earlier_revision";
					}
				}
				check(restored, bad === undefined ? "missing" : "unrecoverable");
				if (bad !== undefined) await saveQuarantine(bad);
				for (const raw of invalidRevRaws) await saveQuarantine(raw);
				const ack = await tx.get("ack/" + k);
				const baseServer = ack ? Number(ack) : restored.server;
				let finalHead: State;
				if (maxOccupied > restored.revision) {
					const nextRev = maxOccupied + 1;
					check(
						Number.isSafeInteger(nextRev) && nextRev <= MAX_REVISION,
						"unrecoverable",
					);
					const nextRevKey = "revision/" + projectId + "/" + pad(nextRev);
					check(!(await tx.get(nextRevKey)), "revision exists");
					finalHead = {
						...restored,
						revision: nextRev,
						server: baseServer,
						modified: Date.now(),
					};
					const encodedHead = encode(finalHead);
					await tx.put(nextRevKey, encodedHead);
					await tx.put(
						"revhash/" + projectId + "/" + pad(nextRev),
						integrity(finalHead.document),
					);
					await reconcileHistory(
						tx,
						projectId,
						restored.revision,
						nextRev,
						this.projects.s.uuid,
						quarantined,
					);
				} else {
					finalHead = { ...restored, server: baseServer };
				}
				await tx.put(k, encode(finalHead));
				await syncIndexes(tx, finalHead);
				headState = finalHead;
				headRecovered = true;
			}

			const rawJournal = await tx.get("journal/" + projectId);
			if (rawJournal === undefined) {
				return {
					action: headRecovered ? "recovered_head" : "clean",
					state: headState,
					quarantined,
					...(restoredFrom ? { restoredFrom } : {}),
				} satisfies RecoveryReport;
			}
			if (isUnsupportedRaw(rawJournal)) check(false, "unsupported_document");
			let parsedJson: unknown;
			let draft: DraftData | undefined;
			try {
				parsedJson = JSON.parse(rawJournal);
				const checkDraft = Draft.safeParse(parsedJson);
				if (
					checkDraft.success &&
					(!checkDraft.data.hash ||
						checkDraft.data.hash === integrity(checkDraft.data.document)) &&
					(await supported(tx, "projects", checkDraft.data.document))
				) {
					draft = checkDraft.data;
				}
			} catch {
				draft = undefined;
			}
			if (
				!draft ||
				draft.expected !== headState.revision ||
				headState.deleted
			) {
				await saveQuarantine(rawJournal);
				await tx.del("journal/" + projectId);
				return {
					action: headRecovered
						? "recovered_head_quarantined_draft"
						: "quarantined_draft",
					state: headState,
					quarantined,
					...(restoredFrom ? { restoredFrom } : {}),
				} satisfies RecoveryReport;
			}
			await tx.del("journal/" + projectId);
			const committed = await this.projects.commit(
				tx,
				w,
				projectId,
				draft.expected,
				(state) => {
					state.document = ProjectDocument.parse(draft.document);
				},
			);
			return {
				action: headRecovered ? "recovered_and_flushed" : "flushed",
				state: committed,
				quarantined,
				...(restoredFrom ? { restoredFrom } : {}),
			} satisfies RecoveryReport;
		});
		this.errors.delete(projectId);
		return report;
	}
	async recover(id: string): Promise<State> {
		return (await this.recoverWithReport(id)).state;
	}
}
