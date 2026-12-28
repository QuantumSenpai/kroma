import { mkdir, writeFile } from "node:fs/promises";
import { markPaths, markPolygons, markViewBox } from "../apps/mobile/mark.ts";
import { encodePng } from "../packages/offline/encode-png.ts";

const BG: [number, number, number] = [10, 10, 10]; // #0A0A0A
const FG: [number, number, number] = [245, 245, 245]; // #F5F5F5
const MONO: [number, number, number] = [255, 255, 255]; // #FFFFFF

function insidePolygon(
	x: number,
	y: number,
	poly: readonly (readonly [number, number])[],
) {
	let inside = false;
	for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
		const [xi, yi] = poly[i]!;
		const [xj, yj] = poly[j]!;
		const intersects =
			yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
		if (intersects) inside = !inside;
	}
	return inside;
}

function hitMark(x: number, y: number) {
	for (const poly of markPolygons) {
		if (insidePolygon(x, y, poly)) return true;
	}
	return false;
}

// Render 4x4 supersampled anti-aliased raster of the monochrome Kroma mark.
function renderMark(
	size: number,
	scale: number,
	fill: [number, number, number],
	bg?: [number, number, number],
) {
	const data = new Uint8Array(size * size * 4);
	const half = size / 2;
	const inv = markViewBox / (size * scale);
	const sub = 4;
	const subStep = 1 / sub;
	const subStart = 0.5 / sub;
	const invSamples = 1 / (sub * sub);
	for (let row = 0; row < size; row++) {
		for (let col = 0; col < size; col++) {
			let hits = 0;
			for (let sy = 0; sy < sub; sy++) {
				const py = (row + subStart + sy * subStep - half) * inv + 50;
				if (py < 14 || py > 86) continue;
				for (let sx = 0; sx < sub; sx++) {
					const px = (col + subStart + sx * subStep - half) * inv + 50;
					if (px >= 23 && px <= 82 && hitMark(px, py)) hits++;
				}
			}
			const idx = 4 * (row * size + col);
			const cov = hits * invSamples;
			if (bg) {
				data[idx] = Math.round(bg[0] + (fill[0] - bg[0]) * cov);
				data[idx + 1] = Math.round(bg[1] + (fill[1] - bg[1]) * cov);
				data[idx + 2] = Math.round(bg[2] + (fill[2] - bg[2]) * cov);
				data[idx + 3] = 255;
			} else if (cov > 0) {
				data[idx] = fill[0];
				data[idx + 1] = fill[1];
				data[idx + 2] = fill[2];
				data[idx + 3] = Math.round(255 * cov);
			}
		}
	}
	return { data, width: size, height: size, space: "srgb" as const, orientation: 1 as const };
}

// Write editable vector source.
const paths = markPaths();
await writeFile(
	"apps/mobile/art/kroma-mark.svg",
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${markViewBox} ${markViewBox}" fill="none">
  <title>Kroma</title>
  <rect width="${markViewBox}" height="${markViewBox}" fill="#0A0A0A" />
${paths.map((d) => `  <path d="${d}" fill="#F5F5F5" />`).join("\n")}
</svg>
`,
);

// Legacy icon (full canvas), adaptive foreground (strictly inside 66/108 safe zone), monochrome themed icon.
const assets: readonly [string, number, [number, number, number], [number, number, number]?][] = [
	["icon", 0.72, FG, BG],
	["foreground", 0.54, FG, undefined],
	["mono", 0.54, MONO, undefined],
];
for (const [name, scale, fill, bg] of assets) {
	await writeFile(
		`apps/mobile/art/${name}.png`,
		await encodePng(renderMark(1024, scale, fill, bg)),
	);
}

// Android splash vector drawable (matches 108dp adaptive safe zone proportions).
const res = "apps/mobile/modules/kroma/android/src/main/res/drawable";
await mkdir(res, { recursive: true });
await writeFile(
	`${res}/kroma_mark.xml`,
	`<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="160" android:viewportHeight="160">
  <group android:translateX="30" android:translateY="30">
${paths.map((d) => `    <path android:fillColor="#F5F5F5" android:pathData="${d}" />`).join("\n")}
  </group>
</vector>
`,
);
await writeFile(
	`${res}/kroma_launch.xml`,
	`<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item><shape android:shape="rectangle"><solid android:color="#0A0A0A"/></shape></item>
  <item android:gravity="center" android:drawable="@drawable/kroma_mark" />
</layer-list>
`,
);
