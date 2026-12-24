import { Slots, type Theme } from "../../contracts/design.ts";
import { ProjectDocument, Template } from "../../contracts/media.ts";
import { PhotoRecipe } from "../../contracts/photo.ts";
import type { SceneNode, Typography } from "../../contracts/scene.ts";
import { layoutText } from "../graphics/text.ts";
import { available, type Asset } from "../media.ts";
import { linear, luminance } from "../photo/colour.ts";
import { dimensions, maxBytes } from "../photo/decode.ts";
import { check, read } from "../storage.ts";
import type { Project, Session } from "../workspace.ts";

type Box = { x: number; y: number; width: number; height: number };
export function contrast(palette: Theme["palette"]) {
	function level(hex: string) {
		const rgb = parseInt(hex.slice(1), 16);
		return (
			luminance([
				linear((rgb >> 16) / 255),
				linear(((rgb >> 8) & 255) / 255),
				linear((rgb & 255) / 255),
			]) + 0.05
		);
	}
	const a = level(palette.ink),
		b = level(palette.paper);
	return Math.max(a, b) / Math.min(a, b);
}
function fit(
	text: string,
	box: Box,
	font: Typography["font"],
	align: Typography["align"],
	max: number,
) {
	for (let size = max; size >= 12; size--) {
		const type = { font, size, align, lineHeight: 1.12 };
		const result = layoutText(text, type, box.width, box.height);
		check(!result.missing, "missing glyph");
		if (!result.overflow) return type;
	}
	throw Error("text does not fit");
}

// Node identities are project-local and follow expansion order, independent of slot values.
const uuid = (index: number) =>
	"00000005-0000-4000-8000-" + String(index).padStart(12, "0");
export async function compose(
	session: Session,
	input: unknown,
	bindings: unknown,
	recipe: PhotoRecipe = { version: 1 },
): Promise<Project> {
	const { name, design, width, height } = Template.parse(input);
	check(design, "expected a versioned design");
	const slots = Slots.parse(bindings),
		photo = PhotoRecipe.parse(recipe);
	const { theme } = design;
	check(contrast(theme.palette) >= 4.5, "insufficient text contrast");
	const asset = await session.run((tx) =>
		read<Asset>(tx, "asset/" + slots.photo),
	);
	check(
		asset && asset.info.mime === "image/png" && asset.info.bytes <= maxBytes,
		"missing or unsupported photo",
	);
	dimensions(asset.info.width, asset.info.height);
	check(await available(session, slots.photo), "unavailable original");
	const nodes: SceneNode[] = [],
		layers: Project["layers"] = [];
	const short = Math.min(width, height);
	const safe = Math.round(theme.margin * short),
		gap = Math.round(theme.gap * short);
	const add = (box: Box, paint: SceneNode["paint"]) => {
		const node: SceneNode = { id: uuid(nodes.length + 1), ...box, paint };
		nodes.push(node);
		return node;
	};
	add(
		{ x: 0, y: 0, width, height },
		{ kind: "rect", color: theme.palette.paper },
	);
	const definitions = new Map(design.components.map((c) => [c.id, c]));
	function place(key: string, box: Box) {
		const c = definitions.get(key);
		check(c && box.width > 0 && box.height > 0, "impossible constraints");
		if (c.kind === "split") {
			const horizontal =
				c.axis === "row" || (c.axis === "adaptive" && box.width > box.height);
			const axis = horizontal ? "x" : "y",
				extent = horizontal ? "width" : "height";
			const space = box[extent] - gap * (c.children.length - 1);
			const total = c.children.reduce((a, b) => a + b.weight, 0);
			let start = 0,
				weight = 0;
			for (const [i, child] of c.children.entries()) {
				weight += child.weight;
				const end = Math.round((space * weight) / total);
				place(child.ref, {
					...box,
					[axis]: box[axis] + start + i * gap,
					[extent]: end - start,
				});
				start = end;
			}
		} else if (c.kind === "rule") {
			add(box, { kind: "rect", color: theme.palette.accent });
		} else if (c.kind === "photo") {
			const n = add(box, { kind: "layer" });
			const crop = photo.geometry?.crop ?? { x: 0, y: 0, width: 1, height: 1 };
			const geometry = {
				...photo.geometry,
				crop: { ...crop, ratio: box.width / box.height },
			};
			layers.push({
				schemaVersion: 1,
				id: n.id,
				opacity: 1,
				edits: [],
				content: {
					kind: "media",
					assetId: slots.photo,
					photo: { ...photo, geometry },
				},
			});
			if (theme.grain) {
				const grain = add(box, {
					kind: "texture",
					pattern: "grain",
					color: "#ffffff",
					seed: 5,
					density: theme.grain,
					scale: 1,
				});
				grain.blend = "screen";
			}
		} else {
			const title = c.slot === "title";
			const text = slots[c.slot];
			const type = fit(
				text,
				box,
				title ? theme.heading : theme.body,
				c.align,
				Math.min(256, Math.max(12, Math.round(short * (title ? 0.16 : 0.038)))),
			);
			const n = add(box, { kind: "layer", type });
			layers.push({
				schemaVersion: 1,
				id: n.id,
				opacity: 1,
				edits: [],
				content: { kind: "text", text, color: theme.palette.ink },
			});
		}
	}
	place(design.root, {
		x: safe,
		y: safe,
		width: width - 2 * safe,
		height: height - 2 * safe,
	});
	return ProjectDocument.parse({
		schemaVersion: 1,
		name,
		kind: "poster",
		canvas: { width, height, colour: "srgb" },
		layers,
		scene: {
			version: 1,
			nodes,
			pages: [{ id: uuid(0), safe, children: nodes.map((n) => n.id) }],
		},
	});
}
