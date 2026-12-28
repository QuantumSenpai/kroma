import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { withGrade } from "../apps/mobile/designs.ts";
import { adaptiveEdge, exportSpec, frameSpec } from "../apps/mobile/frames.ts";
import { markPaths, markPolygons } from "../apps/mobile/mark.ts";
import {
	availableEditorTools,
	createPhoto,
	design,
	designSize,
	designSizes,
	greetingPrefs,
	history,
	media,
	nativeSize,
	photoProject,
	pixels,
	preferences,
	timeGreeting,
	workingPng,
} from "../apps/mobile/project.ts";
import { galleryName } from "../apps/mobile/stage.ts";
import { palette } from "../apps/mobile/theme.ts";
import { cleanup, stage } from "../packages/offline/media.ts";
import { decodePhoto } from "../packages/offline/photo/decode.ts";
import { Projects } from "../packages/offline/projects.ts";
import { settings } from "../packages/offline/workspace.ts";
import { fixture, png, source } from "./fixture.ts";
import { chart, chunk, testPng } from "./photo-fixture.ts";

test("Android working copy removes only intact full-depth sBIT", () => {
	const source = chart(2, 1, () => [40, 50, 60, 255]);
	const tagged = (depth: number) =>
		testPng(source, [
			chunk("sRGB", Uint8Array.of(0)),
			chunk("sBIT", Uint8Array.of(8, 8, 8, depth)),
		]);
	const bytes = tagged(8);
	expect(decodePhoto(workingPng(bytes)).data).toEqual(source.data);
	expect(() => decodePhoto(bytes)).toThrow(/sBIT/);
	expect(() => workingPng(tagged(5))).toThrow(/depth/);
	const checksum = bytes.indexOf("sBIT") + 8;
	bytes[checksum] = bytes[checksum]! ^ 1;
	expect(() => workingPng(bytes)).toThrow(/depth/);
});

test("studio history stops at trash while edits after restore remain reversible", async ({
	onTestFinished,
}) => {
	const { s, p, close } = await fixture();
	onTestFinished(close);
	const photo = await createPhoto(s, png(32), "Ridge");
	const trash = await p.update(photo.id, photo.revision, {}, true);
	const restored = await p.update(photo.id, trash.revision, {}, false);
	expect(await history(s, restored)).toEqual({ undo: false, redo: false });
	const renamed = await p.update(photo.id, restored.revision, {
		name: "Morning",
	});
	expect((await history(s, renamed)).undo).toBe(true);
	const previous = await p.step(photo.id, renamed.revision, "undo");
	expect(previous.deleted).toBe(false);
	expect(await history(s, previous)).toEqual({ undo: false, redo: true });
});

test("studio reopens the chosen poster size, text and preferred format", async ({
	onTestFinished,
}) => {
	const { s, p, close, restart } = await fixture();
	onTestFinished(close);
	const photo = await createPhoto(s, png(32), "Ridge");
	expect(await preferences(s)).toBe("png");
	await preferences(s, "jpeg");
	const crop = await p.setPhoto(
		photo.id,
		photo.revision,
		media(photo.document).id,
		{
			version: 1,
			geometry: {
				rotation: 90,
				crop: { x: 0, y: 0, width: 1, height: 1, ratio: 0.8 },
			},
		},
	);
	const raster = await pixels(s, crop.document, 650);
	expect(nativeSize(crop.document)).toEqual([raster.width, raster.height]);
	expect(nativeSize(crop.document)).toEqual([32, 26]);
	const poster = await design(s, crop, 0, "Daybreak", "VOL 07", 540, 540);
	await p.update(photo.id, crop.revision, poster);
	const reopened = await restart();
	const { document } = await new Projects(reopened).open(photo.id);
	expect(await preferences(reopened)).toBe("jpeg");
	expect(designSizes[designSize(document)]).toEqual([540, 540]);
	expect(
		document.layers
			.filter((l) => l.content.kind === "text")
			.map((l) => l.content),
	).toMatchObject([{ text: "VOL 07" }, { text: "Daybreak" }]);
});

