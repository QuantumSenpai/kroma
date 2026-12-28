import { Directory, File, Paths } from "expo-file-system";
import { Asset as GalleryAsset } from "expo-media-library";
import { active } from "../../packages/offline/storage.ts";
import { galleryName } from "./stage.ts";
import { exportSpec, sceneExportSpec } from "./frames.ts";
import type { ImportedFont } from "./fonts.ts";
import type { Format } from "./project.ts";
import { requireNativeView, requireOptionalNativeModule } from "expo";
import { Platform, type ViewProps } from "react-native";
import { read, check } from "../../packages/offline/storage.ts";
import type { Session } from "../../packages/offline/workspace.ts";
import type { Asset } from "../../packages/offline/media.ts";

export const sharing = requireOptionalNativeModule<{
	prepare(input: string, mode: "card" | "full" | "image"): Promise<string>;
	send(key: string, appId: string): Promise<boolean>;
	available(appId: string): Promise<boolean>;
	expire(): Promise<void>;
}>("KromaEngine");
sharing?.expire().catch(() => {});
export const engine =
	Platform.OS === "android" && Platform.Version >= 28
		? requireOptionalNativeModule<{
				clear(): void;
				haptic(kind: "tap" | "select" | "confirm"): void;
				importFont?(): Promise<ImportedFont | null>;
				exportPhoto(spec: string, id: string, name: string): Promise<boolean>;
				exportScene(spec: string, id: string, name: string): Promise<boolean>;
				cancelExport(id: string): void;
				atlas(hex: string): void;
				sample(
					spec: string,
				): Promise<{ width: number; height: number; pixels: number[] }>;
				store(
					uri: string,
					file: string,
					direct: boolean,
					workspace: string,
				): Promise<Pick<
					Asset["info"],
					"width" | "height" | "bytes" | "digest"
				> | null>;
			}>("KromaEngine")
		: null;
import { masks } from "../../packages/offline/graphics/fonts/atlas.ts";
engine?.atlas(masks);
export const Surface =
	engine &&
	requireNativeView<
		ViewProps & {
			ref?: import("react").Ref<{
				draft(value: string, revision: number): Promise<void>;
				viewport?(zoom: number, panX: number, panY: number): Promise<void>;
			}>;
			spec: string;
			onFailure: () => void;
		}
	>("KromaEngine");

export async function sourceSpec(session: Session, id: string) {
	const asset = await session.run((tx) => read<Asset>(tx, "asset/" + id));
	check(asset?.id === id && asset.info.mime === "image/png", "missing photo");
	session.valid();
	return {
		assetId: id,
		key: session.id + "/" + asset.file + "/" + asset.info.digest,
		file: asset.file,
		digest: asset.info.digest,
		size: asset.info.bytes,
		aspect: asset.info.width / asset.info.height,
	};
}

import type { Raster } from "../../packages/offline/photo/decode.ts";
import { renderLayer } from "../../packages/offline/photo/project.ts";
import { media } from "./project.ts";
import type { State } from "../../packages/offline/projects.ts";

export type Sample = Raster & { sourceAspect?: number };
const analysis = new WeakMap<Session, Map<string, Promise<Sample>>>();
export function samplePhoto(session: Session, item: State, slot = 0) {
	session.valid();
	const photo = media({
		...item.document,
		layers: item.document.layers.slice(slot),
	});
	const key = photo.assetId + JSON.stringify(photo.recipe);
	let cache = analysis.get(session);
	if (!cache) {
		cache = new Map();
		analysis.set(session, cache);
	}
	const previous = cache.get(key);
	if (previous) return previous;
	const load = async (): Promise<Sample> => {
		if (!engine)
			return renderLayer(session, item.document, photo.id, { maxEdge: 96 });
		const source = await sourceSpec(session, photo.assetId);
		const { width, height, pixels } = await engine.sample(
			JSON.stringify({ ...source, recipe: photo.recipe, edge: 96 }),
		);
		session.valid();
		const data = new Uint8Array(width * height * 4);
		for (const [i, c] of pixels.entries()) {
			data[4 * i] = c >>> 16;
			data[4 * i + 1] = c >>> 8;
			data[4 * i + 2] = c;
			data[4 * i + 3] = c >>> 24;
		}
		return {
			width,
			height,
			data,
			sourceAspect:
				(photo.recipe.geometry?.rotation ?? 0) % 180 === 0
					? source.aspect
					: 1 / source.aspect,
			orientation: 1,
			space: "srgb",
		};
	};
	if (cache.size >= 8) cache.delete(cache.keys().next().value!);
	const result = load();
	cache.set(key, result);
	result.catch(() => cache.delete(key));
	return result;
}

export async function saveFullPhoto(
	session: Session,
	item: State,
	format: Format,
	signal: AbortSignal,
	targetWidth: number,
	targetHeight: number,
	title?: string,
	quality = 0.95,
) {
	const worker = engine;
	if (!worker) return false;
	const spec = item.document.scene
		? sceneExportSpec(item.document)
		: exportSpec(item.document);
	if (!spec) return false;
	const source = await sourceSpec(session, spec.assetId);
	active(signal);
	const sources: Record<string, typeof source> = { [spec.assetId]: source };
	if ("assets" in spec) {
		for (const assetId of spec.assets) {
			if (assetId === spec.assetId) continue;
			sources[assetId] = await sourceSpec(session, assetId);
			active(signal);
		}
	}
	const id = session.uuid();
	const name = galleryName(format === "jpeg" ? "jpg" : format, id, title);
	const dir = new Directory(Paths.cache, "kroma-gallery-" + id);
	const abort = () => worker.cancelExport(id);
	dir.create();
	signal.addEventListener("abort", abort);
	try {
		const value = JSON.stringify({
			...source,
			...spec,
			sources,
			targetWidth,
			targetHeight,
			quality,
		});
		const rendered =
			"nodes" in spec
				? await worker.exportScene(value, id, name)
				: await worker.exportPhoto(value, id, name);
		active(signal);
		session.valid();
		if (!rendered) return false;
		const file = new File(dir, name);
		check(
			file.size > 0 && Paths.availableDiskSpace >= file.size,
			"low storage",
		);
		await GalleryAsset.create(file.uri);
		return true;
	} finally {
		signal.removeEventListener("abort", abort);
		if (dir.exists) dir.delete();
	}
}
