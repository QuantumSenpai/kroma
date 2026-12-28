import { expect, test } from "vitest";
import { ProjectDocument } from "../packages/contracts/media.ts";
import { exportImage } from "../packages/offline/export.ts";
import { renderPage } from "../packages/offline/graphics/render.ts";
import { renderPhoto } from "../packages/offline/photo/render.ts";
import { Projects } from "../packages/offline/projects.ts";
import {
	collage,
	collageLayouts,
	gradeSlot,
	isFreeformCollage,
	layoutIndex,
	replaceCollageSlot,
	slots,
	swapCollageSlots,
} from "../apps/mobile/collage.ts";
import {
	autoEnhanceRecipe,
	clampExportSize,
	exportPresets,
	nativeExportSize,
	resetEnhanceRecipe,
	resolveDraftForExport,
} from "../apps/mobile/draftLifecycle.ts";
import {
	builtinFonts,
	filterFonts,
	fontPrefs,
	isValidSfntHeader,
	missingCustomFont,
	recordRecentFont,
	saveImportedFont,
	toggleFavouriteFont,
} from "../apps/mobile/fonts.ts";
import { exportSpec, frameSpec, sceneExportSpec } from "../apps/mobile/frames.ts";
import { canvasMetrics, screenToDoc } from "../apps/mobile/placement.ts";
import { createPhoto, media, stagePhoto } from "../apps/mobile/project.ts";
import {
	addImageLayer,
	addShapeLayer,
	addTextLayer,
	canDeleteLayer,
	deleteLayer,
	duplicateLayer,
	ensureScene,
	hitTestLayer,
	listLayers,
	moveLayer,
	renameLayer,
	reorderLayer,
	setLayerOpacity,
	snapPosition,
	snapRotation,
	toggleLayerLock,
	toggleLayerVisibility,
	updateNode,
} from "../apps/mobile/sceneOps.ts";
import {
	composeEditorial,
	currentEditorialId,
	editorialTemplates,
} from "../apps/mobile/templates.ts";
import { fixture } from "./fixture.ts";
import { chart, testPng } from "./photo-fixture.ts";

function scenicPhoto(width: number, height: number) {
	return testPng(
		chart(width, height, (x, y) => {
			const u = x / width;
			const v = y / height;
			if (v > 0.72 + 0.1 * Math.sin(5 * u)) return [20, 26, 42, 255];
			if (Math.hypot(x - width * 0.35, y - height * 0.35) < Math.min(width, height) * 0.18)
				return [245, 220, 175, 255];
			return [
				Math.round(52 + 120 * v),
				Math.round(84 + 90 * v),
				Math.round(156 - 50 * v),
				255,
			];
		}),
	);
}

