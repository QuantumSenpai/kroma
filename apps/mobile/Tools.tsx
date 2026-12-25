import { useState, useRef, useImperativeHandle, type Ref } from "react";
import { ScrollView, Text, View } from "react-native";
const { default: Slider } =
	require("@react-native-community/slider") as typeof import("@react-native-community/slider");
import { FlipHorizontal2, RotateCcw, RotateCw } from "lucide-react-native";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import { Button, accent, styles as s } from "./ui.tsx";

const controls = [
	"Exposure",
	"Contrast",
	"Saturation",
	"Warmth",
	"Grain",
] as const;
type Control = (typeof controls)[number];
type Readout = (n?: number) => void;
function Value({ value, display }: { value: number; display: Ref<Readout> }) {
	const [drag, setDrag] = useState<number>();
	useImperativeHandle(display, () => setDrag, []);
	return (
		<Text style={[s.label, { color: accent, width: 52 }]}>
			{(drag ?? value).toFixed(2)}
		</Text>
	);
}
export function Adjust({
	preview,
	recipe,
	apply,
}: {
	recipe: PhotoRecipe;
	preview: (next?: PhotoRecipe) => void;
	apply: (next: PhotoRecipe) => void;
}) {
	const [key, select] = useState<Control>("Exposure");
	const display = useRef<Readout>(null);
	const value =
		{
			Exposure: recipe.light?.exposure,
			Contrast: recipe.light?.contrast,
			Saturation: recipe.colour?.saturation,
			Warmth: recipe.colour?.temperature,
			Grain: recipe.detail?.grain,
		}[key] ?? 0;
	function adjusted(n: number) {
		const v = Math.round(n * 100) / 100;

		const next = { ...recipe };
		if (key === "Grain") next.detail = { ...recipe.detail, grain: v };
		else if (key === "Warmth" || key === "Saturation")
			next.colour = {
				...recipe.colour,
				[key === "Warmth" ? "temperature" : "saturation"]: v,
			};
		else
			next.light = {
				...recipe.light,
				[key === "Exposure" ? "exposure" : "contrast"]: v,
			};
		return next;
	}
	function update(n: number) {
		display.current?.(undefined);
		if (Math.round(n * 100) / 100 === value) return preview();
		apply(adjusted(n));
	}
	return (
		<View style={{ gap: 6 }}>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: 4 }}
			>
				{controls.map((c) => (
					<Button
						key={c}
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
					label="Reset adjustment"
					disabled={!value}
					kind="quiet"
					onPress={() => update(0)}
				/>
				<Slider
					key={key + value}
					style={{ flex: 1, height: 48 }}
					accessibilityLabel={key}
					value={value}
					onSlidingComplete={update}
					onValueChange={(v) => {
						display.current?.(v);
						preview(adjusted(v));
					}}
					minimumValue={key === "Exposure" ? -3 : key === "Grain" ? 0 : -1}
					maximumValue={key === "Exposure" ? 3 : 1}
					step={0.01}
					thumbTintColor={accent}
					minimumTrackTintColor={accent}
					maximumTrackTintColor="#555"
				/>
				<Value display={display} value={value} />
			</View>
		</View>
	);
}

const ratios = [
	["Original", undefined],
	["1:1", 1],
	["4:5", 0.8],
	["9:16", 9 / 16],
	["16:9", 16 / 9],
] as const;
export function Crop({
	recipe,
	apply,
}: {
	recipe: PhotoRecipe;
	apply: (r: PhotoRecipe) => void;
}) {
	const g = recipe.geometry ?? {};
	return (
		<View style={{ gap: 6 }}>
			<ScrollView horizontal showsHorizontalScrollIndicator={false}>
				{ratios.map(([label, ratio]) => (
					<Button
						key={label}
						label={label}
						selected={g.crop?.ratio === ratio}
						onPress={() =>
							apply({
								...recipe,
								geometry: {
									...g,
									crop: ratio
										? { x: 0, y: 0, width: 1, height: 1, ratio }
										: undefined,
								},
							})
						}
					/>
				))}
			</ScrollView>
			<View style={s.row}>
				<Button
					grow
					label="Rotate"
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
					selected={g.flipX}
					onPress={() =>
						apply({ ...recipe, geometry: { ...g, flipX: !g.flipX } })
					}
				/>
			</View>
		</View>
	);
}
