import { hexToBytes } from "@noble/hashes/utils.js";
import { inflate } from "pako";
import type { Typography } from "../../contracts/scene.ts";
import { faces, masks } from "./fonts/atlas.ts";

export type AtlasFont = keyof typeof faces;
type Face = {
	ascent: number;
	descent: number;
	glyphs: Record<string, number[]>;
	pairs: Record<string, number>;
};
const fonts: Record<AtlasFont, Face> = faces;
const pixels = inflate(hexToBytes(masks));

// Map extended scalable vector font IDs cleanly onto the closest local atlas metrics for reference layout/CPU rendering.
export function resolveAtlasFont(font: Typography["font"]): AtlasFont {
	if (font in fonts) return font as AtlasFont;
	switch (font) {
		case "geist-light":
		case "geist-medium":
		case "sans":
			return "regular";
		case "geist-black":
		case "sans-black":
			return "display";
		case "sans-condensed":
			return "bebasneue";
		case "instrument-regular":
		case "serif-classic":
			return "dmserifdisplay";
		case "mono-bold":
			return "mono";
		case "cursive":
			return "signature";
		default:
			return "regular";
	}
}

export function applyTextTransform(
	text: string,
	transform?: Typography["transform"],
) {
	if (transform === "uppercase") return text.toUpperCase();
	if (transform === "lowercase") return text.toLowerCase();
	return text;
}

