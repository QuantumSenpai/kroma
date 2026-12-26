import { mkdir, writeFile } from "node:fs/promises";
import { pieces } from "../apps/mobile/mark.ts";
import { encodePng } from "../packages/offline/encode-png.ts";

// Folded paper K. Both launcher layers use the same silhouette.
const facets = [
	[0, 0, 0, 9, 2.3, 6.5, "#11ae88"],
	[0, 0, 2.3, 1.9, 2.3, 6.5, "#95fbd1"],
	[2.3, 4.3, 7.7, 0.8, 4.55, 5.3, "#bce862"],
	[2.3, 4.3, 4.55, 5.3, 0, 9, "#32d58e"],
	[4.55, 5.3, 7.55, 9, 2.28, 7.15, "#29b8b2"],
	[2.28, 7.15, 7.55, 9, 4.05, 9, "#198787"],
] as const;
for (const name of ["icon", "foreground", "mono"]) {
	const width = 1024,
		unit = name === "icon" ? 76 : 52;
	const data = new Uint8Array(width * width * 4);
	if (name === "icon")
		for (let i = 0; i < data.length; i += 4) data.set([16, 33, 38, 255], i);
	for (const [ax, ay, bx, by, cx, cy, hex] of facets) {
		const rgb = name === "mono" ? 0xffffff : parseInt(hex.slice(1), 16);
		const color = [rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255];
		for (let row = 0; row < width; row++) {
			const y = (row - 512) / unit + 4.5;
			if (y < 0 || y > 9) continue;
			for (let col = 0; col < width; col++) {
				const x = (col - 512) / unit + 3.6;
				const a = (bx - ax) * (y - ay) - (by - ay) * (x - ax),
					b = (cx - bx) * (y - by) - (cy - by) * (x - bx),
					c = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
				if (Math.min(a, b, c) >= 0 || Math.max(a, b, c) <= 0)
					data.set(color, 4 * (row * width + col));
			}
		}
	}
	await writeFile(
		"apps/mobile/art/" + name + ".png",
		await encodePng({
			data,
			width,
			height: width,
			space: "srgb",
			orientation: 1,
		}),
	);
}
const res = "apps/mobile/modules/kroma/android/src/main/res/drawable";
await mkdir(res, { recursive: true });
const path = pieces
	.map(
		([x, y, w, h]) =>
			"M" + (6 + x) + " " + (5 + y) + "h" + w + "v" + h + "h-" + w + "z",
	)
	.join("");
await writeFile(
	res + "/kroma_mark.xml",
	`<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="144dp" android:height="144dp"
    android:viewportWidth="19" android:viewportHeight="19">
  <path android:fillColor="#50E3AA" android:pathData="${path}" />
</vector>
`,
);
