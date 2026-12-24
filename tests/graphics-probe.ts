import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { SceneNode, Typography } from "../packages/contracts/scene.ts";
import { Projects } from "../packages/offline/projects.ts";
import { Autosave } from "../packages/offline/autosave.ts";
import { importMedia } from "../packages/offline/media.ts";
import { pack, unpack } from "../packages/offline/archive.ts";
import { check, encode } from "../packages/offline/storage.ts";
import type {
	Project,
	Session,
	Workspaces,
} from "../packages/offline/workspace.ts";
import { layoutText } from "../packages/offline/graphics/text.ts";
import { renderPage } from "../packages/offline/graphics/render.ts";
import { bytesSource, collect, verifyAssetHash } from "./recovery-probe.ts";

const uuid = (i: number) =>
	"00000004-0000-4000-8000-" + String(i).padStart(12, "0");
const navy = "#19192f",
	cream = "#fff3d9",
	coral = "#ff6842";
export function artwork(
	assetId: string,
	carousel = false,
	title = "Afterlight",
): Project {
	const nodes: SceneNode[] = [],
		layers: Project["layers"] = [];
	const pages = [
		{
			id: uuid(100),
			safe: 20,
			guides: [{ axis: "x" as const, at: 22 }],
			children: [] as string[],
		},
	];
	let order = pages[0]!.children;
	function add(
		i: number,
		x: number,
		y: number,
		width: number,
		height: number,
		paint: SceneNode["paint"],
	) {
		const n: SceneNode = { id: uuid(i), x, y, width, height, paint };
		nodes.push(n);
		order.push(n.id);
		return n;
	}
	function label(
		i: number,
		text: string,
		x: number,
		y: number,
		width: number,
		height: number,
		color: string,
		type: Typography,
	) {
		layers.push({
			schemaVersion: 1,
			id: uuid(i),
			opacity: 1,
			edits: [],
			content: { kind: "text", text, color },
		});
		add(i, x, y, width, height, { kind: "layer", type });
	}
	function photo(
		i: number,
		x: number,
		y: number,
		width: number,
		height: number,
	) {
		layers.push({
			schemaVersion: 1,
			id: uuid(i),
			opacity: 1,
			edits: [],
			content: {
				kind: "media",
				assetId,
				photo: {
					version: 1,
					light: { contrast: 0.15 },
					detail: { grain: 0.04, seed: 11 },
				},
			},
		});
		return add(i, x, y, width, height, { kind: "layer" });
	}
	const mono: Typography = { font: "mono", size: 12, tracking: 1 };
	add(1, 0, 0, 360, 450, { kind: "rect", color: navy });
	label(2, "FIELD NOTES   /   01", 22, 15, 310, 20, cream, mono);
	add(3, 308, 14, 30, 30, {
		kind: "svg",
		source:
			'<svg viewBox="0 0 30 30"><circle cx="15" cy="15" r="14" fill="#ff6842"/><rect x="5" y="14" width="20" height="2" fill="#19192f"/></svg>',
	});
	label(4, title, 19, 40, 330, 87, cream, {
		font: "display",
		size: 66,
		tracking: -1,
	});
	const group = add(5, 22, 132, 316, 246, { kind: "group", children: [] });
	if (group.paint.kind === "group") order = group.paint.children;
	photo(6, 0, 0, 316, 246);
	add(7, 0, 0, 316, 246, {
		kind: "texture",
		pattern: "grain",
		color: cream,
		scale: 1,
		density: 0.11,
		seed: 28,
	}).blend = "screen";
	order = pages[0]!.children;
	label(8, "THE LAST LIGHT ON THE RIDGE", 22, 395, 320, 24, cream, mono);
	add(9, 22, 425, 316, 2, { kind: "rect", color: coral });
	if (carousel) {
		order = [];
		pages.push({ id: uuid(101), children: order, safe: 20, guides: [] });
		add(10, 0, 0, 360, 450, { kind: "rect", color: coral });
		label(11, "FIELD NOTES   /   02", 22, 15, 316, 20, navy, mono);
		label(12, "Blue hour\nat altitude", 20, 48, 325, 142, navy, {
			font: "display",
			size: 61,
			lineHeight: 1,
		});
		const panel = add(13, 24, 203, 312, 178, { kind: "group", children: [] });
		if (panel.paint.kind === "group") order = panel.paint.children;
		add(14, 0, 0, 312, 178, {
			kind: "texture",
			pattern: "dots",
			scale: 7,
			color: navy,
			seed: 12,
			density: 0.52,
		});
		photo(15, 66, 0, 178, 178).mask = "ellipse";
		const overlay = photo(16, 127, 18, 135, 135);
		overlay.rotation = 25;
		overlay.mask = "ellipse";
		overlay.opacity = 0.42;
		overlay.blend = "screen";
		order = pages[1]!.children;
		label(17, "LOOK WEST   →   18:40", 22, 400, 316, 22, navy, mono);
	}
	return {
		schemaVersion: 1,
		name: carousel ? "Series" : "Poster",
		kind: carousel ? "carousel" : "poster",
		canvas: { width: 360, height: 450, colour: "srgb" },
		layers,
		scene: { version: 1, pages, nodes },
	};
}
const hash = (bytes: Uint8Array) => bytesToHex(sha256(bytes));
export async function measure(s: Session, doc: Project) {
	const scene = doc.scene!;
	const layout = scene.nodes.flatMap((n) => {
		const content = doc.layers.find((l) => l.id === n.id)?.content;
		if (n.paint.kind !== "layer" || !n.paint.type || content?.kind !== "text")
			return [];
		return [
			{
				id: n.id,
				text: content.text,
				...layoutText(content.text, n.paint.type, n.width, n.height),
			},
		];
	});
	const pixels = [];
	for (const page of scene.pages)
		pixels.push(hash((await renderPage(s, doc, page.id)).data));
	return {
		order: scene.pages.map((p) => p.id),
		layout: hash(new TextEncoder().encode(encode(layout))),
		pixels,
	};
}
export function wrapDigest() {
	const wrapped = layoutText(
		"AV in flight → another long title\n🪐",
		{ font: "display", size: 19, align: "center" },
		84,
		58,
	);
	check(
		wrapped.lines.length > 2 && wrapped.missing === 1 && wrapped.overflow,
		"wrap probe",
	);
	return hash(new TextEncoder().encode(encode(wrapped)));
}
export type Reference = {
	wrap: string;
	poster: Awaited<ReturnType<typeof measure>>;
	series: Awaited<ReturnType<typeof measure>>;
	original: string;
};
export async function graphicsProbe(
	spaces: Workspaces,
	initial: boolean,
	bytes: number[],
	ref: Reference,
) {
	const start = Date.now();
	check(wrapDigest() === ref.wrap, "wrapping mismatch");
	const archives = [];
	const wid = initial ? await spaces.guest() : (await spaces.list())[0];
	check(wid, "missing workspace");
	const s = await spaces.open(wid),
		p = new Projects(s);
	const autosave = new Autosave(p, 60000);
	if (initial) {
		const a = await importMedia(s, bytesSource(Uint8Array.from(bytes)));
		await p.create("Poster", "poster", artwork(a.id), uuid(200));
		const h = await p.create(
			"Series",
			"carousel",
			artwork(a.id, true, "Dusk"),
			uuid(201),
		);
		await autosave.stage(h.id, h.revision, artwork(a.id, true));
		autosave.cancelTimer(h.id);
	} else {
		const saved = await autosave.recover(uuid(201));
		const undo = await p.step(saved.id, saved.revision, "undo");
		const title = undo.document.layers.find((l) => l.id === uuid(4))?.content;
		check(title?.kind === "text" && title.text === "Dusk", "undo title");
		await p.step(saved.id, undo.revision, "redo");
	}
	for (const [i, expected] of [ref.poster, ref.series].entries()) {
		const h = await p.open(uuid(200 + i));
		const media = h.document.layers.find(
			(l) => l.content.kind === "media",
		)!.content;
		check(media.kind === "media", "missing media");
		await verifyAssetHash(s, media.assetId, ref.original);
		if (initial && i === 1) continue;
		check(
			encode(await measure(s, h.document)) === encode(expected),
			"reference mismatch",
		);
		if (!initial)
			archives.push({
				bytes: await collect(pack(s, h.id, true)),
				expected,
				asset: media.assetId,
			});
	}
	for (const archive of archives) {
		const guest = await spaces.open(await spaces.guest());
		const restored = await unpack(guest, bytesSource(archive.bytes));
		check(!restored.missing.length, "missing original");
		await verifyAssetHash(guest, archive.asset, ref.original);
		const reopened = await new Projects(guest).open(restored.state.id);
		check(
			encode(await measure(guest, reopened.document)) ===
				encode(archive.expected),
			"archive mismatch",
		);
	}
	return {
		stage: initial ? "seed" : "restart",
		ms: Date.now() - start,
		samples: 360 * 450 * 4 * (initial ? 1 : 6),
		max: 0,
		p95: 0,
	};
}