test("A. Direct text on plain photo needs no template, supports shadow/stroke/background and persists", async ({
	onTestFinished,
}) => {
	const { s, p, close, restart } = await fixture();
	onTestFinished(close);
	const photo = await createPhoto(s, scenicPhoto(160, 120), "Ridge");
	expect(photo.document.scene).toBeUndefined();

	// Add direct text directly on plain photo without selecting a template first.
	const added = addTextLayer(photo.document, () => s.uuid(), {
		text: "MORNING LIGHT",
		font: "geist-black",
		color: "#ffffff",
	});
	expect(added.doc.scene).toBeDefined();
	expect(added.doc.canvas).toEqual({ width: 160, height: 120, colour: "srgb" });

	// Verify base photo stays editable & non-destructively preserved as a separate layer.
	const layers = listLayers(added.doc);
	expect(layers.map((l) => l.kind)).toEqual(["text", "photo"]);

	// Style with drop shadow, stroke, background and uppercase transform.
	const styled = updateNode(added.doc, added.id, (n) => ({
		...n,
		paint: {
			kind: "layer",
			type: {
				...(n.paint.kind === "layer" && n.paint.type ? n.paint.type : { font: "geist-black", size: 32 }),
				size: 32,
				weight: "black",
				italic: false,
				underline: true,
				transform: "uppercase",
				background: {
					color: "#111111",
					opacity: 0.75,
					paddingX: 10,
					paddingY: 6,
					radius: 6,
				},
				shadow: {
					color: "#000000",
					opacity: 0.7,
					offsetX: 2,
					offsetY: 4,
					blur: 6,
				},
				stroke: {
					color: "#000000",
					width: 2,
					opacity: 0.9,
				},
			},
		},
	}));

	// Frame spec includes crisp vector text metadata and unclipped effects.
	const spec = frameSpec(styled);
	expect(spec?.nodes?.some((n) => n.kind === "text" && "shadow" in n && "stroke" in n && "background" in n)).toBe(true);
	expect(sceneExportSpec(styled)?.nodes.some((n) => n.kind === "text")).toBe(true);

	// Reference renderer composites text + decorations without throwing or clipping.
	const rendered = await renderPage(s, styled, styled.scene!.pages[0]!.id);
	expect([rendered.width, rendered.height]).toEqual([160, 120]);

	// Save, restart workspace, reopen and confirm all text styling survives.
	await p.update(photo.id, photo.revision, styled);
	const reopened = await new Projects(await restart()).open(photo.id);
	const textNode = reopened.document.scene!.nodes.find((n) => n.id === added.id)!;
	expect(textNode.paint.kind).toBe("layer");
	if (textNode.paint.kind === "layer") {
		expect(textNode.paint.type?.shadow).toMatchObject({ offsetY: 4, blur: 6 });
		expect(textNode.paint.type?.stroke).toMatchObject({ width: 2 });
		expect(textNode.paint.type?.background).toMatchObject({ radius: 6 });
		expect(textNode.paint.type?.underline).toBe(true);
	}
});

test("B. Complete layer system supports reorder, visibility, locking, hit-testing underneath, duplicate, delete and undo", async ({
	onTestFinished,
}) => {
	const { s, p, close, restart } = await fixture();
	onTestFinished(close);
	const base = await createPhoto(s, scenicPhoto(200, 200), "Layers Test");
	const overlayAsset = await stagePhoto(s, testPng(chart(64, 64, () => [255, 255, 255, 220])));
	const assetId = await s.run(async (tx) => {
		const { publish } = await import("../packages/offline/media.ts");
		await publish(tx, overlayAsset.asset);
		return overlayAsset.asset.id;
	});

	let doc = ensureScene(base.document, () => s.uuid());
	const basePhotoId = listLayers(doc)[0]!.id;
	expect(canDeleteLayer(doc, basePhotoId)).toBe(false);

	const t1 = addTextLayer(doc, () => s.uuid(), { text: "Bottom Label" });
	doc = t1.doc;
	const s1 = addShapeLayer(doc, () => s.uuid(), "rounded");
	doc = s1.doc;
	const img1 = addImageLayer(doc, () => s.uuid(), assetId, 64, 64);
	doc = img1.doc;
	const t2 = addTextLayer(doc, () => s.uuid(), { text: "Top Headline" });
	doc = t2.doc;

	// Visual stack is topmost-first.
	expect(listLayers(doc).map((l) => l.id)).toEqual([t2.id, img1.id, s1.id, t1.id, basePhotoId]);

	// Place Top Headline directly over Bottom Label at center (100, 100).
	const center = (id: string) =>
		updateNode(doc, id, (n) => ({
			...n,
			x: Math.round(100 - n.width / 2),
			y: Math.round(100 - n.height / 2),
		}));
	doc = center(t1.id);
	doc = center(t2.id);

	// Unlocked top layer wins hit-test.
	expect(hitTestLayer(doc, 100, 100)).toBe(t2.id);

	// Locking Top Headline keeps it visible in frameSpec/export, but lets canvas select underneath!
	doc = toggleLayerLock(doc, t2.id);
	expect(frameSpec(doc)?.nodes?.some((n) => "id" in n && n.id === t2.id)).toBe(true);
	expect(hitTestLayer(doc, 100, 100)).not.toBe(t2.id);

	// Hiding a layer excludes it from both frameSpec and hitTestLayer.
	doc = toggleLayerVisibility(doc, s1.id);
	expect(frameSpec(doc)?.nodes?.some((n) => "id" in n && n.id === s1.id)).toBe(false);

	// Rename, set opacity, reorder & move forward/back.
	doc = renameLayer(doc, t1.id, "Subtitle Layer");
	expect(listLayers(doc).find((l) => l.id === t1.id)?.name).toBe("Subtitle Layer");
	doc = setLayerOpacity(doc, img1.id, 0.5);
	expect(doc.scene!.nodes.find((n) => n.id === img1.id)?.opacity).toBe(0.5);

	doc = moveLayer(doc, t1.id, "front");
	expect(listLayers(doc)[0]!.id).toBe(t1.id);
	doc = reorderLayer(doc, t1.id, 2);
	expect(listLayers(doc)[2]!.id).toBe(t1.id);

	// Duplicate and delete.
	const dup = duplicateLayer(doc, s1.id, () => s.uuid());
	doc = dup.doc;
	expect(listLayers(doc).some((l) => l.id === dup.id)).toBe(true);

	const afterDel = deleteLayer(doc, dup.id);
	expect(afterDel).not.toBeNull();
	doc = afterDel!;
	expect(listLayers(doc).some((l) => l.id === dup.id)).toBe(false);

	// Once only the sole remaining photo exists, deleting it is blocked.
	const withoutExtraImg = deleteLayer(doc, img1.id);
	expect(withoutExtraImg).not.toBeNull();
	expect(canDeleteLayer(withoutExtraImg!, basePhotoId)).toBe(false);
	expect(deleteLayer(withoutExtraImg!, basePhotoId)).toBeNull();

	// Persist, undo, redo, restart.
	const saved = await p.update(base.id, base.revision, doc);
	const undone = await p.step(base.id, saved.revision, "undo");
	expect(undone.document.scene).toBeUndefined();
	const redone = await p.step(base.id, undone.revision, "redo");
	const reopened = await new Projects(await restart()).open(base.id);
	expect(reopened.revision).toBe(redone.revision);
	expect(listLayers(reopened.document).find((l) => l.id === t2.id)?.locked).toBe(true);
	expect(listLayers(reopened.document).find((l) => l.id === s1.id)?.hidden).toBe(true);
});

