import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { encodePng } from "../../packages/offline/encode-png.ts";
import type { Compressor, ImageFile } from "../../packages/offline/export.ts";
import { active, check } from "../../packages/offline/storage.ts";
import { Asset } from "expo-media-library";
import type { Session } from "../../packages/offline/workspace.ts";
import { galleryName, stageOutput } from "./stage.ts";

export function staged<T>(
	bytes: Uint8Array,
	extension: ImageFile["extension"],
	signal: AbortSignal | undefined,
	use: (uri: string) => Promise<T>,
) {
	const file = new File(Paths.cache, "kroma-" + randomUUID() + "." + extension);
	return stageOutput(file, Paths.availableDiskSpace, bytes, signal, use);
}

export async function saveGallery(
	session: Session,
	image: ImageFile,
	signal?: AbortSignal,
	title?: string,
) {
	session.valid();
	check(["png", "jpg", "webp"].includes(image.extension), "invalid extension");
	const id = randomUUID();
	const dir = new Directory(Paths.cache, "kroma-gallery-" + id);
	dir.create();
	try {
		const file = new File(dir, galleryName(image.extension, id, title));
		return await stageOutput(
			file,
			Paths.availableDiskSpace,
			image.bytes,
			signal,
			async (uri) => {
				session.valid();
				return (await Asset.create(uri)).id;
			},
		);
	} finally {
		if (dir.exists) dir.delete();
	}
}

export const compressAndroid: Compressor = async (
	image,
	format,
	signal,
	quality = 0.95,
) => {
	const png = await encodePng(image, signal);
	return staged(png, "png", signal, async (uri) => {
		const context = ImageManipulator.manipulate(uri);
		try {
			const ref = await context.renderAsync();
			try {
				active(signal);
				const result = await ref.saveAsync({
					compress: Math.max(0.5, Math.min(1, quality)),
					format: format === "jpeg" ? SaveFormat.JPEG : SaveFormat.WEBP,
				});
				const output = new File(result.uri);
				try {
					active(signal);
					return await output.bytes();
				} finally {
					if (output.exists) output.delete();
				}
			} finally {
				if ("release" in ref && typeof ref.release === "function")
					ref.release();
			}
		} finally {
			if ("release" in context && typeof context.release === "function")
				context.release();
		}
	});
};
