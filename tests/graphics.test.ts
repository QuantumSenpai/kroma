import { expect, test } from "vitest";
import { fixture } from "./fixture.ts";
import { ProjectDocument } from "../packages/contracts/media.ts";
import { renderPage } from "../packages/offline/graphics/render.ts";
import type { Project } from "../packages/offline/workspace.ts";
import { layoutText } from "../packages/offline/graphics/text.ts";
import { artwork, graphicsProbe } from "./graphics-probe.ts";
import { graphicsReference, landscape } from "./graphics-reference.ts";
import { directory, sqlite } from "../packages/offline/node.ts";
import { Workspaces } from "../packages/offline/workspace.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { source } from "./fixture.ts";
import { available, discard, importMedia } from "../packages/offline/media.ts";
import {
	arrange,
	removePage,
	reorder,
	safeBounds,
	transform,
} from "../packages/offline/graphics/layout.ts";
import { pack, unpack } from "../packages/offline/archive.ts";
import { Autosave } from "../packages/offline/autosave.ts";
import { consent, references } from "../packages/offline/workspace.ts";
import { Sync } from "../packages/offline/sync.ts";
import { push } from "../packages/contracts/api.ts";
import { parseSvg } from "../packages/contracts/scene.ts";
import { verifyAssetHash } from "./recovery-probe.ts";
import { readFileSync } from "node:fs";
import { decodePhoto } from "../packages/offline/photo/decode.ts";
import { createHash } from "node:crypto";

const id = (n: number) =>
	"40000000-0000-4000-8000-" + String(n).padStart(12, "0");
