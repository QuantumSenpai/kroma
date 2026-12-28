import { ProjectDocument } from "../../packages/contracts/media.ts";
import type { SceneNode, Typography } from "../../packages/contracts/scene.ts";
import { reorder, transform } from "../../packages/offline/graphics/layout.ts";
import { layoutText } from "../../packages/offline/graphics/text.ts";
import { check } from "../../packages/offline/storage.ts";
import type { Project } from "../../packages/offline/workspace.ts";
import { layoutIndex, slots } from "./collage.ts";
import { currentFamily } from "./designs.ts";
import { media, nativeSize } from "./project.ts";

export type ShapeKind =
	| "rect"
	| "rounded"
	| "ellipse"
	| "triangle"
	| "line"
	| "arrow";

export type LayerKind = "photo" | "image" | "text" | "shape" | "texture" | "svg";

export type LayerSummary = {
	id: string;
	name: string;
	kind: LayerKind;
	hidden: boolean;
	locked: boolean;
	opacity: number;
	canDelete: boolean;
	isBasePhoto: boolean;
	textPreview?: string;
	color?: string;
};

// Detect hidden internal source-backup slots maintained by collage/template builders.
export function isBackupSlot(doc: Project, nodeId: string): boolean {
	if (!doc.scene) return false;
	const n = doc.scene.nodes.find((item) => item.id === nodeId);
	if (!n?.hidden || n.paint.kind !== "layer" || n.paint.type) return false;
	const layer = doc.layers.find((l) => l.id === nodeId);
	if (layer?.content.kind !== "media") return false;
	if (layoutIndex(doc) >= 0) {
		const count = slots(doc).length;
		const idx = doc.layers.findIndex((l) => l.id === nodeId);
		return idx >= 0 && idx < count;
	}
	if (currentFamily(doc)) {
		return doc.layers[0]?.id === nodeId;
	}
	return false;
}

// Compute a <= 4 MP logical scene canvas matching the photo's exact aspect ratio.
export function logicalCanvasSize(w: number, h: number): [number, number] {
	const safeW = Math.max(1, Math.round(w));
	const safeH = Math.max(1, Math.round(h));
	const maxEdge = 2000;
	const maxPixels = 3_900_000;
	let scale = Math.min(1, maxEdge / Math.max(safeW, safeH));
	if (safeW * scale * safeH * scale > maxPixels) {
		scale = Math.sqrt(maxPixels / (safeW * safeH));
	}
	return [
		Math.max(1, Math.round(safeW * scale)),
		Math.max(1, Math.round(safeH * scale)),
	];
}

// Automatically initialize a v1 editable scene around an ordinary single photo without flattening it.
export function ensureScene(doc: Project, uuid: () => string): Project {
	if (doc.scene) return doc;
	const base = media(doc);
	const [natW, natH] = nativeSize(doc);
	const [w, h] = logicalCanvasSize(natW, natH);
	const safe = Math.max(16, Math.round(Math.min(w, h) * 0.05));
	const node: SceneNode = {
		id: base.id,
		name: "Original photograph",
		x: 0,
		y: 0,
		width: w,
		height: h,
		paint: { kind: "layer" },
	};
	return ProjectDocument.parse({
		...doc,
		canvas: { width: w, height: h, colour: "srgb" },
		scene: {
			version: 1,
			pages: [{ id: uuid(), safe, children: [base.id] }],
			nodes: [node],
		},
	});
}

export function measureTextBox(
	text: string,
	style: Typography,
	maxWidth: number,
	maxHeight: number,
): { width: number; height: number } {
	const clean = text.trim() ? text : "Text";
	const fit = layoutText(clean, style, maxWidth, maxHeight);
	const longest = Math.max(
		style.size * 1.4,
		...fit.lines.map((line) => line.width),
	);
	const bottom = fit.lines.at(-1)
		? fit.lines.at(-1)!.baseline + fit.descent
		: style.size * 1.3;
	return {
		width: Math.max(
			Math.round(style.size * 1.5),
			Math.min(maxWidth, Math.ceil(longest) + 12),
		),
		height: Math.max(
			Math.round(style.size * 1.2),
			Math.min(maxHeight, Math.ceil(bottom) + 6),
		),
	};
}