test("an interrupted Android import never publishes a partial project or original", async ({
	onTestFinished,
}) => {
	const { s, p, close } = await fixture();
	onTestFinished(close);
	const staged = await stage(s, source(png(12)));
	const cancel = new AbortController();
	cancel.abort();
	await expect(
		createPhoto(s, png(12), "Cancelled", cancel.signal),
	).rejects.toThrow();
	await expect(
		photoProject(s, "Interrupted", staged, 12, 12, { signal: cancel.signal }),
	).rejects.toThrow("cancelled");
	expect(await p.list()).toEqual([]);
	expect(await s.run((tx) => tx.scan("asset/"))).toHaveLength(0);
	await cleanup(s);
	expect(await s.run((tx) => tx.scan("stage/"))).toHaveLength(0);
	const next = await stage(s, source(png(12)));
	const saved = await photoProject(s, "Saved", next, 12, 12, {
		signal: new AbortController().signal,
	});
	const again = await photoProject(
		s,
		"Again",
		await stage(s, source(png(12))),
		12,
		12,
		{ signal: new AbortController().signal },
	);
	expect(media(again.document).assetId).toEqual(media(saved.document).assetId);
	expect(await s.run((tx) => tx.scan("asset/"))).toHaveLength(1);
	expect((await p.open(saved.id)).document.name).toBe("Saved");
	expect(await s.run((tx) => tx.scan("stage/"))).toHaveLength(0);
	expect((await pixels(s, saved.document, 8)).width).toBe(8);
});
test("transient preview leaves recipes alone and curves reach the native renderer", async ({
	onTestFinished,
}) => {
	const { s, p, close } = await fixture();
	onTestFinished(close);
	const state = await createPhoto(s, png(24), "Test");
	const recipe = { version: 1, light: { exposure: 1.65 } } as const;
	expect(frameSpec(state.document, false, recipe)).toEqual({ recipe });
	expect(frameSpec(state.document, true, recipe)).toEqual({});
	const fallback = withGrade(state.document, {
		...recipe,
		detail: { blur: 2 },
	});
	expect(frameSpec(fallback)).toBeUndefined();
	const original = await pixels(s, state.document, 24);
	expect((await pixels(s, fallback, 24)).data).not.toEqual(original.data);
	expect((await pixels(s, fallback, 24, undefined, true)).data).toEqual(
		original.data,
	);
	expect(
		frameSpec(state.document, false, {
			version: 1,
			curves: {
				master: [
					[0, 0],
					[1, 1],
				],
			},
		}),
	).toHaveProperty("recipe.curves.master");
	expect((await p.open(state.id)).revision).toBe(1);
	const applied = await p.setPhoto(
		state.id,
		1,
		media(state.document).id,
		recipe,
	);
	expect((await p.step(state.id, applied.revision, "undo")).document).toEqual(
		state.document,
	);
});

test("Gallery name is private by default and safe when explicitly named", () => {
	const id = "ab121234-0000-4000-8000-123456789abc";
	expect(galleryName("png", id)).toBe("Kroma-ab121234.png");
	expect(galleryName("jpg", id, "../Hello / sky!")).toBe(
		"Kroma-Hello-sky-ab121234.jpg",
	);
	expect(galleryName("webp", id, "///")).toBe("Kroma-ab121234.webp");
	expect(galleryName("png", "ab121235")).not.toBe(galleryName("png", id));
	expect(() => galleryName("png", "../escape")).toThrow();
});

test("native save accepts supported single-photo transforms and rejects unsupported effects", async ({
	onTestFinished,
}) => {
	const { s, close } = await fixture();
	onTestFinished(close);
	const { document } = await createPhoto(s, png(32), "Test");
	const layer = document.layers[0]!;
	expect(exportSpec(document)).toMatchObject({
		width: 32,
		height: 32,
		assetId: media(document).assetId,
	});
	expect(
		exportSpec({ ...document, layers: [{ ...layer, opacity: 0.6 }] }),
	).toBeUndefined();
	if (layer.content.kind !== "media") throw Error("photo expected");
	const combined = {
		version: 1 as const,
		geometry: { flipX: true, rotation: 90 },
		detail: { vignette: 0.3 },
	};
	expect(
		exportSpec({
			...document,
			layers: [{ ...layer, content: { ...layer.content, photo: combined } }],
		})?.recipe,
	).toEqual(combined);
	for (const photo of [
		{ version: 1 as const, geometry: { rotation: 13 } },
		{ version: 1 as const, detail: { blur: 2 } },
	]) {
		expect(
			exportSpec({
				...document,
				layers: [{ ...layer, content: { ...layer.content, photo } }],
			}),
		).toBeUndefined();
	}
});