function poster(): Project {
	return {
		schemaVersion: 1,
		name: "Transit",
		kind: "poster",
		canvas: { width: 8, height: 8, colour: "srgb" },
		layers: [],
		scene: {
			version: 1,
			pages: [{ id: id(0), children: [id(1)] }],
			nodes: [
				{
					id: id(1),
					x: 1,
					y: 2,
					width: 3,
					height: 4,
					paint: { kind: "rect", color: "#e57561" },
				},
			],
		},
	};
}
test("offline poster from persisted scene", async () => {
	const f = await fixture();
	try {
		const h = await f.p.create("Transit", "poster", poster());
		const out = await renderPage(f.s, (await f.p.open(h.id)).document, id(0));
		expect([...out.data.slice(68, 72)]).toEqual([229, 117, 97, 255]);
		expect(out.data.filter((v, i) => i % 4 === 3 && v).length).toBe(12);
	} finally {
		await f.close();
	}
});
test("pair shaping, ligatures, explicit and automatic breaks, alignment and fallback", () => {
	const type = { font: "display" as const, size: 64 };
	const result = layoutText("AV fi\n→🪐", type, 100, 180);
	expect(result.lines.map((l) => l.glyphs.map((g) => g.char).join(""))).toEqual(
		["AV", "ﬁ", "→?"],
	);
	expect(result.lines[0]!.glyphs[1]!.x).toBeCloseTo(39.616);
	expect(result.lines.map((l) => l.baseline)).toEqual([65, 145, 225]);
	expect(result.lines[2]!.glyphs[0]!.font).toBe("mono");
	expect(result.missing).toBe(1);
	expect(result.overflow).toBe(true);
	const tracked = layoutText(
		"fi",
		{ ...type, tracking: 3, align: "right" },
		150,
		100,
	).lines[0]!;
	expect(tracked.glyphs).toHaveLength(2);
	expect(tracked.glyphs[0]!.x).toBe(150 - tracked.width);
	expect(layoutText("W".repeat(4096), type, 5, 10).lines.length).toBe(4096);
});
test("poster and series recover after SQLite restart, undo, redo and reimport", async () => {
	const { bytes, ref } = await graphicsReference();
	const root = await mkdtemp(join(tmpdir(), "kroma04-"));
	try {
		for (const initial of [true, false]) {
			const spaces = new Workspaces(
				await sqlite(join(root, "project.db")),
				await directory(root),
			);
			try {
				await graphicsProbe(spaces, initial, bytes, ref);
			} finally {
				await spaces.close();
			}
		}
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test("v1 remains optional, malformed and expensive graphs fail closed", () => {
	expect(
		ProjectDocument.parse({ schemaVersion: 1, name: "old", layers: [] }),
	).toEqual({ schemaVersion: 1, name: "old", layers: [] });
	const d = poster(),
		scene = d.scene!,
		node = scene.nodes[0]!,
		page = scene.pages[0]!;
	const invalid = [
		{ ...scene, pages: [page, page] },
		{ ...scene, pages: [{ ...page, safe: 4 }] },
		{ ...scene, pages: [{ ...page, guides: [{ axis: "y", at: 9 }] }] },
		{ ...scene, nodes: [node, node] },
		{ ...scene, nodes: [{ ...node, width: 4096, height: 4096 }] },
		{ ...scene, nodes: [{ ...node, scale: 0 }] },
		{
			...scene,
			nodes: [{ ...node, paint: { kind: "group", children: [node.id] } }],
		},
		{
			...scene,
			nodes: [{ ...node, paint: { kind: "group", children: [id(9)] } }],
		},
		{ ...scene, pages: [{ ...page, children: [] }] },
		{ ...scene, pages: [{ ...page, children: [node.id, node.id] }] },
		{
			...scene,
			nodes: Array.from({ length: 6 }, (_, i) => ({
				...node,
				id: id(i + 1),
				paint: i === 5 ? node.paint : { kind: "group", children: [id(i + 2)] },
			})),
		},
		{ ...scene, version: 2 },
	];
	for (const graph of invalid)
		expect(ProjectDocument.safeParse({ ...d, scene: graph }).success).toBe(
			false,
		);
	const a = artwork(id(9), true);
	a.scene!.pages[1]!.children.push(a.scene!.nodes[0]!.id);
	expect(ProjectDocument.safeParse(a).success).toBe(false);
	expect(ProjectDocument.safeParse({ ...d, layers: a.layers }).success).toBe(
		false,
	);
	expect(
		ProjectDocument.safeParse({
			...d,
			canvas: { width: 3000, height: 3000, colour: "srgb" },
		}).success,
	).toBe(false);
});
test("SVG accepts only bounded static geometry", () => {
	const tag = '<circle cx="1" cy="1" r="1" fill="#000000"/>';
	const svg = (s: string) => '<svg viewBox="0 0 2 2">' + s + "</svg>";
	expect(parseSvg(svg(tag))?.shapes).toHaveLength(1);
	for (const attack of [
		"<script/>",
		'<image href="https://invalid.example"/>',
		'<use href="#x"/>',
		'<!ENTITY x "a">',
		"<style/>",
		tag.replace("/>", ' onload="x"/>'),
		tag.replace("#000000", "url(#a)"),
		tag.repeat(33),
		" ".repeat(5000),
		tag + "<!--",
	]) {
		const d = poster();
		d.scene!.nodes[0]!.paint = { kind: "svg", source: svg(attack) };
		expect(ProjectDocument.safeParse(d).success).toBe(false);
	}
});
test("rotated AABB, guides, spacing and safe insets use sibling space", () => {
	const d = poster(),
		n = { ...d.scene!.nodes[0]!, rotation: 90, scale: 2 };
	const box = transform(n);
	expect(box.width).toBeCloseTo(8);
	expect(box.height).toBeCloseTo(6);
	const page = {
		...d.scene!.pages[0]!,
		safe: 2,
		guides: [{ axis: "x" as const, at: 4 }],
	};
	expect(safeBounds(d.canvas!, page)).toEqual({
		x: 2,
		y: 2,
		width: 4,
		height: 4,
	});
	const [a, b] = arrange([n, n], "x", page.guides[0]!.at, "space", 3);
	expect(transform(a!).x).toBe(4);
	expect(transform(b!).x).toBe(15);
	expect(transform(arrange([n], "y", 4, "center")[0]!).cy).toBe(4);
});
test("isolated group opacity, clipping, alpha, visibility, painter order and blends", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const d = poster(),
		scene = d.scene!,
		first = scene.nodes[0]!,
		order = scene.pages[0]!;
	const second = {
		...first,
		id: id(2),
		paint: { kind: "rect" as const, color: "#0000ff" },
	};
	first.paint = { kind: "rect", color: "#ff0000" };
	scene.nodes.push(second);
	order.children.push(second.id);
	async function pixel(x = 1, y = 2) {
		const image = await renderPage(f.s, d, id(0));
		const i = 4 * (y * 8 + x);
		return [...image.data.slice(i, i + 4)];
	}
	expect(await pixel()).toEqual([0, 0, 255, 255]);
	second.blend = "multiply";
	expect(await pixel()).toEqual([0, 0, 0, 255]);
	second.blend = "screen";
	expect(await pixel()).toEqual([255, 0, 255, 255]);
	second.blend = "normal";
	second.opacity = 0.5;
	expect(await pixel()).toEqual([128, 0, 128, 255]);
	second.opacity = 1;
	order.children = reorder(order.children, first.id, 1);
	expect(await pixel()).toEqual([255, 0, 0, 255]);
	first.hidden = true;
	expect(await pixel()).toEqual([0, 0, 255, 255]);
	first.hidden = false;
	scene.nodes.push({
		id: id(3),
		width: 3,
		height: 4,
		x: 0,
		y: 0,
		opacity: 0.5,
		paint: { kind: "group", children: order.children },
	});
	order.children = [id(3)];
	expect(await pixel()).toEqual([255, 0, 0, 128]);
	expect(await pixel(3)).toEqual([0, 0, 0, 0]);
	first.mask = "ellipse";
	second.hidden = true;
	const edge = await pixel();
	expect(edge[0]).toBe(255);
	expect(edge[3]).toBeGreaterThan(0);
	expect(edge[3]).toBeLessThan(128);
});
test("scene media stay protected through duplicate, page removal, restore and metadata-only import", async ({
	onTestFinished,
}) => {
	const f = await fixture(),
		g = await fixture();
	onTestFinished(f.close);
	onTestFinished(g.close);
	const a = await importMedia(f.s, source(landscape()));
	const doc = artwork(a.id, true);
	const h = await f.p.create("Series", "carousel", doc);
	expect(references(doc)).toEqual([a.id]);
	const copy = await f.p.duplicate(h.id);
	const cut = removePage(copy.document, doc.scene!.pages[0]!.id);
	const next = await f.p.update(copy.id, 1, cut);
	expect(references(next.document)).toEqual([a.id]);
	expect(next.document.scene!.pages.length).toBe(1);
	expect(() => removePage(cut, cut.scene!.pages[0]!.id)).toThrow();
	await expect(discard(f.s, a.id, true)).rejects.toThrow("protected");
	const restored = await f.p.restore(copy.id, next.revision, 1);
	expect(restored.document.scene).toEqual(doc.scene);
	await verifyAssetHash(f.s, a.id, a.info.digest);
	const portable = await unpack(g.s, pack(f.s, copy.id));
	expect(portable.missing).toEqual([a.id]);
	expect(await available(g.s, a.id)).toBe(false);
	await importMedia(g.s, source(landscape()), undefined, a.id);
	await verifyAssetHash(g.s, a.id, a.info.digest);
	const fresh = await fixture();
	onTestFinished(fresh.close);
	const embedded = await unpack(fresh.s, pack(f.s, copy.id, true));
	expect(embedded.missing).toEqual([]);
	await verifyAssetHash(fresh.s, a.id, a.info.digest);
});
test("hidden media on another page cannot bypass asset or draft checks", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const doc = artwork(id(99), true);
	for (const n of doc.scene!.nodes) n.hidden = true;
	await expect(renderPage(f.s, doc, doc.scene!.pages[0]!.id)).rejects.toThrow(
		"unsupported_document",
	);
	await expect(f.p.create("Bad", "carousel", doc)).rejects.toThrow(
		"unsupported_document",
	);
	const h = await f.p.create("ok");
	await expect(new Autosave(f.p).stage(h.id, 1, doc, true)).rejects.toThrow(
		"unsupported_document",
	);
});
test("grouped scene edits, consent and descriptor-only synchronization", async ({
	onTestFinished,
}) => {
	const owner = crypto.randomUUID();
	const f = await fixture(owner);
	onTestFinished(f.close);
	await consent(f.s, false);
	const a = await importMedia(f.s, source(landscape()));
	const h = await f.p.create("Series", "carousel", artwork(a.id, true));
	const scene = h.document.scene!;
	scene.nodes[0]!.x = 10;
	await f.p.update(h.id, 1, { scene }, undefined, "drag");
	scene.nodes[0]!.x = 20;
	await f.p.update(h.id, 2, { scene }, undefined, "drag");
	const undone = await f.p.step(h.id, 3, "undo");
	expect(undone.document.scene!.nodes[0]!.x).toBe(0);
	await f.s.run((tx) => tx.put("registered", "true"));
	let descriptors = 0,
		operations = 0;
	const sync = new Sync(f.s, owner, async (_, path, body) => {
		if (path.startsWith("sync/pull"))
			return { status: 200, data: { items: [], next: "0" } };
		if (path === "assets") {
			descriptors++;
			const { digest, ...document } = a.info;
			expect(body).toEqual({ id: a.id, document });
			return {
				status: 200,
				data: {
					id: a.id,
					document,
					revision: 1,
					uploaded: false,
					deleted: false,
				},
			};
		}
		expect(path).toBe("sync/push");
		const results = push.parse(body).operations.map((op) => {
			expect(op.resource).toBe("projects");
			operations++;
			return { id: op.id, operationId: op.operationId, revision: operations };
		});
		return { status: 200, data: { results } };
	});
	await expect(sync.run()).rejects.toThrow("paused");
	expect(descriptors + operations).toBe(0);
	await consent(f.s, true);
	await sync.run();
	expect(descriptors).toBe(1);
	expect(operations).toBeGreaterThan(0);
});
test("mid-render abort discards output", async ({ onTestFinished }) => {
	const f = await fixture();
	onTestFinished(f.close);
	const d = poster();
	d.canvas!.width = d.canvas!.height = 1800;
	const n = d.scene!.nodes[0]!;
	n.width = n.height = 1800;
	const c = new AbortController();
	setTimeout(() => c.abort(), 0);
	await expect(renderPage(f.s, d, id(0), c.signal)).rejects.toThrow(
		"cancelled",
	);
});
test("retained PNGs match both page buffers, layout and original are stable", async () => {
	const { ref } = await graphicsReference();
	expect(ref.original).toBe(
		"cced2089c11f05d075f543743fb8697171c08f2892c16774ad1a1e28a35f0464",
	);
	expect(ref.series.layout).toBe(
		"e5ce6bfa188072a15aab8d09907bfbcc0b3c94c6018c89dd87b25d65522ad34b",
	);
	for (const [i, name] of ["afterlight", "ridge"].entries()) {
		const raster = decodePhoto(
			readFileSync("docs/verification/graphics/" + name + ".png"),
		);
		expect(createHash("sha256").update(raster.data).digest("hex")).toBe(
			ref.series.pixels[i],
		);
	}
});
test("overflow is clipped to the transformed text box without changing text", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const d = poster(),
		n = d.scene!.nodes[0]!;
	d.canvas = { width: 60, height: 60, colour: "srgb" };
	Object.assign(n, {
		x: 20,
		y: 10,
		width: 20,
		height: 30,
		rotation: 90,
		paint: { kind: "layer", type: { font: "display", size: 18 } },
	});
	const text = "WWWWWW\nA very long title";
	d.layers = [
		{
			id: n.id,
			opacity: 1,
			edits: [],
			schemaVersion: 1,
			content: { kind: "text", text, color: "#ffffff" },
		},
	];
	const image = await renderPage(f.s, d, id(0));
	const ink = [];
	for (let i = 3; i < image.data.length; i += 4)
		if (image.data[i]) ink.push([Math.floor(i / 4) % 60, Math.floor(i / 240)]);
	expect(ink.length).toBeGreaterThan(20);
	expect(
		ink.every(([x, y]) => x! >= 15 && x! < 45 && y! >= 15 && y! < 35),
	).toBe(true);
	expect(d.layers[0]!.content).toMatchObject({ text });
});
test("photo adjustment changes nested pixels and undo reproduces the initial frame", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const a = await importMedia(f.s, source(landscape()));
	const h = await f.p.create("Test", "poster", artwork(a.id));
	const page = h.document.scene!.pages[0]!.id;
	const layer = h.document.layers.find((l) => l.content.kind === "media")!;
	const before = await renderPage(f.s, h.document, page);
	const changed = await f.p.setPhoto(h.id, 1, layer.id, {
		version: 1,
		light: { exposure: -2 },
	});
	const after = await renderPage(f.s, changed.document, page);
	expect(Buffer.compare(before.data, after.data)).not.toBe(0);
	const undo = await f.p.step(h.id, 2, "undo");
	expect(
		Buffer.compare(
			(await renderPage(f.s, undo.document, page)).data,
			before.data,
		),
	).toBe(0);
	await verifyAssetHash(f.s, a.id, a.info.digest);
});
test("recovery will not overwrite an opaque future scene on an otherwise v1 project", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const h = await f.p.create("legacy");
	const key = "projects/" + h.id;
	const raw = JSON.stringify({
		...h,
		document: { ...h.document, scene: { version: 2 } },
	});
	await f.s.run((tx) => tx.put(key, raw));
	await expect(new Autosave(f.p).recover(h.id)).rejects.toThrow(
		"unsupported_document",
	);
	expect(await f.s.run((tx) => tx.get(key))).toBe(raw);
	const draft = JSON.stringify({
		expected: 1,
		document: { ...h.document, scene: { version: 2 } },
	});
	await f.s.run(async (tx) => {
		await tx.put(key, JSON.stringify(h));
		await tx.put("journal/" + h.id, draft);
	});
	await expect(new Autosave(f.p).recover(h.id)).rejects.toThrow(
		"unsupported_document",
	);
	expect(await f.s.run((tx) => tx.get("journal/" + h.id))).toBe(draft);
});
