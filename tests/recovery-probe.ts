import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { check, encode, read } from "../packages/offline/storage.ts";
import {
	library,
	type Session,
	type Workspaces,
} from "../packages/offline/workspace.ts";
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
import { pack, unpack } from "../packages/offline/archive.ts";
import { pixels, rejects } from "./storage-probe.ts";

export const pixelDigest =
	"6b9c567122d4eb924a97203f606d47a6ab1dcefdadfa6c382a28ff609320057e";

const encoder = new TextEncoder();

export async function* bytesSource(data: Uint8Array) {
	yield data.subarray(0, Math.min(17, data.length));
	if (data.length > 17) yield data.subarray(17);
}

export async function collect(streamIn: AsyncIterable<Uint8Array>) {
	const chunks: Uint8Array[] = [];
	let total = 0;
	for await (const chunk of streamIn) {
		chunks.push(chunk);
		total += chunk.length;
	}
	const out = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.length;
	}
	return out;
}

export async function verifyAssetHash(
	s: Session,
	assetId: string,
	expectedDigest = pixelDigest,
) {
	const asset = await s.run((tx) => read<Asset>(tx, "asset/" + assetId));
	check(asset, "missing asset " + assetId);
	const hash = sha256.create();
	for await (const chunk of stream(s, asset)) hash.update(chunk);
	const actual = bytesToHex(hash.digest());
	check(actual === expectedDigest, "asset digest mismatch");
	return actual;
}

function makeLayer(assetId: string, layerId: string) {
	return {
		schemaVersion: 1 as const,
		id: layerId,
		opacity: 1,
		content: { kind: "media" as const, assetId },
		edits: [],
	};
}

function forgeArchive(manifestObj: unknown, extra = new Uint8Array(0)) {
	const body = encoder.encode(JSON.stringify(manifestObj));
	const header = encoder.encode(
		"KROMA1" +
			String(body.length).padStart(10, "0") +
			bytesToHex(sha256(body)),
	);
	const out = new Uint8Array(header.length + body.length + extra.length);
	out.set(header, 0);
	out.set(body, header.length);
	out.set(extra, header.length + body.length);
	return out;
}

export type ProbeManifest = {
	wid: string;
	assetId: string;
	historyId: string;
	historySnapRev: number;
	historyTargetExposure: number;
	duplicateCopyId: string;
	journalId: string;
	corruptHeadId: string;
	corruptBothId: string;
	mismatchRevId: string;
	corruptDraftId: string;
	staleDraftId: string;
	exportId: string;
	presetId: string;
	templateId: string;
};

