import { expect, test } from "vitest";
import { Cube, type PhotoRecipe } from "../packages/contracts/photo.ts";
import { renderPhoto } from "../packages/offline/photo/render.ts";
import { previewLook } from "../packages/offline/styles/preset.ts";
import { chart } from "./photo-fixture.ts";
import { readFileSync } from "node:fs";
import { fixture, source } from "./fixture.ts";
import { lighting, ratios, styleReference } from "./styles-fixture.ts";
import { readStylePack, Template } from "../packages/contracts/media.ts";
import { Design, Slots } from "../packages/contracts/design.ts";
import { decodePhoto } from "../packages/offline/photo/decode.ts";
import { analyze, suggest } from "../packages/offline/styles/auto.ts";
import { compose, contrast } from "../packages/offline/styles/template.ts";
import { renderPage } from "../packages/offline/graphics/render.ts";
import { layoutText } from "../packages/offline/graphics/text.ts";
import { importMedia } from "../packages/offline/media.ts";
import { landscape } from "./graphics-reference.ts";
import { measure } from "./graphics-probe.ts";
import { directory, sqlite } from "../packages/offline/node.ts";
import { Workspaces } from "../packages/offline/workspace.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stylesProbe } from "./styles-probe.ts";
import { createHash } from "node:crypto";

function cube(): Cube {
	return {
		version: 1,
		size: 2,
		min: [0, 0, 0],
		max: [1, 1, 1],
		intensity: 1,
		values: Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, i >> 2]),
	};
}
test("cube size, domain, intensity, sample bounds and finite triples", () => {
	for (const change of [
		{ version: 2 },
		{ size: 3 },
		{ size: 1 },
		{ size: 10 },
		{ values: cube().values.slice(1) },
		{ min: [1, 0, 0] },
		{ max: [0, 1, 1] },
		{ max: [2, 1, 1] },
		{ intensity: NaN },
		{ intensity: -1 },
		{ intensity: 1.1 },
		{ values: Array(8).fill([0, 0, Infinity]) },
		{ url: "x" },
	])
		expect(Cube.safeParse({ ...cube(), ...change }).success).toBe(false);
});
test("trilinear identity, endpoints, domain clamp, intensity, alpha and bypass", async () => {
	const image = chart(256, 1, (x) => [x, 255 - x, 43, 123]);
	const lut = cube();
	const render = () => renderPhoto(image, { version: 1, lut });
	expect((await render()).data).toEqual(image.data);
	lut.values = lut.values.map(([r, g, b]) => [1 - r, g, b]);
	expect([...(await render()).data.slice(0, 4)]).toEqual([255, 255, 43, 123]);
	expect((await render()).data[4 * 81]).toBe(174);
	lut.min = [0.25, 0, 0];
	lut.max = [0.75, 1, 1];
	expect((await render()).data[4 * 60]).toBe(255);
	expect((await render()).data[4 * 200]).toBe(0);
	lut.intensity = 0.25;
	expect((await render()).data[0]).toBe(64);
	lut.intensity = 0;
	expect((await render()).data).toEqual(image.data);
});
test("slider previews blend from the unchanged recipe and switch discrete controls halfway", () => {
	const base: PhotoRecipe = {
		version: 1,
		light: { exposure: -1, whites: 0.2 },
		detail: { grain: 0.2 },
	};
	const preset = {
		schemaVersion: 1,
		name: "Dawn",
		intensity: 0.25,
		edits: [],
		look: {
			version: 1,
			light: { exposure: 1 },
			colour: { monochrome: true },
			lut: cube(),
		},
	};
	expect(previewLook(base, preset, 0)).toEqual(base);
	expect(previewLook(base, preset)).toMatchObject({
		light: { exposure: -0.5, whites: 0.2 },
		lut: { intensity: 0.25 },
		detail: base.detail,
	});
	expect(previewLook(base, preset).colour?.monochrome).toBeUndefined();
	expect(previewLook(base, preset, 0.5).colour?.monochrome).toBe(true);
	expect(previewLook(base, preset, 1).light?.exposure).toBe(1);
	expect(() => previewLook(base, preset, 2)).toThrow();
	expect(base.light?.exposure).toBe(-1);
});

const options = { purpose: "launch" as const, width: 480, height: 480 };
const title = "A field guide to finding the last light above the clouds";
const caption = "FIELD STUDIES   /   05";
const example = () => suggest(lighting().dark, options).suggestions[0]!.pack;

