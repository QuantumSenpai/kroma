import { Preset } from "../../contracts/media.ts";
import { PhotoRecipe } from "../../contracts/photo.ts";
import { check } from "../storage.ts";

// Always derive a fresh preview from the same input so slider changes never accumulate.
export function previewLook(
	base: PhotoRecipe,
	input: unknown,
	strength?: number,
) {
	const before = PhotoRecipe.parse(base);
	const { look, intensity } = Preset.parse(input);
	check(look, "expected a versioned look");
	const amount = strength === undefined ? intensity : strength;
	check(
		Number.isFinite(amount) && amount >= 0 && amount <= 1,
		"invalid strength",
	);
	if (!amount) return before;
	for (const section of ["light", "colour"] as const) {
		const target = look[section];
		if (!target) continue;
		const previous = before[section] ?? {};
		const result: Record<string, number | boolean> = { ...previous };
		for (const [key, value] of Object.entries(target)) {
			if (typeof value === "boolean") {
				if (amount >= 0.5) result[key] = value;
			} else if (typeof value === "number") {
				const start = Number(result[key] ?? 0);
				result[key] = amount === 1 ? value : start + (value - start) * amount;
			}
		}
		before[section] = result;
	}
	if (look.lut)
		before.lut = { ...look.lut, intensity: look.lut.intensity * amount };
	return PhotoRecipe.parse(before);
}
