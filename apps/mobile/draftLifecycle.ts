import { ProjectDocument } from "../../packages/contracts/media.ts";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import type { Project } from "../../packages/offline/workspace.ts";
import { gradeSlot, signatureId } from "./collage.ts";
import { withGrade } from "./designs.ts";
import { media, nativeSize } from "./project.ts";

export type ExportResolution =
	| { status: "unchanged"; document: Project }
	| { status: "commit"; document: Project }
	| { status: "invalid"; reason: string };

/**
 * Authoritative draft-to-export resolver.
 * Flushes any unambiguous live draft (proposal + transient slider recipe) into a
 * single validated document ready for an atomic undoable commit before export.
 * Never commits temporary comparison states or invalid/empty text layers.
 */
export function resolveDraftForExport({
	saved,
	proposal,
	recipeDraft,
	slot = 0,
	isCollage = false,
}: {
	saved: Project;
	proposal?: Project;
	recipeDraft?: PhotoRecipe;
	slot?: number;
	isCollage?: boolean;
}): ExportResolution {
	let candidate = proposal ?? saved;
	if (recipeDraft) {
		try {
			candidate = isCollage
				? gradeSlot(candidate, slot, recipeDraft)
				: withGrade(candidate, recipeDraft);
		} catch {
			return {
				status: "invalid",
				reason: "Could not apply the current adjustment before export.",
			};
		}
	}

	// Guard against incomplete empty visible text nodes (signature may be hidden + empty).
	if (candidate.scene) {
		for (const layer of candidate.layers) {
			if (layer.content.kind !== "text" || layer.id === signatureId) continue;
			const node = candidate.scene.nodes.find((n) => n.id === layer.id);
			if (node && !node.hidden && !layer.content.text.trim()) {
				return {
					status: "invalid",
					reason: "Enter text or remove the empty text layer before exporting.",
				};
			}
		}
	}

	if (
		candidate === saved ||
		JSON.stringify(candidate) === JSON.stringify(saved)
	) {
		return { status: "unchanged", document: saved };
	}

	const parsed = ProjectDocument.safeParse(candidate);
	if (!parsed.success) {
		return {
			status: "invalid",
			reason: "Finish or reset the current edit before exporting.",
		};
	}

	return { status: "commit", document: parsed.data };
}

const MAX_PIXELS = 12_000_000;
const MAX_EDGE = 8192;
const MIN_EDGE = 64;

export function clampExportSize(
	width: number,
	height: number,
): readonly [number, number] {
	let w = Math.max(MIN_EDGE, Math.min(MAX_EDGE, Math.round(width)));
	let h = Math.max(MIN_EDGE, Math.min(MAX_EDGE, Math.round(height)));
	if (w * h > MAX_PIXELS) {
		const scale = Math.sqrt(MAX_PIXELS / (w * h));
		w = Math.max(MIN_EDGE, Math.floor(w * scale));
		h = Math.max(MIN_EDGE, Math.floor(h * scale));
	}
	return [w, h] as const;
}

/**
 * Compute full native output dimensions for export.
 * If the document is a direct-overlay scene built on a high-resolution original photo
 * (base photo covers the full logical canvas), restore full original dimensions up to 12 MP
 * so native vector rendering outputs razor-sharp text over the un-downsampled source.
 */
export function nativeExportSize(
	doc: Project,
	sourceDimensions?: readonly [number, number],
): readonly [number, number] {
	const [baseW, baseH] = nativeSize(doc);
	if (!doc.scene || !doc.canvas || !sourceDimensions) {
		return clampExportSize(baseW, baseH);
	}
	const primary = media(doc);
	const primaryNode = doc.scene.nodes.find((n) => n.id === primary.id);
	const fullBleed =
		primaryNode &&
		!primaryNode.hidden &&
		primaryNode.x === 0 &&
		primaryNode.y === 0 &&
		primaryNode.width === doc.canvas.width &&
		primaryNode.height === doc.canvas.height;
	if (!fullBleed) return clampExportSize(baseW, baseH);

	let [sw, sh] = sourceDimensions;
	const g = primary.recipe.geometry;
	sw *= g?.crop?.width ?? 1;
	sh *= g?.crop?.height ?? 1;
	if (g?.crop?.ratio) {
		sw = Math.min(sw, sh * g.crop.ratio);
		sh = sw / g.crop.ratio;
	}
	if ((g?.rotation ?? 0) % 180 !== 0) [sw, sh] = [sh, sw];
	if (sw > baseW || sh > baseH) {
		const ratio = baseW / baseH;
		const targetW = Math.max(baseW, Math.round(sw));
		const targetH = Math.max(baseH, Math.round(targetW / ratio));
		return clampExportSize(targetW, targetH);
	}
	return clampExportSize(baseW, baseH);
}

export type ExportPresetOption = {
	id: string;
	label: string;
	width: number;
	height: number;
	crops: boolean;
};

function scaleLongEdge(
	aspect: number,
	longEdge: number,
): readonly [number, number] {
	const w = aspect >= 1 ? longEdge : Math.round(longEdge * aspect);
	const h = aspect >= 1 ? Math.round(longEdge / aspect) : longEdge;
	return clampExportSize(w, h);
}

export function exportPresets(
	doc: Project,
	sourceDimensions?: readonly [number, number],
): ExportPresetOption[] {
	const [origW, origH] = nativeExportSize(doc, sourceDimensions);
	const aspect = origW / origH;
	const [hdW, hdH] = scaleLongEdge(aspect, 1920);
	const [k2W, k2H] = scaleLongEdge(aspect, 2048);
	const [k4W, k4H] = scaleLongEdge(aspect, 3840);
	return [
		{ id: "original", label: "Original", width: origW, height: origH, crops: false },
		{ id: "hd", label: "HD", width: hdW, height: hdH, crops: false },
		{ id: "2k", label: "2K", width: k2W, height: k2H, crops: false },
		{ id: "4k", label: "4K", width: k4W, height: k4H, crops: false },
		{ id: "1:1", label: "1:1", width: 1080, height: 1080, crops: true },
		{ id: "4:5", label: "4:5", width: 1080, height: 1350, crops: true },
		{ id: "9:16", label: "9:16", width: 1080, height: 1920, crops: true },
		{ id: "16:9", label: "16:9", width: 1920, height: 1080, crops: true },
		{ id: "3:2", label: "3:2", width: 1800, height: 1200, crops: true },
	];
}

/**
 * Deterministic conservative non-generative enhancement recipe.
 * Preserves natural skin and highlights without halos or fabricated detail.
 */
export function autoEnhanceRecipe(
	recipe: PhotoRecipe,
	strength = 0.65,
): PhotoRecipe {
	const s = Math.max(0, Math.min(1, strength));
	const round = (n: number) => Math.round(n * 100) / 100;
	return {
		...recipe,
		light: {
			...recipe.light,
			contrast: round(Math.max(recipe.light?.contrast ?? 0, 0.14 * s)),
			shadows: round(Math.max(recipe.light?.shadows ?? 0, 0.08 * s)),
			highlights: round(Math.min(recipe.light?.highlights ?? 0, -0.06 * s)),
		},
		detail: {
			...recipe.detail,
			denoise: round(0.18 * s),
			sharpen: round(0.24 * s),
			texture: round(0.16 * s),
			clarity: round(0.2 * s),
		},
	};
}

export function resetEnhanceRecipe(recipe: PhotoRecipe): PhotoRecipe {
	const detail = recipe.detail
		? {
				...recipe.detail,
				sharpen: 0,
				texture: 0,
				clarity: 0,
				denoise: 0,
			}
		: undefined;
	return { ...recipe, detail };
}