test("histograms and color bins ignore hidden RGB and honor EXIF orientation", () => {
	const src = chart(2, 1, (x) => (x ? [255, 0, 0, 255] : [0, 255, 0, 0]));
	const s = analyze({ ...src, orientation: 6 });
	expect(s.orientation).toBe("portrait");
	expect(s.aspect).toBe(0.5);
	expect(s.distribution[48]).toBe(1);
	expect(s.histogram[s.median]).toBe(1);
	expect(s.warmth).toBe(1);
	expect(() => analyze({ ...src, orientation: 0 })).toThrow();
	expect(() => analyze(chart(1, 1, () => [1, 1, 1, 0]))).toThrow("empty");
	expect(() => suggest(src, { ...options, strength: -1 })).toThrow();
	expect(() =>
		suggest(src, { ...options, width: 4096, height: 4096 }),
	).toThrow();
});
test("ordered editable suggestions respond to lighting and purpose without changing source", async () => {
	for (const [name, src] of Object.entries(lighting())) {
		const before = src.data.slice();
		const result = suggest(src, options),
			{ stats, suggestions } = result;
		expect(suggest(src, options)).toEqual(result);
		expect(JSON.parse(JSON.stringify(result))).toEqual(result);
		expect(suggestions).toHaveLength(2);
		expect(suggestions[0]!.pack.template.design).not.toEqual(
			suggestions[1]!.pack.template.design,
		);
		expect(suggestions[0]!.pack.preset.look).not.toEqual(
			suggestions[1]!.pack.preset.look,
		);
		expect(
			suggest(src, { ...options, purpose: "portfolio" }).suggestions[0]!.pack
				.template.design,
		).not.toEqual(suggestions[0]!.pack.template.design);
		for (const { pack, reasons } of suggestions) {
			expect(reasons.join(" ")).toContain("Median " + stats.median);
			expect(reasons.join(" ")).toContain(stats.orientation);
			expect(reasons.join(" ")).toContain("launch");
			const after = analyze(
				await renderPhoto(src, previewLook({ version: 1 }, pack.preset)),
			);
			expect(after.low + after.high).toBeLessThanOrEqual(
				stats.low + stats.high,
			);
			if (name === "dark") expect(after.median).toBeGreaterThan(stats.median);
			if (name === "bright") expect(after.median).toBeLessThan(stats.median);
			if (name === "mixed")
				expect(Math.abs(after.warmth)).toBeLessThan(Math.abs(stats.warmth));
			if (name === "contrast") {
				expect(after.low).toBeLessThan(stats.low);
				expect(after.high).toBeLessThan(stats.high);
				expect(after.spread).toBeLessThan(stats.spread);
			}
		}
		expect(src.data).toEqual(before);
	}
});
test("strict v1 packs reject executable fields, external data and unbounded graphs", () => {
	const pack = example(),
		d = pack.template.design!,
		root = d.components[0]!;
	expect(readStylePack(JSON.stringify(pack))).toEqual(pack);
	expect(() => readStylePack(" ".repeat(65537))).toThrow("byte limit");
	expect(() => readStylePack("{")).toThrow();
	expect(() =>
		readStylePack(JSON.stringify({ ...pack, html: "<a>" })),
	).toThrow();
	expect(() =>
		readStylePack(JSON.stringify({ ...pack, schemaVersion: 2 })),
	).toThrow();
	for (const value of [
		"<script>",
		"a\u0000b",
		"a\u001fb",
		"<b>",
		"javascript:alert(1)",
		"//example.com",
		"https://example.com",
		"data:image/png;base64,AA",
		'import("x")',
	]) {
		expect(Template.safeParse({ ...pack.template, name: value }).success).toBe(
			false,
		);
		expect(
			Slots.safeParse({ photo: crypto.randomUUID(), title: value, caption })
				.success,
		).toBe(false);
	}
	const children = (ref: string) => [
		{ ref, weight: 1 },
		{ ref, weight: 2 },
	];
	const chain = Array.from({ length: 6 }, (_, i) => ({
		kind: "split",
		id: "c" + i,
		axis: "column",
		children: children(i === 5 ? "label" : "c" + (i + 1)),
	}));
	for (const change of [
		{ root: "unknown" },
		{ components: [...d.components, root] },
		{ components: [...d.components, { id: "unused", kind: "rule" }] },
		{
			components: [
				{ ...root, children: children("frame") },
				...d.components.slice(1),
			],
		},
		{
			components: [
				{ ...root, children: children("missing") },
				...d.components.slice(1),
			],
		},
		{ root: "c0", components: [...chain, ...d.components] },
		{ components: Array(33).fill(root) },
		{ theme: { ...d.theme, heading: "remote.ttf" } },
		{
			theme: { ...d.theme, palette: { ...d.theme.palette, ink: "url(file)" } },
		},
		{ theme: { ...d.theme, onload: "bad" } },
		{
			components: d.components.map((c) =>
				c.kind === "text" ? { ...c, slot: "title" } : c,
			),
		},
	])
		expect(Design.safeParse({ ...d, ...change }).success).toBe(false);
	const unbounded = Array.from({ length: 4 }, (_, i) => ({
		kind: "split",
		id: "c" + i,
		axis: "column",
		children: Array(5).fill({
			ref: i === 3 ? "label" : "c" + (i + 1),
			weight: 1,
		}),
	}));
	expect(
		Design.safeParse({
			...d,
			root: "c0",
			components: [...unbounded, ...d.components],
		}).success,
	).toBe(false);
});
test("two layouts fit long titles across four ratios, three subjects and both local faces", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const subjects = [
		landscape(),
		...["astronaut", "chelsea"].map((name) =>
			readFileSync("tests/fixtures/photo/" + name + ".png"),
		),
	];
	for (const bytes of subjects) {
		const a = await importMedia(f.s, source(bytes));
		const image = decodePhoto(bytes);
		for (const [width, height] of ratios) {
			const { suggestions } = suggest(image, {
				purpose: "portfolio",
				width,
				height,
			});
			for (const { pack } of suggestions) {
				const doc = await compose(
					f.s,
					pack.template,
					{ photo: a.id, title, caption },
					previewLook({ version: 1 }, pack.preset),
				);
				const scene = doc.scene!,
					safe = scene.pages[0]!.safe!;
				expect(
					contrast(pack.template.design!.theme.palette),
				).toBeGreaterThanOrEqual(4.5);
				for (const l of doc.layers) {
					const n = scene.nodes.find((n) => n.id === l.id)!;
					expect(n.x).toBeGreaterThanOrEqual(safe);
					expect(n.y).toBeGreaterThanOrEqual(safe);
					expect(n.x + n.width).toBeLessThanOrEqual(width - safe);
					expect(n.y + n.height).toBeLessThanOrEqual(height - safe);
					if (l.content.kind === "media")
						expect(l.content.photo?.geometry?.crop?.ratio).toBe(
							n.width / n.height,
						);
					else {
						if (n.paint.kind !== "layer" || !n.paint.type)
							throw Error("missing type");
						expect(n.paint.type.size).toBeGreaterThanOrEqual(12);
						expect(
							layoutText(l.content.text, n.paint.type, n.width, n.height),
						).toMatchObject({ missing: 0, overflow: false });
					}
				}
				if (bytes === subjects[0] || (width === 480 && height === 480)) {
					const out = await renderPage(f.s, doc, scene.pages[0]!.id);
					expect([out.width, out.height]).toEqual([width, height]);
				}
			}
		}
	}
}, 30000);
test("reject, before, override and reset are transient and preserve the guest library", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const a = await importMedia(f.s, source(landscape()));
	const slots = { photo: a.id, title, caption },
		pack = example();
	const snapshot = () => f.s.run((tx) => tx.scan(""));
	const original = await snapshot();
	const base = { version: 1 as const };
	const before = await compose(f.s, pack.template, slots, base);
	const preview = await compose(
		f.s,
		pack.template,
		slots,
		previewLook(base, pack.preset),
	);
	expect((await measure(f.s, before)).pixels).not.toEqual(
		(await measure(f.s, preview)).pixels,
	);
	const override = await compose(
		f.s,
		pack.template,
		{ ...slots, title: "Overridden" },
		{ ...previewLook(base, pack.preset), light: { exposure: -2 } },
	);
	expect(
		override.layers.some(
			(l) => l.content.kind === "text" && l.content.text === "Overridden",
		),
	).toBe(true);
	expect(
		await compose(f.s, pack.template, slots, previewLook(base, pack.preset, 0)),
	).toEqual(before);
	await expect(
		compose(f.s, pack.template, { ...slots, photo: crypto.randomUUID() }),
	).rejects.toThrow("missing");
	await expect(
		compose(f.s, pack.template, { ...slots, title: "🪐" }),
	).rejects.toThrow("glyph");
	await expect(
		compose(f.s, { ...pack.template, width: 80, height: 80 }, slots),
	).rejects.toThrow();
	pack.template.design!.theme.palette.ink =
		pack.template.design!.theme.palette.paper;
	await expect(compose(f.s, pack.template, slots)).rejects.toThrow("contrast");
	expect(await snapshot()).toEqual(original);
});
test("offline library, applied style undo/redo, empty guest archive and reapplication", async () => {
	const root = await mkdtemp(join(tmpdir(), "kroma05-"));
	try {
		const { bytes, ref } = await styleReference();
		for (const initial of [true, false]) {
			const spaces = new Workspaces(
				await sqlite(join(root, "project.db")),
				await directory(root),
			);
			try {
				await stylesProbe(spaces, initial, bytes, ref);
			} finally {
				await spaces.close();
			}
		}
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
test("retained before and after match the independent probe buffers", async () => {
	const { ref } = await styleReference();
	const saved = readStylePack(
		readFileSync("docs/verification/styles/ridge.json", "utf8"),
	);
	expect(createHash("sha256").update(JSON.stringify(saved)).digest("hex")).toBe(
		ref.style,
	);
	for (const [name, expected] of [
		["before", ref.before],
		["portrait", ref.after],
	] as const) {
		const image = decodePhoto(
			readFileSync("docs/verification/styles/" + name + ".png"),
		);
		expect(createHash("sha256").update(image.data).digest("hex")).toBe(
			expected.pixels[0],
		);
	}
});