export function addTextLayer(
	input: Project,
	uuid: () => string,
	opts: {
		text?: string;
		color?: string;
		font?: Typography["font"];
		size?: number;
		withShadow?: boolean;
		name?: string;
	} = {},
): { doc: Project; id: string } {
	const base = ensureScene(input, uuid);
	const canvas = base.canvas!;
	const scene = base.scene!;
	const page = scene.pages[0]!;
	check(page.children.length < 128, "layer limit reached");

	const text = opts.text ?? "Your headline";
	const short = Math.min(canvas.width, canvas.height);
	const size = Math.max(
		18,
		Math.min(256, opts.size ?? Math.round(short * 0.085)),
	);
	const style: Typography = {
		font: opts.font ?? "display",
		size,
		align: "center",
		lineHeight: 1.15,
		tracking: 0,
		...(opts.withShadow === false
			? {}
			: {
					shadow: {
						color: "#000000",
						opacity: 0.62,
						offsetX: 0,
						offsetY: Math.max(2, Math.round(size * 0.06)),
						blur: Math.max(4, Math.round(size * 0.16)),
					},
				}),
	};
	const box = measureTextBox(
		text,
		style,
		Math.round(canvas.width * 0.84),
		Math.round(canvas.height * 0.7),
	);
	const id = uuid();
	const node: SceneNode = {
		id,
		name: (opts.name ?? text.split("\n")[0]!.slice(0, 32)) || "Text",
		x: Math.round((canvas.width - box.width) / 2),
		y: Math.round((canvas.height - box.height) / 2),
		width: box.width,
		height: box.height,
		paint: { kind: "layer", type: style },
	};
	const doc = ProjectDocument.parse({
		...base,
		layers: [
			...base.layers,
			{
				schemaVersion: 1,
				id,
				opacity: 1,
				edits: [],
				content: {
					kind: "text",
					text,
					color: opts.color ?? "#ffffff",
				},
			},
		],
		scene: {
			...scene,
			nodes: [...scene.nodes, node],
			pages: scene.pages.map((p, i) =>
				i === 0 ? { ...p, children: [...p.children, id] } : p,
			),
		},
	});
	return { doc, id };
}

export function addShapeLayer(
	input: Project,
	uuid: () => string,
	kind: ShapeKind = "rounded",
	opts: {
		color?: string;
		fillOpacity?: number;
		strokeColor?: string;
		strokeWidth?: number;
		radius?: number;
		name?: string;
	} = {},
): { doc: Project; id: string } {
	const base = ensureScene(input, uuid);
	const canvas = base.canvas!;
	const scene = base.scene!;
	const page = scene.pages[0]!;
	check(page.children.length < 128, "layer limit reached");

	const short = Math.min(canvas.width, canvas.height);
	const isStrokeShape = kind === "line" || kind === "arrow";
	const width = Math.max(
		24,
		Math.round(short * (isStrokeShape ? 0.56 : 0.42)),
	);
	const height = Math.max(
		16,
		Math.round(
			short *
				(isStrokeShape
					? 0.08
					: kind === "ellipse" || kind === "triangle"
						? 0.42
						: 0.24),
		),
	);
	const labels: Record<ShapeKind, string> = {
		rect: "Rectangle",
		rounded: "Rounded box",
		ellipse: "Circle",
		triangle: "Triangle",
		line: "Line",
		arrow: "Arrow",
	};
	const id = uuid();
	const existingOverlays = scene.nodes.filter(
		(n) => !n.hidden && (n.paint.kind !== "layer" || !!n.paint.type),
	).length;
	const shift =
		existingOverlays > 0
			? ((existingOverlays % 4) + 1) * Math.round(short * 0.1)
			: 0;
	const node: SceneNode = {
		id,
		name: opts.name ?? labels[kind],
		x: Math.round((canvas.width - width) / 2),
		y: Math.min(
			Math.max(0, canvas.height - height - Math.round(short * 0.05)),
			Math.round((canvas.height - height) / 2) + shift,
		),
		width,
		height,
		paint: {
			kind,
			color: opts.color ?? "#f5f5f5",
			...(opts.fillOpacity !== undefined ? { fillOpacity: opts.fillOpacity } : {}),
			...(kind === "rounded"
				? { radius: opts.radius ?? Math.round(Math.min(width, height) * 0.18) }
				: opts.radius !== undefined
					? { radius: opts.radius }
					: {}),
			...(opts.strokeColor ? { strokeColor: opts.strokeColor } : {}),
			...(opts.strokeWidth !== undefined
				? { strokeWidth: opts.strokeWidth }
				: isStrokeShape
					? { strokeWidth: Math.max(4, Math.round(short * 0.012)) }
					: {}),
		},
	};
	const doc = ProjectDocument.parse({
		...base,
		scene: {
			...scene,
			nodes: [...scene.nodes, node],
			pages: scene.pages.map((p, i) =>
				i === 0 ? { ...p, children: [...p.children, id] } : p,
			),
		},
	});
	return { doc, id };
}

