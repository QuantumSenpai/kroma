import type { Raster } from "../../packages/offline/photo/decode.ts";
import {
	linear,
	encoded,
	luminance,
} from "../../packages/offline/photo/colour.ts";
import type { Project } from "../../packages/offline/workspace.ts";
import { designSizes, media } from "./project.ts";
import {
	currentFamily,
	framing,
	overlayFor,
	readability,
	type Family,
	type Point,
} from "./designs.ts";

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const channels = Array.from({ length: 256 }, (_, i) => linear(i / 255));

// The module supplies upright pixels. Transparent areas sit on the same dark field as the page.
export function regions({ data, width, height }: Raster) {
	const levels = new Float32Array(width * height),
		edges = new Float32Array(levels.length);
	let mass = 0,
		sx = 0,
		sy = 0;
	for (let i = 0; i < levels.length; i++) {
		const alpha = data[4 * i + 3]! / 255;
		const c = (n: number) =>
			channels[Math.round(data[4 * i + n]! * alpha + 20 * (1 - alpha))]!;
		levels[i] = 0.2126 * c(0) + 0.7152 * c(1) + 0.0722 * c(2);
	}
	for (let i = 0; i < levels.length; i++) {
		const x = i % width,
			y = Math.floor(i / width);
		const e =
			Math.abs(levels[i]! - levels[x ? i - 1 : i]!) +
			Math.abs(levels[i]! - levels[y ? i - width : i]!);
		edges[i] = clamp(e * 3);
		mass += edges[i]!;
		sx += edges[i]! * (x + 0.5);
		sy += edges[i]! * (y + 0.5);
	}
	const density = mass / levels.length;
	const focus = mass
		? { x: sx / (mass * width), y: sy / (mass * height) }
		: { x: 0.5, y: 0.5 };
	function anchor(aspect: number, ratio: number, center: Point, fit: boolean) {
		const frame = framing(aspect, ratio, center);
		const bounds = framing(ratio, aspect, { x: 0.5, y: 0.5 });
		const choices = [];
		for (const x of [0, 1])
			for (const y of [0, 1]) {
				let min = 1,
					max = 0,
					noise = 0,
					count = 0;
				for (let i = 0; i < levels.length; i++) {
					const u = ((i % width) + 0.5) / width,
						v = (Math.floor(i / width) + 0.5) / height;
					const px = fit
						? bounds.x + u * bounds.width
						: (u - frame.x) / frame.width;
					const py = fit
						? bounds.y + v * bounds.height
						: (v - frame.y) / frame.height;
					if (
						px < (x ? 0.33 : 0.05) ||
						px > (x ? 0.95 : 0.67) ||
						py < (y ? 0.645 : 0.06) ||
						py > (y ? 0.945 : 0.36)
					)
						continue;
					min = Math.min(min, levels[i]!);
					max = Math.max(max, levels[i]!);
					noise += edges[i]!;
					count++;
				}
				if (fit || !count) {
					min = Math.min(min, channels[20]!);
					max = Math.max(max, channels[20]!);
				}
				const light = 1.05 / (max + 0.05),
					dark = (min + 0.05) / 0.05;
				const backing = Math.max(light, dark) < 4.5;
				const quiet = 1 - noise / Math.max(1, count);
				choices.push({
					corner: { x, y },
					foreground: light >= dark ? "#ffffff" : "#000000",
					backing,
					quiet,
					contrast: backing
						? light >= dark
							? readability("#101010", "#ffffff")
							: 21
						: Math.max(light, dark),
				});
			}
		return choices.sort(
			(a, b) => Number(a.backing) - Number(b.backing) || b.quiet - a.quiet,
		)[0]!;
	}
	return {
		density,
		focus,
		anchor,
		uncertain: density < 0.035 || density > 0.68,
	};
}

export function previousFrame(doc: Project) {
	if (!currentFamily(doc)) return;
	const layers = doc.layers.flatMap((l) =>
		l.content.kind === "media" ? [l.content.photo?.geometry] : [],
	);
	const base = layers[0],
		crop = layers[1]?.crop;
	if (!crop) return;
	let x =
		(crop.x + crop.width / 2 - (base?.crop?.x ?? 0)) / (base?.crop?.width ?? 1);
	let y =
		(crop.y + crop.height / 2 - (base?.crop?.y ?? 0)) /
		(base?.crop?.height ?? 1);
	if (base?.flipX) x = 1 - x;
	if (base?.flipY) y = 1 - y;
	for (let i = 0; i < (((base?.rotation ?? 0) + 360) % 360) / 90; i++)
		[x, y] = [1 - y, x];
	return { x: clamp(x), y: clamp(y) };
}

