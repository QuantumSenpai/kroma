import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { fixture, layer, png, source } from "./fixture.ts";
import { Projects } from "../packages/offline/projects.ts";
import { Autosave } from "../packages/offline/autosave.ts";
import {
	accounting,
	available,
	discard,
	importMedia,
	stream,
	type Asset,
} from "../packages/offline/media.ts";
import { library, Workspaces } from "../packages/offline/workspace.ts";
import { pack, unpack } from "../packages/offline/archive.ts";
import { sqlite } from "../packages/offline/node.ts";
import {
	collect,
	seedRecoveryProbe,
	verifyRecoveryProbe,
} from "./recovery-probe.ts";

function forgeArchive(manifestObj: unknown, extra = Buffer.alloc(0)) {
	const body = Buffer.from(JSON.stringify(manifestObj));
	const header = Buffer.from(
		"KROMA1" +
			String(body.length).padStart(10, "0") +
			createHash("sha256").update(body).digest("hex"),
	);
	return Buffer.concat([header, body, extra]);
}

it("runs the shared 02C probe across restart and self-exchange", async ({
	onTestFinished,
}) => {
	const { mkdtemp, rm } = await import("node:fs/promises");
	const { tmpdir } = await import("node:os");
	const { join } = await import("node:path");
	const { directory } = await import("../packages/offline/node.ts");
	const root = await mkdtemp(join(tmpdir(), "kroma-02c-"));
	onTestFinished(() => rm(root, { recursive: true, force: true }));
	const path = join(root, "data.sqlite");
	const files = await directory(root);
	const db1 = await sqlite(path);
	const spaces1 = new Workspaces(db1, files);
	const manifest = await seedRecoveryProbe(spaces1, "node", () =>
		crypto.randomUUID(),
	);
	const peer = await collect(
		pack(await spaces1.open(manifest.wid), manifest.exportId, true, {
			snapshots: true,
			presets: [manifest.presetId],
			templates: [manifest.templateId],
		}),
	);
	await spaces1.close();
	const db2 = await sqlite(path);
	const spaces2 = new Workspaces(db2, files);
	try {
		const result = await verifyRecoveryProbe(spaces2, peer, "node");
		expect(result.exported.length).toBeGreaterThan(80);
	} finally {
		await spaces2.close();
	}
});

it("enforces undo grouping, clock skew, snapshot limits, trim and revision integrity", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const p = new Projects(f.s, 3);
	const l = layer();
	const h = await p.create("hist", "photo", { layers: [l] });
	const expCmd = (before: number, after: number) => ({
		version: 1 as const,
		type: "adjustment.exposure" as const,
		targetId: l.id,
		before,
		after,
	});
	// Reject empty commands array.
	expect(() => p.edit(h.id, 1, [])).toThrow();
	// Reject whitespace-only snapshot name.
	expect(() => p.snapshot(h.id, "   ")).toThrow();
	// Group within 500ms window.
	await p.edit(h.id, 1, [expCmd(0, 1)], "drag");
	await p.edit(h.id, 2, [expCmd(1, 2)], "drag");
	// Simulate clock rollback: future timestamp in history forces a new undo entry.
	await f.s.run(async (tx) => {
		const raw = await tx.get("history/" + h.id);
		const hist = JSON.parse(raw ?? "{}");
		hist.at = Date.now() + 60_000;
		await tx.put("history/" + h.id, JSON.stringify(hist));
	});
	const afterSkew = await p.edit(h.id, 3, [expCmd(2, 3)], "drag");
	const undone1 = await p.step(h.id, afterSkew.revision, "undo");
	expect(undone1.document.layers[0]?.edits[0]?.settings.exposure).toBe(2);
	const undone2 = await p.step(h.id, undone1.revision, "undo");
	expect(undone2.document.layers[0]?.edits).toHaveLength(0);
	// Snapshot limit enforcement (max 100) and sorted output.
	await p.snapshot(h.id, "z-last");
	await p.snapshot(h.id, "a-first");
	expect(await p.snapshots(h.id)).toEqual([
		{ name: "a-first", revision: undone2.revision },
		{ name: "z-last", revision: undone2.revision },
	]);
	for (let i = 0; i < 98; i++) await p.snapshot(h.id, "s-" + i);
	await expect(p.snapshot(h.id, "overflow")).rejects.toThrow("snapshot limit");
	// Disallow snapshot on trashed project.
	await p.update(h.id, undone2.revision, {}, true);
	await expect(p.snapshot(h.id, "trashed")).rejects.toThrow("deleted");
	// Revision tampering detected by revhash.
	await f.s.run((tx) => tx.put("revhash/" + h.id + "/0000000000000001", "0".repeat(64)));
	await expect(p.restore(h.id, undone2.revision + 1, 1)).rejects.toThrow(
		"corrupt revision",
	);
	// Accounting tracks history bytes including revhash.
	expect((await accounting(f.s)).history).toBeGreaterThan(0);
});

