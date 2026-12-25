import { mkdir, writeFile } from "node:fs/promises";
import { pieces } from "../apps/mobile/mark.ts";
import { encodePng } from "../packages/offline/encode-png.ts";

// The adaptive mask's 66 dp central circle contains all four mark corners.
for (const name of ["icon", "foreground", "mono"]) {
	const width = 1024,
		unit = name === "icon" ? 80 : 54;
	const data = new Uint8Array(width * width * 4);
	const color = name === "mono" ? [255, 255, 255, 255] : [23, 16, 43, 255];
	if (name === "icon")
		for (let i = 0; i < data.length; i += 4) data.set([192, 180, 255, 255], i);
	for (const [x, y, w, h] of pieces) {
		const left = 512 + unit * (x - 3.5),
			top = 512 + unit * (y - 4.5);
		for (let row = top; row < top + h * unit; row++)
			for (let col = left; col < left + w * unit; col++)
				data.set(
					x === 5.5 && name !== "mono" ? [255, 255, 255, 255] : color,
					4 * (row * width + col),
				);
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
  <path android:fillColor="#B9AEFF" android:pathData="${path}" />
</vector>
`,
);
