import { ProjectDocument } from "../packages/contracts/media.ts";
import { test, expect } from "vitest";
import { fixture } from "./fixture.ts";
import { chart, testPng } from "./photo-fixture.ts";
import { stagePhoto, media } from "../apps/mobile/project.ts";
import {
	collage,
	reframe,
	frameSettings,
	layouts,
	layoutIndex,
	gradeSlot,
	signature,
	slots,
	saveCollage,
	signed,
} from "../apps/mobile/collage.ts";
import { frameSpec, sceneExportSpec } from "../apps/mobile/frames.ts";
import { renderPage } from "../packages/offline/graphics/render.ts";
import { place } from "../apps/mobile/placement.ts";

test("multi-import is atomic, grades stay with slots, export and undo keep both assets", async ({
	onTestFinished,
}) => {
	const { s, p, close } = await fixture();
	onTestFinished(close);
	const input = (red: number) =>
		stagePhoto(s, testPng(chart(48, 32, () => [red, 0, 255 - red, 255])));
	const ctrl = new AbortController();
	ctrl.abort();
	await expect(
		saveCollage(s, [await input(12), await input(40)], ctrl.signal),
	).rejects.toThrow();
	expect(await p.list()).toHaveLength(0);
	expect(await s.run((tx) => tx.scan("asset/"))).toHaveLength(0);
	const signal = new AbortController().signal;
	const item = await saveCollage(s, [await input(255), await input(0)], signal);
	const doc = item.document;
	expect(signature(doc)).toBe("Kyzenn");
	expect(slots(doc)).toHaveLength(2);
	const box = doc.scene!.nodes.find((n) => n.id === doc.layers[2]!.id)!;
	const left = reframe(doc, 0, box, 0, 0, 2),
		right = reframe(doc, 0, box, 1, 1, 2);
	expect(left.layers[2]).not.toEqual(right.layers[2]);
	expect(frameSettings(right, 0, box)).toEqual({
		fit: false,
		x: 1,
		y: 1,
		zoom: 2,
	});
	expect(left.layers[3]).toEqual(doc.layers[3]);
	expect(slots(right)).toEqual(slots(doc));
	const whole = reframe(right, 0, box, 0, 0, 1, true);
	expect(whole.layers[2]?.content).toMatchObject({
		photo: slots(doc)[0]!.recipe,
	});
	expect(
		whole.scene!.nodes.find((n) => n.id === box.id)!.width,
	).toBeLessThanOrEqual(box.width);
	expect(sceneExportSpec(whole)?.assets).toEqual(
		expect.arrayContaining([media(whole).assetId]),
	);
	expect(
		frameSpec(whole)?.nodes?.filter((n) => n.kind === "photo"),
	).toHaveLength(2);
	expect(frameSpec(doc)?.nodes?.filter((n) => n.kind === "photo")).toHaveLength(
		2,
	);
	const result = await renderPage(
		s,
		doc,
		doc.scene!.pages[0]!.id,
		undefined,
		true,
	);
	expect([result.width, result.height]).toEqual([1080, 1350]);
	const pixel = (y: number) =>
		Array.from(
			result.data.slice((y * 1080 + 200) * 4, (y * 1080 + 200) * 4 + 4),
		);
	expect(pixel(150)).toEqual([255, 0, 0, 255]);
	expect(pixel(900)).toEqual([0, 0, 255, 255]);
	const grade = { version: 1 as const, light: { exposure: 1 } };
	const edited = gradeSlot(doc, 1, grade);
	expect(slots(edited).map((x) => x.recipe.light?.exposure)).toEqual([
		undefined,
		1,
	]);
	const synced = gradeSlot(edited, 1, grade, true);
	expect(slots(synced).map((x) => x.recipe.light?.exposure)).toEqual([1, 1]);
	const crops = (d: typeof doc) =>
		d.layers.map(
			(l) => l.content.kind === "media" && l.content.photo?.geometry,
		);
	expect(crops(synced)).toEqual(crops(doc));
	const next = await saveCollage(s, [await input(0)], signal, item);
	expect(slots(next.document)).toHaveLength(3);
	expect(await s.run((tx) => tx.scan("asset/"))).toHaveLength(2);
	expect(
		slots((await p.step(item.id, next.revision, "undo")).document),
	).toHaveLength(2);
	expect(await s.run((tx) => tx.scan("stage/"))).toHaveLength(0);
	for (let count = 2; count <= 6; count++)
		for (const i of layouts.keys())
			for (let size = 0; size < 4; size++) {
				const photos = Array.from(
					{ length: count },
					(_, i) => slots(edited)[i % 2]!,
				);
				const page = collage(
					doc,
					photos,
					i,
					size,
					"From here",
					"A weekend away",
				);
				expect(slots(page)).toHaveLength(count);
				expect(layoutIndex(ProjectDocument.parse(page))).toBe(i);
				const { scene, canvas } = page;
				if (!scene || !canvas) throw new Error("Expected a collage canvas");
				const visible = page.layers.slice(count, 2 * count);
				const boxes = scene.nodes.filter(
					(n) => !n.hidden && visible.some((l) => l.id === n.id),
				);
				expect(boxes).toHaveLength(count);
				for (const [j, b] of boxes.entries()) {
					expect(
						b.width > 0 &&
							b.height > 0 &&
							b.x >= 0 &&
							b.y >= 0 &&
							b.x + b.width <= canvas.width &&
							b.y + b.height <= canvas.height,
					).toBe(true);
					expect(
						boxes
							.slice(0, j)
							.some(
								(a) =>
									a.x < b.x + b.width &&
									b.x < a.x + a.width &&
									a.y < b.y + b.height &&
									b.y < a.y + a.height,
							),
					).toBe(false);
				}
				expect(
					frameSpec(page)?.nodes?.filter((n) => n.kind === "photo"),
				).toHaveLength(count);
				expect(sceneExportSpec(page)).toMatchObject({
					width: canvas.width,
					height: canvas.height,
				});
				expect(
					sceneExportSpec(page)?.nodes.filter((n) => n.kind === "photo"),
				).toHaveLength(count);
				expect(signature(signed(page, ""))).toBe("");
			}
	const n = doc.scene!.nodes.at(-1)!;
	const pos = place(n, 1080, 1350, 48, 540 - n.x - n.width / 2 + 4, 0, 8);
	expect(pos.vertical).toBe(540);
	expect(place(n, 1080, 1350, 48, -2000, -2000, 8).x).toBe(0);
});
