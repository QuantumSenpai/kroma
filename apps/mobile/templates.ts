import { ProjectDocument } from "../../packages/contracts/media.ts";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import type { SceneNode, Typography } from "../../packages/contracts/scene.ts";
import { layoutText } from "../../packages/offline/graphics/text.ts";
import type { Project } from "../../packages/offline/workspace.ts";
import { framed, framing, type Point } from "./designs.ts";
import { designSizes, media } from "./project.ts";

export type EditorialTemplateId =
	| "swiss-editorial"
	| "minimal-poster"
	| "cinematic-title"
	| "fashion-magazine"
	| "sports-poster"
	| "bw-editorial"
	| "travel-journal"
	| "album-cover"
	| "exhibition-poster"
	| "event-poster"
	| "product-banner"
	| "headline-thumbnail";

export type EditorialTemplateDef = {
	id: EditorialTemplateId;
	name: string;
	category: "Editorial" | "Poster" | "Cinema" | "Print" | "Banner";
	defaultTitle: string;
	defaultSubtitle: string;
};

export const editorialTemplates: readonly EditorialTemplateDef[] = [
	{
		id: "swiss-editorial",
		name: "Swiss Grid",
		category: "Editorial",
		defaultTitle: "QUIET\nFORM",
		defaultSubtitle: "Issue 04 / Architectural studies",
	},
	{
		id: "minimal-poster",
		name: "Gallery Plate",
		category: "Print",
		defaultTitle: "STILL LIGHT",
		defaultSubtitle: "Series II / 2026",
	},
	{
		id: "cinematic-title",
		name: "Cinematic",
		category: "Cinema",
		defaultTitle: "AFTER DUSK",
		defaultSubtitle: "A PHOTOGRAPH BY STUDIO KROMA",
	},
	{
		id: "fashion-magazine",
		name: "Masthead",
		category: "Editorial",
		defaultTitle: "ATELIER",
		defaultSubtitle: "Autumn - Winter Monograph",
	},
	{
		id: "sports-poster",
		name: "Kinetic",
		category: "Poster",
		defaultTitle: "FULL\nSPEED",
		defaultSubtitle: "Track Session / 09.42",
	},
	{
		id: "bw-editorial",
		name: "Monochrome",
		category: "Print",
		defaultTitle: "Silver Study",
		defaultSubtitle: "Plate No. 07 - Fine Grain",
	},
	{
		id: "travel-journal",
		name: "Field Notes",
		category: "Editorial",
		defaultTitle: "Northern Pass",
		defaultSubtitle: "46.54 N / Morning crossing",
	},
	{
		id: "album-cover",
		name: "Sleeve",
		category: "Print",
		defaultTitle: "NIGHT ECHOES",
		defaultSubtitle: "Side A / 33 RPM",
	},
	{
		id: "exhibition-poster",
		name: "Exhibition",
		category: "Poster",
		defaultTitle: "OBJECT &\nSHADOW",
		defaultSubtitle: "Gallery North / 14 Oct - 28 Nov",
	},
	{
		id: "event-poster",
		name: "Live Poster",
		category: "Poster",
		defaultTitle: "OPEN\nNIGHT",
		defaultSubtitle: "Hall 02 / Doors 20:00",
	},
	{
		id: "product-banner",
		name: "Product",
		category: "Banner",
		defaultTitle: "PURE\nCRAFT",
		defaultSubtitle: "Engineered in anodized aluminium.",
	},
	{
		id: "headline-thumbnail",
		name: "Headline",
		category: "Banner",
		defaultTitle: "LESS NOISE.\nMORE LIGHT.",
		defaultSubtitle: "FIELD GUIDE",
	},
] as const;

const EDITORIAL_PREFIX = "00000007-0002-4000-8000-";

export function currentEditorialId(
	doc: Project,
): EditorialTemplateId | undefined {
	const pageId = doc.scene?.pages[0]?.id;
	if (!pageId?.startsWith(EDITORIAL_PREFIX)) return undefined;
	const idx = Number(pageId.slice(-2)) - 1;
	return editorialTemplates[idx]?.id;
}

