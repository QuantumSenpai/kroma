import { saveCollage, slots, type InputPhoto } from "./collage.ts";
import type { State } from "../../packages/offline/projects.ts";
import type { ImagePickerAsset } from "expo-image-picker";
import { File } from "expo-file-system";
import { launchImageLibraryAsync } from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { dimensions, maxBytes } from "../../packages/offline/photo/decode.ts";
import { check } from "../../packages/offline/storage.ts";
import type { Session } from "../../packages/offline/workspace.ts";
import {
	stagePhoto,
	workingPng,
	photoProject,
	discard,
	resolvePhoto,
} from "./project.ts";

import { engine } from "./native.ts";
import {
	descriptor,
	chunkSize,
	removeStage,
} from "../../packages/offline/media.ts";
import { active, encode } from "../../packages/offline/storage.ts";

export async function pickPhoto(
	session: Session,
	pending: (uri: string) => void,
	signal: AbortSignal,
	item?: State,
) {
	const limit = item ? 6 - Math.max(1, slots(item.document).length) : 6;
	check(limit > 0, "full collage");
	const result = await launchImageLibraryAsync({
		mediaTypes: ["images"],
		quality: 1,
		allowsMultipleSelection: limit > 1,
		selectionLimit: limit,
	});
	if (result.canceled || signal.aborted) return;
	check(result.assets.length <= limit, "too many images");
	const inputs: InputPhoto[] = [];
	try {
		for (const asset of result.assets) {
			active(signal);
			inputs.push(await prepare(session, asset, pending, signal));
		}
	} catch (error) {
		for (const { asset } of inputs) await discard(session, asset);
		throw error;
	}
	if (item || inputs.length > 1)
		return saveCollage(session, inputs, signal, item);
	const { asset, width, height } = inputs[0]!;
	return photoProject(
		session,
		filename(result.assets[0]!),
		asset,
		width,
		height,
		{ signal },
	);
}

// Import one additional photo or transparent PNG as a separate layer without mutating originals.
export async function pickOverlayImage(
	session: Session,
	signal: AbortSignal,
): Promise<{ assetId: string; width: number; height: number; name: string } | undefined> {
	const result = await launchImageLibraryAsync({
		mediaTypes: ["images"],
		quality: 1,
		allowsMultipleSelection: false,
		selectionLimit: 1,
	});
	if (result.canceled || signal.aborted || !result.assets[0]) return;
	const chosen = result.assets[0];
	const prepared = await prepare(session, chosen, () => {}, signal);
	let kept = false;
	try {
		const assetId = await session.run(async (tx) => {
			active(signal);
			return resolvePhoto(tx, prepared.asset);
		});
		kept = assetId === prepared.asset.id;
		return {
			assetId,
			width: prepared.width,
			height: prepared.height,
			name: filename(chosen),
		};
	} finally {
		if (!kept) await discard(session, prepared.asset);
	}
}
function filename(asset: ImagePickerAsset) {
	const filename =
		asset.fileName
			?.replace(/\.[^.]+$/, "")
			.trim()
			.slice(0, 100) || "Untitled";
	return /^\d+$/.test(filename) ? "Untitled" : filename;
}
async function prepare(
	session: Session,
	asset: ImagePickerAsset,
	pending: (uri: string) => void,
	signal: AbortSignal,
) {
	const file = new File(asset.uri);
	check(
		file.size > 0 && file.size <= (engine ? 128 * 1024 * 1024 : maxBytes),
		"encoded budget",
	);
	const direct =
		asset.mimeType === "image/png" || file.extension.toLowerCase() === ".png";
	if (engine) {
		pending(file.uri);
		const stage = {
			file: await session.reserve(),
			count: maxBytes / chunkSize,
			size: 0,
		};
		await session.run((tx) => tx.put("stage/" + stage.file, encode(stage)));

		try {
			active(signal);
			const stored = await engine.store(
				file.uri,
				stage.file,
				direct,
				session.id,
			);
			check(stored, "unsupported photo");
			stage.count = Math.ceil(stored.bytes / chunkSize);
			const info = descriptor.parse({
				...stored,
				mime: "image/png",
				schemaVersion: 1,
			});
			active(signal);
			const managed = {
				id: session.uuid(),
				file: stage.file,
				count: stage.count,
				info,
			};
			return { asset: managed, width: info.width, height: info.height };
		} catch (error) {
			await removeStage(session, stage).catch(() => {});
			throw error;
		}
	}
	dimensions(asset.width, asset.height);
	if (direct) {
		return stagePhoto(session, await file.bytes(), signal);
	}
	const ctx = ImageManipulator.manipulate(file.uri);
	try {
		const ref = await ctx.renderAsync();
		try {
			const png = new File(
				(await ref.saveAsync({ format: SaveFormat.PNG })).uri,
			);
			try {
				check(png.size <= maxBytes, "encoded budget");
				return await stagePhoto(session, workingPng(await png.bytes()), signal);
			} finally {
				if (png.exists) png.delete();
			}
		} finally {
			ref.release();
		}
	} finally {
		ctx.release();
	}
}