it("recovers missing head, corrupt latest revision, corrupt draft hash and preserves unsupported drafts", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const a = new Autosave(f.p, 60_000);

	// 1. Missing head recovers from revision.
	const m = await f.p.create("missing-v1");
	await f.p.update(m.id, 1, { name: "missing-v2" });
	await f.s.run((tx) => tx.del("projects/" + m.id));
	const rMissing = await a.recoverWithReport(m.id);
	expect(rMissing.action).toBe("recovered_head");
	expect(rMissing.restoredFrom).toBe("revision");
	expect(rMissing.state.document.name).toBe("missing-v2");
	expect(await f.p.list()).toEqual(
		expect.arrayContaining([expect.objectContaining({ id: m.id, name: "missing-v2" })]),
	);

	// 2. Corrupt head AND corrupt latest revision fall back to backup checkpoint.
	const b = await f.p.create("backup-v1");
	await f.p.update(b.id, 1, { name: "backup-v2" });
	await f.s.run(async (tx) => {
		await tx.put("projects/" + b.id, "{");
		await tx.put("revision/" + b.id + "/0000000000000002", "{bad-rev");
	});
	const rBackup = await a.recoverWithReport(b.id);
	expect(rBackup.action).toBe("recovered_head");
	expect(rBackup.restoredFrom).toBe("backup");
	expect(rBackup.state.document.name).toBe("backup-v1");
	expect(rBackup.quarantined).toHaveLength(2);

	// 3. Corrupt draft hash quarantines draft and keeps valid head.
	const h = await f.p.create("hash-ok");
	await a.stage(h.id, 1, { ...h.document, name: "hash-edited" });
	a.cancelTimer(h.id);
	await f.s.run(async (tx) => {
		const raw = JSON.parse((await tx.get("journal/" + h.id)) ?? "{}");
		raw.document.name = "tampered-name";
		await tx.put("journal/" + h.id, JSON.stringify(raw));
	});
	await expect(a.flush(h.id)).rejects.toThrow("corrupt draft");
	const rHash = await a.recoverWithReport(h.id);
	expect(rHash.action).toBe("quarantined_draft");
	expect(rHash.state.document.name).toBe("hash-ok");
	expect(rHash.quarantined).toHaveLength(1);
	expect(await a.dirty(h.id)).toBe(false);

	// 4. Unsupported future-schema draft is preserved untouched and fails closed.
	const u = await f.p.create("legacy-draft-host");
	const futureDraft = JSON.stringify({
		expected: 1,
		document: { ...u.document, schemaVersion: 2, futureField: true },
	});
	await f.s.run((tx) => tx.put("journal/" + u.id, futureDraft));
	await expect(a.recover(u.id)).rejects.toThrow("unsupported_document");
	expect(await f.s.run((tx) => tx.get("journal/" + u.id))).toBe(futureDraft);

	// 5. Missing head + valid journal recovers head AND flushes draft atomically.
	const both = await f.p.create("both-v1");
	await a.stage(both.id, 1, { ...both.document, name: "both-flushed" });
	a.cancelTimer(both.id);
	await f.s.run((tx) => tx.del("projects/" + both.id));
	const rBoth = await a.recoverWithReport(both.id);
	expect(rBoth.action).toBe("recovered_and_flushed");
	expect(rBoth.state.document.name).toBe("both-flushed");
	expect(await a.dirty(both.id)).toBe(false);
	a.cancelAll();
});

