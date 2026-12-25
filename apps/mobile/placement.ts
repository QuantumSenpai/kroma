import type { SceneNode } from "../../packages/contracts/scene.ts";
import { transform } from "../../packages/offline/graphics/layout.ts";
export function place(
	node: SceneNode,
	width: number,
	height: number,
	safe: number,
	dx: number,
	dy: number,
	tolerance: number,
) {
	const b = transform(node);
	function axis(center: number, span: number, total: number) {
		const min = span / 2,
			max = total - min;
		const guides = [total / 2, total / 3, (total * 2) / 3, safe, total - safe];
		let distance = tolerance,
			at: number | undefined,
			change = 0;
		for (const line of guides)
			for (const offset of [0, -min, min]) {
				const delta = line - center - offset;
				if (
					Math.abs(delta) < distance &&
					center + delta >= min &&
					center + delta <= max
				) {
					distance = Math.abs(delta);
					at = line;
					change = delta;
				}
			}
		return { center: Math.max(min, Math.min(max, center + change)), at };
	}
	const x = axis(b.cx + dx, b.width, width),
		y = axis(b.cy + dy, b.height, height);
	return {
		x: Math.round(x.center - node.width / 2),
		y: Math.round(y.center - node.height / 2),
		vertical: x.at,
		horizontal: y.at,
	};
}
