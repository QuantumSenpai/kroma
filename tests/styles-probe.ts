import { renderPhoto } from "../packages/offline/photo/render.ts";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { StylePack, readStylePack } from "../packages/contracts/media.ts";
import { check, encode } from "../packages/offline/storage.ts";
import {
	library,
	type Head,
	type Workspaces,
	type Session,
} from "../packages/offline/workspace.ts";
import { Projects } from "../packages/offline/projects.ts";
import { pack, unpack } from "../packages/offline/archive.ts";
import { importMedia } from "../packages/offline/media.ts";
import { decodePhoto } from "../packages/offline/photo/decode.ts";
import { previewLook } from "../packages/offline/styles/preset.ts";
import { compose } from "../packages/offline/styles/template.ts";
import { suggest } from "../packages/offline/styles/auto.ts";
import { measure } from "./graphics-probe.ts";
import { bytesSource, collect, verifyAssetHash } from "./recovery-probe.ts";

const templateId = "00000005-0000-4000-8000-000000000201";
const presetId = "00000005-0000-4000-8000-000000000202";
const projectId = "00000005-0000-4000-8000-000000000203";
const slots = {
	title: "The last light above the clouds",
	caption: "RIDGE JOURNAL   /   05",
};
const options = { purpose: "story" as const, width: 480, height: 600 };
const digest = (value: unknown) =>
	bytesToHex(sha256(new TextEncoder().encode(encode(value))));

export function customize(pack: StylePack) {
	const out = readStylePack(encode(pack));
	out.template.design!.theme.palette.accent = "#e57441";
	out.preset.intensity = 0.7;
	out.preset.look!.lut = {
		version: 1,
		size: 2,
		min: [0, 0, 0],
		max: [1, 1, 1],
		intensity: 0.65,
		values: Array.from({ length: 8 }, (_, i) => [
			i & 1 ? 0.98 : 0.08,
			i & 2 ? 0.97 : 0.02,
			i & 4 ? 0.91 : 0.05,
		]),
	};
	return out;
}
async function previews(s: Session, bytes: Uint8Array, photo: string) {
	const { suggestions } = suggest(decodePhoto(bytes), options);
	const choice = customize(suggestions[0]!.pack);
	const bindings = { ...slots, photo };
	const before = await compose(s, choice.template, bindings);
	const after = await compose(
		s,
		choice.template,
		bindings,
		previewLook({ version: 1 }, choice.preset),
	);
	const result = {
		style: digest(choice),
		reasons: digest(suggestions.map((s) => s.reasons)),
		before: await measure(s, before),
		after: await measure(s, after),
	};
	check(result.before.pixels[0] !== result.after.pixels[0], "unchanged grade");
	return { choice, before, after, result };
}
async function compareGrades(charts: number[][]) {
	const grades = [];
	let samples = 0;
	for (const chart of charts) {
		const src = decodePhoto(Uint8Array.from(chart));
		for (const { pack, reasons } of suggest(src, options).suggestions) {
			const frame = await renderPhoto(
				src,
				previewLook({ version: 1 }, pack.preset),
			);
			grades.push([
				digest(pack),
				digest(reasons),
				bytesToHex(sha256(frame.data)),
			]);
			samples += frame.data.length;
		}
	}
	return { grades, samples };
}
export async function reference(
	s: Session,
	bytes: Uint8Array,
	charts: number[][],
) {
	const a = await importMedia(s, bytesSource(bytes));
	return {
		charts,
		lighting: await compareGrades(charts),
		original: a.info.digest,
		...(await previews(s, bytes, a.id)).result,
	};
}
async function loadPack(s: Session) {
	return s.run(async (tx) => {
		async function only(kind: string) {
			const rows = await tx.scan(kind + "/");
			check(rows.length === 1, "library count");
			return (JSON.parse(rows[0]!.v) as Head).document;
		}
		return StylePack.parse({
			schemaVersion: 1,
			preset: await only("presets"),
			template: await only("templates"),
		});
	});
}
export async function stylesProbe(
	spaces: Workspaces,
	initial: boolean,
	bytes: number[],
	ref: Awaited<ReturnType<typeof reference>>,
) {
	const start = Date.now();
	const wid = initial ? await spaces.guest() : (await spaces.list())[0];
	check(wid, "missing guest");
	const s = await spaces.open(wid),
		p = new Projects(s);
	if (initial) {
		const { charts, lighting, ...expected } = ref;
		check(
			encode(await compareGrades(charts)) === encode(lighting),
			"lighting divergence",
		);
		const data = Uint8Array.from(bytes);
		const a = await importMedia(s, bytesSource(data));
		const { choice, before, after, result } = await previews(s, data, a.id);
		check(
			encode({ original: a.info.digest, ...result }) === encode(expected),
			"style preview divergence",
		);
		check((await p.list()).length === 0, "auto committed");
		await library(s, "templates", templateId, choice.template);
		await library(s, "presets", presetId, choice.preset);
		const h = await p.create("Ridge", "poster", before, projectId);
		await p.update(h.id, h.revision, after);
	} else {
		const h = await p.open(projectId);
		const m = h.document.layers.find(
			(l) => l.content.kind === "media",
		)?.content;
		check(m?.kind === "media", "missing photo");
		await verifyAssetHash(s, m.assetId, ref.original);
		const chosen = await loadPack(s);
		check(digest(chosen) === ref.style, "library divergence");
		check(
			encode(await measure(s, h.document)) === encode(ref.after),
			"reopen divergence",
		);
		const undo = await p.step(h.id, h.revision, "undo");
		check(
			encode(await measure(s, undo.document)) === encode(ref.before),
			"undo divergence",
		);
		const redo = await p.step(h.id, undo.revision, "redo");
		check(
			encode(await measure(s, redo.document)) === encode(ref.after),
			"redo divergence",
		);
		const archive = await collect(
			pack(s, h.id, true, { presets: [presetId], templates: [templateId] }),
		);
		const fresh = await spaces.open(await spaces.guest());
		const restored = await unpack(fresh, bytesSource(archive));
		check(!restored.missing.length, "missing archive media");
		await verifyAssetHash(fresh, m.assetId, ref.original);
		const imported = await loadPack(fresh);
		check(digest(imported) === ref.style, "archive library divergence");
		check(
			encode(await measure(fresh, restored.state.document)) ===
				encode(ref.after),
			"archive divergence",
		);
		const rebound = await compose(
			fresh,
			imported.template,
			{ ...slots, photo: m.assetId },
			previewLook({ version: 1 }, imported.preset),
		);
		check(
			encode(await measure(fresh, rebound)) === encode(ref.after),
			"reapply divergence",
		);
	}
	return {
		lightingSamples: initial ? ref.lighting.samples : 0,
		stage: initial ? "seed" : "restart",
		ms: Date.now() - start,
		samples: 480 * 600 * 4 * (initial ? 2 : 5),
		max: 0,
		p95: 0,
	};
}