it("protects originals across trash, restore, duplicate, purge and owner isolation", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const img = await importMedia(f.s, source(png()));
	const p1 = await f.p.create("one", "photo", { layers: [layer(img.id)] });
	const p2 = await f.p.duplicate(p1.id);
	expect(p2.document.layers[0]?.content).toEqual({
		kind: "media",
		assetId: img.id,
	});
	// Cannot purge active project.
	await expect(f.p.purge(p1.id, true)).rejects.toThrow("protected");
	// Trash p1, verify it shows under deleted:true and not default list.
	const trashed = await f.p.update(p1.id, 1, {}, true);
	expect((await f.p.list()).map((r) => r.id)).toEqual([p2.id]);
	expect((await f.p.list({ deleted: true })).map((r) => r.id)).toEqual([p1.id]);
	// Restore from trash, then re-trash.
	const restored = await f.p.update(p1.id, trashed.revision, {}, false);
	expect(restored.deleted).toBe(false);
	await f.p.update(p1.id, restored.revision, {}, true);
	// Purge p1 unconfirmed fails.
	await expect(f.p.purge(p1.id, false)).rejects.toThrow("protected");
	// Purge p1 confirmed succeeds; p2 still protects img.
	await f.p.purge(p1.id, true);
	expect(await available(f.s, img.id)).toBe(true);
	await expect(discard(f.s, img.id, true)).rejects.toThrow("protected");
	// Verify revhash removed for purged project.
	expect(await f.s.run((tx) => tx.scan("revhash/" + p1.id + "/"))).toEqual([]);
	// Verify another workspace cannot see or open p2.
	const otherWid = await f.spaces.guest();
	const other = await f.spaces.open(otherWid);
	await expect(new Projects(other).open(p2.id)).rejects.toThrow();
	await expect(available(other, img.id)).resolves.toBe(false);
	const reopen = new Workspaces(await sqlite(f.path), f.files, () => f.user.id);
	onTestFinished(() => reopen.close());
	const origSession = await reopen.open(f.wid);
	const asset = await origSession.run(async (tx) =>
		JSON.parse((await tx.get("asset/" + img.id)) ?? "null") as Asset,
	);
	const chunks: Uint8Array[] = [];
	for await (const c of stream(origSession, asset)) chunks.push(c);
	expect(createHash("sha256").update(Buffer.concat(chunks)).digest("hex")).toBe(
		asset.info.digest,
	);
});

