import { signed, signature } from "../apps/mobile/collage.ts";
import { expect, test } from "vitest";
import { fixture } from "./fixture.ts";
import { chart, testPng } from "./photo-fixture.ts";
import { createPhoto, media, designSize } from "../apps/mobile/project.ts";
import {
	composePage,
	collections,
	fitsWhole,
	currentFamily,
	families,
	withGrade,
} from "../apps/mobile/designs.ts";
import { layoutText } from "../packages/offline/graphics/text.ts";
import { frameSpec, sceneExportSpec } from "../apps/mobile/frames.ts";
import { Projects } from "../packages/offline/projects.ts";
import { ProjectDocument } from "../packages/contracts/media.ts";
import { renderPage } from "../packages/offline/graphics/render.ts";
import { writeFile } from "node:fs/promises";

test("six families, four slide styles, four destinations, two source directions and two lengths", async ({
	onTestFinished,
}) => {
	const { s, p, close, restart } = await fixture();
	onTestFinished(close);
	const seen = new Set<string>();
	let index = 0;
	for (const aspect of [1.5, 2 / 3]) {
		const width = Math.round(180 * aspect);
		const photo = await createPhoto(
			s,
			testPng(
				chart(width, 180, (x, y) => {
					const u = x / width,
						v = y / 180;
					if (v > 0.71 + 0.16 * Math.sin(6 * u)) return [18, 28, 51, 255];
					if (v > 0.52 + 0.12 * Math.cos(7 * u)) return [135, 70, 63, 255];
					if (Math.hypot(x - width * 0.36, y - 62) < 29)
						return [255, 227, 166, 255];
					return [60 + 190 * v, 99 + 75 * v, 186 - 90 * v, 255];
				}),
			),
			"Untitled",
		);
		for (const slide of [0, 1, 2, 3] as const)
			for (const long of [false, true])
				for (const size of [0, 1, 2, 3])
					for (const family of families) {
						const opts = {
							slide,
							size,
							aspect,
							focus: { x: 0.42, y: 0.44 },
							fit: false,
							color: "#c5ad96",
							title: long
								? "Where the light falls\nacross the hills"
								: collections[family][1],
							caption: long
								? "A walk along the western ridge"
								: collections[family][2],
						};
						const poster = composePage(photo.document, family, opts);
						for (const n of poster.scene?.nodes ?? [])
							if (n.paint.kind === "layer" && n.paint.type)
								seen.add(n.paint.type.font);
						const marked = signed(poster);
						expect(signature(marked)).toBe("Kyzenn");
						expect(frameSpec(marked)?.nodes?.at(-1)?.kind).toBe("text");

						expect(
							ProjectDocument.parse(JSON.parse(JSON.stringify(poster))),
						).toEqual(poster);
						expect(currentFamily(poster)).toBe(family);
						expect(designSize(poster)).toBe(size);
						expect(Math.min(poster.canvas!.width, poster.canvas!.height)).toBe(
							1080,
						);
						expect(
							frameSpec(poster)?.nodes?.some((n) => n.kind === "text"),
						).toBe(true);
						expect(sceneExportSpec(marked)).toMatchObject({
							width: poster.canvas!.width,
							height: poster.canvas!.height,
							assetId: media(poster).assetId,
							assets: [media(poster).assetId],
						});
						expect(
							sceneExportSpec(marked)?.nodes.some((n) => n.kind === "text"),
						).toBe(true);
						expect(
							poster.layers
								.filter((l) => l.content.kind === "text")
								.map((l) => l.content.kind === "text" && l.content.text),
						).toEqual([opts.title, opts.caption]);
						if (
							process.env.KROMA_SHEETS &&
							size === 1 &&
							aspect === 1.5 &&
							!long
						) {
							const image = await renderPage(
								s,
								poster,
								poster.scene!.pages[0]!.id,
							);
							await writeFile(
								process.env.KROMA_SHEETS + "/tile" + index + ".png",
								testPng(image),
							);
						}
						index++;
					}
	}
	expect(index).toBe(384);
	const state = await createPhoto(
		s,
		testPng(chart(32, 32, () => [40, 40, 40, 255])),
		"Untitled",
	);
	const opts = {
		size: 0,
		aspect: 1,
		focus: { x: 1, y: 0.5 },
		fit: false,
		color: "#ffffee",
		title: "A",
		caption: "",
	};
	const page = composePage(state.document, "Contact Sheet", opts);
	expect(fitsWhole(page)).toBe(false);
	const whole = composePage(state.document, "Contact Sheet", {
		...opts,
		fit: true,
	});
	for (const font of ["dmserifdisplay", "bebasneue", "manrope", "spacegrotesk"])
		expect(seen.has(font)).toBe(true);
	expect(fitsWhole(ProjectDocument.parse(whole))).toBe(true);
	expect(page.layers.filter((l) => l.content.kind === "text")).toHaveLength(1);
	for (const text of ["⭐", "W".repeat(4100)])
		expect(() =>
			composePage(state.document, "Signal", { ...opts, title: text }),
		).toThrow();
	const narrow = composePage(state.document, "Margin", {
		...opts,
		slide: 1,
		title: "Crossing the mountains",
	});
	const headline = narrow.scene!.nodes.find(
		(n) => n.paint.kind === "layer" && n.paint.type,
	)!;
	if (headline.paint.kind !== "layer" || !headline.paint.type)
		throw Error("Missing headline");
	const lines = layoutText(
		"Crossing the mountains",
		headline.paint.type,
		headline.width,
		headline.height,
	).lines;
	expect(
		lines.map((line) => line.glyphs.map((g) => g.char).join("")).join(" "),
	).toBe("Crossing the mountains");
	expect(sceneExportSpec(page)?.nodes.length).toBeGreaterThan(0);
	expect(sceneExportSpec(page)?.assets).toContain(media(page).assetId);
	const masked = {
		...page,
		scene: {
			...page.scene!,
			nodes: page.scene!.nodes.map((n, i) =>
				i === 0 ? { ...n, mask: "ellipse" as const } : n,
			),
		},
	};
	expect(sceneExportSpec(masked)).toBeUndefined();
	const legacy = {
		...page,
		layers: page.layers.map((l, i) =>
			i === 0 && l.content.kind === "media"
				? {
						...l,
						content: {
							...l.content,
							photo: {
								...l.content.photo,
								version: 1 as const,
								detail: { blur: 1 },
							},
						},
					}
				: l,
		),
	};
	expect(sceneExportSpec(legacy)).toBeUndefined();
	const changed = withGrade(page, { version: 1, light: { exposure: 1 } });
	expect(
		changed.layers.filter(
			(l) =>
				l.content.kind === "media" && l.content.photo?.light?.exposure === 1,
		),
	).toHaveLength(4);
	const updated = await p.update(state.id, state.revision, changed);
	const reopened = new Projects(await restart());
	expect((await reopened.open(state.id)).document).toEqual(changed);
	const undo = await reopened.step(state.id, updated.revision, "undo");
	expect(media(undo.document).recipe).toEqual({ version: 1 });
	expect(undo.document.scene).toBeUndefined();
}, 60000);

