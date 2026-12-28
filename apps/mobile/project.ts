import {
	Projects,
	readRevision,
	newState,
	type State,
} from "../../packages/offline/projects.ts";
import {
	save,
	settingsInTransaction,
	type Project,
	type Session,
} from "../../packages/offline/workspace.ts";
import {
	stage,
	publish,
	removeStage,
	type Asset,
} from "../../packages/offline/media.ts";
import { decodePhoto } from "../../packages/offline/photo/decode.ts";
import { pngCrc } from "../../packages/offline/png.ts";
import { renderLayer } from "../../packages/offline/photo/project.ts";
import { renderPage } from "../../packages/offline/graphics/render.ts";
import { suggest } from "../../packages/offline/styles/auto.ts";
import { compose } from "../../packages/offline/styles/template.ts";

import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import { check, read } from "../../packages/offline/storage.ts";

export type Format = "png" | "jpeg" | "webp";
export type Summary = Awaited<ReturnType<Projects["list"]>>[number];
export type GreetingPrefs = {
	hidden: boolean;
	message: string;
};
const defaultGreeting: GreetingPrefs = { hidden: false, message: "" };
export function greetingPrefs(
	session: Session,
	next?: Partial<GreetingPrefs> & { displayName?: string },
): Promise<GreetingPrefs> {
	return session.run(async (tx) => {
		const raw = await read<Partial<GreetingPrefs>>(tx, "studio/greeting");
		const current: GreetingPrefs = {
			hidden: typeof raw?.hidden === "boolean" ? raw.hidden : false,
			message: typeof raw?.message === "string" ? raw.message.slice(0, 100) : "",
		};
		if (!next) return current;
		const updated: GreetingPrefs = {
			hidden: typeof next.hidden === "boolean" ? next.hidden : current.hidden,
			message:
				typeof next.message === "string"
					? next.message.trim().slice(0, 100)
					: current.message,
		};
		await tx.put("studio/greeting", JSON.stringify(updated));
		if (next.displayName !== undefined) {
			await settingsInTransaction(tx, "profile", {
				schemaVersion: 1,
				displayName: next.displayName.trim(),
			});
		}
		return updated;
	});
}
export function timeGreeting(
	displayName: string,
	prefs: GreetingPrefs = defaultGreeting,
	date = new Date(),
): { headline: string; subtitle?: string } | null {
	if (prefs.hidden) return null;
	const hour = date.getHours();
	const period =
		hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
	const cleanName = displayName.trim();
	const headline = cleanName ? `${period}, ${cleanName}` : period;
	const subtitle = prefs.message.trim() || undefined;
	return { headline, subtitle };
}
export function preferences(session: Session, format?: Format) {
	return session.run(async (tx) => {
		const old = await read<string>(tx, "studio/format");
		check(
			old === undefined || old === "jpeg" || old === "webp" || old === "png",
			"unsupported settings",
		);
		if (format) await tx.put("studio/format", JSON.stringify(format));
		return format ?? old ?? "png";
	});
}
// Android's encoder can repeat the 8-bit channel depth in an sBIT chunk.
export function workingPng(bytes: Uint8Array) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const channels = bytes[25] === 6 ? 4 : 3;
	for (let p = 33; p + 12 <= bytes.length; ) {
		const length = view.getUint32(p);
		const tag = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
		if (tag === "sBIT") {
			const end = p + 8 + length;
			check(
				length === channels &&
					end + 4 <= bytes.length &&
					bytes.subarray(p + 8, end).every((depth) => depth === 8) &&
					pngCrc(bytes.subarray(p + 4, end)) === view.getUint32(end),
				"unsupported PNG depth",
			);
			const result = new Uint8Array(bytes.length - length - 12);
			result.set(bytes.subarray(0, p));
			result.set(bytes.subarray(end + 4), p);
			return result;
		}
		if (tag !== "sRGB") break;
		p += 12 + length;
	}
	return bytes;
}

export async function stagePhoto(
	session: Session,
	bytes: Uint8Array,
	signal?: AbortSignal,
) {
	const input = decodePhoto(bytes, signal);
	const asset = await stage(
		session,
		(async function* () {
			yield bytes;
		})(),
		signal,
	);
	const sideways = input.orientation >= 5;
	return {
		asset,
		width: sideways ? input.height : input.width,
		height: sideways ? input.width : input.height,
	};
}
export async function createPhoto(
	session: Session,
	bytes: Uint8Array,
	name: string,
	signal?: AbortSignal,
) {
	const { asset, width, height } = await stagePhoto(session, bytes, signal);
	return photoProject(session, name, asset, width, height, { signal });
}

