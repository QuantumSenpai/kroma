import { chart, testPng } from "./photo-fixture.ts";
import { fixture } from "./fixture.ts";
import { landscape } from "./graphics-reference.ts";
import { reference } from "./styles-probe.ts";
export function lighting() {
	return {
		dark: chart(128, 48, (x) => [x >> 1, x >> 1, x >> 1, 255]),
		bright: chart(48, 128, (_, y) => [
			192 + (y >> 1),
			192 + (y >> 1),
			192 + (y >> 1),
			255,
		]),
		mixed: chart(128, 128, (x, y) =>
			x < 86 ? [175, 125 + y / 4, 60, 255] : [68, 102, 180, 255],
		),
		contrast: chart(128, 64, (x) =>
			x < 64
				? [x >> 1, x >> 1, x >> 1, 255]
				: [192 + (x >> 1), 192 + (x >> 1), 192 + (x >> 1), 255],
		),
	};
}
export const ratios = [
	[480, 480],
	[480, 600],
	[432, 768],
	[768, 432],
] as const;

export async function styleReference() {
	const f = await fixture();
	try {
		const bytes = landscape();
		const charts = Object.values(lighting()).map((image) => [
			...testPng(image),
		]);
		return { bytes: [...bytes], ref: await reference(f.s, bytes, charts) };
	} finally {
		await f.close();
	}
}
