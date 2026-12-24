import type { Compressor, ImageFile } from "../../packages/offline/export.ts";
import { active, check } from "../../packages/offline/storage.ts";
import type { Session } from "../../packages/offline/workspace.ts";

export const compressWeb: Compressor = async (
	{ width, height, data },
	format,
) => {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	try {
		const ctx = canvas.getContext("2d");
		check(ctx, "canvas unavailable");
		const pixels = ctx.createImageData(width, height);
		pixels.data.set(data);
		ctx.putImageData(pixels, 0, 0);
		const mime = "image/" + format;
		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, mime, 0.95),
		);
		check(blob?.type === mime, "encoder unavailable");
		return new Uint8Array(await blob.arrayBuffer());
	} finally {
		canvas.width = canvas.height = 0;
	}
};

export function downloadImage(
	session: Session,
	image: ImageFile,
	signal?: AbortSignal,
) {
	active(signal);
	session.valid();
	const link = document.createElement("a");
	link.download = "kroma." + image.extension;
	const url = URL.createObjectURL(
		new Blob([new Uint8Array(image.bytes)], { type: image.mime }),
	);
	try {
		link.href = url;
		link.click();
	} finally {
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
}