export function addImageLayer(
	input: Project,
	uuid: () => string,
	assetId: string,
	imgWidth: number,
	imgHeight: number,
	name = "Imported image",
): { doc: Project; id: string } {
	const base = ensureScene(input, uuid);
	const canvas = base.canvas!;
	const scene = base.scene!;
	const page = scene.pages[0]!;
	check(page.children.length < 128, "layer limit reached");

	const aspect = Math.max(0.1, imgWidth / Math.max(1, imgHeight));
	const targetSpan = Math.min(canvas.width, canvas.height) * 0.48;
	const width = Math.max(
		24,
		Math.round(aspect >= 1 ? targetSpan : targetSpan * aspect),
	);
	const height = Math.max(
		24,
		Math.round(aspect >= 1 ? targetSpan / aspect : targetSpan),
	);
	const id = uuid();
	const node: SceneNode = {
		id,
		name: name.slice(0, 80),
		x: Math.round((canvas.width - width) / 2),
		y: Math.round((canvas.height - height) / 2),
		width,
		height,
		paint: { kind: "layer" },
	};
	const doc = ProjectDocument.parse({
		...base,
		layers: [
			...base.layers,
			{
				schemaVersion: 1,
				id,
				opacity: 1,
				edits: [],
				content: { kind: "media", assetId },
			},
		],
		scene: {
			...scene,
			nodes: [...scene.nodes, node],
			pages: scene.pages.map((p, i) =>
				i === 0 ? { ...p, children: [...p.children, id] } : p,
			),
		},
	});
	return { doc, id };
}

function visibleMediaIds(doc: Project): string[] {
	if (!doc.scene) {
		return doc.layers
			.filter((l) => l.content.kind === "media")
			.map((l) => l.id);
	}
	const page = doc.scene.pages[0];
	if (!page) return [];
	return page.children.filter((id) => {
		if (isBackupSlot(doc, id)) return false;
		const layer = doc.layers.find((l) => l.id === id);
		return layer?.content.kind === "media";
	});
}

export function canDeleteLayer(doc: Project, id: string): boolean {
	const node = doc.scene?.nodes.find((n) => n.id === id);
	if (!node || node.locked || isBackupSlot(doc, id)) return false;
	const layer = doc.layers.find((l) => l.id === id);
	if (layer?.content.kind !== "media") return true;
	return visibleMediaIds(doc).length > 1;
}

