import { memo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
const { default: Slider } =
	require("@react-native-community/slider") as typeof import("@react-native-community/slider");
import {
	ArrowDown,
	ArrowUp,
	Check,
	Copy,
	Eye,
	EyeOff,
	Image as ImageIcon,
	Lock,
	Pencil,
	Plus,
	Shapes as ShapesIcon,
	Sparkles,
	Trash2,
	Type,
	Unlock,
	X,
} from "lucide-react-native";
import type { Project } from "../../packages/offline/workspace.ts";
import {
	listLayers,
	moveLayer,
	renameLayer,
	setLayerOpacity,
	toggleLayerLock,
	toggleLayerVisibility,
	type LayerKind,
	type LayerSummary,
} from "./sceneOps.ts";
import {
	Button,
	Field,
	haptic,
	palette,
	radius,
	space,
	styles as s,
	useReduced,
} from "./ui.tsx";

function LayerIcon({ kind, color }: { kind: LayerKind; color: string }) {
	switch (kind) {
		case "text":
			return <Type size={18} color={color} />;
		case "shape":
			return <ShapesIcon size={18} color={color} />;
		case "texture":
			return <Sparkles size={18} color={color} />;
		default:
			return <ImageIcon size={18} color={color} />;
	}
}

const LayerRow = memo(function LayerRow({
	layer,
	selected,
	index,
	total,
	onSelect,
	onToggleHide,
	onToggleLock,
	onMoveUp,
	onMoveDown,
}: {
	layer: LayerSummary;
	selected: boolean;
	index: number;
	total: number;
	onSelect: () => void;
	onToggleHide: () => void;
	onToggleLock: () => void;
	onMoveUp: () => void;
	onMoveDown: () => void;
}) {
	const reduced = useReduced();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ selected }}
			accessibilityLabel={`${layer.name}${layer.locked ? ", locked" : ""}${layer.hidden ? ", hidden" : ""}`}
			onPress={() => {
				haptic("select");
				onSelect();
			}}
			style={({ pressed }) => ({
				flexDirection: "row",
				alignItems: "center",
				gap: space[2],
				minHeight: 54,
				paddingHorizontal: space[3],
				paddingVertical: space[2],
				borderRadius: radius.sm,
				backgroundColor: selected
					? palette.active
					: pressed
						? palette.elevated
						: palette.surface,
				borderWidth: 1,
				borderColor: selected ? palette.text : palette.divider,
				opacity: layer.hidden ? 0.45 : pressed ? 0.85 : 1,
				transform: [{ scale: pressed && !reduced ? 0.99 : 1 }],
			})}
		>
			<View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`Move ${layer.name} up`}
					disabled={index === 0}
					hitSlop={6}
					onPress={onMoveUp}
					style={{ padding: 6, opacity: index === 0 ? 0.22 : 0.85 }}
				>
					<ArrowUp size={15} color={palette.text} />
				</Pressable>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`Move ${layer.name} down`}
					disabled={index === total - 1}
					hitSlop={6}
					onPress={onMoveDown}
					style={{ padding: 6, opacity: index === total - 1 ? 0.22 : 0.85 }}
				>
					<ArrowDown size={15} color={palette.text} />
				</Pressable>
			</View>

			<View
				style={{
					width: 30,
					height: 30,
					borderRadius: 6,
					backgroundColor: palette.elevated,
					alignItems: "center",
					justifyContent: "center",
					borderWidth: layer.color ? 1 : 0,
					borderColor: layer.color ?? "transparent",
				}}
			>
				<LayerIcon
					kind={layer.kind}
					color={selected ? palette.text : palette.secondary}
				/>
			</View>

			<View style={{ flex: 1, gap: 2 }}>
				<Text numberOfLines={1} style={[s.strong, { fontSize: 14 }]}>
					{layer.name}
				</Text>
				<Text style={[s.label, { fontSize: 10 }]}>
					{layer.kind}
					{layer.locked ? " · locked" : ""}
					{layer.opacity < 1 ? ` · ${Math.round(layer.opacity * 100)}%` : ""}
				</Text>
			</View>

			<Pressable
				accessibilityRole="button"
				accessibilityLabel={layer.hidden ? `Show ${layer.name}` : `Hide ${layer.name}`}
				hitSlop={6}
				onPress={() => {
					haptic("tap");
					onToggleHide();
				}}
				style={{
					minWidth: 40,
					minHeight: 40,
					alignItems: "center",
					justifyContent: "center",
				}}
			>
				{layer.hidden ? (
					<EyeOff size={18} color={palette.secondary} />
				) : (
					<Eye size={18} color={palette.text} />
				)}
			</Pressable>

			<Pressable
				accessibilityRole="button"
				accessibilityLabel={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
				hitSlop={6}
				onPress={() => {
					haptic("tap");
					onToggleLock();
				}}
				style={{
					minWidth: 40,
					minHeight: 40,
					alignItems: "center",
					justifyContent: "center",
				}}
			>
				{layer.locked ? (
					<Lock size={18} color={palette.text} />
				) : (
					<Unlock size={18} color={palette.secondary} />
				)}
			</Pressable>
		</Pressable>
	);
});

