import { ProjectDocument } from "../../packages/contracts/media.ts";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import type { SceneNode, Typography } from "../../packages/contracts/scene.ts";
import { layoutText } from "../../packages/offline/graphics/text.ts";
import { contrast } from "../../packages/offline/styles/template.ts";
import { check } from "../../packages/offline/storage.ts";
import type { Project } from "../../packages/offline/workspace.ts";
import { designSizes, media } from "./project.ts";

export const families = [
	"Margin",
	"Masthead",
	"Signal",
	"Negative Space",
	"Contact Sheet",
	"Sleeve",
] as const;
export type Family = (typeof families)[number];
export type Point = { x: number; y: number };
export type Composition = {
	size: number;
	title: string;
	caption: string;
	aspect: number;
	sourceAspect?: number;
	focus: Point;
	fit: boolean;
	color: string;
	corner?: Point;
	foreground?: string;
	backing?: boolean;
};
const prefix = "00000007-0000-4000-8000-";
export function currentFamily(doc: Project) {
	const page = doc.scene?.pages[0]?.id;
	return page?.startsWith(prefix)
		? families[Number(page.slice(-2)) - 1]
		: undefined;
}
export function fitsWhole(doc: Project) {
	if (!currentFamily(doc)) return false;
	const photos = doc.layers.filter((l) => l.content.kind === "media");
	const main = photos[1]?.content;
	return (
		main?.kind === "media" &&
		JSON.stringify(main.photo?.geometry) ===
			JSON.stringify(media(doc).recipe.geometry)
	);
}
export function withGrade(doc: Project, recipe: PhotoRecipe): Project {
	const linked = currentFamily(doc);
	const id = media(doc).id;
	return {
		...doc,
		layers: doc.layers.map((l) => {
			if (l.content.kind !== "media" || (!linked && l.id !== id)) return l;
			return {
				...l,
				content: {
					...l.content,
					photo:
						l.id === id
							? recipe
							: { ...recipe, geometry: l.content.photo?.geometry },
				},
			};
		}),
	};
}
export function readability(paper: string, ink: string) {
	return contrast({ version: 1, paper, ink, accent: ink });
}
export function inkFor(paper: string) {
	return readability(paper, "#ffffff") > readability(paper, "#000000")
		? "#ffffff"
		: "#000000";
}

export function framing(aspect: number, ratio: number, focus: Point, zoom = 1) {
	const width = Math.min(1, ratio / aspect) / zoom,
		height = Math.min(1, aspect / ratio) / zoom;
	const start = (center: number, span: number) =>
		Math.max(0, Math.min(1 - span, center - span / 2));
	return { x: start(focus.x, width), y: start(focus.y, height), width, height };
}

