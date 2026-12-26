import {
	Projects,
	newState,
	type State,
} from "../../packages/offline/projects.ts";
import type { Project, Session } from "../../packages/offline/workspace.ts";
import { save } from "../../packages/offline/workspace.ts";
import { check, active, read } from "../../packages/offline/storage.ts";
import type { Asset } from "../../packages/offline/media.ts";
import {
	designSizes,
	designSize,
	media,
	resolvePhoto,
	discard,
} from "./project.ts";

import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import { ProjectDocument } from "../../packages/contracts/media.ts";

import { layoutText } from "../../packages/offline/graphics/text.ts";

import { inkFor, framed, framing } from "./designs.ts";

export type Slot = { assetId: string; recipe: PhotoRecipe; aspect: number };
export const layouts = [
	"Grid",
	"Spotlight",
	"Filmstrip",
	"Sidebar",
	"Rows",
	"Columns",
	"Mosaic",
] as const;
const prefix = "00000007-0001-4000-8000-";
const key = (i: number) => prefix + String(i).padStart(12, "0");
const layoutId = (i: number) => key(i < 3 ? i : 100 + i);
export function layoutIndex(doc: Project) {
	const page = doc.scene?.pages[0]?.id;
	return layouts.findIndex((_, i) => page === layoutId(i));
}
export function slots(doc: Project): Slot[] {
	if (layoutIndex(doc) < 0) return [];
	return doc.layers.flatMap((l) => {
		const node = doc.scene!.nodes.find((n) => n.id === l.id);
		return node?.hidden && l.content.kind === "media"
			? [
					{
						assetId: l.content.assetId,
						recipe: l.content.photo ?? { version: 1 as const },
						aspect: node.width / node.height,
					},
				]
			: [];
	});
}
export function gradeSlot(
	doc: Project,
	index: number,
	recipe: PhotoRecipe,
	all = false,
): Project {
	const count = slots(doc).length;
	check(index >= 0 && index < count, "missing slot");
	return {
		...doc,
		layers: doc.layers.map((l, i) => {
			if (l.content.kind !== "media" || (!all && i % count !== index)) return l;
			return {
				...l,
				content: {
					...l.content,
					photo: { ...recipe, geometry: l.content.photo?.geometry },
				},
			};
		}),
	};
}

export const signatureId = key(99);
export function signature(doc: Project) {
	const l = doc.layers.find((l) => l.id === signatureId);
	return l?.content.kind === "text" ? l.content.text : "Kyzenn";
}
export function signed(doc: Project, value = signature(doc)): Project {
	const scene = doc.scene!,
		canvas = doc.canvas!;
	const nodes = scene.nodes.filter((n) => n.id !== signatureId);
	const layers = doc.layers.filter((l) => l.id !== signatureId);
	const old = scene.nodes.find((n) => n.id === signatureId);
	const width = Math.min(340, Math.round(canvas.width * 0.31)),
		height = 62;
	const type = {
		font: "signature" as const,
		size: 42,
		align: "right" as const,
	};
	const text = value.trim();
	while (type.size > 20 && layoutText(text, type, width, height).overflow)
		type.size--;
	const measured = layoutText(text, type, width, height);
	check(
		!text || (!measured.overflow && !measured.missing),
		"Shorten the signature",
	);
	// Prefer a free corner with a contrasting paper or photo backing.
	const corners = [
		[canvas.width - width - 32, canvas.height - height - 12],
		[32, canvas.height - height - 12],
		[canvas.width - width - 32, 16],
		[32, 16],
	] as const;
	const [x, y] =
		corners.find(
			([x, y]) =>
				!nodes.some(
					(n) =>
						!n.hidden &&
						n.paint.kind === "layer" &&
						n.paint.type &&
						n.x < x + width &&
						n.x + n.width > x + width * 0.45 &&
						n.y < y + height &&
						n.y + n.height > y,
				),
		) ?? corners[0];
	const backing = nodes.findLast(
		(n) =>
			!n.hidden &&
			n.x <= x + width - 62 &&
			n.x + n.width > x + width - 62 &&
			n.y <= y + height / 2 &&
			n.y + n.height > y + height / 2,
	);
	const color =
		backing?.paint.kind === "rect" ? inkFor(backing.paint.color) : "#ffffff";

	nodes.push({
		id: signatureId,
		x: old?.x ?? x,
		y: old?.y ?? y,
		width,
		height,
		hidden: !text,
		opacity: 0.88,
		paint: { kind: "layer", type },
	});
	layers.push({
		schemaVersion: 1,
		id: signatureId,
		opacity: 1,
		edits: [],
		content: {
			kind: "text",
			text,
			color,
		},
	});
	const pages = scene.pages.map((p, i) =>
		i
			? p
			: {
					...p,
					children: [
						...p.children.filter((k) => k !== signatureId),
						signatureId,
					],
				},
	);
	return ProjectDocument.parse({
		...doc,
		scene: { ...scene, nodes, pages },
		layers,
	});
}