export function layoutText(
	rawText: string,
	type: Typography,
	width: number,
	height: number,
) {
	const text = applyTextTransform(rawText, type.transform);
	const font = resolveAtlasFont(type.font);
	const { size, tracking = 0, lineHeight = 1.25, align = "left" } = type;
	const scale = size / 64,
		leading = size * lineHeight;
	const ascent = fonts[font].ascent * scale,
		descent = fonts[font].descent * scale;
	const fallback: AtlasFont = font === "display" ? "mono" : "display";
	const lines: {
		baseline: number;
		width: number;
		glyphs: { font: AtlasFont; char: string; x: number }[];
	}[] = [];
	let overflow = false,
		missing = 0;
	for (let paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
		if (font === "display" && !tracking)
			paragraph = paragraph.replace(/fi/g, "ﬁ").replace(/fl/g, "ﬂ");
		const chars = Array.from(
			paragraph,
			(char): { font: AtlasFont; char: string } => {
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

function rgbHex(hex: string): [number, number, number] {
	const bits = Number.parseInt(hex.slice(1), 16);
	return [(bits >> 16) & 255, (bits >> 8) & 255, bits & 255];
}

function blendPixel(
	data: Uint8Array,
	idx: number,
	color: readonly number[],
	alpha: number,
) {
	if (alpha <= 0) return;
	const a = Math.min(1, alpha);
	const b = data[idx + 3]! / 255;
	const out = a + b * (1 - a);
	if (out <= 0) return;
	for (let c = 0; c < 3; c++) {
		data[idx + c] = Math.round(
			(color[c]! * a + data[idx + c]! * b * (1 - a)) / out,
		);
	}
	data[idx + 3] = Math.round(out * 255);
}

function fillRoundedRect(
	data: Uint8Array,
	width: number,
	height: number,
	rx: number,
	ry: number,
	rw: number,
	rh: number,
	rad: number,
	color: readonly number[],
	opacity: number,
) {
	const r = Math.min(rad, rw / 2, rh / 2);
	const x0 = Math.max(0, Math.floor(rx));
	const y0 = Math.max(0, Math.floor(ry));
	const x1 = Math.min(width, Math.ceil(rx + rw));
	const y1 = Math.min(height, Math.ceil(ry + rh));
	for (let y = y0; y < y1; y++) {
		for (let x = x0; x < x1; x++) {
			const px = x + 0.5 - rx;
			const py = y + 0.5 - ry;
			let cov = 1;
			if (r > 0) {
				const dx = Math.max(0, Math.max(r - px, px - (rw - r)));
				const dy = Math.max(0, Math.max(r - py, py - (rh - r)));
				if (dx > 0 && dy > 0) {
					cov = Math.min(1, Math.max(0, 0.5 + (r - Math.hypot(dx, dy))));
				}
			}
			if (cov > 0) blendPixel(data, 4 * (y * width + x), color, opacity * cov);
		}
	}
}

function rasterizeGlyphAlpha(
	width: number,
	height: number,
	text: string,
	type: Typography,
	offsetX = 0,
	offsetY = 0,
) {
	const alpha = new Float32Array(width * height);
	const scale = type.size / 64;
	const samples = Math.min(4, Math.ceil(1 / scale));
	const layout = layoutText(text, type, width - offsetX * 2, height - offsetY * 2);
	for (const line of layout.lines) {
		if (line.baseline + offsetY > height + type.size) break;
		for (const g of line.glyphs) {
			const m = fonts[g.font].glyphs[g.char]!;
			const start = m[0]!,
				w = m[1]!,
				h = m[2]!,
				left = offsetX + g.x + m[3]! * scale,
				top = offsetY + line.baseline + m[4]! * scale;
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
					const a = sum / (samples * samples * 255);
					const idx = y * width + x;
					alpha[idx] = a + alpha[idx]! * (1 - a);
				}
			}
		}
		if (type.underline && line.width > 0) {
			const uy = Math.round(offsetY + line.baseline + Math.max(2, type.size * 0.08));
			const uh = Math.max(1, Math.round(type.size * 0.055));
			const startX =
				offsetX +
				(width - offsetX * 2 - line.width) *
					(type.align === "right" ? 1 : type.align === "center" ? 0.5 : 0);
			for (let y = Math.max(0, uy); y < Math.min(height, uy + uh); y++) {
				for (
					let x = Math.max(0, Math.floor(startX));
					x < Math.min(width, Math.ceil(startX + line.width));
					x++
				) {
					alpha[y * width + x] = 1;
				}
			}
		}
	}
	return alpha;
}

function boxBlurAlpha(src: Float32Array, width: number, height: number, radius: number) {
	const r = Math.min(24, Math.max(0, Math.round(radius)));
	if (r === 0) return src;
	const tmp = new Float32Array(width * height);
	const out = new Float32Array(width * height);
	const inv = 1 / (2 * r + 1);
	for (let y = 0; y < height; y++) {
		let sum = 0;
		for (let x = -r; x <= r; x++)
			sum += src[y * width + Math.max(0, Math.min(width - 1, x))]!;
		for (let x = 0; x < width; x++) {
			tmp[y * width + x] = sum * inv;
			sum +=
				src[y * width + Math.min(width - 1, x + r + 1)]! -
				src[y * width + Math.max(0, x - r)]!;
		}
	}
	for (let x = 0; x < width; x++) {
		let sum = 0;
		for (let y = -r; y <= r; y++)
			sum += tmp[Math.max(0, Math.min(height - 1, y)) * width + x]!;
		for (let y = 0; y < height; y++) {
			out[y * width + x] = sum * inv;
			sum +=
				tmp[Math.min(height - 1, y + r + 1) * width + x]! -
				tmp[Math.max(0, y - r) * width + x]!;
		}
	}
	return out;
}

export function textMask(
	data: Uint8Array,
	width: number,
	height: number,
	text: string,
	color: number[],
	type: Typography,
	padX = 0,
	padY = 0,
) {
	const hasDecor = !!(type.background || type.shadow || type.stroke || type.underline);
	if (!hasDecor && padX === 0 && padY === 0) {
		// Exact legacy bit-identical fast path for existing Phase 04/05/06/07 fixtures.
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
		return;
	}

	const boxW = width - padX * 2;
	const boxH = height - padY * 2;
	if (type.background && type.background.opacity > 0) {
		const bg = type.background;
		fillRoundedRect(
			data,
			width,
			height,
			padX - bg.paddingX,
			padY - bg.paddingY,
			boxW + bg.paddingX * 2,
			boxH + bg.paddingY * 2,
			bg.radius,
			rgbHex(bg.color),
			bg.opacity,
		);
	}

	const glyphAlpha = rasterizeGlyphAlpha(width, height, text, type, padX, padY);

	if (type.shadow && type.shadow.opacity > 0) {
		const sh = type.shadow;
		const blurred =
			sh.blur > 0 ? boxBlurAlpha(glyphAlpha, width, height, sh.blur * 0.5) : glyphAlpha;
		const shRgb = rgbHex(sh.color);
		const ox = Math.round(sh.offsetX);
		const oy = Math.round(sh.offsetY);
		for (let y = 0; y < height; y++) {
			const sy = y - oy;
			if (sy < 0 || sy >= height) continue;
			for (let x = 0; x < width; x++) {
				const sx = x - ox;
				if (sx < 0 || sx >= width) continue;
				const a = blurred[sy * width + sx]! * sh.opacity;
				if (a > 0) blendPixel(data, 4 * (y * width + x), shRgb, a);
			}
		}
	}

	if (type.stroke && type.stroke.width > 0 && type.stroke.opacity > 0) {
		const st = type.stroke;
		const r = Math.min(16, Math.max(1, Math.ceil(st.width)));
		const stRgb = rgbHex(st.color);
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				let best = 0;
				for (let dy = -r; dy <= r; dy++) {
					const ny = y + dy;
					if (ny < 0 || ny >= height) continue;
					for (let dx = -r; dx <= r; dx++) {
						if (dx * dx + dy * dy > st.width * st.width) continue;
						const nx = x + dx;
						if (nx < 0 || nx >= width) continue;
						const v = glyphAlpha[ny * width + nx]!;
						if (v > best) best = v;
					}
				}
				if (best > 0)
					blendPixel(data, 4 * (y * width + x), stRgb, best * st.opacity);
			}
		}
	}

	for (let i = 0; i < glyphAlpha.length; i++) {
		const a = glyphAlpha[i]!;
		if (a > 0) blendPixel(data, i * 4, color, a);
	}
}
