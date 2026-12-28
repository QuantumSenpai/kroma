import {Design,inert} from "./design.ts";
import { Look, PhotoRecipe } from "./photo.ts";
import { z } from "zod";
import {id, Scene, validScene} from "./scene.ts";
export {id};
const version = { schemaVersion: z.literal(1) };
const object = z.strictObject;
const unit = z.number().min(0).max(1);
const size = z.int().min(1).max(65536);
const name = z.string().trim().min(1).max(120);
export const imageMime = z.enum(["image/png", "image/jpeg", "image/webp"]);
export const MediaAsset = object({
	...version,
	mime: imageMime,
	bytes: z.int().positive().max(52428800),
	width: size,
	height: size,
});
export const CurvePoint = object({ ...version, x: unit, y: unit });
export const Mask = object({
	...version,
	kind: z.enum(["linear", "radial"]),
	start: CurvePoint,
	end: CurvePoint,
	feather: unit,
});
export const ImageAdjustment = object({
	...version,
	exposure: z.number().min(-5).max(5),
	contrast: z.number().min(-100).max(100),
	saturation: z.number().min(-100).max(100),
	curve: z
		.array(CurvePoint)
		.min(2)
		.max(32)
		.refine((points) =>
			points.every((p, i) => !i || (points[i - 1]?.x ?? -1) < p.x),
		)
		.optional(),
});
export const EditOperation = object({
	...version,
	kind: z.literal("adjust"),
	settings: ImageAdjustment,
	mask: Mask.optional(),
});
const edits = z.array(EditOperation).max(64);
export const Layer = object({
	...version,
	id,
	opacity: unit,
	content: z.discriminatedUnion("kind", [
		object({ kind: z.literal("media"), assetId: id, photo: PhotoRecipe.optional() }),
		object({
			kind: z.literal("text"),
			text: z.string().max(4096),
			color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
		}),
	]),
	edits,
});
export const Preset = object({ ...version, name, intensity: unit, edits, look: Look.optional() })
 .refine(p=>!p.look||(!p.edits.length&&inert(p.name)), "invalid look");
export const Template = object({
	...version,
	name,
	width: size,
	height: size,
	layers: z.array(Layer).max(128),
 design:Design.optional(),
}).refine(t=>!t.design||(!t.layers.length&&inert(t.name)&&t.width<=4096&&t.height<=4096&&t.width*t.height<=4_000_000),"invalid design");
export type Template=z.infer<typeof Template>
export type Preset=z.infer<typeof Preset>
export const StylePack=object({...version,template:Template,preset:Preset})
 .refine(p=>p.template.design&&p.preset.look,"missing design or look")
export type StylePack=z.infer<typeof StylePack>
export function readStylePack(json:string){
 if(typeof json!=="string"||json.length>65536||new TextEncoder().encode(json).length>65536)throw Error("style pack byte limit")
 return StylePack.parse(JSON.parse(json))
}
export const ExportSettings = object({
	...version,
	width: size,
	height: size,
	format: z.enum(["png", "jpeg", "webp", "tiff", "heif"]),
	metadata: z.enum(["strip", "preserve"]),
	range: z.enum(["SDR", "HDR"]),
	quality: z.number().min(0.5).max(1).optional(),
});
export const ProjectDocument = object({
	...version,
	name,
	kind: z.enum(["photo", "poster", "carousel", "design", "mixed"]).optional(),
	canvas: object({
		width: size,
		height: size,
		colour: z.enum(["srgb", "display-p3", "rec2020"]),
	}).optional(),
	export: ExportSettings.optional(),
	archived: z.boolean().optional(),
	favourite: z.boolean().optional(),
	description: z.string().max(2000).optional(),
	layers: z.array(Layer).max(128),
 scene:Scene.optional(),
}).refine(validScene,"invalid scene");
export function readProject(value: unknown) {
	// Dispatch future migrations here before validating the current shape.
	return ProjectDocument.parse(value);
}

// A validated scene covers the flat pool exactly once, even in hidden groups.
export function assetIds(doc: { layers: z.infer<typeof Layer>[] }) {
 return [...new Set(doc.layers.flatMap(({content})=>content.kind==="media"?[content.assetId]:[]))]
}
