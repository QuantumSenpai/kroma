// Test-only visual comparisons. The same synthetic original is used on all three hosts.
import { writeFileSync } from "node:fs";
import { fixture, source } from "../tests/fixture.ts";
import { landscape } from "../tests/graphics-reference.ts";
import { ratios } from "../tests/styles-fixture.ts";
import { customize } from "../tests/styles-probe.ts";
import { testPng } from "../tests/photo-fixture.ts";
import { importMedia } from "../packages/offline/media.ts";
import { renderPage } from "../packages/offline/graphics/render.ts";
import { decodePhoto } from "../packages/offline/photo/decode.ts";
import { suggest } from "../packages/offline/styles/auto.ts";
import { compose } from "../packages/offline/styles/template.ts";
import { previewLook } from "../packages/offline/styles/preset.ts";

const f = await fixture();
try {
	const bytes = landscape(),
		image = decodePhoto(bytes);
	const { id: photo } = await importMedia(f.s, source(bytes));
	const titles = [
		"Where dusk begins",
		"The last light above the clouds",
		"A field guide to finding the last light above the clouds",
		"At the edge of daylight",
	];
	for (const [i, [width, height]] of ratios.entries()) {
		const { suggestions } = suggest(image, { width, height, purpose: "story" });
		const choice = suggestions[i === 2 || i === 3 ? 1 : 0]!.pack;
		const pack = i === 1 ? customize(choice) : choice;
		if (i === 1)
			writeFileSync(
				"docs/verification/styles/ridge.json",
				JSON.stringify(pack, null, 2) + "\n",
			);
		const { template, preset } = pack;
		const slots = {
			title: titles[i]!,
			caption: "RIDGE JOURNAL   /   05",
			photo,
		};
		for (const strength of i === 1
			? [0, preset.intensity]
			: [preset.intensity]) {
			const doc = await compose(
				f.s,
				template,
				slots,
				previewLook({ version: 1 }, preset, strength),
			);
			const out = await renderPage(f.s, doc, doc.scene!.pages[0]!.id);
			const name = !strength
				? "before"
				: ["square", "portrait", "story", "wide"][i];
			writeFileSync("docs/verification/styles/" + name + ".png", testPng(out));
		}
	}
	const times = [];
	for (let i = 0; i < 11; i++) {
		const start = performance.now();
		const { suggestions } = suggest(image, {
			width: 480,
			height: 600,
			purpose: "story",
		});
		for (const { pack } of suggestions) {
			const doc = await compose(
				f.s,
				pack.template,
				{ photo, title: titles[1]!, caption: "RIDGE JOURNAL   /   05" },
				previewLook({ version: 1 }, pack.preset),
			);
			await renderPage(f.s, doc, doc.scene!.pages[0]!.id);
		}
		times.push(performance.now() - start);
	}
	times.shift();
	times.sort((a, b) => a - b);
	console.log({
		p50: times[4],
		p95: times[9],
		peakRSSKiB: process.resourceUsage().maxRSS,
	});
} finally {
	await f.close();
}
