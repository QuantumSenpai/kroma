import type { SceneNode } from "../../packages/contracts/scene.ts";
import { transform } from "../../packages/offline/graphics/layout.ts";

export type ViewportState = { zoom: number; panX: number; panY: number };

// Exact screen <-> document coordinate mapping matching KromaView.onDraw().
export function canvasMetrics(
	areaWidth: number,
	areaHeight: number,
	docWidth: number,
	docHeight: number,
	viewport: ViewportState = { zoom: 1, panX: 0, panY: 0 },
) {
	if (areaWidth <= 0 || areaHeight <= 0 || docWidth <= 0 || docHeight <= 0) {
		return { scale: 0, originX: 0, originY: 0, drawW: 0, drawH: 0 };
	}
	const baseScale = Math.min(areaWidth / docWidth, areaHeight / docHeight);
	const zoom = Math.max(1, Math.min(5, viewport.zoom));
	const scale = baseScale * zoom;
	const drawW = docWidth * scale;
	const drawH = docHeight * scale;
	const maxPanX = Math.max(0, (drawW - areaWidth) / 2);
	const maxPanY = Math.max(0, (drawH - areaHeight) / 2);
	const px = Math.max(-maxPanX, Math.min(maxPanX, viewport.panX));
	const py = Math.max(-maxPanY, Math.min(maxPanY, viewport.panY));
	return {
		scale,
		originX: (areaWidth - drawW) / 2 + px,
		originY: (areaHeight - drawH) / 2 + py,
		drawW,
		drawH,
	};
}

export function screenToDoc(
	sx: number,
	sy: number,
	areaWidth: number,
	areaHeight: number,
	docWidth: number,
	docHeight: number,
	viewport?: ViewportState,
) {
	const m = canvasMetrics(areaWidth, areaHeight, docWidth, docHeight, viewport);
	if (m.scale <= 0) return { x: 0, y: 0 };
	return { x: (sx - m.originX) / m.scale, y: (sy - m.originY) / m.scale };
}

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