test("Android scene sampling keeps the exact transformed texels and grain", async () => {
	const { renderPhoto } = await import("../packages/offline/photo/render.ts");
	const src = {
		width: 68,
		height: 53,
		orientation: 1 as const,
		space: "srgb" as const,
		data: Uint8Array.from({ length: 68 * 53 * 4 }, (_, i) => i * 37),
	};
	const recipe = {
		version: 1 as const,
		geometry: { rotation: 90, flipY: true },
		detail: { grain: 0.4, vignette: 0.7 },
	};
	const full = await renderPhoto(src, recipe);
	const nodeSize = { width: 23, height: 37 };
	const sampled = await renderPhoto(src, recipe, { nodeSize });
	expect(sampled.width).toBe(23);
	const expected = [];
	for (let y = 0; y < 37; y++)
		for (let x = 0; x < 23; x++) {
			const j =
				4 *
				(Math.floor(((y + 0.5) * full.height) / 37) * full.width +
					Math.floor(((x + 0.5) * full.width) / 23));
			expected.push(...full.data.subarray(j, j + 4));
		}
	expect(sampled.data).toEqual(Uint8Array.from(expected));
	expect(
		(await renderPhoto(src, { version: 1, detail: { blur: 1 } }, { nodeSize }))
			.width,
	).toBe(src.width);
});

test("personalised gallery greeting adapts to local time, persists preferences and hides cleanly", async ({
	onTestFinished,
}) => {
	const { s, close, restart } = await fixture();
	onTestFinished(close);
	const morning = new Date(2026, 11, 28, 9, 15);
	const afternoon = new Date(2026, 11, 28, 14, 30);
	const evening = new Date(2026, 11, 28, 20, 45);
	expect(timeGreeting("Kyzenn", undefined, morning)).toEqual({
		headline: "Good morning, Kyzenn",
		subtitle: undefined,
	});
	expect(timeGreeting("", undefined, afternoon)).toEqual({
		headline: "Good afternoon",
		subtitle: undefined,
	});
	expect(
		timeGreeting("  ", { hidden: false, message: "Ready to shoot." }, evening),
	).toEqual({
		headline: "Good evening",
		subtitle: "Ready to shoot.",
	});
	expect(
		timeGreeting("Kyzenn", { hidden: true, message: "Hidden" }, morning),
	).toBeNull();
	expect(await greetingPrefs(s)).toEqual({ hidden: false, message: "" });
	await greetingPrefs(s, {
		displayName: "  Sky  ",
		hidden: false,
		message: "  Minimal light  ",
	});
	await expect(
		greetingPrefs(s, { displayName: "x".repeat(101), message: "Not saved" }),
	).rejects.toThrow();
	const reopened = await restart();
	expect(await settings(reopened, "profile")).toMatchObject({ displayName: "Sky" });
	expect(await greetingPrefs(reopened)).toEqual({
		hidden: false,
		message: "Minimal light",
	});
	await greetingPrefs(reopened, { hidden: true });
	expect(await settings(reopened, "profile")).toMatchObject({ displayName: "Sky" });
	expect(await greetingPrefs(reopened)).toEqual({
		hidden: true,
		message: "Minimal light",
	});
});