// Convert a crop in displayed coordinates back into the existing source crop.
function framed(
	recipe: PhotoRecipe,
	aspect: number,
	frame: ReturnType<typeof framing>,
) {
	const g = recipe.geometry,
		turns = ((((g?.rotation ?? 0) % 360) + 360) % 360) / 90;
	check(
		Number.isInteger(turns) && !g?.straighten,
		"Reset straightening before using a layout.",
	);
	let { x, y, width: w, height: h } = frame;
	for (let i = 0; i < turns; i++) [x, y, w, h] = [y, 1 - x - w, h, w];
	if (g?.flipX) x = 1 - x - w;
	if (g?.flipY) y = 1 - y - h;
	const base = g?.crop ?? { x: 0, y: 0, width: 1, height: 1 };
	const original = turns % 2 ? 1 / aspect : aspect;
	const region = framing(
		(original * base.width) / base.height,
		base.ratio ?? (original * base.width) / base.height,
		{ x: 0.5, y: 0.5 },
	);
	const width = base.width * region.width * w,
		height = base.height * region.height * h;
	const crop = {
		width,
		height,
		x: Math.max(
			0,
			Math.min(1 - width, base.x + base.width * (region.x + x * region.width)),
		),
		y: Math.max(
			0,
			Math.min(
				1 - height,
				base.y + base.height * (region.y + y * region.height),
			),
		),
	};
	return { ...recipe, geometry: { ...g, crop } };
}
type Box = [number, number, number, number];
export function composePage(
	doc: Project,
	family: Family,
	options: Composition,
): Project {
	const { size, title, caption, aspect, focus, color, fit } = options;
	const [w, h] = designSizes[size]!;
	const short = Math.min(w, h),
		wide = w > h,
		safe = Math.ceil(short * 0.055);
	const nodes: SceneNode[] = [],
		layers: Project["layers"] = [];
	const photo = media(doc);
	const id = (n: number) => prefix + String(n).padStart(12, "0");
	function add([x, y, width, height]: Box, paint: SceneNode["paint"]) {
		const n: SceneNode = {
			id: id(100 + nodes.length),
			x: Math.round(w * x),
			y: Math.round(h * y),
			width: Math.round(w * width),
			height: Math.round(h * height),
			paint,
		};
		nodes.push(n);
		return n;
	}
	function layer(
		node: SceneNode,
		content: Project["layers"][number]["content"],
	) {
		layers.push({
			schemaVersion: 1,
			id: node.id,
			opacity: 1,
			edits: [],
			content,
		});
	}
	// A hidden source layer preserves the user's crop across reversible layout changes.
	const source = add([0, 0, 1, 1], { kind: "layer" });
	source.hidden = true;
	layer(source, { kind: "media", assetId: photo.assetId, photo: photo.recipe });
	function rect(box: Box, fill: string) {
		add(box, { kind: "rect", color: fill });
	}
	function picture(box: Box, point = focus, zoom = 1) {
		const n = add(box, { kind: "layer" });
		const ratio = n.width / n.height;
		if (fit && zoom === 1) {
			const width = Math.round(Math.min(n.width, n.height * aspect)),
				height = Math.round(Math.min(n.height, n.width / aspect));
			n.x += Math.round((n.width - width) / 2);
			n.y += Math.round((n.height - height) / 2);
			n.width = Math.max(width, 1);
			n.height = Math.max(height, 1);
		}
		const frame = framing(aspect, n.width / n.height, point, zoom);
		layer(n, {
			kind: "media",
			assetId: photo.assetId,
			photo:
				fit && zoom === 1
					? photo.recipe
					: framed(photo.recipe, options.sourceAspect ?? aspect, frame),
		});
	}
	function type(
		text: string,
		box: Box,
		ink: string,
		scale: number,
		align: Typography["align"] = "left",
		font: Typography["font"] = "display",
	) {
		if (!text.trim()) return;
		const n = add(box, { kind: "layer" });
		for (let size = Math.round(short * scale); size >= 12; size--) {
			const style: Typography = { font, align, size, lineHeight: 1.17 };
			const layout = layoutText(text, style, n.width, n.height);
			check(
				!layout.missing,
				"Use letters and symbols supported by the studio fonts.",
			);
			if (layout.overflow) continue;
			n.paint = { kind: "layer", type: style };
			layer(n, { kind: "text", text, color: ink });
			return;
		}
		throw Error("Shorten the text or choose a larger layout.");
	}
	const ivory = "#fbf6eb",
		black = "#141414",
		ink = inkFor(color);
	switch (family) {
		case "Margin":
			rect([0, 0, 1, 1], ivory);
			picture([0.055, 0.045, 0.89, caption ? 0.61 : 0.71]);
			type(title, [0.065, caption ? 0.68 : 0.78, 0.86, 0.155], black, 0.113);
			type(caption, [0.17, 0.85, 0.76, 0.09], black, 0.032, "right", "mono");
			break;
		case "Masthead":
			rect([0, 0, 1, 1], black);
			type(title, [0.07, 0.06, 0.86, 0.32], ivory, 0.184);
			type(caption, [0.07, 0.39, 0.86, 0.075], ivory, 0.035, "right", "mono");
			picture([0, 0.48, 1, 0.52]);
			break;
		case "Signal":
			rect([0, 0, 1, 1], color);
			rect(wide ? [0.47, 0, 0.53, 1] : [0, 0.43, 1, 0.57], ink);
			picture(wide ? [0.5, 0.075, 0.46, 0.85] : [0.058, 0.47, 0.884, 0.48]);
			type(
				title,
				wide ? [0.055, 0.115, 0.39, 0.57] : [0.065, 0.065, 0.87, 0.23],
				ink,
				0.115,
				"left",
				"mono",
			);
			type(
				caption,
				wide ? [0.055, 0.72, 0.38, 0.19] : [0.065, 0.31, 0.86, 0.1],
				ink,
				0.034,
			);
			break;
		case "Negative Space": {
			rect([0, 0, 1, 1], black);
			picture([0, 0, 1, 1]);
			const right = !!options.corner?.x,
				top = options.corner?.y === 0;
			const x = right ? 0.345 : 0.065,
				y = top ? 0.075 : 0.66;
			const foreground = options.foreground ?? "#ffffff";
			if (options.backing !== false)
				rect(
					[x - 0.025, y - 0.023, 0.64, 0.31],
					foreground === "#ffffff" ? "#101010" : "#ffffff",
				);
			type(
				title,
				[x, y, 0.59, 0.16],
				foreground,
				0.078,
				right ? "right" : "left",
			);
			type(
				caption,
				[x, y + 0.165, 0.59, 0.105],
				foreground,
				0.031,
				right ? "right" : "left",
				"mono",
			);
			break;
		}
		case "Contact Sheet":
			rect([0, 0, 1, 1], "#191916");
			picture([0.05, 0.052, 0.59, 0.685]);
			picture([0.655, 0.052, 0.295, 0.333], { x: 0.25, y: 0.3 }, 1.7);
			picture([0.655, 0.404, 0.295, 0.333], { x: 0.75, y: 0.7 }, 2.1);
			type(title, [0.062, 0.766, 0.87, 0.1], ivory, 0.058, "left", "mono");
			type(caption, [0.062, 0.873, 0.87, 0.066], ivory, 0.029, "left", "mono");
			break;
		case "Sleeve": {
			rect([0, 0, 1, 1], color);
			const side = Math.min(w * 0.77, h * 0.54);
			picture([0.5 - side / (2 * w), 0.085, side / w, side / h]);
			type(title, [0.08, 0.66, 0.84, 0.155], ink, 0.088, "center");
			type(caption, [0.085, 0.834, 0.83, 0.09], ink, 0.029, "center", "mono");
			break;
		}
	}
	return ProjectDocument.parse({
		...doc,
		kind: "poster",
		canvas: { width: w, height: h, colour: "srgb" },
		layers,
		export: doc.export && { ...doc.export, width: w, height: h },
		scene: {
			version: 1,
			nodes,
			pages: [
				{
					id: id(families.indexOf(family) + 1),
					safe,
					children: nodes.map((n) => n.id),
				},
			],
		},
	});
}