export function listLayers(doc: Project): LayerSummary[] {
	if (!doc.scene) {
		const base = media(doc);
		return [
			{
				id: base.id,
				name: "Original photograph",
				kind: "photo",
				hidden: false,
				locked: false,
				opacity: doc.layers.find((l) => l.id === base.id)?.opacity ?? 1,
				canDelete: false,
				isBasePhoto: true,
			},
		];
	}
	const page = doc.scene.pages[0];
	if (!page) return [];
	const nodes = new Map(doc.scene.nodes.map((n) => [n.id, n]));
	const layers = new Map(doc.layers.map((l) => [l.id, l]));
	const mediaIds = visibleMediaIds(doc);
	const basePhotoId = mediaIds[0];

	const items: LayerSummary[] = [];
	for (const id of [...page.children].reverse()) {
		if (isBackupSlot(doc, id)) continue;
		const n = nodes.get(id);
		if (!n) continue;
		const l = layers.get(id);
		let kind: LayerKind = "shape";
		let defaultName = "Layer";
		let textPreview: string | undefined;
		let color: string | undefined;

		if (n.paint.kind === "layer") {
			if (l?.content.kind === "text") {
				kind = "text";
				textPreview = l.content.text;
				color = l.content.color;
				defaultName = l.content.text.split("\n")[0]?.trim().slice(0, 32) || "Text";
			} else {
				kind = id === basePhotoId ? "photo" : "image";
				defaultName = id === basePhotoId ? "Original photograph" : "Image layer";
			}
		} else if (n.paint.kind === "texture") {
			kind = "texture";
			defaultName = n.paint.pattern === "grain" ? "Grain texture" : "Dot texture";
			color = n.paint.color;
		} else if (n.paint.kind === "svg") {
			kind = "svg";
			defaultName = "Graphic";
		} else if (n.paint.kind !== "group") {
			kind = "shape";
			color = n.paint.color;
			const names: Record<string, string> = {
				rect: "Rectangle",
				rounded: "Rounded box",
				ellipse: "Ellipse",
				triangle: "Triangle",
				line: "Line",
				arrow: "Arrow",
			};
			defaultName = names[n.paint.kind] ?? "Shape";
		}
		items.push({
			id,
			name: n.name?.trim() || defaultName,
			kind,
			hidden: !!n.hidden,
			locked: !!n.locked,
			opacity: (n.opacity ?? 1) * (l?.opacity ?? 1),
			canDelete: canDeleteLayer(doc, id),
			isBasePhoto: id === basePhotoId && mediaIds.length === 1,
			textPreview,
			color,
		});
	}
	return items;
}

export function updateNode(
	doc: Project,
	id: string,
	patch: (node: SceneNode) => SceneNode,
): Project {
	check(doc.scene, "missing scene");
	return ProjectDocument.parse({
		...doc,
		scene: {
			...doc.scene,
			nodes: doc.scene.nodes.map((n) => (n.id === id ? patch(n) : n)),
		},
	});
}

export function toggleLayerVisibility(doc: Project, id: string): Project {
	return updateNode(doc, id, (n) => ({ ...n, hidden: !n.hidden }));
}

export function toggleLayerLock(doc: Project, id: string): Project {
	return updateNode(doc, id, (n) => ({ ...n, locked: !n.locked }));
}

export function renameLayer(doc: Project, id: string, name: string): Project {
	const trimmed = name.trim().slice(0, 80);
	return updateNode(doc, id, (n) => {
		const next = { ...n };
		if (trimmed) next.name = trimmed;
		else delete next.name;
		return next;
	});
}

export function setLayerOpacity(
	doc: Project,
	id: string,
	opacity: number,
): Project {
	const clamped = Math.max(0, Math.min(1, Math.round(opacity * 100) / 100));
	return updateNode(doc, id, (n) => ({ ...n, opacity: clamped }));
}

export function reorderLayer(
	doc: Project,
	id: string,
	toVisualIndex: number,
): Project {
	check(doc.scene, "missing scene");
	const page = doc.scene.pages[0]!;
	const backups = page.children.filter((cid) => isBackupSlot(doc, cid));
	const visible = page.children.filter((cid) => !isBackupSlot(doc, cid));
	// Visual list is reversed painter order (topmost first).
	const topFirst = [...visible].reverse();
	const clamped = Math.max(0, Math.min(topFirst.length - 1, toVisualIndex));
	const nextTopFirst = reorder(topFirst, id, clamped);
	const nextChildren = [...backups, ...nextTopFirst.reverse()];
	return ProjectDocument.parse({
		...doc,
		scene: {
			...doc.scene,
			pages: doc.scene.pages.map((p, i) =>
				i === 0 ? { ...p, children: nextChildren } : p,
			),
		},
	});
}