it("handles snapshot-only assets, deduplicated library exports, BOM rejection and asset collisions", async ({
	onTestFinished,
}) => {
	const a = await fixture();
	const b = await fixture();
	onTestFinished(a.close);
	onTestFinished(b.close);
	const img = await importMedia(a.s, source(png(16)));
	const h = await a.p.create("snap-asset", "mixed", {
		layers: [layer(img.id)],
	});
	await a.p.snapshot(h.id, "with-media");
	// Remove media layer from current head so asset is referenced ONLY by snapshot.
	await a.p.update(h.id, 1, { layers: [] });
	const pId = crypto.randomUUID();
	const tId = crypto.randomUUID();
	await library(a.s, "presets", pId, {
		schemaVersion: 1,
		name: "p",
		intensity: 1,
		edits: [],
	});
	await library(a.s, "templates", tId, {
		schemaVersion: 1,
		name: "t",
		width: 100,
		height: 100,
		layers: [],
	});
	const exported = await collect(
		pack(a.s, h.id, true, {
			snapshots: true,
			presets: [pId, pId],
			templates: [tId, tId],
		}),
	);
	const imported = await unpack(b.s, source(exported));
	expect(imported.missing).toEqual([]);
	expect(imported.state.document.layers).toEqual([]);
	expect(await b.s.run((tx) => tx.scan("presets/"))).toHaveLength(1);
	expect(await b.s.run((tx) => tx.scan("templates/"))).toHaveLength(1);
	expect(await available(b.s, img.id)).toBe(true);
	const [snap] = await b.p.snapshots(imported.state.id);
	const restored = await b.p.restore(
		imported.state.id,
		imported.state.revision,
		snap?.revision ?? 0,
	);
	expect(restored.document.layers[0]?.content).toEqual({
		kind: "media",
		assetId: img.id,
	});

	// Reject UTF-8 BOM manifest even when header hash matches exact bytes.
	const bomBody = Buffer.concat([
		Buffer.from([0xef, 0xbb, 0xbf]),
		Buffer.from(
			JSON.stringify({
				schemaVersion: 1,
				project: h.document,
				presets: [],
				templates: [],
				assets: [{ id: img.id, path: null, info: null }],
			}),
		),
	]);
	const bomHeader = Buffer.from(
		"KROMA1" +
			String(bomBody.length).padStart(10, "0") +
			createHash("sha256").update(bomBody).digest("hex"),
	);
	await expect(
		unpack(b.s, source(Buffer.concat([bomHeader, bomBody]))),
	).rejects.toThrow("invalid manifest");

	// Reject uppercase asset path & embedded byte mismatch (bit flip).
	const upperRef = img.id.toUpperCase();
	await expect(
		unpack(
			b.s,
			source(
				forgeArchive({
					schemaVersion: 1,
					project: { ...h.document, layers: [layer(img.id)] },
					presets: [],
					templates: [],
					assets: [{ id: img.id, path: "assets/" + upperRef, info: img.info }],
				}),
			),
		),
	).rejects.toThrow();
	const flipped = Buffer.from(exported);
	flipped[flipped.length - 1] = (flipped[flipped.length - 1] ?? 0) ^ 1;
	await expect(unpack(b.s, source(flipped))).rejects.toThrow();

	// Reject asset collision (same asset ID with conflicting digest).
	const conflict = await fixture();
	onTestFinished(conflict.close);
	const conflictImg = await importMedia(conflict.s, source(png(16)));
	const otherImg = await importMedia(a.s, source(png(4)));
	const badCollision = forgeArchive({
		schemaVersion: 1,
		project: { ...h.document, layers: [layer(conflictImg.id)] },
		presets: [],
		templates: [],
		assets: [{ id: conflictImg.id, path: null, info: otherImg.info }],
	});
	await expect(unpack(conflict.s, source(badCollision))).rejects.toThrow(
		"asset collision",
	);

	// Reject duplicate project ID collision (tombstoned or existing).
	const beforeCount = (await b.p.list({ limit: 100 })).length;
	await expect(
		unpack(
			{ ...b.s, uuid: () => imported.state.id },
			source(exported),
		),
	).rejects.toThrow("duplicate");
	expect((await b.p.list({ limit: 100 })).length).toBe(beforeCount);
	expect((await accounting(b.s)).temporary).toBe(0);
});

