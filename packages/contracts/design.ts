import { z } from "zod";
import { id } from "./scene.ts";

const object = z.strictObject;
const version = z.literal(1);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const font = z.enum(["display", "mono"]);
const key = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
export const Palette = object({ version, paper: hex, ink: hex, accent: hex });
export const Theme = object({
	version,
	palette: Palette,
	heading: font,
	body: font,
	margin: z.number().min(0.02).max(0.12),
	gap: z.number().min(0).max(0.05),
	grain: z.number().min(0).max(0.25),
});
export type Theme = z.infer<typeof Theme>;
const component = z.discriminatedUnion("kind", [
	object({
		id: key,
		kind: z.literal("split"),
		axis: z.enum(["row", "column", "adaptive"]),
		children: z
			.array(object({ ref: key, weight: z.int().min(1).max(100) }))
			.min(2)
			.max(8),
	}),
	object({
		id: key,
		kind: z.literal("text"),
		slot: z.enum(["title", "caption"]),
		align: z.enum(["left", "center", "right"]),
	}),
	object({ id: key, kind: z.literal("photo") }),
	object({ id: key, kind: z.literal("rule") }),
]);
export const Design = object({
	version,
	theme: Theme,
	root: key,
	components: z.array(component).min(1).max(32),
}).refine(({ root, components }) => {
	const byId = new Map(components.map((c) => [c.id, c]));
	if (byId.size !== components.length) return false;
	const reached = new Set<string>(),
		path = new Set<string>(),
		slots = new Set<string>();
	let count = 0;
	function visit(name: string): boolean {
		const c = byId.get(name);
		if (!c || path.has(name) || path.size >= 6 || ++count > 48) return false;
		reached.add(name);
		if (c.kind === "split") {
			path.add(name);
			const valid = c.children.every((child) => visit(child.ref));
			path.delete(name);
			return valid;
		}
		if (c.kind !== "rule") slots.add(c.kind === "text" ? c.slot : c.kind);
		return true;
	}
	return visit(root) && reached.size === components.length && slots.size === 3;
}, "invalid component graph or slots");
export type Design = z.infer<typeof Design>;
export const inert = (s: string) =>
	s.length <= 256 &&
	Array.from(s).every((char) => char.charCodeAt(0) >= 32) &&
	!/[<>{}]|[a-z][a-z0-9+.-]*:|\/\/|www\.|\bon[a-z]+\s*=|\b(?:eval|alert|fetch|import)\s*\(/i.test(
		s,
	);
const text = z.string().trim().min(1);
export const Slots = object({
	photo: id,
	title: text.max(256).refine(inert),
	caption: text.max(96).refine(inert),
});
export type Slots = z.infer<typeof Slots>;
