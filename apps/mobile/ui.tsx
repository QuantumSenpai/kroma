import {
	createContext,
	memo,
	useContext,
	useEffect,
	type ReactNode,
} from "react";
import {
	Pressable,
	StyleSheet,
	Text,
	TextInput,
	View,
	type TextInputProps,
} from "react-native";
import Animated, {
	Easing,
	FadeIn,
	FadeInDown,
	useAnimatedStyle,
	useSharedValue,
	withDelay,
	withTiming,
} from "react-native-reanimated";
import { Svg, Path } from "react-native-svg";
import { ChevronLeft, type LucideIcon } from "lucide-react-native";
import { markPaths, markViewBox } from "./mark.ts";
import { engine } from "./native.ts";
import { motion, palette, radius, space } from "./theme.ts";
export { motion, palette, radius, space };

export const ReducedMotionContext = createContext(false);
export function useReduced() {
	return useContext(ReducedMotionContext);
}

export function haptic(kind: "tap" | "select" | "confirm" = "tap") {
	try {
		engine?.haptic?.(kind);
	} catch {
		// Haptics are optional enhancement only.
	}
}

export const styles = StyleSheet.create({
	row: { flexDirection: "row", alignItems: "center", gap: space[2] },
	bar: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space[2],
		minHeight: 52,
	},
	body: {
		fontFamily: "Geist",
		fontSize: 15,
		lineHeight: 22,
		color: palette.text,
	},
	strong: {
		fontFamily: "Bold",
		fontSize: 15,
		lineHeight: 20,
		color: palette.text,
	},
	title: {
		fontFamily: "Bold",
		fontSize: 28,
		lineHeight: 34,
		letterSpacing: -0.8,
		color: palette.text,
	},
	note: {
		fontFamily: "Geist",
		fontSize: 13,
		lineHeight: 19,
		color: palette.secondary,
	},
	label: {
		fontFamily: "Mono",
		letterSpacing: 0.8,
		fontSize: 11,
		lineHeight: 15,
		color: palette.secondary,
		textTransform: "uppercase",
	},
	line: { height: StyleSheet.hairlineWidth, backgroundColor: palette.divider },
	page: { flex: 1, backgroundColor: palette.bg, paddingHorizontal: space[4] },
	input: {
		fontFamily: "Geist",
		fontSize: 15,
		color: palette.text,
		borderRadius: radius.sm,
		borderWidth: 1,
		borderColor: palette.divider,
		paddingHorizontal: space[3],
		paddingVertical: space[3],
		minHeight: 48,
		backgroundColor: palette.surface,
	},
});

export function Field(props: TextInputProps) {
	return (
		<TextInput
			placeholderTextColor={palette.secondary}
			style={styles.input}
			selectionColor={palette.text}
			{...props}
		/>
	);
}

export type ButtonProps = {
	label: string;
	icon?: LucideIcon;
	only?: boolean;
	onPress: () => void;
	onPressIn?: () => void;
	onPressOut?: () => void;
	disabled?: boolean;
	kind?: "primary" | "plain" | "quiet" | "danger";
	grow?: boolean;
	selected?: boolean;
	compact?: boolean;
	swatch?: string;
	face?: string;
};

const lightRipple = { color: "#FFFFFF38", foreground: true };
const darkRipple = { color: "#00000038", foreground: true };
export const Button = memo(function Button({
	label,
	icon: Icon,
	only = false,
	onPress,
	onPressIn,
	onPressOut,
	disabled = false,
	kind = "plain",
	grow = false,
	selected = false,
	compact = false,
	swatch,
	face,
}: ButtonProps) {
	const reduced = useReduced();
	const primary = kind === "primary";
	const color = primary
		? palette.actionText
		: kind === "danger"
			? palette.danger
			: selected
				? palette.actionText
				: palette.text;
	const baseBg = primary
		? palette.action
		: selected
			? palette.action
			: kind === "plain"
				? palette.elevated
				: "transparent";
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityState={{ disabled, selected }}
			android_ripple={reduced ? undefined : primary || selected ? darkRipple : lightRipple}
			disabled={disabled}
			hitSlop={4}
			onPressIn={() => {
				haptic(primary ? "confirm" : "tap");
				onPressIn?.();
			}}
			onPressOut={onPressOut}
			onPress={onPress}
			style={({ pressed }) => [
				styles.row,
				grow ? { flex: 1 } : undefined,
				{
					justifyContent: "center",
					gap: space[2],
					minHeight: 48,
					minWidth: 48,
					borderRadius: primary ? radius.md : radius.sm,
					overflow: "hidden",
					paddingHorizontal: only ? 0 : compact ? space[3] : space[4],
					backgroundColor:
						pressed && !disabled && !primary && !selected ? palette.active : baseBg,
					opacity: disabled ? 0.32 : pressed ? 0.78 : 1,
					transform: [{ scale: pressed && !disabled && !reduced ? 0.97 : 1 }],
				},
			]}
		>
			{swatch && (
				<View
					style={{
						width: 16,
						height: 16,
						borderRadius: radius.pill,
						backgroundColor: swatch,
						borderWidth: 1,
						borderColor: selected ? "#00000044" : "#ffffff44",
					}}
				/>
			)}
			{Icon && (
				<Icon size={only ? 20 : 18} strokeWidth={1.75} color={color} />
			)}
			{!only && (
				<Text
					numberOfLines={1}
					style={[
						styles.strong,
						{
							color,
							fontFamily: face ?? "Bold",
							fontSize: face ? 17 : 14,
							flexShrink: 1,
							textAlign: "center",
						},
					]}
				>
					{label}
				</Text>
			)}
		</Pressable>
	);
});