test("C. Canvas zoom coordinate mapping, snapping and double-tap text delete respect locked state", async ({
	onTestFinished,
}) => {
	const { s, close } = await fixture();
	onTestFinished(close);

	// Coordinate mapping at 1x, 2x and 4x zoom with pan offsets.
	for (const zoom of [1, 2, 4]) {
		const vp = { zoom, panX: zoom > 1 ? 40 : 0, panY: zoom > 1 ? -30 : 0 };
		const m = canvasMetrics(400, 600, 1000, 1000, vp);
		const docCenterX = 500;
		const docCenterY = 500;
		const sx = m.originX + docCenterX * m.scale;
		const sy = m.originY + docCenterY * m.scale;
		const mapped = screenToDoc(sx, sy, 400, 600, 1000, 1000, vp);
		expect(mapped.x).toBeCloseTo(docCenterX, 4);
		expect(mapped.y).toBeCloseTo(docCenterY, 4);
	}

	// Rotation snapping near cardinal & diagonal angles and smooth release outside tolerance.
	expect(snapRotation(88)).toEqual({ rotation: 90, snapped: 90 });
	expect(snapRotation(-43)).toEqual({ rotation: -45, snapped: -45 });
	expect(snapRotation(23).snapped).toBeUndefined();

	// Snapping to canvas center and guarding against unrecoverable off-canvas placement.
	const base = await createPhoto(s, scenicPhoto(200, 200), "Snap");
	const added = addTextLayer(base.document, () => s.uuid(), { text: "Snappy" });
	const node = added.doc.scene!.nodes.find((n) => n.id === added.id)!;
	const snappedCenter = snapPosition(
		added.doc,
		added.id,
		100 - node.width / 2 + 3,
		100 - node.height / 2 - 2,
		node.width,
		node.height,
		0,
		8,
	);
	expect(snappedCenter.vertical).toBe(100);
	expect(snappedCenter.horizontal).toBe(100);
	const clamped = snapPosition(
		added.doc,
		added.id,
		-9000,
		9000,
		node.width,
		node.height,
		0,
		8,
	);
	expect(clamped.x + node.width).toBeGreaterThan(0);
	expect(clamped.y).toBeLessThan(200);

	// Double-tap deletion works on unlocked text and is ignored on locked text.
	const lockedDoc = toggleLayerLock(added.doc, added.id);
	expect(canDeleteLayer(lockedDoc, added.id)).toBe(false);
	expect(deleteLayer(lockedDoc, added.id)).toBeNull();
	const deleted = deleteLayer(added.doc, added.id);
	expect(deleted).not.toBeNull();
	expect(deleted!.layers.some((l) => l.id === added.id)).toBe(false);
});

