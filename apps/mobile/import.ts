import { File } from "expo-file-system";
import { launchImageLibraryAsync } from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { dimensions, maxBytes } from "../../packages/offline/photo/decode.ts";
import { check } from "../../packages/offline/storage.ts";
import type { Session } from "../../packages/offline/workspace.ts";
import { createPhoto, workingPng, photoProject } from "./project.ts";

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
) {
	const result = await launchImageLibraryAsync({
		mediaTypes: ["images"],
		quality: 1,
	});
	if (result.canceled || signal.aborted) return;
	const asset = result.assets[0]!;
	dimensions(asset.width, asset.height);
	const file = new File(asset.uri);
	check(file.size > 0 && file.size <= maxBytes, "encoded budget");
	const filename =
		asset.fileName
			?.replace(/\.[^.]+$/, "")
			.trim()
			.slice(0, 100) || "Untitled";
	const name = /^\d+$/.test(filename) ? "Untitled" : filename;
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
			const stored = await engine.store(file.uri, stage.file, direct, session.id);
			if (!stored) {
				await removeStage(session, stage);
				const bytes = await file.bytes();
				active(signal);
				return await createPhoto(session, bytes, name, signal);
			}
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
			return await photoProject(
				session,
				name,
				managed,
				info.width,
				info.height,
				{ signal },
			);
		} catch (error) {
			void removeStage(session, stage).catch(() => {});
			throw error;
		}
	}
	if (direct) {
		return createPhoto(session, await file.bytes(), name, signal);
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
				return await createPhoto(
					session,
					workingPng(await png.bytes()),
					name,
					signal,
				);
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