export function collage(
	doc: Project,
	photos: Slot[],
	layout: number,
	size: number,
	title = "",
	caption = "",
	mark = signature(doc),
): Project {
	const count = photos.length;
	check(count >= 2 && count <= 6 && layouts[layout], "invalid collage");
	const [a, b] = designSizes[size]!,
		scale = 1080 / Math.min(a, b);
	const w = a * scale,
		h = b * scale;
	const nodes: NonNullable<Project["scene"]>["nodes"] = [],
		layers: Project["layers"] = [];
	const paper = layout === 2 ? "#0c1921" : layout === 1 ? "#f5eee3" : "#faf9f6";
	const ink = layout === 2 ? "#fffaf0" : "#191815";
	nodes.push({
		id: key(4),
		x: 0,
		y: 0,
		width: w,
		height: h,
		paint: { kind: "rect", color: paper },
	});
	function photo(
		i: number,
		x: number,
		y: number,
		width: number,
		height: number,
		hidden = false,
	) {
		const id = key(nodes.length + 10);
		const { assetId, recipe, aspect } = photos[i]!;
		nodes.push({ id, x, y, width, height, hidden, paint: { kind: "layer" } });
		const crop = recipe.geometry?.crop;
		const ratio =
			crop?.ratio ?? (aspect * (crop?.width ?? 1)) / (crop?.height ?? 1);
		const frame = framing(ratio, width / height, { x: 0.5, y: 0.5 });
		layers.push({
			id,
			schemaVersion: 1,
			edits: [],
			opacity: 1,
			content: {
				kind: "media",
				assetId,
				photo: hidden ? recipe : framed(recipe, aspect, frame),
			},
		});
	}
	photos.forEach(({ aspect }, i) => {
		photo(
			i,
			0,
			0,
			Math.max(1, Math.round(1600 * Math.min(1, aspect))),
			Math.max(1, Math.round(1600 * Math.min(1, 1 / aspect))),
			true,
		);
	});
	const pad = layout === 0 ? 16 : 48,
		gap = layout === 2 ? 24 : 12;
	const top = title.trim() ? 166 : pad;
	const bottom = h - (caption.trim() ? 126 : 82);
	const width = w - pad * 2,
		height = bottom - top;
	function row(
		start: number,
		n: number,
		x: number,
		y: number,
		rw: number,
		rh: number,
	) {
		for (let col = 0; col < n; col++) {
			const left = Math.round(((rw + gap) * col) / n);
			photo(
				start + col,
				x + left,
				y,
				Math.round(((rw + gap) * (col + 1)) / n) - gap - left,
				rh,
			);
		}
	}
	if (layout === 3) {
		const hero = Math.round(width * (count > 4 ? 0.48 : 0.61));
		photo(0, pad, top, hero, height);
		const rows = count > 4 ? 2 : count - 1;
		let start = 1;
		for (let r = 0; r < rows; r++) {
			const n = Math.ceil((count - start) / (rows - r));
			const y = Math.round(((height + gap) * r) / rows);
			row(
				start,
				n,
				pad + hero + gap,
				top + y,
				width - hero - gap,
				Math.round(((height + gap) * (r + 1)) / rows) - y - gap,
			);
			start += n;
		}
	} else if (layout === 4) {
		for (let i = 0; i < count; i++) {
			const y = Math.round(((height + gap) * i) / count);
			photo(
				i,
				pad,
				top + y,
				width,
				Math.round(((height + gap) * (i + 1)) / count) - y - gap,
			);
		}
	} else if (layout === 5) {
		row(0, count, pad, top, width, height);
	} else if (layout === 6) {
		const rows = Math.ceil(count / 2);
		for (let r = 0; r < rows; r++) {
			const y = Math.round(((height + gap) * r) / rows);
			const rh = Math.round(((height + gap) * (r + 1)) / rows) - y - gap;
			const paired = r * 2 + 1 < count;
			const split = paired
				? Math.round((width - gap) * (r % 2 ? 0.62 : 0.38))
				: width;
			photo(2 * r, pad, top + y, split, rh);
			if (paired)
				photo(2 * r + 1, pad + split + gap, top + y, width - split - gap, rh);
		}
	} else if (layout === 2) {
		// Offset each strip and alternate tall and short frames.
		const columns = count <= 3 ? count : count === 4 ? 2 : 3;
		const columnWidth = Math.floor((width + gap) / columns) - gap;
		const step = Math.round(height * 0.065);
		for (let i = 0; i < count; i++) {
			const col = i % columns,
				x = pad + col * (columnWidth + gap);
			const stagger = col % 2 === 0 ? 0 : step;
			const split = Math.round(height * (col % 2 === 0 ? 0.58 : 0.42));
			if (i >= columns)
				photo(i, x, top + split + gap, columnWidth, height - split - gap);
			else if (i + columns < count) photo(i, x, top, columnWidth, split);
			else photo(i, x, top + stagger, columnWidth, height - step);
		}
	} else if (layout === 1) {
		const split = Math.round(
			height * (count === 2 ? 0.62 : count > 4 ? 0.5 : 0.58),
		);
		photo(0, pad, top, width, split);
		const rows = count > 4 ? 2 : 1,
			first = Math.ceil((count - 1) / rows);
		const rh = Math.floor((height - split) / rows) - gap;
		row(1, first, pad, top + split + gap, width, rh);
		if (rows === 2)
			row(
				1 + first,
				count - first - 1,
				pad,
				top + split + rh + 2 * gap,
				width,
				rh,
			);
	} else {
		const rows = count === 2 ? (w > h ? 1 : 2) : count > 4 && h > w ? 3 : 2;
		let start = 0;
		for (let r = 0; r < rows; r++) {
			const n = Math.ceil((count - start) / (rows - r));
			const y = Math.round((r * (height + gap)) / rows);
			row(
				start,
				n,
				pad,
				top + y,
				width,
				Math.round(((r + 1) * (height + gap)) / rows) - y - gap,
			);
			start += n;
		}
	}
	function copy(
		text: string,
		y: number,
		height: number,
		size: number,
		font: "display" | "mono",
	) {
		if (!text.trim()) return;
		const id = key(font === "display" ? 80 : 81),
			width = w - 112 - (font === "mono" ? 310 : 0);
		const type = {
			font,
			size,
			tracking: font === "display" ? -1 : 0,
			align:
				layout === 1 && font === "display"
					? ("center" as const)
					: ("left" as const),
		};
		while (type.size > 22 && layoutText(text, type, width, height).overflow)
			type.size--;
		const fit = layoutText(text, type, width, height);
		check(!fit.overflow && !fit.missing, "Shorten the text");
		nodes.push({ id, x: 56, y, width, height, paint: { kind: "layer", type } });
		layers.push({
			schemaVersion: 1,
			id,
			edits: [],
			opacity: 1,
			content: {
				kind: "text",
				text,
				color:
					font === "mono"
						? ink
						: layout === 1
							? "#793a25"
							: layout === 2
								? "#91e8c2"
								: ink,
			},
		});
	}
	copy(title, 22, 132, 96, "display");
	copy(caption, bottom + 16, 96, 34, "mono");
	const result = signed(
		{
			...doc,
			kind: "poster",
			canvas: { width: w, height: h, colour: "srgb" },
			export: doc.export && { ...doc.export, width: w, height: h },
			layers,
			scene: {
				version: 1,
				nodes,
				pages: [
					{ id: layoutId(layout), safe: 48, children: nodes.map((n) => n.id) },
				],
			},
		},
		mark,
	);
	const last = result.layers.at(-1)!.content;
	if (last.kind === "text") last.color = ink;
	return result;
}

