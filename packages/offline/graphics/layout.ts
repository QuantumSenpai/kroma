import type { SceneNode, Scene } from "../../contracts/scene.ts";
import { check } from "../storage.ts";
import { ProjectDocument } from "../../contracts/media.ts";
import type { Project } from "../workspace.ts";

export function transform(n: SceneNode) {
	const rad = ((n.rotation ?? 0) * Math.PI) / 180,
		s = n.scale ?? 1;
	const cos = Math.cos(rad),
		sin = Math.sin(rad);
	const w = n.width / 2,
		h = n.height / 2,
		cx = n.x + w,
		cy = n.y + h;
	const dx = s * (Math.abs(cos) * w + Math.abs(sin) * h),
		dy = s * (Math.abs(sin) * w + Math.abs(cos) * h);
	return {
		x: cx - dx,
		y: cy - dy,
		width: 2 * dx,
		height: 2 * dy,
		cx,
		cy,
		cos,
		sin,
		s,
	};
}
export function safeBounds(
	canvas: { width: number; height: number },
	page: Scene["pages"][number],
) {
	const margin = page.safe ?? 0;
	return {
		x: margin,
		y: margin,
		width: canvas.width - 2 * margin,
		height: canvas.height - 2 * margin,
	};
}
// Operate on siblings in the same parent space. The first edge anchors a spacing run.
export function arrange(
	nodes: SceneNode[],
	axis: "x" | "y",
	at: number,
	mode: "start" | "center" | "end" | "space",
	gap = 0,
) {
	const size = axis === "x" ? "width" : "height";
	return nodes.map((n) => {
		const box = transform(n);
		const delta =
			at -
			box[axis] -
			box[size] * (mode === "center" ? 0.5 : mode === "end" ? 1 : 0);
		if (mode === "space") at += box[size] + gap;
		return { ...n, [axis]: n[axis] + delta };
	});
}
export function reorder(ids: string[], id: string, to: number) {
	check(
		ids.includes(id) && Number.isInteger(to) && to >= 0 && to < ids.length,
		"invalid reorder",
	);
	const next = ids.filter((i) => i !== id);
	next.splice(to, 0, id);
	return next;
}

export function removePage(input: Project, id: string) {
	const doc = ProjectDocument.parse(input),
		scene = doc.scene;
	const page = scene?.pages.find((p) => p.id === id);
	check(scene && page && scene.pages.length > 1, "invalid page removal");
	const removed = new Set(page.children);
	for (const key of removed) {
		const paint = scene.nodes.find((n) => n.id === key)!.paint;
		if (paint.kind === "group")
			for (const child of paint.children) removed.add(child);
	}
	scene.pages = scene.pages.filter((p) => p !== page);
	scene.nodes = scene.nodes.filter((n) => !removed.has(n.id));
	doc.layers = doc.layers.filter((l) => !removed.has(l.id));
	return doc;
}
