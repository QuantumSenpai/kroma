import { Deflate } from "pako";
import { dimensions, maxBytes, type Raster } from "./photo/decode.ts";
import { pngCrc } from "./png.ts";
import { active, check } from "./storage.ts";

export async function encodePng(image: Raster, signal?: AbortSignal) {
	const { width, height, data, pixelsPerMetre } = image;
	active(signal);
	dimensions(width, height);
	check(
		image.space === "srgb" &&
			image.orientation === 1 &&
			data.length === 4 * width * height,
		"invalid pixels",
	);
	const stride = width * 4 + 1;
	const rows = new Uint8Array(stride * Math.min(height, 32));
	const deflator = new Deflate({ level: 6 });
	let last = Date.now();
	for (let y = 0; y < height; y += 32) {
		const n = Math.min(height - y, 32);
		for (let r = 0; r < n; r++) {
			const start = (y + r) * width * 4;
			rows.set(data.subarray(start, start + width * 4), r * stride + 1);
		}
		check(
			deflator.push(rows.subarray(0, n * stride), y + n === height) &&
				!deflator.err,
			"PNG compression failed",
		);
		if (Date.now() - last >= 12) {
			await new Promise<void>((resolve) => setTimeout(resolve, 0));
			last = Date.now();
		}
		active(signal);
	}
	const compressed = deflator.result;
	const size =
		8 + 25 + 13 + (pixelsPerMetre ? 21 : 0) + 12 + compressed.length + 12;
	check(size <= maxBytes, "encoded budget");
	const out = new Uint8Array(size),
		view = new DataView(out.buffer);
	out.set([137, 80, 78, 71, 13, 10, 26, 10]);
	let offset = 8;
	function chunk(tag: string, body: Uint8Array) {
		view.setUint32(offset, body.length);
		for (let i = 0; i < 4; i++) out[offset + 4 + i] = tag.charCodeAt(i);
		out.set(body, offset + 8);
		const end = offset + 8 + body.length;
		view.setUint32(end, pngCrc(out.subarray(offset + 4, end)));
		offset = end + 4;
	}
	const header = new DataView(new ArrayBuffer(13));
	header.setUint32(0, width);
	header.setUint32(4, height);
	header.setUint8(8, 8);
	header.setUint8(9, 6);
	chunk("IHDR", new Uint8Array(header.buffer));
	chunk("sRGB", Uint8Array.of(0));
	if (pixelsPerMetre) {
		check(
			Number.isInteger(pixelsPerMetre) &&
				pixelsPerMetre > 0 &&
				pixelsPerMetre <= 1_000_000,
			"invalid density",
		);
		const phys = new DataView(new ArrayBuffer(9));
		phys.setUint32(0, pixelsPerMetre);
		phys.setUint32(4, pixelsPerMetre);
		phys.setUint8(8, 1);
		chunk("pHYs", new Uint8Array(phys.buffer));
	}
	chunk("IDAT", compressed);
	chunk("IEND", new Uint8Array());
	return out;
}