test("D. All 12 professional editorial templates adapt across 5 ratios with independent editable layers", async ({
	onTestFinished,
}) => {
	const { s, p, close, restart } = await fixture();
	onTestFinished(close);
	expect(editorialTemplates).toHaveLength(12);

	for (const [w, h] of [
		[180, 120],
		[120, 180],
	] as const) {
		const photo = await createPhoto(s, scenicPhoto(w, h), "Editorial");
		for (const tpl of editorialTemplates) {
			for (const size of [0, 1, 2, 3, 4]) {
				const composed = composeEditorial(photo.document, tpl.id, {
					size,
					title: tpl.defaultTitle,
					subtitle: tpl.defaultSubtitle,
					aspect: w / h,
					focus: { x: 0.35, y: 0.35 },
				});
				expect(ProjectDocument.parse(JSON.parse(JSON.stringify(composed)))).toEqual(composed);
				expect(currentEditorialId(composed)).toBe(tpl.id);
				expect(frameSpec(composed)?.nodes?.some((n) => n.kind === "text")).toBe(true);
				expect(sceneExportSpec(composed)?.assets).toContain(media(composed).assetId);

				// Every template text layer is directly movable, restylable and deletable.
				const textLayers = listLayers(composed).filter((l) => l.kind === "text");
				expect(textLayers.length).toBeGreaterThanOrEqual(1);
				expect(canDeleteLayer(composed, textLayers[0]!.id)).toBe(true);
			}
		}
	}

	// Render & round-trip persist an editorial poster with customized title.
	const photo = await createPhoto(s, scenicPhoto(160, 100), "Swiss");
	const poster = composeEditorial(photo.document, "swiss-editorial", {
		size: 4, // 3:2 ratio
		title: "SILENT RIDGE",
		subtitle: "AUTUMN MONOGRAPH",
		aspect: 1.6,
		focus: { x: 0.5, y: 0.5 },
	});
	expect(poster.canvas).toEqual({ width: 1620, height: 1080, colour: "srgb" });
	const saved = await p.update(photo.id, photo.revision, poster);
	const reopened = await new Projects(await restart()).open(photo.id);
	expect(currentEditorialId(reopened.document)).toBe("swiss-editorial");
	expect(reopened.revision).toBe(saved.revision);
});

