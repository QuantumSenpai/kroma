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
function coverage(kind: string, x: number, y: number, w: number, h: number) {
	const dx = Math.abs(x - w / 2),
		dy = y - h / 2;
	if (kind === "ellipse")
		return Math.min(
			1,
			Math.max(
				0,
				0.5 +
					((1 - Math.hypot((dx * 2) / w, (dy * 2) / h)) * Math.min(w, h)) / 2,
			),
		);
	if (kind === "triangle")
		return Math.min(1, Math.max(0, 0.5 + (y * w) / (2 * h) - dx));
	return 1;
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
			const p = n.paint,
				b = transform(n);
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
					src = surface(n.width, n.height);
					textMask(
						src.data,
						n.width,
						n.height,
						layer.content.text,
						rgb(layer.content.color),
						p.type,
					);
				}
			}
			const color = "color" in p ? rgb(p.color) : [];
			const svg = p.kind === "svg" ? parseSvg(p.source) : undefined;
			const shapes = svg?.shapes
				.map((s) => ({ ...s, rgb: rgb(s.color) }))
				.reverse();
			for (let y = top; y < bottom; y++) {
				if ((y - top) % 8 === 0) await poll();
				for (let x = left; x < right; x++) {
					const dx = x + 0.5 - b.cx,
						dy = y + 0.5 - b.cy;
					const u = (dx * b.cos + dy * b.sin) / b.s + n.width / 2,
						v = (dy * b.cos - dx * b.sin) / b.s + n.height / 2;
					if (u < 0 || v < 0 || u >= n.width || v >= n.height) continue;
					const i = 4 * (y * target.width + x);
					const alpha =
						opacity * (n.mask ? coverage(n.mask, u, v, n.width, n.height) : 1);
					if (src) {
						const j =
							4 *
							(Math.floor((v * src.height) / n.height) * src.width +
								Math.floor((u * src.width) / n.width));
						over(
							target.data,
							i,
							src.data,
							j,
							(alpha * src.data[j + 3]!) / 255,
							n.blend,
						);
					} else if (svg && shapes) {
						const sx = (u * svg.width) / n.width,
							sy = (v * svg.height) / n.height;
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
					} else {
						const amount =
							p.kind === "texture"
								? texture(p, u, v)
								: coverage(p.kind, u, v, n.width, n.height);
						over(target.data, i, color, 0, alpha * amount, n.blend);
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