export type InputPhoto = { asset: Asset; width: number; height: number };
// Choose the arrangement that retains the most of the selected photos.
export function bestFit(pages: (Project | undefined)[]) {
	let best = -1,
		score = -1;
	pages.forEach((page, i) => {
		if (!page) return;
		const images = slots(page);
		let total = 0;
		for (const [j, image] of images.entries()) {
			const id = page.layers[images.length + j]!.id;
			const n = page.scene!.nodes.find((node) => node.id === id)!;
			const ratio = n.width / n.height / image.aspect;
			total += Math.min(ratio, 1 / ratio);
		}
		if (total > score) {
			score = total;
			best = i;
		}
	});
	return best;
}
export function words(doc: Project) {
	if (layoutIndex(doc) >= 0)
		return [80, 81].map((i) => {
			const l = doc.layers.find((l) => l.id === key(i));
			return l?.content.kind === "text" ? l.content.text : "";
		});

	return doc.layers.flatMap((l) =>
		l.content.kind === "text" && l.id !== signatureId ? [l.content.text] : [],
	);
}
export async function saveCollage(
	session: Session,
	inputs: InputPhoto[],
	signal: AbortSignal,
	item?: State,
) {
	const kept = new Set<string>();
	try {
		const result = await session.run(async (tx, w) => {
			active(signal);
			const doc = item?.document ?? {
				schemaVersion: 1 as const,
				name: "Collage",
				layers: [],
			};
			const photos = slots(doc);
			if (item && !photos.length) {
				const base = media(doc);
				const a = await read<Asset>(tx, "asset/" + base.assetId);
				check(a, "missing photo");
				const ratio = a.info.width / a.info.height;
				photos.push({
					...base,
					aspect:
						(base.recipe.geometry?.rotation ?? 0) % 180 ? 1 / ratio : ratio,
				});
			}
			const retained = [];
			for (const { asset, width, height } of inputs) {
				const assetId = await resolvePhoto(tx, asset);
				if (assetId === asset.id) retained.push(assetId);
				photos.push({
					assetId,
					aspect: width / height,
					recipe: { version: 1 },
				});
			}
			const [title, caption] = words(doc);
			const pages = layouts.map((_, index) =>
				collage(doc, photos, index, designSize(doc), title, caption),
			);
			const page = pages[bestFit(pages)]!;
			let state: State;
			if (item)
				state = await new Projects(session).commit(
					tx,
					w,
					item.id,
					item.revision,
					(h) => {
						check(!h.deleted, "deleted");
						h.document = page;
					},
				);
			else {
				state = newState(session.uuid(), page);
				await save(tx, w, state, session.uuid);
			}
			active(signal);
			return { state, retained };
		});
		for (const id of result.retained) kept.add(id);
		return result.state;
	} finally {
		for (const { asset } of inputs)
			if (!kept.has(asset.id)) await discard(session, asset);
	}
}