export function Reveal({
	children,
	delay = 0,
}: {
	children: ReactNode;
	delay?: number;
}) {
	const reduce = useReduced();
	return (
		<Animated.View
			entering={
				reduce
					? FadeIn.duration(100)
					: FadeInDown.duration(motion.panel).delay(delay)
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
		<View
			style={[
				styles.bar,
				{
					paddingHorizontal: space[2],
					paddingVertical: space[1],
					minHeight: 56,
				},
			]}
		>
			<Button
				icon={ChevronLeft}
				only
				label="Back"
				kind="quiet"
				onPress={back}
			/>
			<Text numberOfLines={1} style={[styles.strong, { flex: 1, fontSize: 16 }]}>
				{name}
			</Text>
			{children}
		</View>
	);
}

const paths = markPaths();
export const Mark = memo(function Mark({
	size = 48,
	color = palette.text,
}: {
	size?: number;
	color?: string;
}) {
	return (
		<View
			accessible
			accessibilityLabel="Kroma"
			style={{ width: size, height: size }}
		>
			<Svg
				width={size}
				height={size}
				viewBox={`0 0 ${markViewBox} ${markViewBox}`}
			>
				{paths.map((d) => (
					<Path key={d} d={d} fill={color} />
				))}
			</Svg>
		</View>
	);
});

const APERTURE_OFFSETS: readonly [number, number, number][] = [
	[0, 10, 0],
	[10, -7, 85],
	[10, 7, 155],
];

// Aperture-inspired geometric reveal animating each of the 3 Kroma mark blades on UI thread.
export const AnimatedMark = memo(function AnimatedMark({
	size = 76,
	color = palette.text,
}: {
	size?: number;
	color?: string;
}) {
	const reduced = useReduced();
	const scale = useSharedValue(reduced ? 1 : 0.94);
	const p0 = useSharedValue(reduced ? 1 : 0);
	const p1 = useSharedValue(reduced ? 1 : 0);
	const p2 = useSharedValue(reduced ? 1 : 0);

	useEffect(() => {
		if (reduced) return;
		const ease = Easing.out(Easing.cubic);
		scale.value = withTiming(1, { duration: 420, easing: ease });
		p0.value = withDelay(
			APERTURE_OFFSETS[0]![2],
			withTiming(1, { duration: 280, easing: ease }),
		);
		p1.value = withDelay(
			APERTURE_OFFSETS[1]![2],
			withTiming(1, { duration: 300, easing: ease }),
		);
		p2.value = withDelay(
			APERTURE_OFFSETS[2]![2],
			withTiming(1, { duration: 300, easing: ease }),
		);
	}, [reduced, scale, p0, p1, p2]);

	const wrapStyle = useAnimatedStyle(() => ({
		transform: [{ scale: scale.value }],
	}));
	const s0 = useAnimatedStyle(() => ({
		opacity: p0.value,
		transform: [
			{ translateX: (1 - p0.value) * APERTURE_OFFSETS[0]![0] },
			{ translateY: (1 - p0.value) * APERTURE_OFFSETS[0]![1] },
		],
	}));
	const s1 = useAnimatedStyle(() => ({
		opacity: p1.value,
		transform: [
			{ translateX: (1 - p1.value) * APERTURE_OFFSETS[1]![0] },
			{ translateY: (1 - p1.value) * APERTURE_OFFSETS[1]![1] },
		],
	}));
	const s2 = useAnimatedStyle(() => ({
		opacity: p2.value,
		transform: [
			{ translateX: (1 - p2.value) * APERTURE_OFFSETS[2]![0] },
			{ translateY: (1 - p2.value) * APERTURE_OFFSETS[2]![1] },
		],
	}));
	const pieceStyles = [s0, s1, s2] as const;

	return (
		<Animated.View
			accessible
			accessibilityLabel="Kroma"
			style={[{ width: size, height: size }, wrapStyle]}
		>
			{paths.map((d, idx) => (
				<Animated.View
					key={d}
					style={[
						{ position: "absolute", inset: 0 },
						pieceStyles[idx],
					]}
				>
					<Svg
						width={size}
						height={size}
						viewBox={`0 0 ${markViewBox} ${markViewBox}`}
					>
						<Path d={d} fill={color} />
					</Svg>
				</Animated.View>
			))}
		</Animated.View>
	);
});
