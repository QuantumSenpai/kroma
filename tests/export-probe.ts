import {
	exportImage,
	type Compressor,
	type ImageFile,
} from "../packages/offline/export.ts";
import { importMedia } from "../packages/offline/media.ts";
import type { Session, Workspaces } from "../packages/offline/workspace.ts";
import { bytesSource, verifyAssetHash } from "./recovery-probe.ts";

export async function exportProbe(
	spaces: Workspaces,
	bytes: number[],
	format: "png" | "jpeg" | "webp",
	compress: Compressor,
	save: (session: Session, image: ImageFile) => unknown,
) {
	const s = await spaces.open(await spaces.guest());
	const a = await importMedia(s, bytesSource(Uint8Array.from(bytes)));
	const image = await exportImage(
		s,
		{
			schemaVersion: 1,
			name: "Ramp",
			layers: [
				{
					id: s.uuid(),
					schemaVersion: 1,
					opacity: 1,
					edits: [],
					content: { kind: "media", assetId: a.id },
				},
			],
		},
		{
			schemaVersion: 1,
			width: a.info.width,
			height: a.info.height,
			format,
			range: "SDR",
			metadata: "strip",
		},
		{ compress },
	);
	await save(s, image);
	await verifyAssetHash(s, a.id, a.info.digest);
	return image.bytes.length;
}
