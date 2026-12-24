import { chart, testPng } from "./photo-fixture.ts";
import { fixture, source } from "./fixture.ts";
import { importMedia } from "../packages/offline/media.ts";
import { artwork, measure, wrapDigest } from "./graphics-probe.ts";

export function landscape() {
	return testPng(
		chart(316, 246, (x, y) => {
			const t = y / 150;
			let c = [95 + 160 * t, 84 + 52 * t, 193 - 100 * t];
			if ((x - 209) ** 2 + (y - 99) ** 2 < 53 ** 2) c = [255, 230, 151];
			for (let i = 0; i < 4; i++) {
				const ridge =
					118 +
					i * 30 +
					29 * Math.sin(x / 54 + 2 * i) +
					13 * Math.cos(x / 21 + i) +
					4 * Math.sin(x / 7) +
					2 * Math.cos(x / 3);
				if (y > ridge)
					c = [
						[174, 77, 89],
						[98, 58, 107],
						[52, 45, 88],
						[28, 28, 55],
					][i]!;
			}
			return [...c.map(Math.round), 255];
		}),
	);
}
export async function graphicsReference() {
	const f = await fixture();
	try {
		const bytes = landscape(),
			a = await importMedia(f.s, source(bytes));
		return {
			bytes: [...bytes],
			ref: {
				wrap: wrapDigest(),
				poster: await measure(f.s, artwork(a.id)),
				series: await measure(f.s, artwork(a.id, true)),
				original: a.info.digest,
			},
		};
	} finally {
		await f.close();
	}
}
