import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { chart, chunk, testPng } from "./photo-fixture.ts";
import { check } from "../packages/offline/storage.ts";

const ramp = chart(256, 128, (x, y) => [
	x,
	2 * y,
	255 - x,
	y < 96 ? 255 : y < 112 ? x : 0,
]);
export const exportFixture = [
	...testPng(ramp, [chunk("tEXt", Buffer.from("GPS\0Synthetic location"))]),
];

export function portraitFixture() {
	return testPng(chart(1080, 1350, (x, y) => [x % 256, y >> 3, 120, 255]));
}

// Read the delivered file through a decoder independent of both platform encoders.
export function verifyFile(path: string, extension: string) {
	const bytes = readFileSync(path);
	check(
		!bytes.includes("Synthetic location") &&
			!bytes.includes("Exif\0\0") &&
			!bytes.includes("eXIf"),
		"metadata leaked",
	);
	const probe = JSON.parse(
		execFileSync(
			"ffprobe",
			[
				"-v",
				"error",
				"-show_entries",
				"stream=codec_name,width,height",
				"-of",
				"json",
				path,
			],
			{ encoding: "utf8" },
		),
	);
	const [info] = probe.streams;
	check(
		info.width === 256 &&
			info.height === 128 &&
			info.codec_name === (extension === "jpg" ? "mjpeg" : extension),
		"wrong dimensions or codec",
	);
	const rgba = execFileSync("ffmpeg", [
		"-v",
		"error",
		"-i",
		path,
		"-frames:v",
		"1",
		"-pix_fmt",
		"rgba",
		"-f",
		"rawvideo",
		"pipe:1",
	]);
	check(rgba.length === ramp.data.length, "incomplete pixels");
	let error = 0,
		count = 0;
	for (let i = 0; i < rgba.length; i += 4) {
		const a = ramp.data[i + 3]!;
		check(rgba[i + 3] === (extension === "jpg" ? 255 : a), "alpha mismatch");
		if (extension === "webp" && a < 255) continue;
		for (let c = 0; c < 3; c++) {
			const src = ramp.data[i + c]!;
			const target =
				extension === "jpg" ? Math.round((src * a) / 255 + 255 - a) : src;
			error += Math.abs(rgba[i + c]! - target);
			count++;
		}
	}
	check(error / count <= (extension === "png" ? 0 : 4), "colour mismatch");
	return { bytes: bytes.length, mae: error / count };
}
