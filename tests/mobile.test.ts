import { galleryName } from "../apps/mobile/stage.ts";
import { photoProject } from "../apps/mobile/project.ts";
import { frameSpec, exportSpec } from "../apps/mobile/frames.ts";
import { stage, cleanup } from "../packages/offline/media.ts";
import { source } from "./fixture.ts";
import { expect, test } from "vitest";
import {
	createPhoto,
	design,
	designSize,
	designSizes,
	history,
	media,
	nativeSize,
	pixels,
	preferences,
	workingPng,
} from "../apps/mobile/project.ts";
import { chart, chunk, testPng } from "./photo-fixture.ts";
import { decodePhoto } from "../packages/offline/photo/decode.ts";
import { Projects } from "../packages/offline/projects.ts";
import { fixture, png } from "./fixture.ts";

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
