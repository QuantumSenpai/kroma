import { readFileSync } from "node:fs";
import { referenceGrade } from "./photo-probe.ts";
import { renderPhoto } from "../packages/offline/photo/render.ts";
import { expect, it } from "vitest";
import { fixture, source, layer } from "./fixture.ts";
import { chart, testPng, chunk } from "./photo-fixture.ts";
import {
	importMedia,
	stream,
	inspect,
	type Asset,
} from "../packages/offline/media.ts";
import {
	exportImage,
	renderExport,
	socialSizes,
} from "../packages/offline/export.ts";
import { artwork } from "./graphics-probe.ts";
import { renderPage } from "../packages/offline/graphics/render.ts";
import { encodePng } from "../packages/offline/encode-png.ts";
import { decodePhoto } from "../packages/offline/photo/decode.ts";
import { stageOutput } from "../apps/mobile/stage.ts";
import { read } from "../packages/offline/storage.ts";

const settings = {
	schemaVersion: 1,
	width: 3,
	height: 2,
	format: "png",
	metadata: "strip",
	range: "SDR",
} as const;
const src = chart(3, 2, (x, y) => [10 * (1 + x + 3 * y), 12, 0, 255]);
async function setup(extra: Buffer[] = []) {
	const f = await fixture();
	const bytes = testPng(src, extra);
	const { id } = await importMedia(f.s, source(bytes));
	const doc = { schemaVersion: 1 as const, name: "Test", layers: [layer(id)] };
	return { ...f, id, doc, bytes };
}
it("exports full size, applies orientation once and keeps snapshot edits isolated", async ({
	onTestFinished,
}) => {
	const f = await setup([
		chunk(
			"eXIf",
			Buffer.from(
				"49492a0008000000010012010300010000000600000000000000",
				"hex",
			),
		),
	]);
	onTestFinished(f.close);
	const opts = { ...settings, width: 2, height: 3 };
	const out = await renderExport(f.s, f.doc, opts);
	expect([...out.data.filter((_, i) => i % 4 === 0)]).toEqual([
		40, 10, 50, 20, 60, 30,
	]);
	const layer = f.doc.layers[0]!;
	Object.assign(layer.content, {
		photo: { version: 1, light: { exposure: 1 } },
	});
	layer.opacity = 0.5;
	const copy = structuredClone(f.doc);
	const edited = await renderExport(f.s, f.doc, opts);
	expect(edited.data[0]).toBeGreaterThan(40);
	expect(edited.data[3]).toBe(128);
	expect(f.doc).toEqual(copy);
});
it("center crops without stretching, renders selected carousel pages and rejects invalid targets", async ({
	onTestFinished,
}) => {
	const f = await setup();
	onTestFinished(f.close);
	const crop = await renderExport(f.s, f.doc, { ...settings, width: 1 });
	expect([...crop.data]).toEqual([20, 12, 0, 255, 50, 12, 0, 255]);
	for (const [w, h] of Object.values(socialSizes)) {
		const width = w / 30,
			height = h / 30;
		expect(
			await renderExport(f.s, f.doc, { ...settings, width, height }),
		).toMatchObject({ width, height });
	}
	const doc = artwork(f.id, true);
	await expect(renderExport(f.s, doc, settings)).rejects.toThrow(
		"select a page",
	);
	for (const p of doc.scene!.pages) {
		const out = await renderExport(
			f.s,
			doc,
			{ ...settings, width: 360, height: 450 },
			p.id,
		);
		expect(
			Buffer.compare(out.data, (await renderPage(f.s, doc, p.id)).data),
		).toBe(0);
	}
	for (const patch of [
		{ format: "heif" },
		{ format: "tiff" },
		{ range: "HDR" },
		{ width: 8193 },
		{ width: 4000, height: 4000 },
		{ width: 0 },
	] as const)
		await expect(
			renderExport(f.s, f.doc, { ...settings, ...patch }),
		).rejects.toThrow();
	await expect(
		renderExport(f.s, { ...f.doc, layers: [] }, settings),
	).rejects.toThrow();
});

it("strips location and free text even when retaining validated density", async ({
	onTestFinished,
}) => {
	const gps = Buffer.from(
		"49492a0008000000010025880400010000001a00000000000000000000000000",
		"hex",
	);
	const density = Buffer.from("00000ec400000ec401", "hex");
	const f = await setup([
		chunk("pHYs", density),
		chunk("eXIf", gps),
		chunk("tEXt", Buffer.from("GPS\0Synthetic")),
	]);
	onTestFinished(f.close);
	for (const metadata of ["strip", "preserve"] as const) {
		const encoded = await encodePng(
			await renderExport(f.s, f.doc, { ...settings, metadata }),
		);
		const decoded = decodePhoto(encoded);
		expect(decoded.data).toEqual(src.data);
		expect(decoded.pixelsPerMetre).toBe(
			metadata === "preserve" ? 3780 : undefined,
		);
		const raw = Buffer.from(encoded).toString("latin1");
		expect(raw).toContain("sRGB");
		expect(raw).not.toMatch(/eXIf|tEXt|GPS|Synthetic/);
	}
	expect(decodePhoto(f.bytes).pixelsPerMetre).toBe(3780);
});
it("round trips every alpha including hidden RGB and cancels without output", async () => {
	const image = chart(256, 123, (x, y) => [x, y, 255 - x, x]);
	const bytes = await encodePng(image);
	expect(Buffer.compare(decodePhoto(bytes).data, image.data)).toBe(0);
	await expect(encodePng(image, AbortSignal.abort())).rejects.toThrow(
		"cancelled",
	);
	await expect(encodePng({ ...image, width: 2 })).rejects.toThrow(
		"invalid pixels",
	);
});

