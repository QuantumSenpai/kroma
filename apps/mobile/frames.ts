import { ProjectDocument } from "../../packages/contracts/media.ts";
import { faces } from "../../packages/offline/graphics/fonts/atlas.ts";
import { layoutText } from "../../packages/offline/graphics/text.ts";
import type { Project } from "../../packages/offline/workspace.ts";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";

export function adaptiveEdge({
	small = false,
	contain = false,
	interactive = false,
	viewportEdge = 800,
	pixelRatio = 1,
	zoom = 1,
}: {
	small?: boolean;
	contain?: boolean;
	interactive?: boolean;
	viewportEdge?: number;
	pixelRatio?: number;
	zoom?: number;
}) {
	if (small) return contain ? 420 : 280;
	if (interactive) return 480;
	const physical = Math.round(
		Math.max(320, viewportEdge) * Math.max(1, pixelRatio) * Math.max(1, zoom),
	);
	return Math.max(800, Math.min(2048, physical));
}

function supported(p?: PhotoRecipe) {
	return (
		!p?.lut &&
		!p?.geometry?.straighten &&
		!(p?.geometry?.rotation && p.geometry.rotation % 90) &&
		!p?.detail?.texture &&
		!p?.detail?.sharpen &&
		!p?.detail?.clarity &&
		!p?.detail?.blur
	);
}

// Use the full reference path for legacy features outside the native renderer.
export function frameSpec(doc: Project, before = false, draft?: PhotoRecipe) {
	const photo = doc.layers.find((l) => l.content.kind === "media");
	if (!photo || photo.content.kind !== "media") return;
	if (before) return {};
	const recipe = draft ?? photo.content.photo;
	if (photo.edits.length || !supported(recipe)) return;
	if (!doc.scene) return { recipe };
	if (!doc.canvas) return;
	const nodes = [];
	for (const key of doc.scene.pages[0]?.children ?? []) {
		const n = doc.scene.nodes.find((n) => n.id === key);
		if (
			n?.paint.kind === "texture" &&
			n.paint.pattern === "grain" &&
			n.blend === "screen" &&
			n.paint.color === "#ffffff" &&
			!n.mask &&
			!n.rotation &&
			!n.scale &&
			!n.hidden
		) {
			nodes.push({
				x: n.x,
				y: n.y,
				width: n.width,
				height: n.height,
				opacity: n.opacity,
				...n.paint,
			});
			continue;
		}
		if (
			!n ||
			n.mask ||
			(n.rotation && !(n.paint.kind === "layer" && n.paint.type)) ||
			n.scale ||
			(n.blend && n.blend !== "normal")
		)
			return;
		if (n.hidden) continue;
		const { x, y, width, height, opacity, paint } = n;
		const box = { x, y, width, height, opacity };
		if (paint.kind === "rect") {
			nodes.push({ ...box, kind: "rect", color: paint.color });
			continue;
		}
		if (paint.kind !== "layer") return;
		const layer = doc.layers.find((l) => l.id === key);
		if (!layer || layer.edits.length) return;
		box.opacity = (opacity ?? 1) * layer.opacity;
		if (layer.content.kind === "media") {
			if (!supported(layer.content.photo)) return;
			const current =
				layer.id === photo.id
					? recipe
					: draft
						? { ...draft, geometry: layer.content.photo?.geometry }
						: layer.content.photo;
			nodes.push({
				...box,
				kind: "photo",
				recipe: current,
				assetId:
					layer.content.assetId === photo.content.assetId
						? undefined
						: layer.content.assetId,
			});
		} else {
			const type = paint.type;
			if (!type) return;
			const scale = type.size / 64;
			const glyphs = layoutText(
				layer.content.text,
				type,
				width,
				height,
			).lines.flatMap((line) =>
				line.glyphs.map((g) => {
					const m = (faces[g.font].glyphs as Record<string, number[]>)[g.char]!;
					return [
						m[0],
						m[1],
						m[2],
						g.x + m[3]! * scale,
						line.baseline + m[4]! * scale,
					];
				}),
			);
			nodes.push({
				...box,
				kind: "text",
				id: n.id,
				rotation: n.rotation,
				color: layer.content.color,
				scale,
				glyphs,
			});
		}
	}
	return { width: doc.canvas.width, height: doc.canvas.height, nodes };
}

// Native scene save uses the same validated node subset as the live preview.
export function sceneExportSpec(input: Project) {
	const doc = ProjectDocument.parse(input);
	const canvas = doc.canvas;
	if (!doc.scene || !canvas || canvas.colour !== "srgb") return;
	const spec = frameSpec(doc);
	const primary = doc.layers.find((l) => l.content.kind === "media");
	if (
		!spec ||
		!("nodes" in spec) ||
		!spec.nodes ||
		!primary ||
		primary.content.kind !== "media"
	)
		return;
	const nodes = spec.nodes;
	const assets = [
		...new Set([
			primary.content.assetId,
			...nodes.flatMap((n) => {
				const assetId = "assetId" in n ? n.assetId : undefined;
				return typeof assetId === "string" ? [assetId] : [];
			}),
		]),
	];
	return {
		width: spec.width,
		height: spec.height,
		nodes,
		assetId: primary.content.assetId,
		assets,
	};
}

export function exportSpec(input: Project) {
	const doc = ProjectDocument.parse(input);
	const layer = doc.layers[0];
	if (
		doc.scene ||
		doc.layers.length !== 1 ||
		layer?.content.kind !== "media" ||
		!doc.canvas ||
		doc.canvas.colour !== "srgb" ||
		layer.opacity !== 1 ||
		layer.edits.length
	)
		return;
	const recipe = layer.content.photo;
	if (!supported(recipe)) return;
	return {
		assetId: layer.content.assetId,
		recipe,
		width: doc.canvas.width,
		height: doc.canvas.height,
	};
}
