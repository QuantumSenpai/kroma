import { ProjectDocument } from "../../packages/contracts/media.ts";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import { faces } from "../../packages/offline/graphics/fonts/atlas.ts";
import { layoutText } from "../../packages/offline/graphics/text.ts";
import type { Project } from "../../packages/offline/workspace.ts";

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
		!p?.detail?.blur
	);
}

const SHAPE_KINDS = new Set([
	"rect",
	"rounded",
	"ellipse",
	"triangle",
	"line",
	"arrow",
]);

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
		if (!n || n.mask || n.scale || (n.blend && n.blend !== "normal")) return;
		if (n.hidden) continue;
		const { x, y, width, height, opacity, rotation, paint } = n;
		const box = {
			id: n.id,
			x,
			y,
			width,
			height,
			opacity,
			...(rotation ? { rotation } : {}),
		};
		if (SHAPE_KINDS.has(paint.kind)) {
			const shape = paint as Extract<
				typeof paint,
				{ kind: "rect" | "rounded" | "ellipse" | "triangle" | "line" | "arrow" }
			>;
			nodes.push({
				...box,
				kind: shape.kind,
				color: shape.color,
				...(shape.fillOpacity !== undefined
					? { fillOpacity: shape.fillOpacity }
					: {}),
				...(shape.radius !== undefined ? { radius: shape.radius } : {}),
				...(shape.strokeColor ? { strokeColor: shape.strokeColor } : {}),
				...(shape.strokeWidth ? { strokeWidth: shape.strokeWidth } : {}),
				...(shape.shadow ? { shadow: shape.shadow } : {}),
			});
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
			// Legacy bitmap signature atlas uses glyphs; all scalable typography renders
			// natively with Android Typeface + StaticLayout at full viewport/export resolution.
			let glyphs: number[][] | undefined;
			const scale = type.size / 64;
			if (type.font === "signature") {
				const laid = layoutText(layer.content.text, type, width, height);
				if (!laid.missing) {
					glyphs = laid.lines.flatMap((line) =>
						line.glyphs.map((g) => {
							const m = (faces[g.font].glyphs as Record<string, number[]>)[
								g.char
							]!;
							return [
								m[0]!,
								m[1]!,
								m[2]!,
								g.x + m[3]! * scale,
								line.baseline + m[4]! * scale,
							];
						}),
					);
				}
			}
			nodes.push({
				...box,
				kind: "text",
				color: layer.content.color,
				text: layer.content.text,
				font: type.font,
				...(type.customFont ? { customFont: type.customFont } : {}),
				size: type.size,
				...(type.weight ? { weight: type.weight } : {}),
				...(type.italic ? { italic: true } : {}),
				...(type.underline ? { underline: true } : {}),
				...(type.transform && type.transform !== "none"
					? { transform: type.transform }
					: {}),
				...(type.tracking ? { tracking: type.tracking } : {}),
				...(type.lineHeight ? { lineHeight: type.lineHeight } : {}),
				align: type.align ?? "left",
				...(type.background ? { background: type.background } : {}),
				...(type.shadow ? { shadow: type.shadow } : {}),
				...(type.stroke ? { stroke: type.stroke } : {}),
				...(glyphs ? { scale, glyphs } : {}),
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
