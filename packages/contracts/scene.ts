import { z } from "zod";

export const id = z.uuid().regex(/^[0-9a-f-]+$/);
const object = z.strictObject;
const edge = z.int().min(1).max(4096);
const pos = z.number().min(-8192).max(8192);
const unit = z.number().min(0).max(1);
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const children = z.array(id).max(128);

export type Primitive = {
	kind: "rect" | "ellipse";
	x: number;
	y: number;
	width: number;
	height: number;
	color: string;
};
// Parse a closed subset directly to geometry. No XML expansion, CSS or URL resolution.
export function parseSvg(source: string) {
	if (source.length > 4096) return;
	const root =
		/^<svg viewBox="0 0 ([1-9]\d{0,3}) ([1-9]\d{0,3})">([\s\S]+)<\/svg>$/.exec(
			source,
		);
	if (!root) return;
	const shapes: Primitive[] = [];
	let body = root[3]!.trim();
	while (body && shapes.length < 32) {
		const rect =
			/^<rect x="(\d{1,4})" y="(\d{1,4})" width="([1-9]\d{0,3})" height="([1-9]\d{0,3})" fill="(#[\da-fA-F]{6})"\/>/.exec(
				body,
			);
		const circle =
			/^<circle cx="(\d{1,4})" cy="(\d{1,4})" r="([1-9]\d{0,3})" fill="(#[\da-fA-F]{6})"\/>/.exec(
				body,
			);
		if (rect)
			shapes.push({
				kind: "rect",
				x: Number(rect[1]),
				y: Number(rect[2]),
				width: Number(rect[3]),
				height: Number(rect[4]),
				color: rect[5]!,
			});
		else if (circle) {
			const r = Number(circle[3]);
			shapes.push({
				kind: "ellipse",
				x: Number(circle[1]) - r,
				y: Number(circle[2]) - r,
				width: 2 * r,
				height: 2 * r,
				color: circle[4]!,
			});
		} else return;
		body = body.slice((rect ?? circle)![0].length).trim();
	}
	if (!body && shapes.length)
		return { width: Number(root[1]), height: Number(root[2]), shapes };
}

export const shadowSpec = object({
	color,
	opacity: unit,
	offsetX: z.number().min(-128).max(128),
	offsetY: z.number().min(-128).max(128),
	blur: z.number().min(0).max(128),
});
export type ShadowSpec = z.infer<typeof shadowSpec>;

export const textBackgroundSpec = object({
	color,
	opacity: unit,
	paddingX: z.number().min(0).max(128),
	paddingY: z.number().min(0).max(128),
	radius: z.number().min(0).max(128),
});
export type TextBackgroundSpec = z.infer<typeof textBackgroundSpec>;

export const textStrokeSpec = object({
	color,
	width: z.number().min(0).max(32),
	opacity: unit,
});
export type TextStrokeSpec = z.infer<typeof textStrokeSpec>;

export const fontIds = [
	// Legacy atlas & curated studio identifiers (preserved stably)
	"display",
	"mono",
	"signature",
	"serif",
	"regular",
	"pixel",
	"manrope",
	"spacegrotesk",
	"dmserifdisplay",
	"bebasneue",
	// Extended scalable vector font identifiers (07J-R2)
	"geist-light",
	"geist-medium",
	"geist-black",
	"instrument-regular",
	"mono-bold",
	"sans",
	"sans-condensed",
	"sans-black",
	"serif-classic",
	"cursive",
	"custom",
] as const;

const typography = object({
	font: z.enum(fontIds),
	size: z.int().min(4).max(512),
	tracking: z.number().min(-16).max(64).optional(),
	lineHeight: z.number().min(0.8).max(3).optional(),
	align: z.enum(["left", "center", "right"]).optional(),
	customFont: z
		.string()
		.regex(/^[a-z0-9-]{1,64}$/)
		.optional(),
	customFontName: z.string().max(80).optional(),
	weight: z.enum(["normal", "medium", "bold", "black"]).optional(),
	italic: z.boolean().optional(),
	underline: z.boolean().optional(),
	transform: z.enum(["none", "uppercase", "lowercase"]).optional(),
	background: textBackgroundSpec.optional(),
	shadow: shadowSpec.optional(),
	stroke: textStrokeSpec.optional(),
});
export type Typography = z.infer<typeof typography>;

