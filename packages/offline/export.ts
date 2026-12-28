import { inspect } from "./media.ts";
import { ExportSettings, ProjectDocument } from "../contracts/media.ts";
import { renderPage } from "./graphics/render.ts";
import { encoded, clip } from "./photo/colour.ts";
import { dimensions, maxBytes, type Raster } from "./photo/decode.ts";
import { renderLayer } from "./photo/project.ts";
import { sample } from "./photo/render.ts";
import { active, check } from "./storage.ts";
import type { Session, Project } from "./workspace.ts";
import { encodePng } from "./encode-png.ts";

type Settings = ReturnType<typeof ExportSettings.parse>;
export const socialSizes = {
	square: [1080, 1080],
	portrait: [1080, 1350],
	story: [1080, 1920],
	wide: [1920, 1080],
} as const;

async function cover(
	src: Raster,
	width: number,
	height: number,
	signal?: AbortSignal,
): Promise<Raster> {
	if (width === src.width && height === src.height) return src;
	const scale = Math.min(src.width / width, src.height / height);
	const map = {
		samplesX: Math.ceil(scale),
		samplesY: Math.ceil(scale),
		sourcePoint: (x: number, y: number) =>
			[
				(x - width / 2) * scale + (src.width - 1) / 2,
				(y - height / 2) * scale + (src.height - 1) / 2,
			] as const,
	};
	const data = new Uint8Array(width * height * 4);
	let last = Date.now();
	for (let y = 0; y < height; y++) {
		if (Date.now() - last >= 12) {
			await new Promise<void>((resolve) => setTimeout(resolve, 0));
			last = Date.now();
		}
		active(signal);
		for (let x = 0; x < width; x++) {
			const { rgb, alpha } = sample(src, map, x, y),
				i = 4 * (y * width + x);
			for (let c = 0; c < 3; c++)
				data[i + c] = Math.round(255 * clip(encoded(rgb[c]!)));
			data[i + 3] = Math.round(255 * clip(alpha));
		}
	}
	return { ...src, width, height, data };
}

export async function renderExport(
	session: Session,
	input: Project,
	settings: Settings,
	pageId?: string,
	signal?: AbortSignal,
	sampleLayers = false,
) {
	active(signal);
	const { width, height, format, range, metadata } =
		ExportSettings.parse(settings);
	dimensions(width, height);
	const doc = ProjectDocument.parse(input);
	check(
		range === "SDR" && (!doc.canvas || doc.canvas.colour === "srgb"),
		"unsupported colour space",
	);
	check(
		format === "png" || format === "jpeg" || format === "webp",
		"unsupported format",
	);
	check(
		metadata === "strip" || (!doc.scene && format === "png"),
		"unsupported metadata",
	);
	let image: Raster;
	if (doc.scene) {
		check(pageId, "select a page");
		image = await renderPage(session, doc, pageId, signal, sampleLayers);
	} else {
		const layer = doc.layers[0];
		check(
			!pageId && doc.layers.length === 1 && layer?.content.kind === "media",
			"expected one photo",
		);
		image = await renderLayer(session, doc, layer.id, { signal });
		if (layer.opacity !== 1)
			for (let i = 3; i < image.data.length; i += 4)
				image.data[i] = Math.round(image.data[i]! * layer.opacity);
	}
	const pixels = await cover(image, width, height, signal);
	if (metadata === "strip") delete pixels.pixelsPerMetre;
	active(signal);
	session.valid();
	return pixels;
}

export type Compressor = (
	image: Raster,
	format: "jpeg" | "webp",
	signal?: AbortSignal,
	quality?: number,
) => Promise<Uint8Array>;
export type ImageFile = {
	bytes: Uint8Array;
	mime: "image/png" | "image/jpeg" | "image/webp";
	extension: "png" | "jpg" | "webp";
	width: number;
	height: number;
};

export async function exportImage(
	session: Session,
	doc: Project,
	input: Settings,
	options: {
		pageId?: string;
		signal?: AbortSignal;
		compress?: Compressor;
		sampleLayers?: boolean;
	} = {},
): Promise<ImageFile> {
	const settings = ExportSettings.parse(input);
	const { format, width, height } = settings;
	const { signal, compress, pageId } = options;
	const image = await renderExport(
		session,
		doc,
		settings,
		pageId,
		signal,
		options.sampleLayers,
	);
	let bytes: Uint8Array;
	if (format === "png") bytes = await encodePng(image, signal);
	else {
		check(
			compress && (format === "jpeg" || format === "webp"),
			"encoder unavailable",
		);
		if (format === "jpeg") {
			const data = image.data;
			for (let i = 0; i < data.length; i += 4) {
				const alpha = data[i + 3]! / 255;
				if (alpha === 1) continue;
				for (let c = 0; c < 3; c++)
					data[i + c] = Math.round(data[i + c]! * alpha + 255 * (1 - alpha));
				data[i + 3] = 255;
			}
		}
		bytes = await compress(image, format, signal, settings.quality);
		check(bytes.length <= maxBytes, "encoded budget");
		const { mime, width: w, height: h } = inspect(bytes, bytes, bytes.length);
		check(mime === "image/" + format, "invalid encoder format");
		check(w === width && h === height, "encoder resized output");
	}
	active(signal);
	session.valid();
	return {
		bytes,
		width,
		height,
		mime: `image/${format}`,
		extension: format === "jpeg" ? "jpg" : format,
	};
}