import { regions, score } from "../apps/mobile/recommend.ts";
import { suggest } from "../packages/offline/styles/auto.ts";
import { previewLook } from "../packages/offline/styles/preset.ts";
test("offline ranking responds to detail, transparency, orientation and user focus", async ({
	onTestFinished,
}) => {
	const { s, close } = await fixture();
	onTestFinished(close);
	const image = (right: boolean) =>
		chart(80, 80, (x, y) =>
			(right ? 79 - x : x) < 24 && (x + y) % 2
				? [0, 0, 0, 255]
				: [255, 255, 255, 255],
		);
	for (const right of [true, false]) {
		const features = regions(image(right));
		expect(features.focus.x > 0.5).toBe(right);
		const best = features.anchor(1, 1, features.focus, false);
		expect(best.corner.x).toBe(right ? 0 : 1);
		expect(best.contrast).toBeGreaterThanOrEqual(4.5);
		expect(best.backing).toBe(false);
	}
	const page = (await createPhoto(s, testPng(image(false)), "Untitled"))
		.document;
	const ranks = new Set<string>();
	for (const sample of [
		image(false),
		chart(40, 60, () => [0, 0, 0, 255]),
		chart(40, 60, () => [255, 255, 255, 255]),
		chart(40, 60, () => [255, 0, 0, 255]),
		chart(60, 40, (x, y) => [((x + y) % 2) * 255, 0, 0, x < 4 ? 0 : 255]),
	]) {
		const detail = regions(sample);
		const info = suggest(sample, {
			purpose: "portfolio",
			width: 540,
			height: 675,
		});
		const { aspect, median } = info.stats;
		const point = { x: 0.99, y: 0.3 };
		const anchor = detail.anchor(aspect, 0.8, point, false);
		const ranked = families
			.map((name) => {
				const poster = composePage(page, name, {
					size: 1,
					aspect,
					focus: point,
					fit: false,
					color: "#fcba00",
					title: "Hi",
					caption: "",
					...anchor,
				});
				const crop = poster.layers.filter((l) => l.content.kind === "media")[1]!
					.content;
				expect(
					crop.kind === "media" &&
						crop.photo!.geometry!.crop!.x + crop.photo!.geometry!.crop!.width,
				).toBeGreaterThanOrEqual(point.x);
				return {
					name,
					...score(
						poster,
						name,
						point,
						anchor,
						1,
						"portfolio",
						median,
						false,
						aspect,
					),
				};
			})
			.sort((a, b) => b.score - a.score);
		expect(ranked.every((r) => r.score <= 1 && r.score > 0 && r.reason)).toBe(
			true,
		);
		ranks.add(ranked.map((r) => r.name).join());
		const base = media(page).recipe;
		const a = previewLook(base, info.suggestions[0]!.pack.preset, 0.7);
		previewLook(base, info.suggestions[1]!.pack.preset);
		expect(previewLook(base, info.suggestions[0]!.pack.preset, 0.7)).toEqual(a);
	}
	expect(ranks.size).toBeGreaterThan(1);
	const flat = chart(48, 32, () => [50, 80, 115, 255]);
	expect(regions(flat).uncertain).toBe(true);
	expect(
		suggest(
			{ ...flat, orientation: 6 },
			{ purpose: "launch", width: 540, height: 540 },
		).stats.aspect,
	).toBeCloseTo(2 / 3);
});
