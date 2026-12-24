// Test fixtures only. Keep production export outside this phase.
import { writeFileSync } from "node:fs";
import { fixture, source } from "../tests/fixture.ts";
import { artwork } from "../tests/graphics-probe.ts";
import { landscape } from "../tests/graphics-reference.ts";
import { testPng } from "../tests/photo-fixture.ts";
import { importMedia } from "../packages/offline/media.ts";
import { renderPage } from "../packages/offline/graphics/render.ts";

const f = await fixture();
try {
	const a = await importMedia(f.s, source(landscape()));
	const doc = artwork(a.id, true);
	const times = [];
	for (let i = 0; i < 11; i++) {
		const start = performance.now();
		for (const [index, page] of doc.scene!.pages.entries()) {
			const image = await renderPage(f.s, doc, page.id);
			if (!i)
				writeFileSync(
					"docs/verification/graphics/" +
						(index ? "ridge" : "afterlight") +
						".png",
					testPng(image),
				);
		}
		times.push(performance.now() - start);
	}
	const cold = times.shift();
	times.sort((a, b) => a - b);
	console.log({
		cold,
		p50: times[4],
		p95: times[9],
		maxRSSKiB: process.resourceUsage().maxRSS,
	});
} finally {
	await f.close();
}
