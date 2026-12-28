import type { Typography } from "../../packages/contracts/scene.ts";
import { read } from "../../packages/offline/storage.ts";
import type { Session } from "../../packages/offline/workspace.ts";

export type FontCategory =
	| "all"
	| "sans"
	| "display"
	| "editorial"
	| "mono"
	| "script"
	| "custom";

export type StudioFont = {
	id: Typography["font"];
	customFont?: string;
	label: string;
	category: Exclude<FontCategory, "all">;
	rnFamily?: string;
	weight?: "300" | "400" | "500" | "600" | "700" | "900";
	italic?: boolean;
	license: string;
};

export type ImportedFont = {
	id: string;
	name: string;
	style: string;
	digest: string;
	file: string;
};

export type FontPreferences = {
	recents: string[];
	favourites: string[];
	imported: ImportedFont[];
};

const emptyPrefs: FontPreferences = {
	recents: [],
	favourites: [],
	imported: [],
};

// Curated verified OFL 1.1 / Apache 2.0 + Android scalable system families.
// Zero unlicensed or personal-use-only pack fonts are bundled.
export const builtinFonts: readonly StudioFont[] = [
	{ id: "display", label: "Geist Bold", category: "sans", rnFamily: "Bold", weight: "700", license: "OFL 1.1" },
	{ id: "regular", label: "Geist Regular", category: "sans", rnFamily: "Geist", weight: "400", license: "OFL 1.1" },
	{ id: "geist-light", label: "Geist Light", category: "sans", rnFamily: "GeistLight", weight: "300", license: "OFL 1.1" },
	{ id: "geist-medium", label: "Geist Medium", category: "sans", rnFamily: "GeistMedium", weight: "500", license: "OFL 1.1" },
	{ id: "geist-black", label: "Geist Black", category: "display", rnFamily: "GeistBlack", weight: "900", license: "OFL 1.1" },
	{ id: "manrope", label: "Manrope", category: "sans", rnFamily: "Bold", weight: "700", license: "OFL 1.1" },
	{ id: "spacegrotesk", label: "Space Grotesk", category: "sans", rnFamily: "Bold", weight: "600", license: "OFL 1.1" },
	{ id: "sans", label: "System Sans", category: "sans", rnFamily: "sans-serif", weight: "400", license: "Android System" },
	{ id: "bebasneue", label: "Bebas Neue", category: "display", rnFamily: "sans-serif-condensed", weight: "700", license: "OFL 1.1" },
	{ id: "sans-condensed", label: "Condensed Display", category: "display", rnFamily: "sans-serif-condensed", weight: "700", license: "Android System" },
	{ id: "sans-black", label: "Poster Black", category: "display", rnFamily: "sans-serif-black", weight: "900", license: "Android System" },
	{ id: "pixel", label: "Geist Pixel", category: "display", rnFamily: "Pixel", weight: "400", license: "OFL 1.1" },
	{ id: "instrument-regular", label: "Instrument Serif", category: "editorial", rnFamily: "SerifRegular", weight: "400", license: "OFL 1.1" },
	{ id: "serif", label: "Instrument Italic", category: "editorial", rnFamily: "Serif", weight: "400", italic: true, license: "OFL 1.1" },
	{ id: "dmserifdisplay", label: "DM Serif Display", category: "editorial", rnFamily: "SerifRegular", weight: "400", license: "OFL 1.1" },
	{ id: "serif-classic", label: "Classic Serif", category: "editorial", rnFamily: "serif", weight: "400", license: "Android System" },
	{ id: "mono", label: "IBM Plex Mono", category: "mono", rnFamily: "Mono", weight: "400", license: "OFL 1.1" },
	{ id: "mono-bold", label: "Plex Mono Bold", category: "mono", rnFamily: "MonoBold", weight: "700", license: "OFL 1.1" },
	{ id: "signature", label: "Yellowtail", category: "script", rnFamily: "cursive", weight: "400", license: "Apache 2.0" },
	{ id: "cursive", label: "Studio Script", category: "script", rnFamily: "cursive", weight: "400", license: "Android System" },
];

export function fontKey(font: Typography["font"], customFont?: string) {
	return font === "custom" && customFont ? `custom:${customFont}` : font;
}

export function allFonts(prefs: FontPreferences): StudioFont[] {
	const custom: StudioFont[] = prefs.imported.map((item) => ({
		id: "custom",
		customFont: item.id,
		label: item.style && item.style !== "Regular" ? `${item.name} ${item.style}` : item.name,
		category: "custom",
		license: "Local user font",
	}));
	return [...custom, ...builtinFonts];
}