export async function seedRecoveryProbe(
	spaces: Workspaces,
	platformLabel: string,
	uuid: () => string,
): Promise<ProbeManifest> {
	const wid = await spaces.guest();
	const s = await spaces.open(wid);
	const p = new Projects(s, 2);
	const asset = await importMedia(s, bytesSource(pixels));
	check(asset.info.digest === pixelDigest, "seed asset hash");

	// 1. Grouped history, redo invalidation, snapshot, and undo depth limit.
	const layerId = uuid();
	const hist = await p.create("history-demo", "photo", {
		layers: [makeLayer(asset.id, layerId)],
	});
	const cmd = (before: number, after: number) => ({
		version: 1 as const,
		type: "adjustment.exposure" as const,
		targetId: layerId,
		before,
		after,
	});
	await p.edit(hist.id, 1, [cmd(0, 1)], "slider");
	const grouped = await p.edit(hist.id, 2, [cmd(1, 2)], "slider");
	const snapRev = await p.snapshot(hist.id, "  checkpoint-1  ");
	check(snapRev === grouped.revision, "snapshot rev");
	const afterUndo = await p.step(hist.id, grouped.revision, "undo");
	check(afterUndo.document.layers[0]?.edits.length === 0, "group undo");
	const afterRedo = await p.step(hist.id, afterUndo.revision, "redo");
	check(
		afterRedo.document.layers[0]?.edits[0]?.settings.exposure === 2,
		"group redo",
	);
	// Branch invalidates redo.
	const beforeBranch = await p.step(hist.id, afterRedo.revision, "undo");
	const branched = await p.edit(hist.id, beforeBranch.revision, [
		{
			version: 1 as const,
			type: "layer.opacity" as const,
			targetId: layerId,
			before: 1,
			after: 0.5,
		},
	]);
	await rejects(p.step(hist.id, branched.revision, "redo"), "history end");
	// Exceed undo depth limit (2); earlier snapshot must remain restorable.
	const u1 = await p.update(hist.id, branched.revision, { name: "limit-1" });
	const u2 = await p.update(hist.id, u1.revision, { name: "limit-2" });
	const u3 = await p.update(hist.id, u2.revision, { name: "limit-3" });
	const histState = await s.run((tx) =>
		read<{ past: number[]; future: number[] }>(tx, "history/" + hist.id),
	);
	check((histState?.past.length ?? 99) <= 2, "undo limit violated");
	check(
		(await p.snapshots(hist.id)).some((snap) => snap.name === "checkpoint-1"),
		"snapshot trimmed",
	);
	check(u3.document.name === "limit-3", "latest update");

	// 2. Duplicate, trash, protect shared original, purge original.
	const orig = await p.create("dup-origin", "mixed", {
		layers: [makeLayer(asset.id, uuid())],
	});
	const copy = await p.duplicate(orig.id);
	check(copy.id !== orig.id, "duplicate id");
	await p.update(orig.id, 1, {}, true);
	await rejects(discard(s, asset.id, true), "protected");
	await p.purge(orig.id, true);
	await rejects(discard(s, asset.id, true), "protected");
	await verifyAssetHash(s, asset.id);

	// 3. Interrupted autosave journal.
	const journalProj = await p.create("journal-before", "design");
	const autosave = new Autosave(p, 60000);
	await autosave.stage(journalProj.id, 1, {
		...journalProj.document,
		name: "recovered-after-restart",
	});
	autosave.cancelTimer(journalProj.id);

	// 4. Corrupted head JSON (valid revisions exist).
	const corruptHead = await p.create("valid-v1", "poster");
	await p.update(corruptHead.id, 1, { name: "valid-v2" });
	await s.run((tx) => tx.put("projects/" + corruptHead.id, "{"));

	// 4b. Corrupt head + corrupt latest revision (must allocate safe revision and allow edits/undo).
	const corruptBoth = await p.create("both-v1", "poster");
	await p.update(corruptBoth.id, 1, { name: "both-v2" });
	await s.run(async (tx) => {
		await tx.put("projects/" + corruptBoth.id, "{bad-head");
		await tx.put("revision/" + corruptBoth.id + "/0000000000000002", "{bad-rev");
	});

	// 4c. Missing head + tampered internal revision number (must reject revision 900).
	const mismatchRev = await p.create("mismatch-v1", "poster");
	await p.update(mismatchRev.id, 1, { name: "mismatch-v2" });
	await s.run(async (tx) => {
		await tx.del("projects/" + mismatchRev.id);
		const row = JSON.parse(
			(await tx.get("revision/" + mismatchRev.id + "/0000000000000002")) ?? "{}",
		);
		row.revision = 900;
		await tx.put(
			"revision/" + mismatchRev.id + "/0000000000000002",
			JSON.stringify(row),
		);
	});

	// 5. Corrupted journal JSON (valid head must survive).
	const corruptDraft = await p.create("keep-valid", "design");
	await s.run((tx) => tx.put("journal/" + corruptDraft.id, "{bad"));

	// 5b. Unsupported future-schema draft must not be overwritten by stage().
	const unsupportedDraftProj = await p.create("keep-unsupported-draft", "design");
	const futureDraftRaw = encode({
		expected: 1,
		document: {
			...unsupportedDraftProj.document,
			schemaVersion: 2,
			futureField: "keep",
		},
	});
	await s.run((tx) =>
		tx.put("journal/" + unsupportedDraftProj.id, futureDraftRaw),
	);
	await rejects(
		autosave.stage(unsupportedDraftProj.id, 1, {
			...unsupportedDraftProj.document,
			name: "clobber",
		}),
		"unsupported_document",
	);
	check(
		(await s.run((tx) => tx.get("journal/" + unsupportedDraftProj.id))) ===
			futureDraftRaw,
		"unsupported draft overwritten",
	);

	// 6. Stale journal draft (expected revision mismatch).
	const staleDraft = await p.create("stale-head", "design");
	await s.run((tx) =>
		tx.put(
			"journal/" + staleDraft.id,
			encode({
				expected: 99,
				document: { ...staleDraft.document, name: "stale-draft" },
			}),
		),
	);

	// 7. Portable archive project with snapshot, preset, template, and embedded PNG.
	const presetId = uuid();
	const templateId = uuid();
	await library(s, "presets", presetId, {
		schemaVersion: 1,
		name: platformLabel + "-preset",
		intensity: 0.75,
		edits: [],
	});
	await library(s, "templates", templateId, {
		schemaVersion: 1,
		name: platformLabel + "-template",
		width: 1080,
		height: 1080,
		layers: [
			{
				schemaVersion: 1,
				id: uuid(),
				opacity: 1,
				content: { kind: "text", text: "Kroma 02C", color: "#F6F5F0" },
				edits: [],
			},
		],
	});
	const exportProj = await p.create(platformLabel + "-exchange", "carousel", {
		layers: [makeLayer(asset.id, uuid())],
	});
	await p.snapshot(exportProj.id, "portable-snap");
	await p.update(exportProj.id, 1, { name: platformLabel + "-exchange-final" });

	const manifest: ProbeManifest = {
		wid,
		assetId: asset.id,
		historyId: hist.id,
		historySnapRev: snapRev,
		historyTargetExposure: 2,
		duplicateCopyId: copy.id,
		journalId: journalProj.id,
		corruptHeadId: corruptHead.id,
		corruptBothId: corruptBoth.id,
		mismatchRevId: mismatchRev.id,
		corruptDraftId: corruptDraft.id,
		staleDraftId: staleDraft.id,
		exportId: exportProj.id,
		presetId,
		templateId,
	};
	await s.run((tx) => tx.put("probe/02c", encode(manifest)));
	return manifest;
}