const node = object({
	id,
	name: z.string().max(80).optional(),
	x: pos,
	y: pos,
	width: edge,
	height: edge,
	scale: z.number().min(0.05).max(8).optional(),
	rotation: z.number().min(-360).max(360).optional(),
	hidden: z.boolean().optional(),
	locked: z.boolean().optional(),
	opacity: unit.optional(),
	mask: z.enum(["ellipse", "triangle"]).optional(),
	blend: z.enum(["normal", "multiply", "screen"]).optional(),
	paint: z.discriminatedUnion("kind", [
		object({ kind: z.literal("group"), children }),
		object({ kind: z.literal("layer"), type: typography.optional() }),
		object({
			kind: z.enum(["rect", "rounded", "ellipse", "triangle", "line", "arrow"]),
			color,
			fillOpacity: unit.optional(),
			radius: z.number().min(0).max(512).optional(),
			strokeColor: color.optional(),
			strokeWidth: z.number().min(0).max(64).optional(),
			shadow: shadowSpec.optional(),
		}),
		object({
			kind: z.literal("svg"),
			source: z
				.string()
				.max(4096)
				.refine((s) => !!parseSvg(s)),
		}),
		object({
			kind: z.literal("texture"),
			pattern: z.enum(["grain", "dots"]),
			color,
			seed: z.int().min(0).max(0xffffffff),
			density: unit,
			scale: z.int().min(1).max(128),
		}),
	]),
});
export type SceneNode = z.infer<typeof node>;
export const Scene = object({
	version: z.literal(1),
	pages: z
		.array(
			object({
				id,
				children,
				safe: z.int().min(0).max(2048).optional(),
				guides: z
					.array(object({ axis: z.enum(["x", "y"]), at: pos }))
					.max(64)
					.optional(),
			}),
		)
		.min(1)
		.max(20),
	nodes: z.array(node).max(128),
});
export type Scene = z.infer<typeof Scene>;
type Pool = {
	id: string;
	content: { kind: string; text?: string };
	edits: unknown[];
}[];
export function validScene(doc: {
	scene?: Scene;
	canvas?: { width: number; height: number; colour: string };
	layers: Pool;
}) {
	const { scene, canvas, layers } = doc;
	if (!scene) return true;
	if (
		!canvas ||
		canvas.colour !== "srgb" ||
		canvas.width > 4096 ||
		canvas.height > 4096 ||
		canvas.width * canvas.height > 4_000_000
	)
		return false;
	const pool = new Map(layers.map((l) => [l.id, l]));
	const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
	if (pool.size !== layers.length || nodes.size !== scene.nodes.length)
		return false;
	let units = 0,
		work = 0,
		media = 0;
	const seen = new Set<string>();
	function visit(ids: string[], depth: number): boolean {
		for (const key of ids) {
			const n = nodes.get(key);
			if (!n || seen.has(key)) return false;
			seen.add(key);
			const p = n.paint,
				l = pool.get(key);
			const area = n.width * n.height;
			const diameter = Math.hypot(n.width, n.height) * (n.scale ?? 1);
			const visits = Math.min(
				4_000_000,
				n.rotation ? diameter ** 2 : area * (n.scale ?? 1) ** 2,
			);
			work +=
				Math.max(area, visits) *
				(p.kind === "svg" ? (parseSvg(p.source)?.shapes.length ?? 1) : 1);
			if (area > 4_000_000 || work > 48_000_000) return false;
			if (p.kind === "layer") {
				if (!l || !!p.type !== (l.content.kind === "text")) return false;
				if (p.type && l.edits.length) return false;
				if (!p.type && (++media > 12 || l.edits.length > 4)) return false;
				units += l.content.text?.length ?? 0;
				pool.delete(key);
			} else if (l) return false;
			if (p.kind === "group" && (depth >= 4 || !visit(p.children, depth + 1)))
				return false;
		}
		return true;
	}
	for (const page of scene.pages) {
		if (
			seen.has(page.id) ||
			nodes.has(page.id) ||
			2 * (page.safe ?? 0) >= Math.min(canvas.width, canvas.height)
		)
			return false;
		if (
			page.guides?.some(
				(g) =>
					g.at < 0 || g.at > (g.axis === "x" ? canvas.width : canvas.height),
			)
		)
			return false;
		seen.add(page.id);
		if (!visit(page.children, 0)) return false;
	}
	return (
		!pool.size &&
		seen.size === nodes.size + scene.pages.length &&
		units <= 16384 &&
		new TextEncoder().encode(JSON.stringify(doc)).length <= 196608
	);
}