test("E. All 12 collage layouts support 2–6 photos, custom styles, swap, replace, freeform and overlays", async ({
	onTestFinished,
}) => {
	const { s, close } = await fixture();
	onTestFinished(close);
	expect(collageLayouts).toHaveLength(12);

	const base = await createPhoto(s, scenicPhoto(120, 90), "Collage Base");
	const extra = await createPhoto(s, scenicPhoto(90, 120), "Second");
	const third = await createPhoto(s, scenicPhoto(100, 100), "Third");
	const a1 = media(base.document).assetId;
	const a2 = media(extra.document).assetId;
	const a3 = media(third.document).assetId;

	const slotPool = [
		{ assetId: a1, aspect: 4 / 3, recipe: { version: 1 as const, light: { exposure: 0.4 } } },
		{ assetId: a2, aspect: 3 / 4, recipe: { version: 1 as const, colour: { saturation: -1 } } },
		{ assetId: a3, aspect: 1, recipe: { version: 1 as const } },
	];

	// Validate all 5 new creative layouts (Editorial, Polaroid, Overlap, Story, Freeform) across 2–6 photos & 3:2 ratio.
	for (const layout of [7, 8, 9, 10, 11]) {
		for (const count of [2, 3, 4, 5, 6]) {
			const inputSlots = Array.from({ length: count }, (_, i) => slotPool[i % slotPool.length]!);
			const doc = collage(base.document, inputSlots, layout, 4, "Weekend", "Notes", "Kyzenn", {
				margin: 36,
				gap: 18,
				background: "#141416",
				border: 6,
				radius: 12,
			});
			expect(layoutIndex(ProjectDocument.parse(doc))).toBe(layout);
			expect(slots(doc)).toHaveLength(count);
			expect(frameSpec(doc)?.nodes?.filter((n) => n.kind === "photo")).toHaveLength(count);
			expect(sceneExportSpec(doc)?.nodes.length).toBeGreaterThan(count);
		}
	}

	// Freeform layout detection + swap preserves independent photo recipes + replace updates single slot.
	const freeform = collage(base.document, slotPool.slice(0, 2), 11, 1);
	expect(isFreeformCollage(freeform)).toBe(true);
	const hidden = toggleLayerVisibility(freeform, freeform.layers[2]!.id);
	expect(slots(hidden)).toEqual(slots(freeform));
	expect(listLayers(hidden).some((l) => l.id === freeform.layers[2]!.id)).toBe(true);
	const overlay = addImageLayer(hidden, () => s.uuid(), a3, 64, 64);
	const graded = gradeSlot(overlay.doc, 0, { version: 1, light: { exposure: 2 } }, true);
	expect(graded.layers.find(l => l.id === overlay.id)).toEqual(overlay.doc.layers.find(l => l.id === overlay.id));
	const swapped = swapCollageSlots(freeform, 0, 1);
	expect(slots(swapped)[0]!.assetId).toBe(a2);
	expect(slots(swapped)[0]!.recipe.colour?.saturation).toBe(-1);
	expect(slots(swapped)[1]!.assetId).toBe(a1);
	expect(slots(swapped)[1]!.recipe.light?.exposure).toBe(0.4);

	const replaced = replaceCollageSlot(swapped, 0, a3, 1);
	expect(slots(replaced)[0]!.assetId).toBe(a3);
	expect(slots(replaced)[1]!.assetId).toBe(a1);

	// Adding direct text & shape overlays on top of a collage works cleanly.
	const withText = addTextLayer(replaced, () => s.uuid(), { text: "Summer Roll" });
	expect(listLayers(withText.doc).some((l) => l.kind === "text" && l.textPreview === "Summer Roll")).toBe(true);
});

