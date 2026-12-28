import { textMask } from "./text.ts";
import { ProjectDocument } from "../../contracts/media.ts";
import { parseSvg, type SceneNode } from "../../contracts/scene.ts";
import { active, check } from "../storage.ts";
import { supportedAssets, type Project, type Session } from "../workspace.ts";
import { renderLayer } from "../photo/project.ts";
import type { Raster } from "../photo/decode.ts";
import { transform } from "./layout.ts";

const surface = (width: number, height: number): Raster => ({
	width,
	height,
	data: new Uint8Array(4 * width * height),
	orientation: 1,
	space: "srgb",
});
function rgb(hex: string) {
	const bits = parseInt(hex.slice(1), 16);
	return [bits >> 16, (bits >> 8) & 255, bits & 255];
}
function distSegment(
	px: number,
	py: number,
	ax: number,
	ay: number,
	bx: number,
	by: number,
) {
	const vx = bx - ax,
		vy = by - ay;
	const len2 = vx * vx + vy * vy;
	const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2)) : 0;
	return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}
function shapeCoverage(
	kind: string,
	x: number,
	y: number,
	w: number,
	h: number,
	radius = 0,
	strokeWidth = 0,
): { fill: number; stroke: number } {
	const dx = Math.abs(x - w / 2),
		dy = y - h / 2;
	if (kind === "line" || kind === "arrow") {
		const thick = Math.max(2, strokeWidth || Math.min(h, Math.max(4, h * 0.25)));
		const halfT = thick / 2;
		const head = kind === "arrow" ? Math.min(w * 0.35, Math.max(thick * 3, h * 0.5)) : 0;
		const shaftEnd = w - head;
		let d = distSegment(x, y, halfT, h / 2, Math.max(halfT, shaftEnd), h / 2) - halfT;
		if (kind === "arrow") {
			const topD = distSegment(x, y, shaftEnd, Math.max(halfT, h / 2 - head * 0.65), w - halfT, h / 2) - halfT;
			const botD = distSegment(x, y, shaftEnd, Math.min(h - halfT, h / 2 + head * 0.65), w - halfT, h / 2) - halfT;
			d = Math.min(d, topD, botD);
		}
		const cov = Math.min(1, Math.max(0, 0.5 - d));
		return { fill: cov, stroke: 0 };
	}
	if (kind === "ellipse") {
		const sdf = ((1 - Math.hypot((dx * 2) / w, (dy * 2) / h)) * Math.min(w, h)) / 2;
		const fill = Math.min(1, Math.max(0, 0.5 + sdf));
		const stroke =
			strokeWidth > 0
				? Math.min(1, Math.max(0, 0.5 + (strokeWidth / 2 - Math.abs(sdf))))
				: 0;
		return { fill, stroke };
	}
	if (kind === "triangle") {
		const dSide = (y * w) / (2 * h) - dx;
		const dBot = h - y;
		const sdf = Math.min(dSide, dBot);
		const fill = Math.min(1, Math.max(0, 0.5 + dSide));
		const stroke =
			strokeWidth > 0
				? Math.min(1, Math.max(0, 0.5 + (strokeWidth / 2 - Math.abs(sdf))))
				: 0;
		return { fill, stroke };
	}
	const r = kind === "rounded" ? Math.min(radius || Math.min(w, h) * 0.18, w / 2, h / 2) : Math.min(radius, w / 2, h / 2);
	if (r > 0) {
		const qx = Math.abs(x - w / 2) - (w / 2 - r);
		const qy = Math.abs(y - h / 2) - (h / 2 - r);
		const sdf = -(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r);
		const fill = Math.min(1, Math.max(0, 0.5 + sdf));
		const stroke =
			strokeWidth > 0
				? Math.min(1, Math.max(0, 0.5 + (strokeWidth / 2 - Math.abs(sdf))))
				: 0;
		return { fill, stroke };
	}
	const edgeDist = Math.min(x, w - x, y, h - y);
	const stroke =
		strokeWidth > 0
			? Math.min(1, Math.max(0, 0.5 + (strokeWidth - edgeDist)))
			: 0;
	return { fill: 1, stroke };
}
function coverage(kind: string, x: number, y: number, w: number, h: number) {
	return shapeCoverage(kind, x, y, w, h).fill;
}
function over(
	dst: Uint8Array,
	i: number,
	src: ArrayLike<number>,
	j: number,
	a: number,
	mode?: SceneNode["blend"],
) {
	if (!a) return;
	const b = dst[i + 3]! / 255,
		out = a + b * (1 - a);
	for (let k = 0; k < 3; k++) {
		const s = src[j + k]!,
			d = dst[i + k]!;
		const blend =
			mode === "multiply"
				? (s * d) / 255
				: mode === "screen"
					? s + d - (s * d) / 255
					: s;
		dst[i + k] = Math.round(
			(s * a * (1 - b) + blend * a * b + d * b * (1 - a)) / out,
		);
	}
	dst[i + 3] = Math.round(out * 255);
}
function texture(
	p: Extract<SceneNode["paint"], { kind: "texture" }>,
	x: number,
	y: number,
) {
	const u = x / p.scale,
		v = y / p.scale;
	let hash =
		p.seed ^
		Math.imul(Math.floor(u), 374761393) ^
		Math.imul(Math.floor(v), 668265263);
	hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
	const noise = ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
	if (p.pattern === "grain") return noise * p.density;
	return Math.hypot((u % 1) - 0.5, (v % 1) - 0.5) <
		p.density * (0.35 + 0.15 * noise)
		? 1
		: 0;
}

