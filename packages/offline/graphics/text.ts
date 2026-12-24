import { hexToBytes } from "@noble/hashes/utils.js";
import { inflate } from "pako";
import type { Typography } from "../../contracts/scene.ts";
import { faces, masks } from "./fonts/atlas.ts";

type Face = {
	ascent: number;
	descent: number;
	glyphs: Record<string, number[]>;
	pairs: Record<string, number>;
};
const fonts: Record<Typography["font"], Face> = faces;
const pixels = inflate(hexToBytes(masks));
export function layoutText(
	text: string,
	type: Typography,
	width: number,
	height: number,
) {
	const { font, size, tracking = 0, lineHeight = 1.25, align = "left" } = type;
	const scale = size / 64,
		leading = size * lineHeight;
	const ascent = fonts[font].ascent * scale,
		descent = fonts[font].descent * scale;
	const fallback: Typography["font"] = font === "display" ? "mono" : "display";
	const lines: {
		baseline: number;
		width: number;
		glyphs: { font: Typography["font"]; char: string; x: number }[];
	}[] = [];
	let overflow = false,
		missing = 0;
	for (let paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
		if (font === "display" && !tracking)
			paragraph = paragraph.replace(/fi/g, "ﬁ").replace(/fl/g, "ﬂ");
		const chars = Array.from(
			paragraph,
			(char): { font: Typography["font"]; char: string } => {
				if (fonts[font].glyphs[char]) return { font, char };
				if (fonts[fallback].glyphs[char]) return { font: fallback, char };
				missing++;
				return { font, char: "?" };
			},
		);
		let start = 0;
		do {
			let end = start,
				lastBreak = -1,
				length = 0,
				atBreak = 0;
			const glyphs = [];
			while (end < chars.length) {
				const current = chars[end]!,
					prev = chars[end - 1];
				const face = fonts[current.font];
				const kern =
					end > start && prev?.font === current.font
						? (face.pairs[prev.char + current.char] ?? 0)
						: 0;
				const x = length + (end === start ? 0 : tracking + kern * scale);
				const next = x + face.glyphs[current.char]![5]! * scale;
				if (current.char === " " && end > start) {
					lastBreak = end;
					atBreak = length;
				}
				if (next > width && end > start) break;
				glyphs.push({ ...current, x });
				length = next;
				end++;
			}
			if (end < chars.length && lastBreak >= 0) {
				glyphs.length = lastBreak - start;
				end = lastBreak + 1;
				length = atBreak;
			}
			const offset =
				(width - length) *
				(align === "right" ? 1 : align === "center" ? 0.5 : 0);
			for (const g of glyphs) g.x += offset;
			const baseline = lines.length * leading + ascent;
			if (baseline + descent > height || length > width) overflow = true;
			lines.push({ baseline, width: length, glyphs });
			start = end;
		} while (start < chars.length);
	}
	return { lines, ascent, descent, overflow, missing };
}

export function textMask(
	data: Uint8Array,
	width: number,
	height: number,
	text: string,
	color: number[],
	type: Typography,
) {
	const scale = type.size / 64,
		samples = Math.min(4, Math.ceil(1 / scale));
	for (const line of layoutText(text, type, width, height).lines) {
		if (line.baseline > height + type.size) break;
		for (const g of line.glyphs) {
			const m = fonts[g.font].glyphs[g.char]!;
			const start = m[0]!,
				w = m[1]!,
				h = m[2]!,
				left = g.x + m[3]! * scale,
				top = line.baseline + m[4]! * scale;
			for (
				let y = Math.max(0, Math.floor(top));
				y < Math.min(height, top + h * scale);
				y++
			) {
				for (
					let x = Math.max(0, Math.floor(left));
					x < Math.min(width, left + w * scale);
					x++
				) {
					let sum = 0;
					for (let j = 0; j < samples; j++) {
						const sy = Math.floor((y + (j + 0.5) / samples - top) / scale);
						if (sy < 0 || sy >= h) continue;
						for (let k = 0; k < samples; k++) {
							const sx = Math.floor((x + (k + 0.5) / samples - left) / scale);
							if (sx >= 0 && sx < w) sum += pixels[start + sy * w + sx]!;
						}
					}
					const a = sum / (samples * samples);
					const i = 4 * (y * width + x);
					data.set(color, i);
					data[i + 3] = Math.round(a + data[i + 3]! * (1 - a / 255));
				}
			}
		}
	}
}