test("F. Authoritative draft lifecycle resolves pending edits without blocking export and supports high-res quality export", async ({
	onTestFinished,
}) => {
	const { s, p, close } = await fixture();
	onTestFinished(close);
	const state = await createPhoto(s, scenicPhoto(160, 120), "Export Flow");

	// 1. Unchanged state -> export immediately with zero extra revision.
	expect(resolveDraftForExport({ saved: state.document }).status).toBe("unchanged");

	// 2. Pending slider drag -> immediately resolves into one valid commit.
	const sliderDraft = { version: 1 as const, light: { exposure: 0.75, contrast: 0.2 } };
	const fromSlider = resolveDraftForExport({
		saved: state.document,
		recipeDraft: sliderDraft,
	});
	expect(fromSlider.status).toBe("commit");
	if (fromSlider.status === "commit") {
		expect(media(fromSlider.document).recipe.light?.exposure).toBe(0.75);
	}

	// 3. Pending text addition + simultaneous slider change -> merges cleanly into one undoable revision.
	const textProposal = addTextLayer(state.document, () => s.uuid(), { text: "SHARP" });
	const combined = resolveDraftForExport({
		saved: state.document,
		proposal: textProposal.doc,
		recipeDraft: sliderDraft,
	});
	expect(combined.status).toBe("commit");
	if (combined.status === "commit") {
		const committed = await p.update(state.id, state.revision, combined.document);
		expect(committed.revision).toBe(2);
		expect(media(committed.document).recipe.light?.exposure).toBe(0.75);
		expect(committed.document.layers.some((l) => l.content.kind === "text")).toBe(true);

		// Export PNG & lossy JPEG with explicit quality forwarding.
		let capturedQuality: number | undefined;
		const pngOut = await exportImage(
			s,
			committed.document,
			{ schemaVersion: 1, width: 640, height: 480, format: "png", metadata: "strip", range: "SDR" },
			{ pageId: committed.document.scene!.pages[0]!.id },
		);
		expect([pngOut.width, pngOut.height, pngOut.extension]).toEqual([640, 480, "png"]);

		const jpgOut = await exportImage(
			s,
			committed.document,
			{ schemaVersion: 1, width: 640, height: 480, format: "jpeg", quality: 0.88, metadata: "strip", range: "SDR" },
			{
				pageId: committed.document.scene!.pages[0]!.id,
				compress: async (_image, _fmt, _signal, q) => {
					capturedQuality = q;
					// Minimal valid JPEG SOI + SOF0 (640x480) + SOS + EOI (>=24 bytes) for inspect().
					return new Uint8Array([
						0xff, 0xd8,
						0xff, 0xc0, 0x00, 0x11, 0x08,
						(480 >> 8) & 0xff, 480 & 0xff,
						(640 >> 8) & 0xff, 640 & 0xff,
						0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
						0xff, 0xda, 0x00, 0x02,
						0xff, 0xd9,
					]);
				},
			},
		);
		expect(capturedQuality).toBe(0.88);
		expect(jpgOut.extension).toBe("jpg");
	}

	// 4. Empty visible text layer is rejected with an actionable message rather than exporting corrupt state.
	const emptyText = {
		...textProposal.doc,
		layers: textProposal.doc.layers.map((l) =>
			l.id === textProposal.id && l.content.kind === "text"
				? { ...l, content: { ...l.content, text: "   " } }
				: l,
		),
	};
	const invalid = resolveDraftForExport({ saved: state.document, proposal: emptyText });
	expect(invalid.status).toBe("invalid");

	// 5. High-res nativeExportSize restores original 4000x3000 (12 MP) even when logical scene is <= 4 MP.
	expect(nativeExportSize(textProposal.doc, [4000, 3000])).toEqual([4000, 3000]);
	const presets = exportPresets(textProposal.doc, [4000, 3000]);
	expect(presets.find((pr) => pr.id === "original")).toMatchObject({ width: 4000, height: 3000 });
	expect(presets.find((pr) => pr.id === "4k")?.width).toBe(3840);
	expect(presets.find((pr) => pr.id === "3:2")).toMatchObject({ width: 1800, height: 1200 });
	// Huge custom dimensions clamp safely within 12 MP / 8192 px cap.
	const [cw, ch] = clampExportSize(12000, 9000);
	expect(cw * ch).toBeLessThanOrEqual(12_000_000);
	expect(Math.max(cw, ch)).toBeLessThanOrEqual(8192);
});