export type EditorialOptions = {
	size: number; // index into designSizes (0: 1:1, 1: 4:5, 2: 9:16, 3: 16:9, 4: 3:2)
	title: string;
	subtitle: string;
	aspect: number;
	sourceAspect?: number;
	focus: Point;
	fit?: boolean;
};

type Box = [number, number, number, number];
type TextSpec = {
	name: string;
	font: Typography["font"];
	scale: number;
	color: string;
	align?: Typography["align"];
	valign?: "top" | "center" | "bottom";
	weight?: Typography["weight"];
	italic?: boolean;
	transform?: Typography["transform"];
	tracking?: number;
	lineHeight?: number;
	shadow?: Typography["shadow"];
	stroke?: Typography["stroke"];
	background?: Typography["background"];
	max?: number;
};

const softShadow: NonNullable<Typography["shadow"]> = {
	color: "#000000",
	opacity: 0.62,
	offsetX: 0,
	offsetY: 5,
	blur: 14,
};

const crispShadow: NonNullable<Typography["shadow"]> = {
	color: "#000000",
	opacity: 0.78,
	offsetX: 0,
	offsetY: 4,
	blur: 6,
};

/**
 * Composes one of 12 professional poster/editorial templates into a fully editable
 * scene document. Every photograph, divider, backdrop and text block is an independent
 * layer so the user can drag, restyle, swap, lock or delete any element immediately.
 */
