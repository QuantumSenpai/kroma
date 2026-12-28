import {
	memo,
	useImperativeHandle,
	useRef,
	useState,
	type Ref,
} from "react";
import { ScrollView, Text, View } from "react-native";
const { default: Slider } =
	require("@react-native-community/slider") as typeof import("@react-native-community/slider");
import {
	FlipHorizontal2,
	RotateCcw,
	RotateCw,
	Wand2,
} from "lucide-react-native";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import { autoEnhanceRecipe, resetEnhanceRecipe } from "./draftLifecycle.ts";
import { Button, haptic, palette, space, styles as s } from "./ui.tsx";

const adjustControls = [
	"Exposure",
	"Contrast",
	"Highlights",
	"Shadows",
	"Warmth",
	"Saturation",
	"Vibrance",
] as const;
const effectControls = ["Grain", "Vignette"] as const;
const enhanceControls = [
	"Sharpen",
	"Texture",
	"Clarity",
	"Denoise",
	"Contrast",
] as const;

type AdjustKey = (typeof adjustControls)[number];
type EffectKey = (typeof effectControls)[number];
type EnhanceKey = (typeof enhanceControls)[number];
type ControlKey = AdjustKey | EffectKey | EnhanceKey;
type Readout = (n?: number) => void;

const Value = memo(function Value({
	value,
	display,
}: {
	value: number;
	display: Ref<Readout>;
}) {
	const [drag, setDrag] = useState<number>();
	useImperativeHandle(display, () => setDrag, []);
	const shown = drag ?? value;
	return (
		<Text
			style={[
				s.label,
				{
					color: shown !== 0 ? palette.text : palette.secondary,
					width: 48,
					textAlign: "right",
				},
			]}
		>
			{shown > 0 ? `+${shown.toFixed(2)}` : shown.toFixed(2)}
		</Text>
	);
});

function readValue(recipe: PhotoRecipe, key: ControlKey): number {
	switch (key) {
		case "Exposure":
			return recipe.light?.exposure ?? 0;
		case "Contrast":
			return recipe.light?.contrast ?? 0;
		case "Highlights":
			return recipe.light?.highlights ?? 0;
		case "Shadows":
			return recipe.light?.shadows ?? 0;
		case "Warmth":
			return recipe.colour?.temperature ?? 0;
		case "Saturation":
			return recipe.colour?.saturation ?? 0;
		case "Vibrance":
			return recipe.colour?.vibrance ?? 0;
		case "Grain":
			return recipe.detail?.grain ?? 0;
		case "Vignette":
			return recipe.detail?.vignette ?? 0;
		case "Sharpen":
			return recipe.detail?.sharpen ?? 0;
		case "Texture":
			return recipe.detail?.texture ?? 0;
		case "Clarity":
			return recipe.detail?.clarity ?? 0;
		case "Denoise":
			return recipe.detail?.denoise ?? 0;
	}
}

function writeValue(
	recipe: PhotoRecipe,
	key: ControlKey,
	raw: number,
): PhotoRecipe {
	const v = Math.round(raw * 100) / 100;
	switch (key) {
		case "Exposure":
			return { ...recipe, light: { ...recipe.light, exposure: v } };
		case "Contrast":
			return { ...recipe, light: { ...recipe.light, contrast: v } };
		case "Highlights":
			return { ...recipe, light: { ...recipe.light, highlights: v } };
		case "Shadows":
			return { ...recipe, light: { ...recipe.light, shadows: v } };
		case "Warmth":
			return { ...recipe, colour: { ...recipe.colour, temperature: v } };
		case "Saturation":
			return { ...recipe, colour: { ...recipe.colour, saturation: v } };
		case "Vibrance":
			return { ...recipe, colour: { ...recipe.colour, vibrance: v } };
		case "Grain":
			return { ...recipe, detail: { ...recipe.detail, grain: v } };
		case "Vignette":
			return { ...recipe, detail: { ...recipe.detail, vignette: v } };
		case "Sharpen":
			return { ...recipe, detail: { ...recipe.detail, sharpen: v } };
		case "Texture":
			return { ...recipe, detail: { ...recipe.detail, texture: v } };
		case "Clarity":
			return { ...recipe, detail: { ...recipe.detail, clarity: v } };
		case "Denoise":
			return { ...recipe, detail: { ...recipe.detail, denoise: v } };
	}
}

function bounds(key: ControlKey): [number, number] {
	if (key === "Exposure") return [-3, 3];
	if (key === "Grain" || key === "Sharpen" || key === "Denoise") return [0, 1];
	return [-1, 1];
}

function SliderPanel<T extends ControlKey>({
	items,
	recipe,
	preview,
	apply,
}: {
	items: readonly T[];
	recipe: PhotoRecipe;
	preview: (next?: PhotoRecipe) => void;
	apply: (next: PhotoRecipe) => void;
}) {
	const [key, select] = useState<T>(items[0]!);
	const display = useRef<Readout>(null);
	const value = readValue(recipe, key);
	const [min, max] = bounds(key);

	function commit(n: number) {
		display.current?.(undefined);
		const rounded = Math.round(n * 100) / 100;
		if (rounded === value) return preview();
		apply(writeValue(recipe, key, rounded));
	}

	return (
		<View style={{ gap: space[2] }}>
			<ScrollView
				keyboardShouldPersistTaps="handled"
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				{items.map((c) => (
					<Button
						key={c}
						compact
						label={c}
						selected={key === c}
						onPress={() => {
							display.current?.(undefined);
							preview();
							select(c);
						}}
					/>
				))}
			</ScrollView>
			<View style={s.row}>
				<Button
					icon={RotateCcw}
					only
					label={`Reset ${key}`}
					disabled={value === 0}
					kind="quiet"
					onPress={() => commit(0)}
				/>
				<Slider
					key={key}
					style={{ flex: 1, height: 48 }}
					accessibilityLabel={key}
					value={value}
					onSlidingComplete={commit}
					onValueChange={(v) => {
						display.current?.(v);
						preview(writeValue(recipe, key, v));
					}}
					minimumValue={min}
					maximumValue={max}
					step={0.01}
					thumbTintColor={palette.text}
					minimumTrackTintColor={palette.text}
					maximumTrackTintColor={palette.divider}
				/>
				<Value display={display} value={value} />
			</View>
		</View>
	);
}