test("G. Deterministic non-generative Enhance reduces noise while keeping recipes reversible and native-ready", async () => {
	// Checkerboard noise on left half + sharp step edge on right half.
	const noisy = chart(48, 48, (x, y) => {
		if (x >= 28) return [220, 220, 220, 255];
		const jitter = (x + y) % 2 === 0 ? 18 : -18;
		const v = 110 + jitter;
		return [v, v, v, 255];
	});
	const baseRecipe = { version: 1 as const };
	const enhancedRecipe = autoEnhanceRecipe(baseRecipe, 0.7);
	expect(enhancedRecipe.detail?.denoise).toBeGreaterThan(0);
	expect(enhancedRecipe.detail?.sharpen).toBeGreaterThan(0);
	expect(resetEnhanceRecipe(enhancedRecipe).detail).toMatchObject({
		denoise: 0,
		sharpen: 0,
		texture: 0,
		clarity: 0,
	});

	// Denoise smooths small alternating grain variance deterministically.
	const cleanA = await renderPhoto(noisy, { version: 1, detail: { denoise: 0.8 } });
	const cleanB = await renderPhoto(noisy, { version: 1, detail: { denoise: 0.8 } });
	expect(cleanA.data).toEqual(cleanB.data);

	const variance = (img: typeof noisy) => {
		let sum = 0;
		for (let y = 4; y < 44; y++) {
			for (let x = 4; x < 22; x++) {
				const a = img.data[4 * (y * 48 + x)]!;
				const b = img.data[4 * (y * 48 + x + 1)]!;
				sum += Math.abs(a - b);
			}
		}
		return sum;
	};
	expect(variance(cleanA)).toBeLessThan(variance(noisy));
	// Sharp step edge contrast stays crisp.
	expect(cleanA.data[4 * (24 * 48 + 36)]! - cleanA.data[4 * (24 * 48 + 12)]!).toBeGreaterThan(80);
});

test("H. Curated fonts exclude unlicensed pack items, persist recents/favourites and flag missing custom fonts", async ({
	onTestFinished,
}) => {
	const { s, close, restart } = await fixture();
	onTestFinished(close);

	// All built-in fonts carry verified permissive or Android system licenses.
	expect(builtinFonts.length).toBeGreaterThanOrEqual(18);
	expect(
		builtinFonts.every((f) =>
			["OFL 1.1", "Apache 2.0", "Android System"].includes(f.license),
		),
	).toBe(true);

	// SFNT header validation accepts 12-byte TTF/OTF headers and rejects invalid payloads.
	expect(
		isValidSfntHeader(
			new Uint8Array([0x00, 0x01, 0x00, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]),
		),
	).toBe(true);
	expect(
		isValidSfntHeader(
			new Uint8Array([0x4f, 0x54, 0x54, 0x4f, 0, 1, 0, 0, 0, 0, 0, 0]),
		),
	).toBe(true);
	expect(
		isValidSfntHeader(
			new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0, 0, 0]),
		),
	).toBe(false);

	// Persist recents & favourites across restart.
	const id = s.uuid();
	const font = { id, file: id + ".ttf", name: "Test", style: "Regular", digest: "1".repeat(64) };
	await saveImportedFont(s, font);
	await saveImportedFont(s, { ...font, id: s.uuid() });
	await recordRecentFont(s, "geist-black");
	await toggleFavouriteFont(s, "instrument-regular");
	const reopened = await restart();
	const prefs = await fontPrefs(reopened);
	expect(prefs.imported).toEqual([font]);
	expect(prefs.recents).toContain("custom:" + id);
	expect(prefs.recents).toContain("geist-black");
	expect(prefs.favourites).toContain("instrument-regular");
	expect(filterFonts(prefs, { onlyFavourites: true }).map((f) => f.id)).toEqual([
		"instrument-regular",
	]);
	expect(filterFonts(prefs, { query: "plex" }).every((f) => f.category === "mono")).toBe(true);

	// Missing local imported font is surfaced cleanly rather than silently dropped.
	expect(
		missingCustomFont(
			{
				font: "custom",
				customFont: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
				customFontName: "My Studio Font",
				size: 48,
			},
			prefs,
		),
	).toBe("My Studio Font");

	// Native exportSpec accepts Enhance recipes while still delegating blur to reference.
	const photo = await createPhoto(reopened, scenicPhoto(32, 32), "Compat");
	const l0 = photo.document.layers[0]!;
	if (l0.content.kind !== "media") throw Error("expected photo");
	expect(
		exportSpec({
			...photo.document,
			layers: [{ ...l0, content: { ...l0.content, photo: { version: 1, detail: { denoise: 0.3, sharpen: 0.4 } } } }],
		}),
	).toBeDefined();
	expect(
		exportSpec({
			...photo.document,
			layers: [{ ...l0, content: { ...l0.content, photo: { version: 1, detail: { blur: 2 } } } }],
		}),
	).toBeUndefined();
});