export function moveLayer(
	doc: Project,
	id: string,
	direction: "front" | "back" | "forward" | "backward",
): Project {
	const list = listLayers(doc);
	const idx = list.findIndex((l) => l.id === id);
	if (idx < 0) return doc;
	const target =
		direction === "front"
			? 0
			: direction === "back"
				? list.length - 1
				: direction === "forward"
					? Math.max(0, idx - 1)
					: Math.min(list.length - 1, idx + 1);
	if (target === idx) return doc;
	return reorderLayer(doc, id, target);
}

export function duplicateLayer(
	doc: Project,
	id: string,
	uuid: () => string,
): { doc: Project; id: string } {
	check(doc.scene && doc.canvas, "missing scene");
	const scene = doc.scene;
	const page = scene.pages[0]!;
	const node = scene.nodes.find((n) => n.id === id);
	check(node && !isBackupSlot(doc, id) && page.children.length < 128, "cannot duplicate");

	const newId = uuid();
	const offset = Math.max(16, Math.round(Math.min(doc.canvas.width, doc.canvas.height) * 0.025));
	const copyNode: SceneNode = {
		...JSON.parse(JSON.stringify(node)),
		id: newId,
		locked: false,
		name: node.name ? `${node.name.slice(0, 72)} copy` : undefined,
		x: Math.min(doc.canvas.width - Math.min(node.width, 48), node.x + offset),
		y: Math.min(doc.canvas.height - Math.min(node.height, 48), node.y + offset),
	};
	const layer = doc.layers.find((l) => l.id === id);
	const nextLayers = layer
		? [...doc.layers, { ...JSON.parse(JSON.stringify(layer)), id: newId }]
		: doc.layers;
	const pos = page.children.indexOf(id);
	const nextChildren = [...page.children];
	nextChildren.splice(pos >= 0 ? pos + 1 : nextChildren.length, 0, newId);

	return {
		id: newId,
		doc: ProjectDocument.parse({
			...doc,
			layers: nextLayers,
			scene: {
				...scene,
				nodes: [...scene.nodes, copyNode],
				pages: scene.pages.map((p, i) =>
					i === 0 ? { ...p, children: nextChildren } : p,
				),
			},
		}),
	};
}

export function deleteLayer(
	doc: Project,
	id: string,
): Project | null {
	if (!doc.scene) return null;
	if (!canDeleteLayer(doc, id)) return null;
	return ProjectDocument.parse({
		...doc,
		layers: doc.layers.filter((l) => l.id !== id),
		scene: {
			...doc.scene,
			nodes: doc.scene.nodes.filter((n) => n.id !== id),
			pages: doc.scene.pages.map((p) => ({
				...p,
				children: p.children.filter((cid) => cid !== id),
			})),
		},
	});
}

// Hit-test topmost unlocked visible editable element in document coordinates.
export function hitTestLayer(
	doc: Project,
	docX: number,
	docY: number,
): string | null {
	if (!doc.scene || !doc.canvas) return null;
	const page = doc.scene.pages[0];
	if (!page) return null;
	const nodes = new Map(doc.scene.nodes.map((n) => [n.id, n]));
	const mediaIds = visibleMediaIds(doc);
	const soleBaseId = mediaIds.length === 1 ? mediaIds[0] : undefined;

	for (const id of [...page.children].reverse()) {
		if (isBackupSlot(doc, id)) continue;
		const n = nodes.get(id);
		if (!n || n.hidden || n.locked) continue;
		// Keep full-canvas sole background photo non-blocking so empty taps deselect cleanly.
		if (
			id === soleBaseId &&
			n.x <= 0 &&
			n.y <= 0 &&
			n.width >= doc.canvas.width &&
			n.height >= doc.canvas.height &&
			!n.rotation
		) {
			continue;
		}
		const b = transform(n);
		const dx = docX - b.cx;
		const dy = docY - b.cy;
		const localX = (dx * b.cos + dy * b.sin) / b.s + n.width / 2;
		const localY = (dy * b.cos - dx * b.sin) / b.s + n.height / 2;
		const pad = 12;
		if (
			localX >= -pad &&
			localX <= n.width + pad &&
			localY >= -pad &&
			localY <= n.height + pad
		) {
			return id;
		}
	}
	return null;
}