export function filterFonts(
	prefs: FontPreferences,
	opts: {
		query?: string;
		category?: FontCategory;
		onlyFavourites?: boolean;
		onlyRecents?: boolean;
	} = {},
): StudioFont[] {
	const q = (opts.query ?? "").trim().toLowerCase();
	const favSet = new Set(prefs.favourites);
	const recentOrder = new Map(prefs.recents.map((k, i) => [k, i]));
	let list = allFonts(prefs);

	if (opts.onlyFavourites) {
		list = list.filter((f) => favSet.has(fontKey(f.id, f.customFont)));
	} else if (opts.onlyRecents) {
		list = list
			.filter((f) => recentOrder.has(fontKey(f.id, f.customFont)))
			.sort(
				(a, b) =>
					(recentOrder.get(fontKey(a.id, a.customFont)) ?? 99) -
					(recentOrder.get(fontKey(b.id, b.customFont)) ?? 99),
			);
	} else if (opts.category && opts.category !== "all") {
		list = list.filter((f) => f.category === opts.category);
	}

	if (q) {
		list = list.filter(
			(f) =>
				f.label.toLowerCase().includes(q) ||
				f.category.toLowerCase().includes(q),
		);
	}
	return list;
}

// Check whether a text layer references a local imported font that is no longer installed.
export function missingCustomFont(
	type: Typography,
	prefs: FontPreferences,
): string | null {
	if (type.font !== "custom" || !type.customFont) return null;
	if (prefs.imported.some((f) => f.id === type.customFont)) return null;
	return type.customFontName?.trim() || type.customFont;
}

// Validate SFNT magic header (TTF / OTF / TrueType) safely before registering a font.
export function isValidSfntHeader(bytes: Uint8Array): boolean {
	if (bytes.length < 12) return false;
	const b0 = bytes[0],
		b1 = bytes[1],
		b2 = bytes[2],
		b3 = bytes[3];
	const ttf = b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00;
	const otf = b0 === 0x4f && b1 === 0x54 && b2 === 0x54 && b3 === 0x4f; // OTTO
	const mac = b0 === 0x74 && b1 === 0x72 && b2 === 0x75 && b3 === 0x65; // true
	return ttf || otf || mac;
}

export async function fontPrefs(
	session: Session,
	patch?: Partial<FontPreferences>,
): Promise<FontPreferences> {
	return session.run(async (tx) => {
		const stored = await read<Partial<FontPreferences>>(tx, "studio/fonts");
		const current: FontPreferences = {
			recents: Array.isArray(stored?.recents)
				? stored.recents.filter((s): s is string => typeof s === "string").slice(0, 12)
				: emptyPrefs.recents,
			favourites: Array.isArray(stored?.favourites)
				? stored.favourites.filter((s): s is string => typeof s === "string").slice(0, 64)
				: emptyPrefs.favourites,
			imported: Array.isArray(stored?.imported)
				? stored.imported
						.filter(
							(item): item is ImportedFont =>
								!!item &&
								typeof item.id === "string" &&
								typeof item.name === "string" &&
								typeof item.file === "string",
						)
						.slice(0, 64)
				: emptyPrefs.imported,
		};
		if (!patch) return current;
		const next: FontPreferences = {
			recents: patch.recents ? patch.recents.slice(0, 12) : current.recents,
			favourites: patch.favourites
				? patch.favourites.slice(0, 64)
				: current.favourites,
			imported: patch.imported
				? patch.imported.slice(0, 64)
				: current.imported,
		};
		await tx.put("studio/fonts", JSON.stringify(next));
		return next;
	});
}

export async function saveImportedFont(session: Session, imported: ImportedFont) {
	const current = await fontPrefs(session);
	const chosen = current.imported.find((f) => f.digest === imported.digest) ?? imported;
	const key = fontKey("custom", chosen.id);
	const prefs = await fontPrefs(session, {
		imported: [chosen, ...current.imported.filter((f) => f.id !== chosen.id)],
		recents: [key, ...current.recents.filter((k) => k !== key)],
	});
	return { chosen, prefs };
}

export async function recordRecentFont(
	session: Session,
	key: string,
): Promise<FontPreferences> {
	const current = await fontPrefs(session);
	const recents = [key, ...current.recents.filter((k) => k !== key)].slice(0, 12);
	return fontPrefs(session, { recents });
}

export async function toggleFavouriteFont(
	session: Session,
	key: string,
): Promise<FontPreferences> {
	const current = await fontPrefs(session);
	const exists = current.favourites.includes(key);
	const favourites = exists
		? current.favourites.filter((k) => k !== key)
		: [key, ...current.favourites].slice(0, 64);
	return fontPrefs(session, { favourites });
}