export function composeEditorial(
	doc: Project,
	templateId: EditorialTemplateId,
	options: EditorialOptions,
): Project {
	const tplIndex = editorialTemplates.findIndex((t) => t.id === templateId);
	const tpl = editorialTemplates[tplIndex] ?? editorialTemplates[0]!;
	const sizeIndex = Math.max(0, Math.min(designSizes.length - 1, options.size));
	const [baseW, baseH] = designSizes[sizeIndex]!;
	const scaleFactor = 1080 / Math.min(baseW, baseH);
	const w = Math.round(baseW * scaleFactor);
	const h = Math.round(baseH * scaleFactor);
	const short = Math.min(w, h);
	const wide = w > h * 1.15;
	const tall = h > w * 1.35;
	const hair = Math.max(2, Math.round(short * 0.0022)) / short;

	const titleText = (options.title || tpl.defaultTitle).trim();
	const subText = options.subtitle.trim();
	const hasSub = subText.length > 0;
	const photo = media(doc);
	const focus = options.focus;
	const fit = !!options.fit;
	const subjectTop = focus.y < 0.48;
	const subjectLeft = focus.x < 0.5;

	const nodes: SceneNode[] = [];
	const layers: Project["layers"] = [];
	const makeId = (n: number) =>
		EDITORIAL_PREFIX + String(n).padStart(12, "0");

	function addNode(
		name: string,
		[x, y, bw, bh]: Box,
		paint: SceneNode["paint"],
		extra?: Partial<SceneNode>,
	) {
		const node: SceneNode = {
			id: makeId(100 + nodes.length),
			name,
			x: Math.round(w * x),
			y: Math.round(h * y),
			width: Math.max(1, Math.round(w * bw)),
			height: Math.max(1, Math.round(h * bh)),
			paint,
			...extra,
		};
		nodes.push(node);
		return node;
	}

	function addLayer(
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

	// Hidden source slot preserves original crop & grade across reversible template swaps.
	const backup = addNode("Original Photo", [0, 0, 1, 1], { kind: "layer" }, {
		hidden: true,
	});
	addLayer(backup, {
		kind: "media",
		assetId: photo.assetId,
		photo: photo.recipe,
	});

	function rect(
		name: string,
		box: Box,
		color: string,
		opacity = 1,
		extra?: Partial<SceneNode>,
	) {
		return addNode(
			name,
			box,
			{ kind: "rect", color },
			opacity === 1 ? extra : { opacity, ...extra },
		);
	}

	function rule(
		name: string,
		x: number,
		y: number,
		length: number,
		color: string,
		vertical = false,
		opacity = 0.5,
	) {
		return rect(
			name,
			vertical ? [x, y, hair * (short / w), length] : [x, y, length, hair * (short / h)],
			color,
			opacity,
		);
	}

	function picture(
		name: string,
		box: Box,
		opts?: {
			point?: Point;
			zoom?: number;
			recipeOverride?: Partial<PhotoRecipe>;
		},
	) {
		const node = addNode(name, box, { kind: "layer" });
		const point = opts?.point ?? focus;
		const zoom = opts?.zoom ?? 1;
		if (fit && zoom === 1) {
			const nw = Math.round(Math.min(node.width, node.height * options.aspect));
			const nh = Math.round(Math.min(node.height, node.width / options.aspect));
			node.x += Math.round((node.width - nw) / 2);
			node.y += Math.round((node.height - nh) / 2);
			node.width = Math.max(1, nw);
			node.height = Math.max(1, nh);
		}
		const baseRecipe: PhotoRecipe = opts?.recipeOverride
			? {
					...photo.recipe,
					light: { ...photo.recipe.light, ...opts.recipeOverride.light },
					colour: { ...photo.recipe.colour, ...opts.recipeOverride.colour },
					detail: { ...photo.recipe.detail, ...opts.recipeOverride.detail },
				}
			: photo.recipe;
		const frame = framing(
			options.aspect,
			node.width / node.height,
			point,
			zoom,
		);
		addLayer(node, {
			kind: "media",
			assetId: photo.assetId,
			photo:
				fit && zoom === 1
					? baseRecipe
					: framed(baseRecipe, options.sourceAspect ?? options.aspect, frame),
		});
		return node;
	}

	function addText(text: string, box: Box, spec: TextSpec) {
		if (!text.trim()) return;
		const node = addNode(spec.name, box, { kind: "layer" });
		const maxPx = spec.max ?? 240;
		const startPx = Math.min(maxPx, Math.max(24, Math.round(short * spec.scale)));
		let chosenSize = startPx;
		let chosenHeight = node.height;
		const lineHeight = spec.lineHeight ?? 1.04;
		const tracking = spec.tracking ?? 0;

		for (let sz = startPx; sz >= 18; sz -= 2) {
			const style: Typography = {
				font: spec.font,
				size: sz,
				align: spec.align ?? "left",
				tracking,
				lineHeight,
				weight: spec.weight,
				italic: spec.italic,
				transform: spec.transform,
			};
			const measured = layoutText(text, style, node.width, node.height);
			if (!measured.overflow || sz <= 20) {
				chosenSize = sz;
				const last = measured.lines.at(-1);
				const inkH = last
					? Math.min(node.height, Math.ceil(last.baseline + measured.descent) + 6)
					: node.height;
				chosenHeight = Math.max(24, inkH);
				break;
			}
		}

		const valign = spec.valign ?? "top";
		if (valign === "bottom") {
			node.y += Math.max(0, node.height - chosenHeight);
		} else if (valign === "center") {
			node.y += Math.max(0, Math.floor((node.height - chosenHeight) / 2));
		}
		node.height = chosenHeight;

		const finalType: Typography = {
			font: spec.font,
			size: chosenSize,
			align: spec.align ?? "left",
			tracking,
			lineHeight,
			...(spec.weight ? { weight: spec.weight } : {}),
			...(spec.italic ? { italic: true } : {}),
			...(spec.transform ? { transform: spec.transform } : {}),
			...(spec.shadow ? { shadow: spec.shadow } : {}),
			...(spec.stroke ? { stroke: spec.stroke } : {}),
			...(spec.background ? { background: spec.background } : {}),
		};
		node.paint = { kind: "layer", type: finalType };
		addLayer(node, { kind: "text", text, color: spec.color });
		return node;
	}

	// Build each of the 12 distinct editorial/poster compositions with intentional ratio adaptation.
	switch (templateId) {
		case "swiss-editorial": {
			rect("Paper Backdrop", [0, 0, 1, 1], "#F4F2ED");
			if (wide) {
				addText(titleText, [0.05, 0.08, 0.34, 0.44], {
					name: "Headline",
					font: "geist-black",
					scale: 0.14,
					color: "#111111",
					tracking: -2,
					lineHeight: 0.9,
					valign: "top",
				});
				rule("Grid Rule", 0.05, 0.62, 0.34, "#111111", false, 0.35);
				if (hasSub) {
					addText(subText, [0.05, 0.66, 0.34, 0.24], {
						name: "Subtitle",
						font: "mono",
						scale: 0.032,
						color: "#444444",
						lineHeight: 1.35,
						valign: "top",
					});
				}
				rule("Column Rule", 0.42, 0.08, 0.84, "#111111", true, 0.25);
				picture("Photograph", [0.45, 0.08, 0.5, 0.84]);
			} else {
				addText(titleText, [0.06, 0.05, 0.88, tall ? 0.18 : 0.22], {
					name: "Headline",
					font: "geist-black",
					scale: tall ? 0.145 : 0.16,
					color: "#111111",
					tracking: -2,
					lineHeight: 0.9,
					valign: "top",
				});
				const topRule = tall ? 0.25 : 0.29;
				rule("Grid Rule", 0.06, topRule, 0.88, "#111111", false, 0.35);
				picture("Photograph", [
					0.06,
					topRule + 0.025,
					0.88,
					hasSub ? 0.84 - topRule : 0.91 - topRule,
				]);
				if (hasSub) {
					addText(subText, [0.06, 0.89, 0.88, 0.06], {
						name: "Subtitle",
						font: "mono",
						scale: 0.03,
						color: "#444444",
						valign: "top",
					});
				}
			}
			break;
		}

		case "minimal-poster": {
			rect("Mat Backdrop", [0, 0, 1, 1], "#0D0D0D");
			if (wide) {
				picture("Photograph", [0.055, 0.08, 0.62, 0.84]);
				addText(titleText, [0.71, 0.34, 0.24, 0.22], {
					name: "Title",
					font: "geist-medium",
					scale: 0.065,
					color: "#F5F5F5",
					tracking: 3,
					transform: "uppercase",
					valign: "bottom",
				});
				rule("Divider", 0.71, 0.59, 0.12, "#F5F5F5", false, 0.35);
				if (hasSub) {
					addText(subText, [0.71, 0.62, 0.24, 0.18], {
						name: "Caption",
						font: "mono",
						scale: 0.034,
						color: "#B5B5B5",
						valign: "top",
					});
				}
			} else {
				picture("Photograph", [0.08, 0.07, 0.84, tall ? 0.72 : 0.68]);
				addText(titleText, [0.08, tall ? 0.82 : 0.795, 0.84, 0.07], {
					name: "Title",
					font: "geist-medium",
					scale: 0.058,
					color: "#F5F5F5",
					align: "center",
					tracking: 4,
					transform: "uppercase",
					valign: "center",
				});
				if (hasSub) {
					addText(subText, [0.1, tall ? 0.895 : 0.88, 0.8, 0.06], {
						name: "Caption",
						font: "mono",
						scale: 0.032,
						color: "#B5B5B5",
						align: "center",
						valign: "top",
					});
				}
			}
			break;
		}

		case "cinematic-title": {
			rect("Cinema Matte", [0, 0, 1, 1], "#070709");
			if (wide) {
				picture("Photograph", [0, 0, 1, 1]);
				const bandY = subjectTop ? 0.66 : 0;
				rect("Cinema Scrim", [0, bandY, 1, 0.34], "#070709", 0.56);
				addText(titleText, [0.08, subjectTop ? 0.72 : 0.08, 0.84, 0.14], {
					name: "Film Title",
					font: "geist-light",
					scale: 0.095,
					color: "#F5F5F5",
					align: "center",
					tracking: 8,
					transform: "uppercase",
					shadow: softShadow,
					valign: "center",
				});
				if (hasSub) {
					addText(subText, [0.1, subjectTop ? 0.86 : 0.22, 0.8, 0.07], {
						name: "Credit Line",
						font: "mono",
						scale: 0.032,
						color: "#D6D6D6",
						align: "center",
						tracking: 2,
						transform: "uppercase",
						valign: "top",
					});
				}
			} else {
				picture("Photograph", [0, 0.12, 1, 0.76]);
				rect("Top Bar", [0, 0, 1, 0.12], "#070709");
				rect("Bottom Bar", [0, 0.88, 1, 0.12], "#070709");
				const textY = subjectTop ? 0.68 : 0.18;
				addText(titleText, [0.08, textY, 0.84, 0.12], {
					name: "Film Title",
					font: "geist-light",
					scale: 0.09,
					color: "#F5F5F5",
					align: "center",
					tracking: 7,
					transform: "uppercase",
					shadow: softShadow,
					valign: "center",
				});
				if (hasSub) {
					addText(subText, [0.06, 0.91, 0.88, 0.06], {
						name: "Credit Line",
						font: "mono",
						scale: 0.032,
						color: "#BDBDBD",
						align: "center",
						tracking: 2,
						transform: "uppercase",
						valign: "center",
					});
				}
			}
			break;
		}

		case "fashion-magazine": {
			rect("Cover Base", [0, 0, 1, 1], "#0D0D0D");
			picture("Photograph", [0, 0, 1, 1]);
			addText(titleText, [0.05, 0.035, 0.9, wide ? 0.26 : 0.2], {
				name: "Masthead",
				font: "instrument-regular",
				scale: wide ? 0.19 : 0.2,
				color: "#F7F6F2",
				align: "center",
				tracking: 2,
				transform: "uppercase",
				shadow: crispShadow,
				valign: "top",
			});
			rule("Masthead Rule", 0.06, wide ? 0.27 : 0.21, 0.88, "#F7F6F2", false, 0.55);
			if (hasSub) {
				const subX = subjectLeft ? 0.48 : 0.06;
				const align = subjectLeft ? "right" : "left";
				addText(subText, [subX, 0.82, 0.46, 0.12], {
					name: "Feature Line",
					font: "geist-medium",
					scale: 0.038,
					color: "#F7F6F2",
					align,
					shadow: crispShadow,
					valign: "bottom",
				});
			}
			break;
		}

		case "sports-poster": {
			rect("Obsidian Base", [0, 0, 1, 1], "#0B0B0D");
			if (wide) {
				picture("Photograph", [0.4, 0.06, 0.55, 0.88]);
				rule("Frame Rule", 0.37, 0.06, 0.88, "#FFFFFF", true, 0.24);
				addText(titleText, [0.05, 0.12, 0.3, 0.54], {
					name: "Headline",
					font: "sans-condensed",
					scale: 0.2,
					color: "#FFFFFF",
					weight: "black",
					tracking: -1,
					lineHeight: 0.88,
					transform: "uppercase",
					valign: "top",
				});
				rule("Accent Bar", 0.05, 0.72, 0.16, "#FFFFFF", false, 0.9);
				if (hasSub) {
					addText(subText, [0.05, 0.76, 0.3, 0.16], {
						name: "Stats Line",
						font: "mono-bold",
						scale: 0.034,
						color: "#CCCCCC",
						transform: "uppercase",
						valign: "top",
					});
				}
			} else {
				picture("Photograph", [0.06, 0.05, 0.88, 0.66]);
				addText(titleText, [0.06, 0.56, 0.88, 0.26], {
					name: "Headline",
					font: "sans-condensed",
					scale: 0.2,
					color: "#FFFFFF",
					weight: "black",
					tracking: -1,
					lineHeight: 0.86,
					transform: "uppercase",
					shadow: crispShadow,
					valign: "bottom",
				});
				rule("Accent Bar", 0.06, 0.85, 0.22, "#FFFFFF", false, 0.9);
				if (hasSub) {
					addText(subText, [0.06, 0.88, 0.88, 0.08], {
						name: "Stats Line",
						font: "mono-bold",
						scale: 0.03,
						color: "#B5B5B5",
						transform: "uppercase",
						valign: "top",
					});
				}
			}
			break;
		}

		case "bw-editorial": {
			rect("Archival Paper", [0, 0, 1, 1], "#EFECE6");
			const bwGrade: Partial<PhotoRecipe> = {
				colour: { saturation: -1 },
				light: { contrast: 0.22 },
			};
			if (wide) {
				picture("Monochrome Plate", [0.06, 0.08, 0.56, 0.84], {
					recipeOverride: bwGrade,
				});
				addText(titleText, [0.66, 0.16, 0.28, 0.36], {
					name: "Plate Title",
					font: "instrument-regular",
					scale: 0.11,
					color: "#151515",
					italic: true,
					lineHeight: 0.96,
					valign: "bottom",
				});
				rule("Plate Rule", 0.66, 0.56, 0.26, "#151515", false, 0.3);
				if (hasSub) {
					addText(subText, [0.66, 0.6, 0.28, 0.22], {
						name: "Plate Note",
						font: "mono",
						scale: 0.028,
						color: "#555555",
						valign: "top",
					});
				}
			} else {
				picture("Monochrome Plate", [0.1, 0.08, 0.8, 0.62], {
					recipeOverride: bwGrade,
				});
				addText(titleText, [0.1, 0.74, 0.8, 0.12], {
					name: "Plate Title",
					font: "instrument-regular",
					scale: 0.11,
					color: "#151515",
					italic: true,
					align: "center",
					valign: "center",
				});
				if (hasSub) {
					addText(subText, [0.14, 0.87, 0.72, 0.07], {
						name: "Plate Note",
						font: "mono",
						scale: 0.027,
						color: "#555555",
						align: "center",
						valign: "top",
					});
				}
			}
			break;
		}

		case "travel-journal": {
			rect("Journal Paper", [0, 0, 1, 1], "#F4EFE6");
			if (wide) {
				picture("Hero Photo", [0.04, 0.06, 0.56, 0.88]);
				picture("Detail Crop", [0.63, 0.06, 0.33, 0.44], { zoom: 1.75 });
				addText(titleText, [0.63, 0.55, 0.33, 0.2], {
					name: "Destination",
					font: "instrument-regular",
					scale: 0.095,
					color: "#1A1815",
					lineHeight: 0.96,
					valign: "top",
				});
				rule("Entry Rule", 0.63, 0.78, 0.33, "#1A1815", false, 0.3);
				if (hasSub) {
					addText(subText, [0.63, 0.81, 0.33, 0.12], {
						name: "Coordinates",
						font: "mono",
						scale: 0.028,
						color: "#5C564D",
						valign: "top",
					});
				}
			} else {
				picture("Hero Photo", [0.06, 0.05, 0.88, 0.56]);
				picture("Detail Crop", [0.6, 0.64, 0.34, 0.3], { zoom: 1.8 });
				addText(titleText, [0.06, 0.64, 0.5, 0.16], {
					name: "Destination",
					font: "instrument-regular",
					scale: 0.095,
					color: "#1A1815",
					lineHeight: 0.96,
					valign: "top",
				});
				rule("Entry Rule", 0.06, 0.83, 0.48, "#1A1815", false, 0.3);
				if (hasSub) {
					addText(subText, [0.06, 0.86, 0.5, 0.09], {
						name: "Coordinates",
						font: "mono",
						scale: 0.028,
						color: "#5C564D",
						valign: "top",
					});
				}
			}
			break;
		}

		case "album-cover": {
			rect("Sleeve Matte", [0, 0, 1, 1], "#111113");
			if (wide) {
				const side = (h * 0.76) / w;
				picture("Cover Plate", [0.08, 0.12, side, 0.76]);
				const textX = 0.08 + side + 0.06;
				const textW = Math.max(0.24, 0.92 - textX);
				addText(titleText, [textX, 0.34, textW, 0.18], {
					name: "Album Title",
					font: "geist-medium",
					scale: 0.072,
					color: "#F5F5F5",
					tracking: 3,
					transform: "uppercase",
					valign: "bottom",
				});
				if (hasSub) {
					addText(subText, [textX, 0.56, textW, 0.12], {
						name: "Catalog Line",
						font: "mono",
						scale: 0.034,
						color: "#B0B0B5",
						valign: "top",
					});
				}
			} else {
				const plateH = (w * 0.68) / h;
				const plateY = Math.max(0.08, (0.76 - plateH) / 2);
				picture("Cover Plate", [0.16, plateY, 0.68, plateH]);
				addText(titleText, [0.1, 0.795, 0.8, 0.08], {
					name: "Album Title",
					font: "geist-medium",
					scale: 0.058,
					color: "#F5F5F5",
					align: "center",
					tracking: 4,
					transform: "uppercase",
					valign: "center",
				});
				if (hasSub) {
					addText(subText, [0.1, 0.88, 0.8, 0.06], {
						name: "Catalog Line",
						font: "mono",
						scale: 0.032,
						color: "#B0B0B5",
						align: "center",
						valign: "top",
					});
				}
			}
			break;
		}

		case "exhibition-poster": {
			rect("Gallery Stock", [0, 0, 1, 1], "#F7F6F2");
			if (wide) {
				addText(titleText, [0.045, 0.07, 0.36, 0.48], {
					name: "Exhibition Title",
					font: "geist-black",
					scale: 0.135,
					color: "#101010",
					tracking: -2,
					lineHeight: 0.9,
					transform: "uppercase",
					valign: "top",
				});
				rule("Header Rule", 0.045, 0.74, 0.36, "#101010", false, 0.8);
				if (hasSub) {
					addText(subText, [0.045, 0.78, 0.36, 0.14], {
						name: "Dates & Venue",
						font: "mono",
						scale: 0.028,
						color: "#333333",
						valign: "top",
					});
				}
				picture("Exhibition Plate", [0.44, 0.07, 0.515, 0.86]);
			} else {
				rule("Top Rule", 0.06, 0.045, 0.88, "#101010", false, 0.85);
				addText(titleText, [0.06, 0.065, 0.88, 0.21], {
					name: "Exhibition Title",
					font: "geist-black",
					scale: 0.145,
					color: "#101010",
					tracking: -2,
					lineHeight: 0.9,
					transform: "uppercase",
					valign: "top",
				});
				rule("Mid Rule", 0.06, 0.295, 0.88, "#101010", false, 0.35);
				picture("Exhibition Plate", [0.06, 0.32, 0.88, 0.53]);
				rule("Bottom Rule", 0.06, 0.875, 0.88, "#101010", false, 0.35);
				if (hasSub) {
					addText(subText, [0.06, 0.895, 0.88, 0.065], {
						name: "Dates & Venue",
						font: "mono",
						scale: 0.028,
						color: "#333333",
						valign: "top",
					});
				}
			}
			break;
		}

		case "event-poster": {
			rect("Event Base", [0, 0, 1, 1], "#0A0A0A");
			picture("Photograph", [0, 0, 1, 1]);
			const topBlock = !subjectTop;
			rect("Tone Band", [0, topBlock ? 0 : 0.56, 1, 0.44], "#0A0A0A", 0.74);
			addText(titleText, [0.06, topBlock ? 0.06 : 0.6, 0.88, 0.24], {
				name: "Event Title",
				font: "sans-condensed",
				scale: wide ? 0.175 : 0.19,
				color: "#F5F5F5",
				weight: "black",
				lineHeight: 0.88,
				transform: "uppercase",
				valign: "top",
			});
			rule(
				"Event Rule",
				0.06,
				topBlock ? 0.33 : 0.87,
				0.88,
				"#F5F5F5",
				false,
				0.55,
			);
			if (hasSub) {
				addText(subText, [0.06, topBlock ? 0.355 : 0.895, 0.88, 0.07], {
					name: "Event Details",
					font: "mono",
					scale: 0.03,
					color: "#DCDCDC",
					transform: "uppercase",
					valign: "top",
				});
			}
			break;
		}

		case "product-banner": {
			rect("Studio Surface", [0, 0, 1, 1], "#141416");
			if (wide || Math.abs(w - h) < 2) {
				picture("Product Photo", [0, 0, 0.6, 1]);
				addText(titleText, [0.65, 0.22, 0.3, 0.3], {
					name: "Product Title",
					font: "geist-black",
					scale: 0.115,
					color: "#F5F5F5",
					tracking: -1,
					lineHeight: 0.94,
					valign: "bottom",
				});
				rule("Accent Rule", 0.65, 0.55, 0.1, "#F5F5F5", false, 0.75);
				if (hasSub) {
					addText(subText, [0.65, 0.59, 0.3, 0.24], {
						name: "Product Copy",
						font: "geist-light",
						scale: 0.036,
						color: "#B3B3B8",
						lineHeight: 1.35,
						valign: "top",
					});
				}
			} else {
				picture("Product Photo", [0, 0, 1, 0.62]);
				addText(titleText, [0.07, 0.66, 0.86, 0.15], {
					name: "Product Title",
					font: "geist-black",
					scale: 0.11,
					color: "#F5F5F5",
					tracking: -1,
					lineHeight: 0.94,
					valign: "top",
				});
				rule("Accent Rule", 0.07, 0.825, 0.14, "#F5F5F5", false, 0.75);
				if (hasSub) {
					addText(subText, [0.07, 0.85, 0.86, 0.1], {
						name: "Product Copy",
						font: "geist-light",
						scale: 0.035,
						color: "#B3B3B8",
						lineHeight: 1.35,
						valign: "top",
					});
				}
			}
			break;
		}

		case "headline-thumbnail": {
			rect("Canvas Base", [0, 0, 1, 1], "#09090B");
			picture("Photograph", [0, 0, 1, 1]);
			if (wide) {
				const textRight = subjectLeft;
				rect(
					"Readability Scrim",
					[textRight ? 0.38 : 0, 0, 0.62, 1],
					"#09090B",
					0.58,
				);
				const tx = textRight ? 0.44 : 0.055;
				const align = textRight ? "right" : "left";
				if (hasSub) {
					addText(subText, [tx, 0.16, 0.505, 0.08], {
						name: "Kicker",
						font: "mono-bold",
						scale: 0.032,
						color: "#E5E5E5",
						align,
						tracking: 3,
						transform: "uppercase",
						valign: "bottom",
					});
				}
				addText(titleText, [tx, 0.27, 0.505, 0.56], {
					name: "Headline",
					font: "geist-black",
					scale: 0.165,
					color: "#FFFFFF",
					align,
					tracking: -2,
					lineHeight: 0.92,
					transform: "uppercase",
					shadow: crispShadow,
					stroke: { color: "#000000", width: 2, opacity: 0.65 },
					valign: "center",
				});
			} else {
				const bottom = subjectTop;
				rect(
					"Readability Scrim",
					[0, bottom ? 0.5 : 0, 1, 0.5],
					"#09090B",
					0.62,
				);
				if (hasSub) {
					addText(subText, [0.06, bottom ? 0.56 : 0.07, 0.88, 0.06], {
						name: "Kicker",
						font: "mono-bold",
						scale: 0.032,
						color: "#E5E5E5",
						tracking: 3,
						transform: "uppercase",
						valign: "bottom",
					});
				}
				addText(titleText, [0.06, bottom ? 0.64 : 0.14, 0.88, 0.3], {
					name: "Headline",
					font: "geist-black",
					scale: 0.155,
					color: "#FFFFFF",
					tracking: -2,
					lineHeight: 0.92,
					transform: "uppercase",
					shadow: crispShadow,
					stroke: { color: "#000000", width: 2, opacity: 0.65 },
					valign: "top",
				});
			}
			break;
		}
	}

	const pageId =
		EDITORIAL_PREFIX + String(tplIndex + 1).padStart(12, "0");

	return ProjectDocument.parse({
		...doc,
		kind: "poster",
		canvas: { width: w, height: h, colour: "srgb" },
		export: doc.export && { ...doc.export, width: w, height: h },
		layers,
		scene: {
			version: 1,
			nodes,
			pages: [
				{
					id: pageId,
					safe: Math.round(short * 0.055),
					children: nodes.map((n) => n.id),
				},
			],
		},
	});
}