export function score(
	doc: Project,
	family: Family,
	point: Point,
	area: ReturnType<ReturnType<typeof regions>["anchor"]>,
	size: number,
	purpose: string,
	median: number,
	fit: boolean,
	aspect: number,
) {
	const photo = doc.scene!.nodes.find(
		(n) => !n.hidden && n.paint.kind === "layer" && !n.paint.type,
	);
	const [width, height] = designSizes[size]!;
	const ratio = photo ? photo.width / photo.height : width / height;
	const layer = photo && doc.layers.find((l) => l.id === photo.id);
	const crop =
		layer?.content.kind === "media" && layer.content.photo?.geometry?.crop;
	const base = media(doc).recipe.geometry;
	const retention = crop
		? clamp(
				(crop.width * crop.height) /
					((base?.crop?.width ?? 1) * (base?.crop?.height ?? 1)),
			)
		: 1;
	const role = Number(doc.scene?.pages[0]?.id.slice(-2, -1)) || 0;
	const overlay = overlayFor(family, role);
	const first = doc.scene!.nodes[1]!.paint;
	const text = doc.layers.find((l) => l.content.kind === "text")?.content;
	const paper = first.kind === "rect" ? first.color : "#ffffff";
	const contrast = overlay
		? area.contrast
		: readability(paper, text?.kind === "text" ? text.color : "#000000");
	const quiet = overlay ? area.quiet : 1;
	const destination =
		width > height
			? ["Signal", "Contact Sheet"]
			: size === 2
				? ["Masthead", "Sleeve"]
				: ["Margin", "Negative Space"];
	const intent =
		purpose === "launch"
			? ["Signal", "Masthead"]
			: purpose === "portfolio"
				? ["Margin", "Sleeve"]
				: ["Contact Sheet", "Negative Space"];
	const match =
		(Number(destination.includes(family)) + Number(intent.includes(family))) /
		2;
	const rgb = parseInt(paper.slice(1), 16);
	const level = luminance([
		channels[rgb >> 16]!,
		channels[(rgb >> 8) & 255]!,
		channels[rgb & 255]!,
	]);
	const tone = 1 - Math.abs(median / 255 - encoded(level));
	const visible = framing(aspect, ratio, point);
	const margin = fit
		? 1
		: clamp(
				Math.min(
					(point.x - visible.x) / visible.width,
					(point.y - visible.y) / visible.height,
					(visible.x + visible.width - point.x) / visible.width,
					(visible.y + visible.height - point.y) / visible.height,
				) * 5,
			);
	const score =
		0.35 * (0.5 + 0.25 * margin + 0.25 * retention) +
		0.25 * clamp(contrast / 7) +
		0.15 * quiet +
		0.15 * match +
		0.1 * tone;
	const descriptions: Record<Family, [string, string, string, string]> = {
		Margin: [
			"Cream cover with photo triptych",
			"Tall photo beside detail crop",
			"Horizon type over crop grid",
			"Full photo with localized contrast",
		],
		Signal: [
			"Full photo with acid-lime headline",
			"Asymmetric photo above lime headline",
			"Lime field with inset photo",
			"Acid lime over asymmetric crop",
		],
		"Contact Sheet": [
			"Staggered crops with orbital headline",
			"Paired detail crops",
			"Bold type over darkened panel",
			"Bright headline over open sky",
		],
		"Negative Space": [
			"Pale quote page with photo footer",
			"Split photo and quote",
			"Pale closing with photo strip",
			"Moody photo with quote panel",
		],
		Masthead: [
			"Cobalt masthead above wide photo",
			"Wide photo above aligned copy",
			"Cobalt column beside photo",
			"Architecture with cobalt headline",
		],
		Sleeve: [
			"Emerald field above inset photo",
			"Wide photo above editorial rail",
			"Layered offset photo block",
			"Full photo with emerald footer",
		],
	};
	const reason = descriptions[family][role] ?? "Editorial photo layout";
	return { score, reason };
}
