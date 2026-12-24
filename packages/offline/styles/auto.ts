import { z } from "zod";
import { StylePack } from "../../contracts/media.ts";
import type { Template } from "../../contracts/media.ts";
import type { Theme } from "../../contracts/design.ts";
import { encoded, linear } from "../photo/colour.ts";
import { dimensions, type Raster } from "../photo/decode.ts";
import { check } from "../storage.ts";
import { contrast } from "./template.ts";

const channel = Float64Array.from({ length: 256 }, (_, i) => linear(i / 255));
export function analyze(source: Raster) {
	const { width, height, orientation, data } = source;
	dimensions(width, height);
	check(
		source.space === "srgb" &&
			data.length === width * height * 4 &&
			Number.isInteger(orientation) &&
			orientation >= 1 &&
			orientation <= 8,
		"invalid raster",
	);
	const histogram = new Float64Array(256),
		bins = new Float64Array(64);
	let total = 0,
		red = 0,
		blue = 0,
		chroma = 0,
		low = 0,
		high = 0;
	for (let i = 0; i < data.length; i += 4) {
		const r = data[i]!,
			g = data[i + 1]!,
			b = data[i + 2]!,
			weight = data[i + 3]!;
		if (!weight) continue;
		const luma = Math.round(
			255 *
				encoded(
					0.2126 * channel[r]! + 0.7152 * channel[g]! + 0.0722 * channel[b]!,
				),
		);
		histogram[luma] = histogram[luma]! + weight;
		const bin = (r >> 6) * 16 + (g >> 6) * 4 + (b >> 6);
		bins[bin] = bins[bin]! + weight;
		if (luma <= 2) low += weight;
		if (luma >= 253) high += weight;
		red += r * weight;
		blue += b * weight;
		chroma += (Math.max(r, g, b) - Math.min(r, g, b)) * weight;
		total += weight;
	}
	check(total, "empty image");
	function percentile(q: number) {
		let sum = 0;
		for (const [i, v] of histogram.entries()) {
			sum += v;
			if (sum >= q * total) return i;
		}
		return 255;
	}
	const dominant = bins.indexOf(Math.max(...bins));
	const aspect = orientation >= 5 ? height / width : width / height;
	return {
		aspect,
		orientation:
			aspect === 1 ? "square" : aspect > 1 ? "landscape" : "portrait",
		histogram: Array.from(histogram, (v) => v / total),
		distribution: Array.from(bins, (v) => v / total),
		dominant,
		median: percentile(0.5),
		spread: percentile(0.95) - percentile(0.05),
		low: low / total,
		high: high / total,
		warmth: (red - blue) / (255 * total),
		chroma: chroma / (255 * total),
	};
}

const options = z.strictObject({
	purpose: z.enum(["launch", "portfolio", "story"]),
	width: z.int().min(240).max(4096),
	height: z.int().min(240).max(4096),
	strength: z.number().min(0).max(1).optional(),
});
type Options = z.infer<typeof options>;
function layout(
	theme: Theme,
	firstPhoto: boolean,
	share: number,
	width: number,
	height: number,
): Template {
	const panels = [
		{ ref: "copy", weight: 100 - share },
		{ ref: "image", weight: share },
	];
	if (firstPhoto) panels.reverse();
	return {
		schemaVersion: 1,
		name: firstPhoto ? "Horizon" : "Dispatch",
		width,
		height,
		layers: [],
		design: {
			version: 1,
			theme,
			root: "frame",
			components: [
				{ id: "frame", kind: "split", axis: "adaptive", children: panels },
				{
					id: "copy",
					kind: "split",
					axis: "column",
					children: [
						{ ref: "stripe", weight: 2 },
						{ ref: "label", weight: 17 },
						{ ref: "heading", weight: 79 },
						{ ref: "stripe", weight: 2 },
					],
				},
				{
					id: "heading",
					kind: "text",
					slot: "title",
					align: firstPhoto ? "center" : "left",
				},
				{
					id: "label",
					kind: "text",
					slot: "caption",
					align: firstPhoto ? "center" : "left",
				},
				{ id: "stripe", kind: "rule" },
				{ id: "image", kind: "photo" },
			],
		},
	};
}
export function suggest(source: Raster, input: Options) {
	const { purpose, width, height, strength = 1 } = options.parse(input);
	check(width * height <= 4_000_000, "canvas budget");
	const stats = analyze(source);
	const {
		median,
		spread,
		low,
		high,
		warmth,
		chroma,
		dominant,
		aspect,
		orientation,
	} = stats;
	const stop = Math.max(
		-1.25,
		Math.min(1.25, Math.log2(0.18 / Math.max(0.01, channel[median]!))),
	);
	const target = width / height;
	const wide = target > 1;
	const share =
		(purpose === "portfolio" ? 56 : purpose === "launch" ? 43 : 49) +
		(aspect > target ? -2 : 2);
	const suggestions = [false, true].map((alternate) => {
		const factor = alternate ? 0.45 : 0.85;
		const exposure = (high > 0.01 ? Math.min(0.25, stop) : stop) * factor;
		const temperature =
			warmth === 0 ? 0 : -Math.max(-0.65, Math.min(0.65, warmth * 2)) * factor;
		const dark = alternate ? median >= 112 : median < 112;
		const accent = alternate
			? "#ff7d44"
			: dominant % 4 > Math.floor(dominant / 16)
				? "#6d97fc"
				: "#29a47d";
		const theme: Theme = {
			version: 1,
			palette: {
				version: 1,
				paper: dark ? "#141925" : "#fcf6e8",
				ink: dark ? "#fff8e9" : "#151824",
				accent,
			},
			heading: alternate ? "mono" : "display",
			body: alternate ? "display" : "mono",
			margin: alternate ? 0.055 : 0.04,
			gap: alternate ? 0.013 : 0.018,
			grain: alternate ? 0.06 : 0,
		};
		const photoShare = share + (alternate ? 3 : 0);
		const pack = StylePack.parse({
			schemaVersion: 1,
			template: layout(theme, alternate, photoShare, width, height),
			preset: {
				schemaVersion: 1,
				name: alternate ? "Quiet" : "Balance",
				intensity: strength,
				edits: [],
				look: {
					version: 1,
					light: {
						exposure,
						contrast: (spread > 180 ? -0.14 : 0.08) * factor,
						shadows: spread > 180 ? 0.3 * factor : 0,
						highlights: spread > 180 ? -0.35 * factor : 0,
						brightness: low > 0.01 ? 0.015 * factor : 0,
						whites:
							high > 0.01 && exposure > -1
								? -Math.min(1, 1 + exposure) * factor
								: 0,
					},
					colour: {
						temperature,
						saturation: (chroma < 0.2 ? 0.12 : -0.06) * factor,
						vibrance: 0.12 * factor,
					},
				},
			},
		});
		const reasons = [
			`Median ${median}/255, 5–95% span ${spread}. Exposure ${exposure.toFixed(2)} EV at full strength.`,
			`Near black ${(100 * low).toFixed(1)}%, near white ${(100 * high).toFixed(1)}%. ${spread > 180 ? "Compress" : "Separate"} tones.`,
			`Red minus blue ${warmth.toFixed(2)}, chroma ${chroma.toFixed(2)}. Temperature ${temperature.toFixed(2)}, text contrast ${contrast(theme.palette).toFixed(1)} to 1.`,
			`${orientation} source ${aspect.toFixed(2)} into ${target.toFixed(2)} for ${purpose}. Photo takes ${photoShare}% of the ${wide ? "row" : "column"} after spacing.`,
		];
		return { pack, reasons };
	});
	return { stats, suggestions };
}
