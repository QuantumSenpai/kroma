import assert from "node:assert/strict";
import { fixture, source, layer } from "../tests/fixture.ts";
import { chart, testPng } from "../tests/photo-fixture.ts";
import { verifyAssetHash } from "../tests/recovery-probe.ts";
import { importMedia } from "../packages/offline/media.ts";
import { decodePhoto } from "../packages/offline/photo/decode.ts";
import { encodePng } from "../packages/offline/encode-png.ts";
import { exportImage, socialSizes } from "../packages/offline/export.ts";

const f = await fixture();
try {
	const original = chart(4000, 3000, (x, y) => [x >> 4, y >> 4, 128, x % 256]);
	const asset = await importMedia(f.s, source(testPng(original)));
	const doc = {
		schemaVersion: 1 as const,
		name: "Export reference",
		layers: [layer(asset.id)],
	};
	const controller = new AbortController();
	const encoding = encodePng(original, controller.signal);
	controller.abort();
	await assert.rejects(encoding, /cancelled/);
	for (const [width, height] of [
		[4000, 3000] as const,
		...Object.values(socialSizes),
	]) {
		const start = performance.now();
		const image = await exportImage(f.s, doc, {
			schemaVersion: 1,
			format: "png",
			width,
			height,
			range: "SDR",
			metadata: "strip",
		});
		const ms = performance.now() - start;
		const decoded = decodePhoto(image.bytes);
		assert.equal(decoded.width, width);
		assert.equal(decoded.height, height);
		if (width === 4000)
			assert.equal(Buffer.compare(original.data, decoded.data), 0);
		console.log({
			width,
			height,
			bytes: image.bytes.length,
			ms: Math.round(ms),
			peakRSSKiB: process.resourceUsage().maxRSS,
		});
	}
	await verifyAssetHash(f.s, asset.id, asset.info.digest);
	console.log("Original digest, full RGBA and cancellation passed");
} finally {
	await f.close();
}
