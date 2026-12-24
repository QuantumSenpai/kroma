import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { encodePng } from "../../packages/offline/encode-png.ts";
import type { Compressor, ImageFile } from "../../packages/offline/export.ts";
import { active, check } from "../../packages/offline/storage.ts";
import { Asset } from "expo-media-library";
import type { Session } from "../../packages/offline/workspace.ts";
import { stageOutput } from "./stage.ts";

function staged<T>(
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
) {
	session.valid();
	check(["png", "jpg", "webp"].includes(image.extension), "invalid extension");
	return staged(image.bytes, image.extension, signal, async (uri) => {
		session.valid();
		return (await Asset.create(uri)).id;
	});
}

export const compressAndroid: Compressor = async (image, format, signal) => {
	const png = await encodePng(image, signal);
	return staged(png, "png", signal, async (uri) => {
		const context = ImageManipulator.manipulate(uri);
		try {
			const ref = await context.renderAsync();
			try {
				active(signal);
				const result = await ref.saveAsync({
					compress: 0.95,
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