// Visible frames are derived from the untouched hidden slot, never the last zoom.
export function reframe(
	doc: Project,
	index: number,
	box: { x: number; y: number; width: number; height: number },
	x: number,
	y: number,
	zoom: number,
	fit = false,
): Project {
	const photos = slots(doc),
		source = photos[index],
		layer = doc.layers[photos.length + index];
	check(
		source &&
			layer?.content.kind === "media" &&
			source.assetId === layer.content.assetId &&
			doc.scene,
		"missing slot",
	);
	const { recipe, aspect } = source;
	const crop = recipe.geometry?.crop;
	const ratio =
		crop?.ratio ?? (aspect * (crop?.width ?? 1)) / (crop?.height ?? 1);
	const width = fit
		? Math.max(1, Math.round(Math.min(box.width, box.height * ratio)))
		: box.width;
	const height = fit
		? Math.max(1, Math.round(Math.min(box.height, box.width / ratio)))
		: box.height;
	const frame = framing(
		ratio,
		width / height,
		{ x: 0.5, y: 0.5 },
		Math.max(1, Math.min(4, zoom)),
	);
	frame.x = (1 - frame.width) * Math.max(0, Math.min(1, x));
	frame.y = (1 - frame.height) * Math.max(0, Math.min(1, y));
	const photo = fit ? recipe : framed(recipe, aspect, frame);
	return {
		...doc,
		scene: {
			...doc.scene,
			nodes: doc.scene.nodes.map((n) =>
				n.id === layer.id
					? {
							...n,
							x: box.x + Math.round((box.width - width) / 2),
							y: box.y + Math.round((box.height - height) / 2),
							width,
							height,
						}
					: n,
			),
		},
		layers: doc.layers.map((l) =>
			l === layer ? { ...layer, content: { ...layer.content, photo } } : l,
		),
	};
}

// Recover controls from saved geometry without adding another persistent crop.
export function frameSettings(
	doc: Project,
	index: number,
	box: { width: number; height: number },
) {
	const photos = slots(doc),
		source = photos[index],
		layer = doc.layers[photos.length + index];
	check(source && layer?.content.kind === "media", "missing slot");
	const bounds = doc.scene?.nodes.find((n) => n.id === layer.id);
	const crop = layer.content.photo?.geometry?.crop;
	if (!crop || bounds?.width !== box.width || bounds.height !== box.height)
		return { fit: true, x: 0.5, y: 0.5, zoom: 1 };
	const g = source.recipe.geometry;
	const base = framed(source.recipe, source.aspect, {
		x: 0,
		y: 0,
		width: 1,
		height: 1,
	}).geometry.crop;
	let x = (crop.x - base.x) / base.width,
		y = (crop.y - base.y) / base.height,
		w = crop.width / base.width,
		h = crop.height / base.height;
	if (g?.flipX) x = 1 - x - w;
	if (g?.flipY) y = 1 - y - h;
	const turns = ((((g?.rotation ?? 0) % 360) + 360) % 360) / 90;
	for (let i = 0; i < turns; i++) [x, y, w, h] = [1 - y - h, x, h, w];
	const position = (start: number, size: number) =>
		size >= 0.999999 ? 0.5 : Math.max(0, Math.min(1, start / (1 - size)));
	return {
		fit: false,
		x: position(x, w),
		y: position(y, h),
		zoom: Math.max(1, Math.min(4, 1 / Math.max(w, h))),
	};
}