const SNAP_ANGLES = [-180, -135, -90, -45, -30, -15, 0, 15, 30, 45, 90, 135, 180];

export function snapRotation(angle: number, tolerance = 4): {
	rotation: number;
	snapped?: number;
} {
	let normalized = ((angle + 180) % 360 + 360) % 360 - 180;
	for (const target of SNAP_ANGLES) {
		if (Math.abs(normalized - target) <= tolerance) {
			normalized = target === -180 ? 180 : target;
			return { rotation: normalized, snapped: normalized };
		}
	}
	return { rotation: Math.round(normalized * 10) / 10 };
}

// Precision snapping to canvas edges, center, thirds, safe margins and sibling elements,
// allowing intentional partial off-canvas composition while preventing unrecoverable loss.
export function snapPosition(
	doc: Project,
	nodeId: string,
	rawX: number,
	rawY: number,
	width: number,
	height: number,
	rotation = 0,
	tolerance = 8,
): {
	x: number;
	y: number;
	vertical?: number;
	horizontal?: number;
} {
	const canvas = doc.canvas!;
	const page = doc.scene?.pages[0];
	const safe = page?.safe ?? 0;

	const xGuides = new Set<number>([
		0,
		safe,
		canvas.width / 3,
		canvas.width / 2,
		(canvas.width * 2) / 3,
		canvas.width - safe,
		canvas.width,
	]);
	const yGuides = new Set<number>([
		0,
		safe,
		canvas.height / 3,
		canvas.height / 2,
		(canvas.height * 2) / 3,
		canvas.height - safe,
		canvas.height,
	]);

	for (const n of doc.scene?.nodes ?? []) {
		if (n.id === nodeId || n.hidden || isBackupSlot(doc, n.id)) continue;
		const sb = transform(n);
		xGuides.add(sb.x);
		xGuides.add(sb.cx);
		xGuides.add(sb.x + sb.width);
		yGuides.add(sb.y);
		yGuides.add(sb.cy);
		yGuides.add(sb.y + sb.height);
	}

	const probe: SceneNode = {
		id: nodeId,
		x: rawX,
		y: rawY,
		width,
		height,
		rotation,
		paint: { kind: "rect", color: "#ffffff" },
	};
	const b = transform(probe);

	function solve(
		center: number,
		span: number,
		total: number,
		guides: Set<number>,
	) {
		const keepVisible = Math.min(48, span * 0.25);
		const minCenter = keepVisible - span / 2;
		const maxCenter = total - keepVisible + span / 2;
		let bestDist = tolerance;
		let snappedAt: number | undefined;
		let delta = 0;
		for (const line of guides) {
			for (const offset of [0, -span / 2, span / 2]) {
				const d = line - (center + offset);
				if (Math.abs(d) < bestDist) {
					bestDist = Math.abs(d);
					snappedAt = line;
					delta = d;
				}
			}
		}
		const finalCenter = Math.max(minCenter, Math.min(maxCenter, center + delta));
		return { center: finalCenter, at: snappedAt };
	}

	const sx = solve(b.cx, b.width, canvas.width, xGuides);
	const sy = solve(b.cy, b.height, canvas.height, yGuides);
	return {
		x: Math.round(sx.center - width / 2),
		y: Math.round(sy.center - height / 2),
		vertical: sx.at,
		horizontal: sy.at,
	};
}