export const Adjust = memo(function Adjust({
	preview,
	recipe,
	apply,
}: {
	recipe: PhotoRecipe;
	preview: (next?: PhotoRecipe) => void;
	apply: (next: PhotoRecipe) => void;
}) {
	return (
		<SliderPanel
			items={adjustControls}
			recipe={recipe}
			preview={preview}
			apply={apply}
		/>
	);
});

export const Effects = memo(function Effects({
	preview,
	recipe,
	apply,
}: {
	recipe: PhotoRecipe;
	preview: (next?: PhotoRecipe) => void;
	apply: (next: PhotoRecipe) => void;
}) {
	return (
		<SliderPanel
			items={effectControls}
			recipe={recipe}
			preview={preview}
			apply={apply}
		/>
	);
});

export { autoEnhanceRecipe, resetEnhanceRecipe };

export const Enhance = memo(function Enhance({
	preview,
	recipe,
	apply,
}: {
	recipe: PhotoRecipe;
	preview: (next?: PhotoRecipe) => void;
	apply: (next: PhotoRecipe) => void;
}) {
	const [strength, setStrength] = useState(0.65);
	const hasEnhance =
		(recipe.detail?.sharpen ?? 0) !== 0 ||
		(recipe.detail?.texture ?? 0) !== 0 ||
		(recipe.detail?.clarity ?? 0) !== 0 ||
		(recipe.detail?.denoise ?? 0) !== 0;

	return (
		<View style={{ gap: space[2] }}>
			<View style={s.row}>
				<Button
					grow
					compact
					icon={Wand2}
					label="Auto enhance"
					kind={hasEnhance ? "plain" : "primary"}
					onPress={() => {
						haptic("confirm");
						apply(autoEnhanceRecipe(recipe, strength));
					}}
				/>
				<Button
					compact
					icon={RotateCcw}
					label="Reset"
					disabled={!hasEnhance}
					onPress={() => {
						haptic("select");
						apply(resetEnhanceRecipe(recipe));
					}}
				/>
			</View>
			<View style={s.row}>
				<Text style={[s.label, { width: 68 }]}>Strength</Text>
				<Slider
					style={{ flex: 1, height: 42 }}
					accessibilityLabel="Auto enhance strength"
					value={strength}
					minimumValue={0.2}
					maximumValue={1}
					step={0.05}
					onValueChange={(v) => {
						const rounded = Math.round(v * 100) / 100;
						setStrength(rounded);
						preview(autoEnhanceRecipe(recipe, rounded));
					}}
					onSlidingComplete={(v) => {
						const rounded = Math.round(v * 100) / 100;
						setStrength(rounded);
						apply(autoEnhanceRecipe(recipe, rounded));
					}}
					thumbTintColor={palette.text}
					minimumTrackTintColor={palette.text}
					maximumTrackTintColor={palette.divider}
				/>
				<Text style={[s.label, { width: 42, textAlign: "right" }]}>
					{Math.round(strength * 100)}%
				</Text>
			</View>
			<SliderPanel
				items={enhanceControls}
				recipe={recipe}
				preview={preview}
				apply={apply}
			/>
		</View>
	);
});

const ratios = [
	["Original", undefined],
	["1:1", 1],
	["4:5", 0.8],
	["9:16", 9 / 16],
	["16:9", 16 / 9],
	["3:2", 3 / 2],
] as const;

export const Crop = memo(function Crop({
	recipe,
	apply,
}: {
	recipe: PhotoRecipe;
	apply: (r: PhotoRecipe) => void;
}) {
	const g = recipe.geometry ?? {};
	return (
		<View style={{ gap: space[2] }}>
			<ScrollView
				keyboardShouldPersistTaps="handled"
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				{ratios.map(([label, ratio]) => (
					<Button
						key={label}
						compact
						label={label}
						selected={g.crop?.ratio === ratio}
						onPress={() => {
							haptic("select");
							apply({
								...recipe,
								geometry: {
									...g,
									crop: ratio
										? { x: 0, y: 0, width: 1, height: 1, ratio }
										: undefined,
								},
							});
						}}
					/>
				))}
			</ScrollView>
			<View style={s.row}>
				<Button
					grow
					label="Rotate 90°"
					icon={RotateCw}
					onPress={() =>
						apply({
							...recipe,
							geometry: { ...g, rotation: ((g.rotation ?? 0) + 90) % 360 },
						})
					}
				/>
				<Button
					grow
					label="Flip"
					icon={FlipHorizontal2}
					selected={!!g.flipX}
					onPress={() =>
						apply({ ...recipe, geometry: { ...g, flipX: !g.flipX } })
					}
				/>
			</View>
		</View>
	);
});
