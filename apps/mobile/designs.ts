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
export const collections = {
	Margin: [
		"Travel",
		"north.",
		"The last train into the Dolomites",
		"#f7f3ec",
		"#983e25",
	],
	Signal: [
		"Hackathon",
		"BUILD\nNIGHT",
		"One night to take a prototype from sketch to stage.",
		"#101b22",
		"#a1f0cc",
	],
	"Contact Sheet": [
		"Random",
		"Lately",
		"Little moments I almost missed.",
		"#fff4ec",
		"#ffda62",
	],
	"Negative Space": [
		"Speech",
		"The question I almost didn't ask",
		"Notes on speaking up when the room goes quiet.",
		"#faf4ef",
		"#923741",
	],
	Masthead: [
		"Seminar",
		"OPEN STUDIO",
		"Design systems, from first sketch to final critique.",
		"#f6f6fb",
		"#253f83",
	],
	Sleeve: [
		"Team",
		"Made together",
		"The people behind the work",
		"#eff6f3",
		"#104e45",
	],
} as const;
export const slideNames = ["Cover", "Inside", "Closing", "Poster"] as const;
export type Family = (typeof families)[number];
export type Point = { x: number; y: number };
export type Composition = {
	slide?: 0 | 1 | 2 | 3;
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
const editorialPrefix = "00000007-0002-4000-8000-";
export function currentFamily(doc: Project) {
	const page = doc.scene?.pages[0]?.id;
	return page?.startsWith(prefix)
		? families[Number(page.slice(-1)) - 1]
		: undefined;
}
export function isTemplateScene(doc: Project) {
	const page = doc.scene?.pages[0]?.id;
	return !!(page?.startsWith(prefix) || page?.startsWith(editorialPrefix));
}
export function fitsWhole(doc: Project) {
	if (!isTemplateScene(doc)) return false;
	const photos = doc.layers.filter((l) => l.content.kind === "media");
	const main = photos[1]?.content;
	return (
		main?.kind === "media" &&
		JSON.stringify(main.photo?.geometry) ===
			JSON.stringify(media(doc).recipe.geometry)
	);
}
export function withGrade(doc: Project, recipe: PhotoRecipe): Project {
	const linked = isTemplateScene(doc);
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
export function framed(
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
type TypeOpts = {
	align?: Typography["align"];
	font?: Typography["font"];
	tracking?: number;
	lineHeight?: number;
	valign?: "top" | "center" | "bottom";
	max?: number;
};

export function composePage(
	doc: Project,
	family: Family,
	options: Composition,
): Project {
	const { size, title, caption, aspect, focus, fit } = options;
	const [baseWidth, baseHeight] = designSizes[size]!;
	const factor = 1080 / Math.min(baseWidth, baseHeight);
	const w = baseWidth * factor,
		h = baseHeight * factor;
	const short = Math.min(w, h),
		safe = Math.ceil(short * 0.055);
	const hair = 2 / short;
	const nodes: SceneNode[] = [],
		layers: Project["layers"] = [];
	const photo = media(doc);
	const id = (n: number) => prefix + String(n).padStart(12, "0");
	function add([x, y, width, height]: Box, paint: SceneNode["paint"]) {
		const n: SceneNode = {
			id: id(100 + nodes.length),
			x: Math.round(w * x),
			y: Math.round(h * y),
			width: Math.max(1, Math.round(w * width)),
			height: Math.max(1, Math.round(h * height)),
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
	function rect(box: Box, fill: string, opacity = 1) {
		const n = add(box, { kind: "rect", color: fill });
		if (opacity !== 1) n.opacity = opacity;
		return n;
	}
	function line(box: Box, fill: string, opacity = 0.6) {
		return rect(box, fill, opacity);
	}
	function rule(
		x: number,
		y: number,
		length: number,
		fill: string,
		vertical = false,
	) {
		return rect(
			vertical ? [x, y, hair, length] : [x, y, length, hair],
			fill,
			0.62,
		);
	}
	function cropGrid(fill: string, opacity = 0.34) {
		line([1 / 3, 0, hair, 1], fill, opacity);
		line([2 / 3, 0, hair, 1], fill, opacity);
		line([0, 1 / 3, 1, hair], fill, opacity);
		line([0, 2 / 3, 1, hair], fill, opacity);
	}
	// Dotted orbital accent, kept axis-aligned for the native preview path.
	function orbit(
		cx: number,
		cy: number,
		rx: number,
		ry: number,
		fill: string,
		opacity = 0.72,
	) {
		const count = 48,
			dot = Math.max(3, Math.round(short * 0.004));
		for (let i = 0; i < count; i++) {
			const a = (i * 2 * Math.PI) / count;
			const x = Math.round(w * (cx + rx * Math.cos(a)) - dot / 2),
				y = Math.round(
					h * (cy + ry * Math.sin(a) - 0.026 * Math.cos(a)) - dot / 2,
				);
			const n = add([x / w, y / h, dot / w, dot / h], {
				kind: "rect",
				color: fill,
			});
			n.opacity = opacity;
		}
	}
	function swatches(x: number, y: number, fills: string[]) {
		const side = 0.034,
			gap = 0.007;
		fills.forEach((fill, i) => {
			rect([x + i * (side + gap), y, side, side], fill);
		});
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
		opts: TypeOpts = {},
	) {
		if (!text.trim()) return;
		const {
			align = "left",
			font = (
				{
					Margin: "dmserifdisplay",
					Signal: "spacegrotesk",
					"Contact Sheet": "serif",
					"Negative Space": "dmserifdisplay",
					Masthead: "bebasneue",
					Sleeve: "manrope",
				} as const
			)[family],
			tracking = font === "bebasneue" ? 1 : font === "dmserifdisplay" ? 0 : -1,
			lineHeight,
			valign = "center",
			max = 256,
		} = opts;
		const n = add(box, { kind: "layer" });
		const words = text.trim().split(/\s+/);
		for (
			let size = Math.min(max, Math.round(short * scale));
			size >= 22;
			size--
		) {
			const style: Typography = {
				font,
				align,
				size,
				tracking,
				lineHeight:
					lineHeight ??
					(font === "display" || font === "bebasneue"
						? 0.95
						: font === "mono" || font === "serif"
							? 1.22
							: 1.08),
			};
			const layout = layoutText(text, style, n.width, n.height);
			check(
				!layout.missing,
				"Use letters and symbols supported by the studio fonts.",
			);
			if (layout.overflow) continue;
			// A wrapped word still fits the box, but leaves broken headlines.
			if (
				layout.lines.length > 1 &&
				words.some(
					(word) => layoutText(word, style, n.width, n.height).lines.length > 1,
				)
			)
				continue;
			const bottom = layout.lines.at(-1)!.baseline + layout.descent;
			const inkHeight = Math.min(n.height, Math.ceil(bottom) + 2);
			const shift =
				valign === "top"
					? 0
					: valign === "bottom"
						? n.height - inkHeight
						: Math.floor((n.height - inkHeight) / 2);
			n.y += Math.max(0, shift);
			n.height = inkHeight;
			n.paint = { kind: "layer", type: style };
			layer(n, { kind: "text", text, color: ink });
			return;
		}
		throw Error("Shorten the text or choose a larger layout.");
	}

	const [, , , paper, accent] = collections[family];
	const ink = inkFor(paper);
	const light = "#fffdf4";
	const step = options.slide ?? 0;
	const hasCaption = !!caption.trim();
	rect([0, 0, 1, 1], paper);

	if (family === "Margin") {
		// Blue and burnt-orange travel editorial: full photo, triptych, detail crop, horizon type.
		if (step === 3) {
			picture([0, 0, 1, 1]);
			rect([0, 0.52, 1, 0.48], "#0c1626", 0.54);
			rect([0.055, 0.055, 0.052, 0.009], accent);
			line([0.055, 0.082, 0.89, hair], light, 0.55);
			line([0.945, 0.082, hair, 0.76], light, 0.4);
			type(title, [0.055, 0.52, 0.89, hasCaption ? 0.28 : 0.4], light, 0.238, {
				tracking: -1,
				lineHeight: 0.88,
				valign: "bottom",
			});
			if (hasCaption) rule(0.055, 0.845, 0.65, light);
			type(caption, [0.055, 0.866, 0.67, 0.09], light, 0.036, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
			swatches(0.79, 0.865, [options.color, accent, paper]);
		} else if (step === 0) {
			// Cream type-led cover with a three-frame photo strip.
			rect([0.055, 0.054, 0.048, 0.01], accent);
			type(title, [0.055, 0.09, 0.89, 0.215], accent, 0.21, {
				tracking: -1,
				lineHeight: 0.86,
				valign: "top",
			});
			[0, 1, 2].forEach((i) => {
				picture(
					[0.055 + 0.302 * i, 0.315, 0.288, hasCaption ? 0.39 : 0.54],
					{
						x: Math.max(
							0,
							Math.min(1, focus.x + (i === 1 ? -0.26 : i === 2 ? 0.24 : 0)),
						),
						y: focus.y,
					},
					1 + i * 0.32,
				);
			});
			rule(0.055, hasCaption ? 0.735 : 0.89, 0.89, ink);
			type(caption, [0.055, 0.765, 0.65, 0.18], ink, 0.045, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
			swatches(0.79, hasCaption ? 0.768 : 0.91, [options.color, accent, ink]);
		} else if (step === 1) {
			// Tall photo left, quiet cream caption column with a zoomed detail.
			picture([0, 0, 0.56, 1]);
			line([0.58, 0, hair, 1], ink, 0.35);
			picture([0.62, 0.06, 0.33, 0.3], focus, 1.9);
			rect([0.62, 0.405, 0.075, 0.012], accent);
			type(title, [0.62, 0.45, 0.33, 0.28], ink, 0.088, {
				lineHeight: 0.92,
				align: "left",
				valign: "top",
			});
			rule(0.62, 0.78, 0.33, accent);
			type(caption, [0.62, 0.805, 0.33, 0.15], ink, 0.033, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
		} else {
			// Horizon poster: oversized type crossing the skyline, thin crop grid.
			picture([0, 0, 1, 1]);
			cropGrid(light, 0.42);
			rect([0, 0, 1, 1], "#0c1626", 0.38);
			type(title, [0.045, 0.295, 0.91, 0.38], light, 0.265, {
				tracking: -1,
				lineHeight: 0.82,
				align: "center",
				valign: "center",
			});
			if (hasCaption) rect([0, 0.825, 1, 0.175], "#0c1626", 0.64);
			type(caption, [0.055, 0.865, 0.65, 0.1], light, 0.036, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
			swatches(0.79, 0.895, [options.color, accent, paper]);
		}
	} else if (family === "Signal") {
		// Acid lime on graphite, asymmetric crops and stepped graphic accents.
		if (step === 3) {
			rect([0, 0.32, 1, 0.68], "#1f2420");
			picture([0.12, 0.36, 0.88, 0.64], focus);

			type(title, [0.055, 0.06, 0.89, 0.29], accent, 0.215, {
				tracking: -1,
				lineHeight: 0.84,
				valign: "top",
			});
			for (let i = 0; i < 4; i++)
				rect([0.055 + 0.048 * i, 0.38 + 0.048 * i, 0.048, 0.048], accent);
			if (hasCaption) rect([0, 0.84, 1, 0.16], "#0f1310", 0.86);
			line([0.055, 0.84, 0.89, hair], accent, 0.9);
			type(caption, [0.055, 0.868, 0.89, 0.09], light, 0.035, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
		} else if (step === 0) {
			picture([0, 0, 1, 1]);
			rect([0, 0, 1, 1], "#0b0e0c", 0.5);
			rect([0, 0, 0.035, 1], accent);
			type(title, [0.075, 0.075, 0.87, 0.35], accent, 0.22, {
				tracking: -1,
				lineHeight: 0.86,
				valign: "top",
			});
			if (hasCaption) rect([0.055, 0.785, 0.89, 0.16], "#0b0e0c", 0.84);
			if (hasCaption) rule(0.055, 0.785, 0.89, accent);
			type(caption, [0.075, 0.815, 0.85, 0.09], light, 0.035, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
		} else if (step === 1) {
			picture([0.34, 0, 0.66, 0.64], focus);
			rect([0.34, 0.64, 0.66, 0.016], accent);
			for (let i = 0; i < 5; i++)
				rect([0.055 + 0.04 * i, 0.055 + 0.04 * i, 0.04, 0.04], accent);
			type(title, [0.055, 0.68, 0.89, 0.17], accent, 0.14, {
				tracking: -1,
				lineHeight: 0.88,
				valign: "top",
			});
			type(caption, [0.055, 0.31, 0.25, 0.26], light, 0.032, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
			rule(0.055, 0.875, 0.89, accent);
		} else {
			rect([0, 0, 1, 0.62], accent);
			picture([0.055, 0.045, 0.89, 0.53], focus);
			// Carry the stepped motif from the poster into the photo edge.
			for (let i = 0; i < 4; i++)
				rect(
					[0.055 + i * 0.056, 0.575 - (4 - i) * 0.045, 0.056, (4 - i) * 0.045],
					accent,
				);
			type(title, [0.06, 0.66, 0.88, 0.18], light, 0.155, {
				tracking: -1,
				lineHeight: 0.88,
				valign: "top",
			});
			rule(0.06, 0.865, 0.88, accent);
			type(caption, [0.06, 0.885, 0.88, 0.085], light, 0.034, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
		}
	} else if (family === "Contact Sheet") {
		// Bright statement over blue sky, orbital accent, focal point left clear.
		if (step === 3) {
			picture([0, 0, 1, 1]);
			rect([0, 0, 1, 1], "#082b47", 0.24);
			orbit(0.5, 0.17, 0.43, 0.115, accent, 0.94);
			type(title, [0.06, 0.065, 0.88, 0.21], accent, 0.23, {
				align: "center",
				tracking: -1,
				lineHeight: 0.86,
				valign: "center",
			});
			if (hasCaption) rect([0.22, 0.836, 0.78, 0.112], "#082b47", 0.8);
			type(caption, [0.245, 0.851, 0.7, 0.084], light, 0.036, {
				align: "right",
				font: "mono",
				tracking: 0,
				valign: "top",
			});
		} else if (step === 0) {
			type(title, [0.055, 0.07, 0.89, 0.21], ink, 0.2, {
				tracking: -1,
				lineHeight: 0.88,
				valign: "top",
			});
			orbit(0.68, 0.2, 0.27, 0.075, ink, 0.3);
			[0, 1, 2].forEach((i) => {
				picture(
					[0.055 + 0.302 * i, 0.3 + i * 0.05, 0.288, 0.42],
					{
						x: focus.x,
						y: Math.max(
							0,
							Math.min(1, focus.y + (i === 1 ? -0.18 : i === 2 ? 0.18 : 0)),
						),
					},
					1 + i * 0.45,
				);
			});
			rule(0.055, 0.83, 0.89, accent);
			type(caption, [0.055, 0.89, 0.89, 0.085], ink, 0.035, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
		} else if (step === 1) {
			picture([0.045, 0.05, 0.56, 0.62], focus);
			picture([0.625, 0.05, 0.33, 0.62], focus, 1.75);
			rect([0.045, 0.7, 0.91, 0.012], accent);
			type(title, [0.045, 0.74, 0.91, 0.12], ink, 0.11, {
				tracking: -1,
				valign: "top",
			});
			type(caption, [0.045, 0.88, 0.91, 0.09], ink, 0.036, {
				font: "mono",
				tracking: 0,
				align: "right",
				valign: "top",
			});
		} else {
			picture([0, 0, 1, 1]);
			rect([0, 0, 1, 1], "#082b47", 0.3);
			rect(
				[0, hasCaption ? 0.61 : 0.7, 1, hasCaption ? 0.39 : 0.3],
				"#082b47",
				0.74,
			);
			type(
				title,
				[0.055, hasCaption ? 0.63 : 0.735, 0.89, 0.21],
				accent,
				0.185,
				{
					lineHeight: 0.9,
					valign: "bottom",
				},
			);
			type(caption, [0.06, 0.866, 0.88, 0.1], light, 0.036, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
		}
	} else if (family === "Negative Space") {
		// Alternating moody full-bleed and pale typographic quote pages.
		if (step === 3) {
			picture([0, 0, 1, 1]);
			rect([0, 0, 1, 1], "#0b0b0f", 0.34);
			rect([0, 0.52, 1, 0.48], "#14141a", 0.64);
			rule(0.06, 0.075, 0.88, light);
			rect([0.06, 0.075, 0.085, 0.012], accent);
			type(title, [0.06, 0.55, 0.88, hasCaption ? 0.25 : 0.37], light, 0.121, {
				lineHeight: 1.02,
				valign: "top",
			});
			if (hasCaption) rule(0.06, 0.815, 0.88, accent);
			type(caption, [0.06, 0.845, 0.88, 0.1], light, 0.033, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
		} else if (step === 0) {
			// Pale quote page with a narrow photo footer, strong breathing room.
			rect([0.065, 0.08, 0.012, 0.68], accent);
			rule(0.115, 0.085, 0.82, ink);
			type(title, [0.115, 0.15, 0.8, 0.52], ink, 0.153, {
				lineHeight: 1.04,
				valign: "center",
			});
			if (hasCaption) rule(0.115, 0.715, 0.82, ink);
			type(caption, [0.115, 0.74, 0.82, 0.1], ink, 0.032, {
				font: "mono",
				tracking: 0,
				align: "right",
				valign: "top",
			});
			const footer: Box = [
				0,
				hasCaption ? 0.88 : 0.76,
				1,
				hasCaption ? 0.12 : 0.24,
			];
			picture(footer);
			rect(footer, "#0b0b0f", 0.2);
		} else if (step === 1) {
			picture([0, 0, 0.42, 1]);
			rect([0, 0, 0.42, 1], "#0b0b0f", 0.24);
			rule(0.48, 0.087, 0.46, accent);
			type(title, [0.48, 0.125, 0.46, 0.56], ink, 0.107, {
				lineHeight: 1.02,
				valign: "center",
			});
			rule(0.48, 0.76, 0.46, accent);
			type(caption, [0.48, 0.79, 0.46, 0.15], ink, 0.034, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
		} else {
			picture([0, 0, 1, 0.22]);
			rect([0, 0, 1, 0.22], "#0b0b0f", 0.28);
			rule(0.065, 0.27, 0.87, ink);
			type(title, [0.065, 0.32, 0.87, 0.38], ink, 0.17, {
				lineHeight: 1.03,
				valign: "center",
			});
			rect([0.065, 0.76, 0.09, 0.012], accent);
			type(caption, [0.065, 0.79, 0.87, 0.11], ink, 0.031, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
		}
	} else if (family === "Masthead") {
		// Cobalt architectural masthead with thin crop grid and aligned rails.
		if (step === 3) {
			picture([0, 0, 1, 1]);
			rect([0, 0, 1, 1], "#0d1938", 0.18);
			cropGrid(light, 0.3);
			rect([0.04, 0.06, 0.63, 0.25], paper, 0.82);
			type(title, [0.055, 0.07, 0.6, 0.23], accent, 0.175, {
				tracking: -1,
				lineHeight: 0.88,
				valign: "top",
			});
			if (hasCaption) rect([0.22, 0.8, 0.78, 0.15], accent);
			type(caption, [0.25, 0.825, 0.695, 0.105], light, 0.035, {
				font: "mono",
				tracking: 0,
				align: "right",
				valign: "top",
			});
		} else if (step === 0) {
			type(title, [0.05, 0.055, 0.9, 0.22], accent, 0.19, {
				tracking: -1,
				lineHeight: 0.88,
				valign: "top",
			});
			rule(0.05, 0.31, 0.9, accent);
			picture([0.05, 0.345, 0.9, 0.44], focus);
			cropGrid(light, 0.28);
			type(caption, [0.05, 0.825, 0.9, 0.11], ink, 0.034, {
				font: "mono",
				tracking: 0,
				align: "right",
				valign: "top",
			});
		} else if (step === 1) {
			picture([0, 0, 1, 0.46], focus);
			line([0.05, 0.46, 0.9, hair], accent, 0.95);
			type(title, [0.05, 0.51, 0.62, 0.27], ink, 0.115, {
				tracking: -1,
				lineHeight: 0.9,
				valign: "top",
			});
			rect([0.71, 0.52, 0.24, 0.024], accent);
			type(caption, [0.05, 0.81, 0.9, 0.11], ink, 0.032, {
				font: "mono",
				tracking: 0,
				align: "right",
				valign: "top",
			});
		} else {
			rect([0, 0, 0.48, 1], accent);
			picture([0.48, 0, 0.52, 1], focus);
			line([0.48, 0, hair, 1], light, 0.6);
			type(title, [0.05, 0.1, 0.39, 0.55], light, 0.115, {
				tracking: -1,
				lineHeight: 0.9,
				valign: "top",
			});
			rule(0.05, 0.76, 0.39, light);
			type(caption, [0.05, 0.79, 0.39, 0.16], light, 0.034, {
				font: "mono",
				tracking: 0,
				valign: "top",
			});
		}
	} else {
		// Sleeve: warm sage team editorial with layered offset blocks.
		if (step === 3) {
			picture([0, 0, 1, 1]);
			rect(
				[0, hasCaption ? 0.6 : 0.7, 1, hasCaption ? 0.4 : 0.3],
				accent,
				0.88,
			);
			rule(0.055, 0.07, 0.89, light);
			type(title, [0.055, hasCaption ? 0.62 : 0.74, 0.89, 0.18], light, 0.16, {
				align: "center",
				tracking: -1,
				lineHeight: 0.92,
				valign: "center",
			});
			if (hasCaption) rule(0.14, 0.835, 0.72, light);
			type(caption, [0.08, 0.855, 0.84, 0.08], light, 0.032, {
				font: "mono",
				tracking: 0,
				align: "center",
				valign: "top",
			});
		} else if (step === 0) {
			rect([0, 0, 1, 1], accent);
			type(title, [0.06, 0.06, 0.88, 0.22], light, 0.15, {
				tracking: -1,
				lineHeight: 0.9,
				valign: "top",
			});
			rule(0.06, 0.3, 0.88, light);
			picture([0.06, 0.34, 0.88, hasCaption ? 0.5 : 0.61], focus);
			type(caption, [0.06, 0.88, 0.88, 0.09], light, 0.036, {
				font: "mono",
				tracking: 0,
				align: "right",
				valign: "top",
			});
		} else if (step === 1) {
			picture([0, 0, 1, 0.58], focus);
			rect([0.055, 0.63, 0.09, 0.014], accent);
			type(title, [0.055, 0.67, 0.66, 0.19], ink, 0.115, {
				tracking: -1,
				lineHeight: 0.92,
				valign: "top",
			});
			rule(0.055, 0.88, 0.89, accent);
			type(caption, [0.055, 0.9, 0.89, 0.08], ink, 0.034, {
				font: "mono",
				tracking: 0,
				align: "right",
				valign: "top",
			});
		} else {
			rect([0.11, 0.11, 0.835, 0.58], accent);
			picture([0.055, 0.055, 0.835, 0.58], focus);
			type(title, [0.06, 0.73, 0.88, 0.13], ink, 0.13, {
				tracking: -1,
				lineHeight: 0.92,
				valign: "top",
			});
			rule(0.06, 0.885, 0.88, accent);
			type(caption, [0.06, 0.905, 0.88, 0.08], ink, 0.034, {
				font: "mono",
				tracking: 0,
				align: "right",
				valign: "top",
			});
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
					id: id(step * 10 + families.indexOf(family) + 1),
					safe,
					children: nodes.map((n) => n.id),
				},
			],
		},
	});
}

// Which roles place the title directly over a photograph, for ranking and readable reasons.
export function overlayFor(family: Family, slide: number) {
	return (
		slide === 3 ||
		(family === "Contact Sheet" && slide === 2) ||
		(family === "Signal" && slide === 0) ||
		(family === "Masthead" && slide === 3) ||
		(family === "Sleeve" && slide === 3)
	);
}