it("rejects unavailable codecs, silent PNG fallback, resized frames and stale sessions", async ({
	onTestFinished,
}) => {
	const f = await setup();
	onTestFinished(f.close);
	const jpeg = { ...settings, format: "jpeg" } as const;
	const webp = { ...settings, format: "webp" } as const;
	await expect(exportImage(f.s, f.doc, jpeg)).rejects.toThrow(
		"encoder unavailable",
	);
	for (const opts of [jpeg, webp]) {
		await expect(
			exportImage(f.s, f.doc, opts, { compress: async () => testPng(src) }),
		).rejects.toThrow(/invalid/);
		await expect(
			exportImage(f.s, f.doc, { ...opts, metadata: "preserve" }),
		).rejects.toThrow("unsupported metadata");
	}
	const stub = Buffer.from(
		"ffd8ffc00011080002000403011100021100031100ff00ffd9",
		"hex",
	);
	await expect(
		exportImage(f.s, f.doc, jpeg, { compress: async () => stub }),
	).rejects.toThrow("resized");
	stub[10] = 3;
	await expect(
		exportImage(f.s, f.doc, jpeg, {
			compress: async () => {
				f.spaces.lock();
				return stub;
			},
		}),
	).rejects.toThrow();
});

it("keeps originals intact through storage pressure, failed writes, cancellation and permission denial", async ({
	onTestFinished,
}) => {
	const f = await setup();
	onTestFinished(f.close);
	const file = await exportImage(f.s, f.doc, settings);
	for (const failure of [
		"low storage",
		"short",
		"disk full",
		"cancelled",
		"denied",
		"ok",
	]) {
		const abort = new AbortController();
		let created = false,
			published = false;
		const temp = {
			uri: "file:///cache/temp.png",
			size: 0,
			exists: false,
			create() {
				created = this.exists = true;
			},
			delete() {
				this.exists = false;
			},
			async write() {
				if (failure === "disk full") throw Error(failure);
				if (failure === "cancelled") abort.abort();
				if (failure !== "short") this.size = file.bytes.length;
			},
		};
		const work = stageOutput(
			temp,
			failure === "low storage" ? 0 : 999999,
			file.bytes,
			abort.signal,
			async () => {
				if (failure === "denied") throw Error(failure);
				published = true;
				return "saved";
			},
		);
		if (failure === "ok") await expect(work).resolves.toBe("saved");
		else
			await expect(work).rejects.toThrow(
				failure === "short" ? "incomplete output" : failure,
			);
		expect(created).toBe(failure !== "low storage");
		expect(temp.exists).toBe(false);
		expect(published).toBe(failure === "ok");
	}
	const asset = await f.s.run((tx) => read<Asset>(tx, "asset/" + f.id));
	const chunks = [];
	for await (const block of stream(f.s, asset!)) chunks.push(block);
	expect(Buffer.concat(chunks)).toEqual(f.bytes);
	expect(await f.p.list()).toEqual([]);
});

it("reads all three little-endian bytes of each VP8X dimension without overlap", () => {
	const bytes = Buffer.from(
		"524946461600000057454250565038580a00000010000000ff00007f0000",
		"hex",
	);
	expect(inspect(bytes, bytes, bytes.length)).toEqual({
		mime: "image/webp",
		width: 256,
		height: 128,
	});
	bytes[26] = 1;
	bytes[29] = 2;
	expect(inspect(bytes, bytes, bytes.length)).toMatchObject({
		width: 65792,
		height: 131200,
	});
});

it("matches the native-scale preview for a graded, rotated reference photograph", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const bytes = readFileSync("tests/fixtures/photo/astronaut.png");
	const a = await importMedia(f.s, source(bytes));
	const photo = layer(a.id);
	const preview = await renderPhoto(decodePhoto(bytes), referenceGrade);
	const file = await exportImage(
		f.s,
		{
			schemaVersion: 1,
			name: "Reference",
			layers: [
				{
					...photo,
					content: { kind: "media", assetId: a.id, photo: referenceGrade },
				},
			],
		},
		{ ...settings, width: preview.width, height: preview.height },
	);
	const decoded = decodePhoto(file.bytes);
	expect([decoded.width, decoded.height]).toEqual([
		preview.width,
		preview.height,
	]);
	expect(Buffer.compare(decoded.data, preview.data)).toBe(0);
});