export function LayersSheet({
	doc,
	selectedId,
	onSelect,
	onChange,
	onDuplicate,
	onDelete,
	onAddText,
	onAddShape,
	onAddImage,
	onClose,
}: {
	doc: Project;
	selectedId: string;
	onSelect: (id: string) => void;
	onChange: (next: Project) => void;
	onDuplicate: (id: string) => void;
	onDelete: (id: string) => void;
	onAddText: () => void;
	onAddShape: () => void;
	onAddImage: () => void;
	onClose: () => void;
}) {
	const layers = listLayers(doc);
	const active = layers.find((l) => l.id === selectedId) ?? layers[0];
	const [renaming, setRenaming] = useState(false);
	const [nameInput, setNameInput] = useState("");
	const hasScene = !!doc.scene;

	return (
		<View
			style={{
				backgroundColor: palette.surface,
				borderTopWidth: 1,
				borderTopColor: palette.divider,
				maxHeight: "62%",
			}}
		>
			<View
				style={[
					s.bar,
					{
						paddingHorizontal: space[4],
						paddingVertical: space[2],
						borderBottomWidth: 1,
						borderBottomColor: palette.divider,
					},
				]}
			>
				<Text style={[s.strong, { fontSize: 16 }]}>
					Layers ({layers.length})
				</Text>
				<Button only kind="quiet" icon={X} label="Close layers" onPress={onClose} />
			</View>

			{active && hasScene && (
				<View
					style={{
						paddingHorizontal: space[4],
						paddingVertical: space[2],
						gap: space[2],
						borderBottomWidth: 1,
						borderBottomColor: palette.divider,
						backgroundColor: palette.bg,
					}}
				>
					{renaming ? (
						<View style={s.row}>
							<View style={{ flex: 1 }}>
								<Field
									autoFocus
									value={nameInput}
									onChangeText={setNameInput}
									maxLength={80}
									placeholder="Layer name"
									accessibilityLabel="Layer name"
								/>
							</View>
							<Button
								only
								kind="primary"
								icon={Check}
								label="Save name"
								onPress={() => {
									onChange(renameLayer(doc, active.id, nameInput));
									setRenaming(false);
								}}
							/>
						</View>
					) : (
						<>
							<View style={s.row}>
								<Text style={[s.label, { width: 58 }]}>
									{Math.round(active.opacity * 100)}%
								</Text>
								<Slider
									style={{ flex: 1, height: 40 }}
									accessibilityLabel="Layer opacity"
									minimumValue={0}
									maximumValue={1}
									step={0.02}
									value={active.opacity}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onSlidingComplete={(v) =>
										onChange(setLayerOpacity(doc, active.id, v))
									}
								/>
							</View>
							<ScrollView
								keyboardShouldPersistTaps="handled"
								horizontal
								showsHorizontalScrollIndicator={false}
								contentContainerStyle={{ gap: space[2] }}
							>
								<Button
									compact
									icon={Pencil}
									label="Rename"
									onPress={() => {
										setNameInput(active.name);
										setRenaming(true);
									}}
								/>
								<Button
									compact
									label="Front"
									onPress={() => onChange(moveLayer(doc, active.id, "front"))}
								/>
								<Button
									compact
									label="Back"
									onPress={() => onChange(moveLayer(doc, active.id, "back"))}
								/>
								<Button
									compact
									icon={Copy}
									label="Duplicate"
									onPress={() => onDuplicate(active.id)}
								/>
								<Button
									compact
									kind="danger"
									icon={Trash2}
									label="Delete"
									disabled={!active.canDelete}
									onPress={() => onDelete(active.id)}
								/>
							</ScrollView>
						</>
					)}
				</View>
			)}

			<ScrollView
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={{
					paddingHorizontal: space[4],
					paddingVertical: space[3],
					gap: space[2],
				}}
			>
				{layers.map((layer, index) => (
					<LayerRow
						key={layer.id}
						layer={layer}
						selected={active?.id === layer.id}
						index={index}
						total={layers.length}
						onSelect={() => {
							setRenaming(false);
							onSelect(layer.id);
						}}
						onToggleHide={() => {
							if (!hasScene) return;
							onChange(toggleLayerVisibility(doc, layer.id));
						}}
						onToggleLock={() => {
							if (!hasScene) return;
							onChange(toggleLayerLock(doc, layer.id));
						}}
						onMoveUp={() => {
							if (!hasScene) return;
							onChange(moveLayer(doc, layer.id, "forward"));
						}}
						onMoveDown={() => {
							if (!hasScene) return;
							onChange(moveLayer(doc, layer.id, "backward"));
						}}
					/>
				))}
			</ScrollView>

			<View
				style={[
					s.row,
					{
						paddingHorizontal: space[4],
						paddingVertical: space[3],
						borderTopWidth: 1,
						borderTopColor: palette.divider,
						backgroundColor: palette.bg,
					},
				]}
			>
				<Button
					grow
					compact
					kind="primary"
					icon={Plus}
					label="Text"
					onPress={onAddText}
				/>
				<Button
					grow
					compact
					icon={ShapesIcon}
					label="Shape"
					onPress={onAddShape}
				/>
				<Button
					grow
					compact
					icon={ImageIcon}
					label="Image"
					onPress={onAddImage}
				/>
			</View>
		</View>
	);
}