test("adaptive preview sizing bounds thumbnails, interactive drags and zoomed refinement", () => {
	expect(adaptiveEdge({ small: true, contain: false })).toBe(280);
	expect(adaptiveEdge({ small: true, contain: true })).toBe(420);
	expect(adaptiveEdge({ interactive: true })).toBe(480);
	expect(adaptiveEdge({ viewportEdge: 412, pixelRatio: 3, zoom: 1 })).toBe(
		1236,
	);
	expect(adaptiveEdge({ viewportEdge: 412, pixelRatio: 3, zoom: 3 })).toBe(
		2048,
	);
	expect(adaptiveEdge({ viewportEdge: 320, pixelRatio: 1, zoom: 1 })).toBe(800);
});

test("monochrome palette clears WCAG AA contrast and contextual tools hide inactive categories", async ({
	onTestFinished,
}) => {
	const { s, close } = await fixture();
	onTestFinished(close);
	function luminance(hex: string) {
		const n = Number.parseInt(hex.slice(1), 16);
		const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
			const c = v / 255;
			return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return (
			0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
		);
	}
	function contrast(a: string, b: string) {
		const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
		return (hi! + 0.05) / (lo! + 0.05);
	}
	expect(contrast(palette.text, palette.bg)).toBeGreaterThanOrEqual(15);
	expect(contrast(palette.text, palette.surface)).toBeGreaterThanOrEqual(14);
	expect(contrast(palette.text, palette.elevated)).toBeGreaterThanOrEqual(12);
	expect(contrast(palette.secondary, palette.bg)).toBeGreaterThanOrEqual(7);
	expect(contrast(palette.secondary, palette.surface)).toBeGreaterThanOrEqual(
		6.5,
	);
	expect(contrast(palette.actionText, palette.action)).toBeGreaterThanOrEqual(
		15,
	);
	expect(contrast(palette.danger, palette.surface)).toBeGreaterThanOrEqual(4.5);

	const photo = await createPhoto(s, png(32), "Quiet");
	expect(availableEditorTools(photo.document)).toEqual([
		"Adjust",
		"Looks",
		"Crop",
		"Effects",
		"Text",
		"Shapes",
		"Elements",
		"Layouts",
		"Collage",
		"Enhance",
	]);
	const poster = await design(s, photo, 0, "Quiet", "Study", 540, 675);
	expect(availableEditorTools(poster)).toEqual([
		"Adjust",
		"Looks",
		"Crop",
		"Effects",
		"Text",
		"Shapes",
		"Elements",
		"Layouts",
		"Collage",
		"Enhance",
	]);
});

test("monochrome aperture-K launcher icons stay inside Android adaptive safe zone", async () => {
	expect(markPolygons).toHaveLength(3);
	expect(markPaths()).toHaveLength(3);
	for (const poly of markPolygons) {
		for (const [x, y] of poly) {
			expect(x).toBeGreaterThanOrEqual(16);
			expect(x).toBeLessThanOrEqual(84);
			expect(y).toBeGreaterThanOrEqual(16);
			expect(y).toBeLessThanOrEqual(84);
		}
	}
	const icon = decodePhoto(
		new Uint8Array(await readFile("apps/mobile/art/icon.png")),
	);
	const fg = decodePhoto(
		new Uint8Array(await readFile("apps/mobile/art/foreground.png")),
	);
	const mono = decodePhoto(
		new Uint8Array(await readFile("apps/mobile/art/mono.png")),
	);
	expect([icon.width, icon.height]).toEqual([1024, 1024]);
	expect(Array.from(icon.data.slice(0, 4))).toEqual([10, 10, 10, 255]);
	let maxRadius = 0;
	let fgPixels = 0;
	for (let y = 0; y < fg.height; y++) {
		for (let x = 0; x < fg.width; x++) {
			const i = 4 * (y * fg.width + x);
			if (fg.data[i + 3]! > 0) {
				fgPixels++;
				const r = Math.hypot(x - 512, y - 512);
				if (r > maxRadius) maxRadius = r;
			}
			if (mono.data[i + 3]! > 0) {
				expect([mono.data[i], mono.data[i + 1], mono.data[i + 2]]).toEqual([
					255, 255, 255,
				]);
			}
		}
	}
	expect(fgPixels).toBeGreaterThan(20000);
	// Android adaptive safe circle has diameter 66/108 of 1024px => radius ~312.8px.
	expect(maxRadius).toBeLessThanOrEqual(312);
});
