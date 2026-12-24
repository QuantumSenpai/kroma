import type { Cube } from "../../contracts/photo.ts";
import { clip, type RGB } from "./colour.ts";

// Validated encoded sRGB grid. Red varies fastest, then green, then blue.
export function applyCube(rgb: RGB, cube: Cube) {
	const { size: n, min, max, intensity, values } = cube;
	const r = clip((rgb[0] - min[0]) / (max[0] - min[0])) * (n - 1);
	const g = clip((rgb[1] - min[1]) / (max[1] - min[1])) * (n - 1);
	const b = clip((rgb[2] - min[2]) / (max[2] - min[2])) * (n - 1);
	const x = Math.min(n - 2, Math.floor(r)),
		y = Math.min(n - 2, Math.floor(g)),
		z = Math.min(n - 2, Math.floor(b));
	const base = x + n * (y + n * z);
	const out: RGB = [0, 0, 0];
	for (let k = 0; k < 2; k++)
		for (let j = 0; j < 2; j++)
			for (let i = 0; i < 2; i++) {
				const v = values[base + i + n * (j + n * k)]!;
				const weight =
					(i ? r - x : 1 - (r - x)) *
					(j ? g - y : 1 - (g - y)) *
					(k ? b - z : 1 - (b - z));
				out[0] += v[0] * weight;
				out[1] += v[1] * weight;
				out[2] += v[2] * weight;
			}
	for (let c = 0; c < 3; c++)
		rgb[c] = rgb[c]! + (out[c]! - rgb[c]!) * intensity;
}