export async function resolvePhoto(
	tx: import("../../packages/offline/storage.ts").Tx,
	asset: Asset,
) {
	const known = await tx.get("digest/" + asset.info.digest);
	if (!known) {
		await publish(tx, asset);
		return asset.id;
	}
	const prior = await read<Asset>(tx, "asset/" + known);
	check(prior?.info.digest === asset.info.digest, "missing descriptor");
	return prior.id;
}
export function discard(session: Session, asset: Asset) {
	return removeStage(session, { ...asset, size: asset.info.bytes }).catch(
		() => {},
	);
}
export async function photoProject(
	session: Session,
	name: string,
	asset: Asset,
	width: number,
	height: number,
	{ signal }: { signal?: AbortSignal },
) {
	let keep = false;
	try {
		const saved = await session.run(async (tx, w) => {
			check(!signal?.aborted, "cancelled");
			const assetId = await resolvePhoto(tx, asset);
			const state = newState(session.uuid(), {
				schemaVersion: 1,
				name,
				kind: "photo",
				export: {
					schemaVersion: 1,
					width,
					height,
					format: "png",
					range: "SDR",
					metadata: "strip",
				},
				canvas: {
					width,
					height,
					colour: "srgb",
				},
				layers: [
					{
						schemaVersion: 1,
						id: session.uuid(),
						opacity: 1,
						edits: [],
						content: { kind: "media", assetId },
					},
				],
			});

			await save(tx, w, state, session.uuid);
			check(!signal?.aborted, "cancelled");
			return { state, assetId };
		});
		keep = saved.assetId === asset.id;
		return saved.state;
	} finally {
		if (!keep) await discard(session, asset);
	}
}
export function media(doc: Project) {
	const layer = doc.layers.find((l) => l.content.kind === "media");
	check(layer?.content.kind === "media", "missing photo");
	return {
		id: layer.id,
		assetId: layer.content.assetId,
		recipe: layer.content.photo ?? ({ version: 1 } as PhotoRecipe),
	};
}
export function pixels(
	session: Session,
	doc: Project,
	edge: number,
	signal?: AbortSignal,
	before = false,
) {
	if (doc.scene && !before)
		return renderPage(session, doc, doc.scene.pages[0]!.id, signal, true);
	return renderLayer(session, doc, media(doc).id, {
		maxEdge: edge,
		signal,
		before,
	});
}
export async function design(
	session: Session,
	state: State,
	index: number,
	title: string,
	caption: string,
	width: number,
	height: number,
	sample?: import("../../packages/offline/photo/decode.ts").Raster,
	purpose: "portfolio" | "story" | "launch" = "portfolio",
) {
	const photo = media(state.document);
	const raster =
		sample ??
		(await renderLayer(session, state.document, photo.id, {
			maxEdge: 384,
		}));
	const { pack } = suggest(raster, { purpose, width, height }).suggestions[
		index
	]!;
	return compose(
		session,
		pack.template,
		{ photo: photo.assetId, title, caption },
		photo.recipe,
	);
}
export async function history(session: Session, state: State) {
	return session.run(async (tx) => {
		const stack = await read<{ past: number[]; future: number[] }>(
			tx,
			"history/" + state.id,
		);
		async function editable(revision?: number) {
			return (
				!!revision && !(await readRevision(tx, state.id, revision)).deleted
			);
		}
		return {
			undo: await editable(stack?.past.at(-1)),
			redo: await editable(stack?.future.at(-1)),
		};
	});
}

export const designSizes = [
	[540, 540],
	[540, 675],
	[432, 768],
	[768, 432],
	[720, 480],
] as const;

export function designSize(doc: Project) {
	if (!doc.scene) return 1;
	const index = designSizes.findIndex(
		([w, h]) => !!doc.canvas && w * doc.canvas.height === h * doc.canvas.width,
	);
	return index < 0 ? 1 : index;
}

export type EditorTool =
	| "Adjust"
	| "Looks"
	| "Crop"
	| "Effects"
	| "Text"
	| "Shapes"
	| "Elements"
	| "Layouts"
	| "Collage"
	| "Enhance";

export function availableEditorTools(_doc: Project): EditorTool[] {
	return [
		"Adjust",
		"Looks",
		"Crop",
		"Effects",
		"Text",
		"Shapes",
		"Elements",
		"Layouts",
		"Collage",
		"Enhance",
	];
}

export function nativeSize(doc: Project) {
	check(doc.canvas, "missing canvas");
	let { width, height } = doc.canvas;
	if (!doc.scene) {
		const geometry = media(doc).recipe.geometry;
		width *= geometry?.crop?.width ?? 1;
		height *= geometry?.crop?.height ?? 1;
		const ratio = geometry?.crop?.ratio;
		if (ratio) {
			width = Math.min(width, height * ratio);
			height = width / ratio;
		}
		if ((geometry?.rotation ?? 0) % 180 !== 0)
			[width, height] = [height, width];
	}
	return [Math.ceil(width - 1e-10), Math.ceil(height - 1e-10)] as const;
}