export async function verifyRecoveryProbe(
	spaces: Workspaces,
	peerArchive?: Uint8Array,
	expectedPeerPrefix?: string,
): Promise<{ exported: Uint8Array; exportedDigest: string }> {
	const list = await spaces.list();
	let s: Session | undefined;
	let manifest: ProbeManifest | undefined;
	for (const wid of list) {
		const cand = await spaces.open(wid);
		const m = await cand.run((tx) => read<ProbeManifest>(tx, "probe/02c"));
		if (m) {
			s = cand;
			manifest = m;
			break;
		}
	}
	check(s && manifest, "02C probe manifest missing");
	const uuid = () => s.uuid();
	const p = new Projects(s, 2);
	const autosave = new Autosave(p, 60000);

	// 1. Recover interrupted journal.
	const r1 = await autosave.recoverWithReport(manifest.journalId);
	check(
		r1.action === "flushed" &&
			r1.state.document.name === "recovered-after-restart" &&
			!(await autosave.dirty(manifest.journalId)),
		"journal recovery",
	);

	// 2. Recover corrupted head JSON.
	const r2 = await autosave.recoverWithReport(manifest.corruptHeadId);
	check(
		r2.action === "recovered_head" &&
			r2.state.document.name === "valid-v2" &&
			r2.quarantined.length === 1,
		"corrupt head recovery",
	);
	check(
		(await autosave.quarantined(manifest.corruptHeadId))[0]?.raw === "{",
		"quarantined head mismatch",
	);

	// 2b. Recover corrupt head + corrupt latest revision; edit and undo must succeed.
	const r2b = await autosave.recoverWithReport(manifest.corruptBothId);
	check(
		r2b.action === "recovered_head" &&
			r2b.restoredFrom === "backup" &&
			r2b.state.document.name === "both-v1" &&
			r2b.state.revision > 2,
		"corrupt both recovery",
	);
	const editedBoth = await p.update(manifest.corruptBothId, r2b.state.revision, {
		name: "both-after-recovery",
	});
	const undoneBoth = await p.step(
		manifest.corruptBothId,
		editedBoth.revision,
		"undo",
	);
	check(undoneBoth.document.name === "both-v1", "undo after recovery failed");

	// 2c. Reject mismatched internal revision number during recovery.
	const r2c = await autosave.recoverWithReport(manifest.mismatchRevId);
	check(
		r2c.action === "recovered_head" &&
			r2c.state.revision !== 900 &&
			r2c.state.revision > 2 &&
			r2c.state.document.name === "mismatch-v1",
		"mismatched revision recovery",
	);
	const editedMismatch = await p.update(
		manifest.mismatchRevId,
		r2c.state.revision,
		{ name: "mismatch-after-recovery" },
	);
	check(
		editedMismatch.document.name === "mismatch-after-recovery",
		"edit after mismatch recovery",
	);

	// 3. Recover corrupted draft JSON.
	const r3 = await autosave.recoverWithReport(manifest.corruptDraftId);
	check(
		r3.action === "quarantined_draft" &&
			r3.state.document.name === "keep-valid" &&
			r3.quarantined.length === 1 &&
			!(await autosave.dirty(manifest.corruptDraftId)),
		"corrupt draft recovery",
	);
	check(
		(await autosave.quarantined(manifest.corruptDraftId))[0]?.raw === "{bad",
		"quarantined draft mismatch",
	);

	// 4. Recover stale draft.
	const r4 = await autosave.recoverWithReport(manifest.staleDraftId);
	check(
		r4.action === "quarantined_draft" &&
			r4.state.document.name === "stale-head" &&
			r4.quarantined.length === 1 &&
			!(await autosave.dirty(manifest.staleDraftId)),
		"stale draft recovery",
	);

	// 5. Verify history snapshot restore survives limit & restart.
	const histHead = await p.open(manifest.historyId);
	const restoredSnap = await p.restore(
		manifest.historyId,
		histHead.revision,
		manifest.historySnapRev,
	);
	check(
		restoredSnap.document.layers[0]?.edits[0]?.settings.exposure ===
			manifest.historyTargetExposure,
		"snapshot restore mismatch",
	);

	// 6. Verify duplicate keeps shared original intact after original purge.
	const copy = await p.open(manifest.duplicateCopyId);
	const copyLayer = copy.document.layers[0]?.content;
	check(
		copyLayer?.kind === "media" && copyLayer.assetId === manifest.assetId,
		"duplicate reference",
	);
	await verifyAssetHash(s, manifest.assetId);

	// 7. Export embedded .kroma archive with snapshot, preset, and template.
	const exported = await collect(
		pack(s, manifest.exportId, true, {
			snapshots: true,
			presets: [manifest.presetId],
			templates: [manifest.templateId],
		}),
	);
	const exportedDigest = bytesToHex(sha256(exported));

	// 8. Reject unsafe archives with zero partial state and zero leftover stages.
	const beforeProjects = (await p.list({ limit: 100 })).length;
	const corruptChecksum = exported.slice();
	corruptChecksum[81] = (corruptChecksum[81] ?? 0) ^ 1;
	const trailing = new Uint8Array(exported.length + 4);
	trailing.set(exported);
	trailing.set([1, 2, 3, 4], exported.length);
	const ref = uuid();
	const badDoc = {
		schemaVersion: 1,
		name: "bad",
		layers: [makeLayer(ref, uuid())],
	};
	for (const bad of [
		corruptChecksum,
		exported.slice(0, -1),
		trailing,
		forgeArchive({
			schemaVersion: 1,
			project: badDoc,
			presets: [],
			templates: [],
			assets: [{ id: ref, path: "../escape", info: null }],
		}),
		forgeArchive({
			schemaVersion: 1,
			project: badDoc,
			presets: [],
			templates: [
				{
					schemaVersion: 1,
					name: "evil",
					width: 10,
					height: 10,
					layers: [],
					script: "bad",
				},
			],
			assets: [{ id: ref, path: null, info: null }],
		}),
		forgeArchive({
			schemaVersion: 2,
			project: badDoc,
			presets: [],
			templates: [],
			assets: [{ id: ref, path: null, info: null }],
		}),
	]) {
		await rejects(unpack(s, bytesSource(bad)));
	}
	await rejects(unpack(s, bytesSource(exported), { bytes: 10 }), "archive limit");
	check(
		(await p.list({ limit: 100 })).length === beforeProjects,
		"unsafe archive created project",
	);
	check(
		(await accounting(s)).temporary === 0,
		"unsafe archive left staged files",
	);

	// 9. Import peer platform archive (cross-platform exchange!).
	if (peerArchive && expectedPeerPrefix) {
		const peerWid = await spaces.guest();
		const peerSession = await spaces.open(peerWid);
		const peerProjects = new Projects(peerSession);
		const imported = await unpack(peerSession, bytesSource(peerArchive));
		check(
			imported.missing.length === 0 &&
				imported.state.document.name ===
					expectedPeerPrefix + "-exchange-final",
			"peer archive project mismatch",
		);
		const snaps = await peerProjects.snapshots(imported.state.id);
		check(
			snaps.length === 1 && snaps[0]?.name === "portable-snap",
			"peer archive snapshot mismatch",
		);
		const restored = await peerProjects.restore(
			imported.state.id,
			imported.state.revision,
			snaps[0].revision,
		);
		check(
			restored.document.name === expectedPeerPrefix + "-exchange",
			"peer archive snapshot restore",
		);
		const layerContent = imported.state.document.layers[0]?.content;
		check(
			layerContent?.kind === "media" &&
				(await available(peerSession, layerContent.assetId)),
			"peer asset missing",
		);
		if (layerContent?.kind === "media")
			await verifyAssetHash(peerSession, layerContent.assetId);
		check(
			(await peerSession.run((tx) => tx.scan("templates/"))).length === 1 &&
				(await peerSession.run((tx) => tx.scan("presets/"))).length === 1,
			"peer library missing",
		);
		// Also test metadata-only round-trip in another fresh guest workspace.
		const metaOnly = await collect(pack(peerSession, imported.state.id, false));
		const metaWid = await spaces.guest();
		const metaSession = await spaces.open(metaWid);
		const metaImported = await unpack(metaSession, bytesSource(metaOnly));
		check(
			layerContent?.kind === "media" &&
				metaImported.missing.length === 1 &&
				metaImported.missing[0] === layerContent.assetId,
			"metadata-only missing mismatch",
		);
	}

	return { exported, exportedDigest };
}