it("recovers safely from corrupt head and corrupt latest revision so edits, restart and undo still work", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const a = new Autosave(f.p, 60_000);
	const h = await f.p.create("backup-v1");
	await f.p.update(h.id, 1, { name: "backup-v2" });
	const badHead = "{corrupt-head";
	const badRev2 = "{bad-rev";
	await f.s.run(async (tx) => {
		await tx.put("projects/" + h.id, badHead);
		await tx.put("revision/" + h.id + "/0000000000000002", badRev2);
	});
	const report = await a.recoverWithReport(h.id);
	expect(report.action).toBe("recovered_head");
	expect(report.restoredFrom).toBe("backup");
	expect(report.state.document.name).toBe("backup-v1");
	// Must allocate beyond occupied corrupt revision 2 without deleting corrupt evidence.
	expect(report.state.revision).toBeGreaterThan(2);
	expect(await f.s.run((tx) => tx.get("revision/" + h.id + "/0000000000000002"))).toBe(
		badRev2,
	);
	const q = await a.quarantined(h.id);
	expect(q.map((r) => r.raw)).toEqual(expect.arrayContaining([badHead, badRev2]));
	// Edit, save, restart, undo and redo must all succeed after recovery.
	const edited = await f.p.update(h.id, report.state.revision, {
		name: "after-recovery",
	});
	expect(edited.document.name).toBe("after-recovery");
	const restarted = new Projects(await f.restart());
	expect((await restarted.open(h.id)).document.name).toBe("after-recovery");
	const undone = await restarted.step(h.id, edited.revision, "undo");
	expect(undone.document.name).toBe("backup-v1");
	const redone = await restarted.step(h.id, undone.revision, "redo");
	expect(redone.document.name).toBe("after-recovery");
});

it("refuses to overwrite an existing unsupported or unreadable draft in Autosave.stage", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const a = new Autosave(f.p, 60_000);
	const h = await f.p.create("host");
	const futureDraft = JSON.stringify({
		expected: 1,
		document: { ...h.document, schemaVersion: 2, futureField: "preserve" },
	});
	await f.s.run((tx) => tx.put("journal/" + h.id, futureDraft));
	await expect(
		a.stage(h.id, 1, { ...h.document, name: "overwrite-attempt" }),
	).rejects.toThrow("unsupported_document");
	a.cancelAll();
	expect(await f.s.run((tx) => tx.get("journal/" + h.id))).toBe(futureDraft);

	// Also refuse overwriting a corrupt unreadable draft.
	const h2 = await f.p.create("host-2");
	await f.s.run((tx) => tx.put("journal/" + h2.id, "{truncated"));
	await expect(
		a.stage(h2.id, 1, { ...h2.document, name: "overwrite-corrupt" }),
	).rejects.toThrow("unrecovered draft");
	a.cancelAll();
	expect(await f.s.run((tx) => tx.get("journal/" + h2.id))).toBe("{truncated");
});

it("rejects a revision whose internal revision number disagrees with its storage key while preserving valid pre-hash history", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const a = new Autosave(f.p, 60_000);
	const h = await f.p.create("rev-v1");
	await f.p.update(h.id, 1, { name: "rev-v2" });
	let tamperedRaw = "";
	await f.s.run(async (tx) => {
		await tx.del("projects/" + h.id);
		const row = JSON.parse(
			(await tx.get("revision/" + h.id + "/0000000000000002")) ?? "{}",
		);
		row.revision = 900;
		tamperedRaw = JSON.stringify(row);
		await tx.put("revision/" + h.id + "/0000000000000002", tamperedRaw);
		// Remove revhash on valid revision 1 to ensure pre-hash legacy revisions still recover.
		await tx.del("revhash/" + h.id + "/0000000000000001");
	});
	const report = await a.recoverWithReport(h.id);
	expect(report.state.revision).not.toBe(900);
	expect(report.state.revision).toBeGreaterThan(2);
	expect(report.state.document.name).toBe("rev-v1");
	// Tampered revision row preserved untouched and quarantined.
	expect(
		await f.s.run((tx) => tx.get("revision/" + h.id + "/0000000000000002")),
	).toBe(tamperedRaw);
	expect((await a.quarantined(h.id)).map((r) => r.raw)).toContain(tamperedRaw);
	// Subsequent edit, restart, undo and recover all succeed cleanly.
	const next = await f.p.update(h.id, report.state.revision, {
		name: "after-mismatch",
	});
	expect(next.document.name).toBe("after-mismatch");
	const restarted = new Projects(await f.restart());
	expect((await restarted.step(h.id, next.revision, "undo")).document.name).toBe(
		"rev-v1",
	);
});
