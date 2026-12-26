import { useState, type ReactNode } from "react";
import {
	Pressable,
	StyleSheet,
	Text,
	TextInput,
	View,
	type TextInputProps,
} from "react-native";
import Animated, {
	FadeIn,
	FadeInDown,
	useReducedMotion,
} from "react-native-reanimated";
import { ChevronLeft, type LucideIcon } from "lucide-react-native";

export const ink = "#090909",
	paper = "#F6F5F0",
	accent = "#50E3AA",
	muted = "#A5A5A5",
	panel = "#181B1D",
	coral = "#E57561";
export const styles = StyleSheet.create({
	row: { flexDirection: "row", alignItems: "center", gap: 10 },
	bar: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		gap: 8,
		minHeight: 60,
	},
	body: { fontFamily: "Geist", fontSize: 16, color: paper },
	strong: { fontFamily: "Bold", fontSize: 16, color: paper },
	title: {
		fontFamily: "Bold",
		fontSize: 35,
		letterSpacing: -1.5,
		color: paper,
	},
	note: { fontFamily: "Geist", fontSize: 14, lineHeight: 21, color: muted },
	label: {
		fontFamily: "Mono",
		letterSpacing: 1.2,
		fontSize: 11,
		color: muted,
		textTransform: "uppercase",
	},
	line: { height: StyleSheet.hairlineWidth, backgroundColor: "#383838" },
	page: { flex: 1, paddingHorizontal: 18 },
	input: {
		fontFamily: "Geist",
		fontSize: 16,
		color: paper,
		borderRadius: 6,
		borderWidth: 1,
		borderColor: "#414141",
		paddingHorizontal: 14,
		minHeight: 52,
		backgroundColor: panel,
	},
});
export function Field(props: TextInputProps) {
	return (
		<TextInput
			placeholderTextColor={muted}
			style={styles.input}
			selectionColor={accent}
			{...props}
		/>
	);
}
export function Button({
	label,
	icon: Icon,
	only = false,
	onPress,
	disabled = false,
	kind = "plain",
	grow = false,
	selected = false,
	swatch,
	face,
}: {
	label: string;
	icon?: LucideIcon;
	only?: boolean;
	onPress: () => void;
	disabled?: boolean;
	kind?: "primary" | "plain" | "quiet" | "danger";
	grow?: boolean;
	selected?: boolean;
	swatch?: string;
	face?: string;
}) {
	const [down, press] = useState(false);
	const reduced = useReducedMotion();
	const color =
		kind === "primary"
			? ink
			: selected
				? accent
				: kind === "danger"
					? coral
					: paper;
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityState={{ disabled, selected }}
			disabled={disabled}
			onPress={onPress}
			onPressIn={() => press(true)}
			onPressOut={() => press(false)}
			style={grow ? { flex: 1 } : undefined}
		>
			<Animated.View
				style={[
					styles.row,
					{
						transitionProperty: "transform",
						transitionDuration: reduced ? 0 : 110,
						transform: [{ scale: down && !reduced ? 0.97 : 1 }],
						opacity: disabled ? 0.34 : down ? 0.75 : 1,
						justifyContent: "center",
						gap: 7,
						minHeight: kind === "primary" ? 54 : 48,
						minWidth: 48,
						borderRadius: kind === "primary" ? 14 : 10,
						paddingHorizontal: only ? 0 : grow ? 7 : 12,
						backgroundColor:
							kind === "primary"
								? accent
								: selected
									? "#183B31"
									: kind === "plain"
										? panel
										: "transparent",
					},
				]}
			>
				{swatch && (
					<View
						style={{
							width: 17,
							height: 17,
							borderRadius: 9,
							backgroundColor: swatch,
							borderWidth: 1,
							borderColor: "#ffffff55",
						}}
					/>
				)}
				{Icon && <Icon size={only ? 22 : 19} strokeWidth={1.7} color={color} />}
				{!only && (
					<Text
						style={[
							styles.strong,
							{
								color,
								fontFamily: face ?? "Bold",
								fontSize: face ? 18 : kind === "primary" ? 16 : 14,
								flexShrink: 1,
								textAlign: "center",
							},
						]}
					>
						{label}
					</Text>
				)}
			</Animated.View>
		</Pressable>
	);
}
export function Reveal({
	children,
	delay = 0,
}: {
	children: ReactNode;
	delay?: number;
}) {
	const reduce = useReducedMotion();
	return (
		<Animated.View
			entering={
				reduce ? FadeIn.duration(120) : FadeInDown.duration(300).delay(delay)
			}
		>
			{children}
		</Animated.View>
	);
}
export function Header({
	name,
	back,
	children,
}: {
	name: string;
	back: () => void;
	children?: ReactNode;
}) {
	return (
		<View style={[styles.bar, { paddingHorizontal: 8, minHeight: 66 }]}>
			<Button
				icon={ChevronLeft}
				only
				label="Back"
				kind="quiet"
				onPress={back}
			/>
			<Text numberOfLines={1} style={[styles.strong, { flex: 1 }]}>
				{name}
			</Text>
			{children}
		</View>
	);
}
import { pieces } from "./mark.ts";
export function Mark({
	size = 30,
	animated = false,
}: {
	size?: number;
	animated?: boolean;
}) {
	const reduce = useReducedMotion();
	const u = size / 9;
	return (
		<View
			accessible
			accessibilityLabel="Kroma"
			style={{ width: 7 * u, height: size }}
		>
			{pieces.map(([x = 0, y = 0, w = 1, h = 1], i) => (
				<Animated.View
					key={x + "-" + y}
					entering={
						animated && !reduce
							? FadeInDown.duration(300).delay(i * 65)
							: undefined
					}
					style={{
						position: "absolute",
						left: x * u,
						top: y * u,
						width: w * u,
						height: h * u,
						backgroundColor: accent,
					}}
				/>
			))}
		</View>
	);
}
