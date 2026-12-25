import { active, check } from "../../packages/offline/storage.ts";
import type { File } from "expo-file-system";

export function galleryName(
	extension: "png" | "jpg" | "webp",
	id: string,
	title?: string,
) {
	check(
		/^[a-f0-9-]{8,36}$/.test(id) && ["png", "jpg", "webp"].includes(extension),
		"invalid output",
	);
	const label = title
		?.normalize("NFKC")
		.replace(/[^a-zA-Z0-9]+/g, "-")
		.slice(0, 36)
		.replace(/^-|-$/g, "");
	return (
		["Kroma", label, id.slice(0, 8)].filter(Boolean).join("-") + "." + extension
	);
}
type Stage = Pick<
	File,
	"uri" | "size" | "exists" | "create" | "write" | "delete"
>;
export async function stageOutput<T>(
	file: Stage,
	available: number,
	bytes: Uint8Array,
	signal: AbortSignal | undefined,
	publish: (uri: string) => Promise<T>,
) {
	active(signal);
	check(bytes.length > 0 && available >= 2 * bytes.length, "low storage");
	file.create({ overwrite: false });
	try {
		await file.write(bytes);
		check(file.size === bytes.length, "incomplete output");
		active(signal);
		return await publish(file.uri);
	} finally {
		if (file.exists) file.delete();
	}
}