// Compute extra visual bleed margin needed so shadows, strokes and text padding never clip.
export function nodeBleed(n: SceneNode): number {
	const p = n.paint;
	if (p.kind === "layer" && p.type) {
		const t = p.type;
		const bgPad = t.background ? Math.max(t.background.paddingX, t.background.paddingY) : 0;
		const shPad = t.shadow
			? Math.max(Math.abs(t.shadow.offsetX), Math.abs(t.shadow.offsetY)) + t.shadow.blur
			: 0;
		const stPad = t.stroke ? t.stroke.width : 0;
		return Math.ceil(Math.max(bgPad, shPad, stPad));
	}
	if ("shadow" in p && p.shadow) {
		return Math.ceil(
			Math.max(Math.abs(p.shadow.offsetX), Math.abs(p.shadow.offsetY)) +
				p.shadow.blur +
				("strokeWidth" in p ? (p.strokeWidth ?? 0) : 0),
		);
	}
	return 0;
}

export async function renderPage(
	session: Session,
	input: Project,
	pageId: string,
	signal?: AbortSignal,
	sampleLayers = false,
) {
	active(signal);
	const doc = ProjectDocument.parse(input),
		scene = doc.scene;
	const page = scene?.pages.find((p) => p.id === pageId);
	check(doc.canvas && scene && page, "missing page");
	check(
		await session.run((tx) => supportedAssets(tx, doc)),
		"unsupported_document",
	);
	active(signal);
	const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
	const canvas = surface(doc.canvas.width, doc.canvas.height);
	let last = Date.now();
	async function poll() {
		active(signal);
		if (Date.now() - last >= 12) {
			await new Promise<void>((resolve) => setTimeout(resolve, 0));
			active(signal);
			last = Date.now();
		}
	}
	async function paint(target: Raster, ids: string[]) {
		for (const key of ids) {
			await poll();
			const n = nodes.get(key)!;
			if (n.hidden || n.opacity === 0) continue;
			const p = n.paint;
			const bleed = nodeBleed(n);
			const effNode: SceneNode =
				bleed > 0
					? {
							...n,
							x: n.x - bleed,
							y: n.y - bleed,
							width: n.width + bleed * 2,
							height: n.height + bleed * 2,
						}
					: n;
			const b = transform(effNode);
			const left = Math.max(0, Math.floor(b.x)),
				top = Math.max(0, Math.floor(b.y));
			const right = Math.min(target.width, Math.ceil(b.x + b.width)),
				bottom = Math.min(target.height, Math.ceil(b.y + b.height));
			if (left >= right || top >= bottom) continue;
			let opacity = n.opacity ?? 1,
				src: Raster | undefined;
			if (p.kind === "group") {
				src = surface(n.width, n.height);
				await paint(src, p.children);
			} else if (p.kind === "layer") {
				const layer = doc.layers.find((l) => l.id === key)!;
				opacity *= layer.opacity;
				if (layer.content.kind === "media")
					src = await renderLayer(session, doc, key, {
						signal,
						nodeSize:
							sampleLayers &&
							!n.rotation &&
							b.s === 1 &&
							Number.isInteger(n.x) &&
							Number.isInteger(n.y)
								? { width: n.width, height: n.height }
								: undefined,
					});
				else {
					check(p.type, "missing type");
					src = surface(effNode.width, effNode.height);
					textMask(
						src.data,
						effNode.width,
						effNode.height,
						layer.content.text,
						rgb(layer.content.color),
						p.type,
						bleed,
						bleed,
					);
				}
			}
			const color = "color" in p ? rgb(p.color) : [];
			const strokeRgb =
				"strokeColor" in p && p.strokeColor ? rgb(p.strokeColor) : undefined;
			const strokeWidth = "strokeWidth" in p ? (p.strokeWidth ?? 0) : 0;
			const fillOpacity = "fillOpacity" in p ? (p.fillOpacity ?? 1) : 1;
			const radius = "radius" in p ? (p.radius ?? 0) : 0;
			const svg = p.kind === "svg" ? parseSvg(p.source) : undefined;
			const shapes = svg?.shapes
				.map((s) => ({ ...s, rgb: rgb(s.color) }))
				.reverse();
			for (let y = top; y < bottom; y++) {
				if ((y - top) % 8 === 0) await poll();
				for (let x = left; x < right; x++) {
					const dx = x + 0.5 - b.cx,
						dy = y + 0.5 - b.cy;
					const u = (dx * b.cos + dy * b.sin) / b.s + effNode.width / 2,
						v = (dy * b.cos - dx * b.sin) / b.s + effNode.height / 2;
					if (u < 0 || v < 0 || u >= effNode.width || v >= effNode.height)
						continue;
					const i = 4 * (y * target.width + x);
					const localU = u - bleed;
					const localV = v - bleed;
					const alpha =
						opacity *
						(n.mask ? coverage(n.mask, localU, localV, n.width, n.height) : 1);
					if (src) {
						const j =
							4 *
							(Math.floor((v * src.height) / effNode.height) * src.width +
								Math.floor((u * src.width) / effNode.width));
						over(
							target.data,
							i,
							src.data,
							j,
							(alpha * src.data[j + 3]!) / 255,
							n.blend,
						);
					} else if (svg && shapes) {
						const sx = (localU * svg.width) / n.width,
							sy = (localV * svg.height) / n.height;
						for (const shape of shapes) {
							const a = sx - shape.x,
								c = sy - shape.y;
							if (
								a >= 0 &&
								a < shape.width &&
								c >= 0 &&
								c < shape.height &&
								(shape.kind === "rect" ||
									(a / shape.width - 0.5) ** 2 +
										(c / shape.height - 0.5) ** 2 <=
										0.25)
							) {
								over(target.data, i, shape.rgb, 0, alpha, n.blend);
								break;
							}
						}
					} else if (p.kind === "texture") {
						const amount = texture(p, localU, localV);
						over(target.data, i, color, 0, alpha * amount, n.blend);
					} else {
						if (localU < 0 || localV < 0 || localU >= n.width || localV >= n.height)
							continue;
						const cov = shapeCoverage(
							p.kind,
							localU,
							localV,
							n.width,
							n.height,
							radius,
							strokeWidth,
						);
						if (cov.fill > 0 && fillOpacity > 0) {
							over(
								target.data,
								i,
								color,
								0,
								alpha * cov.fill * fillOpacity,
								n.blend,
							);
						}
						if (cov.stroke > 0 && strokeRgb && strokeWidth > 0) {
							over(target.data, i, strokeRgb, 0, alpha * cov.stroke, n.blend);
						}
					}
				}
			}
		}
	}
	await paint(canvas, page.children);
	active(signal);
	session.valid();
	return canvas;
}
