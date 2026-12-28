import { useMemo, useState } from "react";
import {
	Alert,
	FlatList,
	Pressable,
	ScrollView,
	Text,
	View,
} from "react-native";
const { default: Slider } =
	require("@react-native-community/slider") as typeof import("@react-native-community/slider");
import {
	AlignCenter,
	AlignLeft,
	AlignRight,
	Bold as BoldIcon,
	Italic as ItalicIcon,
	Plus,
	Star,
	Underline as UnderlineIcon,
	Upload,
} from "lucide-react-native";
import type { SceneNode, Typography } from "../../packages/contracts/scene.ts";
import { transform } from "../../packages/offline/graphics/layout.ts";
import type { Project, Session } from "../../packages/offline/workspace.ts";
import {
	filterFonts,
	saveImportedFont,
	fontKey,
	missingCustomFont,
	type FontCategory,
	type FontPreferences,
} from "./fonts.ts";
import { engine, Surface } from "./native.ts";
import {
	addShapeLayer,
	addTextLayer,
	measureTextBox,
	snapPosition,
	updateNode,
	type ShapeKind,
} from "./sceneOps.ts";
import {
	Button,
	Field,
	haptic,
	palette,
	radius,
	space,
	styles as s,
} from "./ui.tsx";

const swatches = [
	["White", "#ffffff"],
	["Snow", "#f5f5f0"],
	["Silver", "#a3a3a3"],
	["Graphite", "#272727"],
	["Black", "#0a0a0a"],
	["Cream", "#f5e8c7"],
	["Sun", "#ffda58"],
	["Coral", "#fc7356"],
	["Crimson", "#d9383a"],
	["Mint", "#88edbf"],
	["Jade", "#046453"],
	["Sky", "#5eb5ff"],
	["Cobalt", "#284bac"],
	["Lilac", "#cbbeff"],
] as const;

const textTabs = [
	"Edit",
	"Font",
	"Style",
	"Color",
	"Background",
	"Shadow",
	"Stroke",
	"Spacing",
	"Align",
	"Opacity",
	"Transform",
] as const;
type TextTab = (typeof textTabs)[number];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function ColorBar({
	value,
	recents,
	onChange,
}: {
	value: string;
	recents: string[];
	onChange: (hex: string) => void;
}) {
	const [hexInput, setHexInput] = useState(value);
	const merged = useMemo(() => {
		const seen = new Set<string>();
		const out: [string, string][] = [];
		for (const c of recents) {
			const low = c.toLowerCase();
			if (HEX_RE.test(low) && !seen.has(low)) {
				seen.add(low);
				out.push([low, low]);
			}
		}
		for (const [label, hex] of swatches) {
			const low = hex.toLowerCase();
			if (!seen.has(low)) {
				seen.add(low);
				out.push([label, low]);
			}
		}
		return out;
	}, [recents]);

	return (
		<View style={{ gap: space[2] }}>
			<ScrollView
				keyboardShouldPersistTaps="handled"
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				{merged.map(([label, hex]) => (
					<Button
						key={hex}
						compact
						label={label}
						swatch={hex}
						selected={value.toLowerCase() === hex}
						onPress={() => {
							setHexInput(hex);
							onChange(hex);
						}}
					/>
				))}
			</ScrollView>
			<View style={s.row}>
				<View style={{ flex: 1 }}>
					<Field
						value={hexInput}
						onChangeText={(next) => {
							setHexInput(next);
							const normalized = next.startsWith("#") ? next : `#${next}`;
							if (HEX_RE.test(normalized)) onChange(normalized.toLowerCase());
						}}
						autoCapitalize="none"
						autoCorrect={false}
						maxLength={7}
						placeholder="#FFFFFF"
						accessibilityLabel="Hex colour"
					/>
				</View>
				<View
					style={{
						width: 44,
						height: 44,
						borderRadius: radius.sm,
						backgroundColor: HEX_RE.test(value) ? value : "#ffffff",
						borderWidth: 1,
						borderColor: palette.divider,
					}}
				/>
			</View>
		</View>
	);
}

export function Lettering({
	doc,
	id,
	session,
	fontPreferences,
	recentColors,
	initialTab = "Edit",
	onFontPrefsChange,
	onUseColor,
	onRecordFont,
	onToggleFavFont,
	change,
	select,
	save,
	cancel,
}: {
	doc: Project;
	id: string;
	session: Session;
	fontPreferences: FontPreferences;
	recentColors: string[];
	initialTab?: TextTab;
	onFontPrefsChange: (prefs: FontPreferences) => void;
	onUseColor: (hex: string) => void;
	onRecordFont: (key: string) => void;
	onToggleFavFont: (key: string) => void;
	change: (p: Project) => void;
	select: (id: string) => void;
	save: () => void;
	cancel: () => void;
}) {
	const [tab, setTab] = useState<TextTab>(initialTab);
	const [fontQuery, setFontQuery] = useState("");
	const [fontCategory, setFontCategory] = useState<FontCategory>("all");
	const [favOnly, setFavOnly] = useState(false);
	const [recentOnly, setRecentOnly] = useState(false);

	const labels = doc.layers.filter((l) => l.content.kind === "text");
	const node = doc.scene?.nodes.find((n) => n.id === id);
	const layer = labels.find((l) => l.id === id)?.content;
	const [input, setInput] = useState(layer?.kind === "text" ? layer.text : "");
	const [error, setError] = useState("");

	const filteredFonts = useMemo(
		() =>
			filterFonts(fontPreferences, {
				query: fontQuery,
				category: fontCategory,
				onlyFavourites: favOnly,
				onlyRecents: recentOnly,
			}),
		[fontPreferences, fontQuery, fontCategory, favOnly, recentOnly],
	);

	function createFirstText() {
		const { doc: next, id: newId } = addTextLayer(doc, () => session.uuid());
		change(next);
		select(newId);
		setInput("Your headline");
		setTab("Edit");
	}

	if (
		!node ||
		node.paint.kind !== "layer" ||
		!node.paint.type ||
		layer?.kind !== "text"
	) {
		return (
			<View style={{ gap: space[3], alignItems: "center", paddingVertical: space[2] }}>
				<Text style={s.note}>
					Add editable text directly onto your photograph — no layout required.
				</Text>
				<Button
					kind="primary"
					icon={Plus}
					label="Add text"
					onPress={createFirstText}
				/>
			</View>
		);
	}

	const type = node.paint.type;
	const missingFont = missingCustomFont(type, fontPreferences);
	const canvas = doc.canvas!;

	function edit(
		style: Typography = type,
		text = input,
		color = layer?.kind === "text" ? layer.color : "#ffffff",
		nodePatch?: Partial<SceneNode>,
	) {
		if (!text.trim()) {
			setError("Enter at least one character.");
			return;
		}
		setError("");
		const box = measureTextBox(
			text,
			style,
			Math.max(node!.width, Math.round(canvas.width * 0.9)),
			Math.round(canvas.height * 0.9),
		);
		const width = Math.min(canvas.width, Math.max(48, box.width));
		const height = Math.min(canvas.height, Math.max(24, box.height));
		const cx = node!.x + node!.width / 2;
		const cy = node!.y + node!.height / 2;
		const nextNode: SceneNode = {
			...node!,
			...nodePatch,
			x: Math.round(
				Math.max(-width * 0.5, Math.min(canvas.width - width * 0.5, cx - width / 2)),
			),
			y: Math.round(
				Math.max(-height * 0.5, Math.min(canvas.height - height * 0.5, cy - height / 2)),
			),
			width,
			height,
			paint: { kind: "layer", type: style },
		};
		const next = updateNode(doc, id, () => nextNode);
		change({
			...next,
			layers: next.layers.map((l) =>
				l.id === id ? { ...l, content: { kind: "text", text, color } } : l,
			),
		});
	}

	function alignCanvas(axis: "left" | "centerH" | "right" | "top" | "centerV" | "bottom") {
		const safe = doc.scene?.pages[0]?.safe ?? 24;
		const next = updateNode(doc, id, (n) => {
			if (axis === "left") return { ...n, x: safe };
			if (axis === "centerH") return { ...n, x: Math.round((canvas.width - n.width) / 2) };
			if (axis === "right") return { ...n, x: Math.round(canvas.width - safe - n.width) };
			if (axis === "top") return { ...n, y: safe };
			if (axis === "centerV") return { ...n, y: Math.round((canvas.height - n.height) / 2) };
			return { ...n, y: Math.round(canvas.height - safe - n.height) };
		});
		haptic("select");
		change(next);
	}

	function nudge(dx: number, dy: number) {
		const snapped = snapPosition(
			doc,
			id,
			node!.x + dx,
			node!.y + dy,
			node!.width,
			node!.height,
			node!.rotation ?? 0,
			0,
		);
		change(updateNode(doc, id, (n) => ({ ...n, x: snapped.x, y: snapped.y })));
	}

	async function handleImportFont() {
		if (!engine?.importFont) {
			Alert.alert(
				"Local font import",
				"Custom .ttf and .otf import is available in the standalone Android app.",
			);
			return;
		}
		try {
			const imported = await engine.importFont();
			if (!imported) return;
			const { chosen, prefs } = await saveImportedFont(session, imported);
			onFontPrefsChange(prefs);
			edit({
				...type,
				font: "custom",
				customFont: chosen.id,
				customFontName: chosen.name,
			});
		} catch {
			Alert.alert(
				"Could not import font",
				"Select a valid .ttf or .otf font file under 12 MB.",
			);
		}
	}

	const bg = type.background;
	const sh = type.shadow;
	const st = type.stroke;

	return (
		<View style={{ gap: space[2] }}>
			{/* Top row: Add new text + existing text layers selector */}
			<ScrollView
				keyboardShouldPersistTaps="handled"
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				<Button
					compact
					kind="primary"
					icon={Plus}
					label="Add text"
					onPress={createFirstText}
				/>
				{labels.map((l, i) => (
					<Button
						key={l.id}
						compact
						label={
							(l.content.kind === "text" &&
								l.content.text.split("\n")[0]?.trim().slice(0, 14)) ||
							`Text ${i + 1}`
						}
						selected={id === l.id}
						onPress={() => {
							select(l.id);
							if (l.content.kind === "text") setInput(l.content.text);
						}}
					/>
				))}
			</ScrollView>

			{missingFont && (
				<Text style={[s.note, { color: palette.danger }]}>
					Missing imported font “{missingFont}” — displaying fallback until re-imported.
				</Text>
			)}

			{/* Contextual 11-tab typography ribbon */}
			<ScrollView
				keyboardShouldPersistTaps="handled"
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[1] }}
			>
				{textTabs.map((t) => (
					<Button
						key={t}
						compact
						kind={tab === t ? "plain" : "quiet"}
						selected={tab === t}
						label={t}
						onPress={() => setTab(t)}
					/>
				))}
			</ScrollView>

			{tab === "Edit" && (
				<View style={{ gap: space[2] }}>
					<Field
						accessibilityLabel="Text content"
						value={input}
						multiline
						maxLength={400}
						placeholder="Type your text…"
						onChangeText={(text) => {
							setInput(text);
							if (text.trim()) edit(type, text);
							else setError("Enter at least one character.");
						}}
					/>
					{!!error && (
						<Text style={[s.note, { color: palette.danger }]}>{error}</Text>
					)}
				</View>
			)}

			{tab === "Font" && (
				<View style={{ gap: space[2] }}>
					<View style={s.row}>
						<View style={{ flex: 1 }}>
							<Field
								value={fontQuery}
								onChangeText={setFontQuery}
								placeholder="Search fonts…"
								accessibilityLabel="Search fonts"
							/>
						</View>
						<Button
							compact
							icon={Upload}
							label="Import"
							onPress={handleImportFont}
						/>
					</View>
					<ScrollView
						keyboardShouldPersistTaps="handled"
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[1] }}
					>
						<Button
							compact
							label="Recent"
							selected={recentOnly}
							onPress={() => {
								setRecentOnly(!recentOnly);
								setFavOnly(false);
							}}
						/>
						<Button
							compact
							label="Saved"
							selected={favOnly}
							onPress={() => {
								setFavOnly(!favOnly);
								setRecentOnly(false);
							}}
						/>
						{(
							[
								["all", "All"],
								["sans", "Sans"],
								["display", "Display"],
								["editorial", "Serif"],
								["mono", "Mono"],
								["script", "Script"],
								["custom", "Imported"],
							] as const
						).map(([cat, title]) => (
							<Button
								key={cat}
								compact
								label={title}
								selected={!favOnly && !recentOnly && fontCategory === cat}
								onPress={() => {
									setFavOnly(false);
									setRecentOnly(false);
									setFontCategory(cat);
								}}
							/>
						))}
					</ScrollView>
					<FlatList
						keyboardShouldPersistTaps="handled"
						horizontal
						data={filteredFonts}
						keyExtractor={(item) => fontKey(item.id, item.customFont)}
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[2] }}
						initialNumToRender={8}
						windowSize={4}
						renderItem={({ item }) => {
							const k = fontKey(item.id, item.customFont);
							const active =
								type.font === item.id &&
								(item.id !== "custom" || type.customFont === item.customFont);
							const isFav = fontPreferences.favourites.includes(k);
							const previewSample = input.trim().slice(0, 14) || item.label;
							return (
								<Pressable
									accessibilityRole="button"
									accessibilityState={{ selected: active }}
									onPress={() => {
										haptic("select");
										onRecordFont(k);
										edit({
											...type,
											font: item.id,
											customFont: item.customFont,
											customFontName:
												item.id === "custom" ? item.label.slice(0, 80) : undefined,
										});
									}}
									style={{
										width: 132,
										padding: space[2],
										borderRadius: radius.sm,
										backgroundColor: active ? palette.active : palette.elevated,
										borderWidth: 1,
										borderColor: active ? palette.text : palette.divider,
										gap: 4,
									}}
								>
									<View style={s.bar}>
										{item.customFont && Surface ? (
											<Surface
												pointerEvents="none"
												style={{ flex: 1, height: 24 }}
												spec={JSON.stringify({
													key: k, small: true, overlay: true, width: 192, height: 48, edge: 288,
													nodes: [{ kind: "text", font: "custom", customFont: item.customFont,
														text: previewSample, x: 0, y: 0, width: 192, height: 48,
														size: 32, color: palette.text }],
												})}
												onFailure={() => setError("Could not preview this font.")}
											/>
										) : (
										<Text
											numberOfLines={1}
											style={{
												flex: 1,
												color: palette.text,
												fontFamily: item.rnFamily,
												fontSize: 16,
											}}
										>
											{previewSample}
										</Text>
										)}
										<Pressable
											accessibilityRole="button"
											accessibilityLabel={`Favourite ${item.label}`}
											hitSlop={8}
											onPress={() => onToggleFavFont(k)}
										>
											<Star
												size={14}
												color={isFav ? palette.text : palette.secondary}
												fill={isFav ? palette.text : "transparent"}
											/>
										</Pressable>
									</View>
									<Text numberOfLines={1} style={[s.label, { fontSize: 10 }]}>
										{item.label}
									</Text>
								</Pressable>
							);
						}}
					/>
				</View>
			)}

			{tab === "Style" && (
				<View style={{ gap: space[2] }}>
					<View style={s.row}>
						<Text style={[s.label, { width: 52 }]}>{type.size}px</Text>
						<Slider
							style={{ flex: 1, height: 48 }}
							accessibilityLabel="Font size"
							minimumValue={12}
							maximumValue={280}
							step={1}
							value={type.size}
							minimumTrackTintColor={palette.text}
							maximumTrackTintColor={palette.divider}
							thumbTintColor={palette.text}
							onValueChange={(v) => edit({ ...type, size: Math.round(v) })}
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
							icon={BoldIcon}
							label="Bold"
							selected={type.weight === "bold" || type.weight === "black"}
							onPress={() =>
								edit({
									...type,
									weight:
										type.weight === "bold" || type.weight === "black"
											? "normal"
											: "bold",
								})
							}
						/>
						<Button
							compact
							icon={ItalicIcon}
							label="Italic"
							selected={!!type.italic}
							onPress={() => edit({ ...type, italic: !type.italic })}
						/>
						<Button
							compact
							icon={UnderlineIcon}
							label="Underline"
							selected={!!type.underline}
							onPress={() => edit({ ...type, underline: !type.underline })}
						/>
						<Button
							compact
							label="AA"
							selected={type.transform === "uppercase"}
							onPress={() =>
								edit({
									...type,
									transform:
										type.transform === "uppercase" ? "none" : "uppercase",
								})
							}
						/>
						<Button
							compact
							label="aa"
							selected={type.transform === "lowercase"}
							onPress={() =>
								edit({
									...type,
									transform:
										type.transform === "lowercase" ? "none" : "lowercase",
								})
							}
						/>
					</ScrollView>
				</View>
			)}

			{tab === "Color" && (
				<ColorBar
					value={layer.color}
					recents={recentColors}
					onChange={(hex) => {
						onUseColor(hex);
						edit(type, input, hex);
					}}
				/>
			)}

			{tab === "Background" && (
				<View style={{ gap: space[2] }}>
					<View style={s.row}>
						<Button
							grow
							compact
							label={bg ? "Background on" : "Enable background"}
							selected={!!bg}
							onPress={() =>
								edit({
									...type,
									background: bg
										? undefined
										: {
												color: "#0a0a0a",
												opacity: 0.72,
												paddingX: 18,
												paddingY: 10,
												radius: 10,
											},
								})
							}
						/>
					</View>
					{bg && (
						<>
							<ColorBar
								value={bg.color}
								recents={recentColors}
								onChange={(hex) => {
									onUseColor(hex);
									edit({ ...type, background: { ...bg, color: hex } });
								}}
							/>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Opacity</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Background opacity"
									minimumValue={0}
									maximumValue={1}
									step={0.02}
									value={bg.opacity}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) =>
										edit({ ...type, background: { ...bg, opacity: v } })
									}
								/>
							</View>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Pad X</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Background horizontal padding"
									minimumValue={0}
									maximumValue={80}
									step={1}
									value={bg.paddingX}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) =>
										edit({
											...type,
											background: { ...bg, paddingX: Math.round(v) },
										})
									}
								/>
							</View>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Pad Y</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Background vertical padding"
									minimumValue={0}
									maximumValue={80}
									step={1}
									value={bg.paddingY}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) =>
										edit({
											...type,
											background: { ...bg, paddingY: Math.round(v) },
										})
									}
								/>
							</View>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Radius</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Background corner radius"
									minimumValue={0}
									maximumValue={64}
									step={1}
									value={bg.radius}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) =>
										edit({
											...type,
											background: { ...bg, radius: Math.round(v) },
										})
									}
								/>
							</View>
						</>
					)}
				</View>
			)}

			{tab === "Shadow" && (
				<View style={{ gap: space[2] }}>
					<ScrollView
						keyboardShouldPersistTaps="handled"
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[2] }}
					>
						<Button
							compact
							label={sh ? "Shadow on" : "Enable"}
							selected={!!sh}
							onPress={() =>
								edit({
									...type,
									shadow: sh
										? undefined
										: {
												color: "#000000",
												opacity: 0.65,
												offsetX: 0,
												offsetY: 4,
												blur: 10,
											},
								})
							}
						/>
						<Button
							compact
							label="Soft"
							onPress={() =>
								edit({
									...type,
									shadow: {
										color: sh?.color ?? "#000000",
										opacity: 0.6,
										offsetX: 0,
										offsetY: 4,
										blur: 14,
									},
								})
							}
						/>
						<Button
							compact
							label="Hard"
							onPress={() =>
								edit({
									...type,
									shadow: {
										color: sh?.color ?? "#000000",
										opacity: 0.88,
										offsetX: 3,
										offsetY: 4,
										blur: 0,
									},
								})
							}
						/>
						<Button
							compact
							label="Reset"
							disabled={!sh}
							onPress={() => edit({ ...type, shadow: undefined })}
						/>
					</ScrollView>
					{sh && (
						<>
							<ColorBar
								value={sh.color}
								recents={recentColors}
								onChange={(hex) =>
									edit({ ...type, shadow: { ...sh, color: hex } })
								}
							/>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Opacity</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Shadow opacity"
									minimumValue={0}
									maximumValue={1}
									step={0.02}
									value={sh.opacity}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) =>
										edit({ ...type, shadow: { ...sh, opacity: v } })
									}
								/>
							</View>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Blur</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Shadow blur"
									minimumValue={0}
									maximumValue={48}
									step={1}
									value={sh.blur}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) =>
										edit({ ...type, shadow: { ...sh, blur: Math.round(v) } })
									}
								/>
							</View>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Offset X</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Shadow horizontal offset"
									minimumValue={-40}
									maximumValue={40}
									step={1}
									value={sh.offsetX}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) =>
										edit({
											...type,
											shadow: { ...sh, offsetX: Math.round(v) },
										})
									}
								/>
							</View>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Offset Y</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Shadow vertical offset"
									minimumValue={-40}
									maximumValue={40}
									step={1}
									value={sh.offsetY}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) =>
										edit({
											...type,
											shadow: { ...sh, offsetY: Math.round(v) },
										})
									}
								/>
							</View>
						</>
					)}
				</View>
			)}

			{tab === "Stroke" && (
				<View style={{ gap: space[2] }}>
					<Button
						compact
						label={st ? "Stroke on" : "Enable stroke"}
						selected={!!st}
						onPress={() =>
							edit({
								...type,
								stroke: st
									? undefined
									: { color: "#0a0a0a", width: 4, opacity: 1 },
							})
						}
					/>
					{st && (
						<>
							<ColorBar
								value={st.color}
								recents={recentColors}
								onChange={(hex) =>
									edit({ ...type, stroke: { ...st, color: hex } })
								}
							/>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Width</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Stroke thickness"
									minimumValue={0}
									maximumValue={24}
									step={0.5}
									value={st.width}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) =>
										edit({ ...type, stroke: { ...st, width: v } })
									}
								/>
							</View>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Opacity</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Stroke opacity"
									minimumValue={0}
									maximumValue={1}
									step={0.02}
									value={st.opacity}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) =>
										edit({ ...type, stroke: { ...st, opacity: v } })
									}
								/>
							</View>
						</>
					)}
				</View>
			)}

			{tab === "Spacing" && (
				<View style={{ gap: space[2] }}>
					<View style={s.row}>
						<Text style={[s.label, { width: 64 }]}>Letters</Text>
						<Slider
							style={{ flex: 1, height: 44 }}
							accessibilityLabel="Character spacing"
							minimumValue={-8}
							maximumValue={32}
							step={0.5}
							value={type.tracking ?? 0}
							minimumTrackTintColor={palette.text}
							maximumTrackTintColor={palette.divider}
							thumbTintColor={palette.text}
							onValueChange={(v) => edit({ ...type, tracking: v })}
						/>
					</View>
					<View style={s.row}>
						<Text style={[s.label, { width: 64 }]}>Lines</Text>
						<Slider
							style={{ flex: 1, height: 44 }}
							accessibilityLabel="Line spacing"
							minimumValue={0.85}
							maximumValue={2.4}
							step={0.02}
							value={type.lineHeight ?? 1.2}
							minimumTrackTintColor={palette.text}
							maximumTrackTintColor={palette.divider}
							thumbTintColor={palette.text}
							onValueChange={(v) => edit({ ...type, lineHeight: v })}
						/>
					</View>
				</View>
			)}

			{tab === "Align" && (
				<View style={{ gap: space[2] }}>
					<View style={s.row}>
						<Button
							grow
							compact
							icon={AlignLeft}
							label="Left"
							selected={(type.align ?? "left") === "left"}
							onPress={() => edit({ ...type, align: "left" })}
						/>
						<Button
							grow
							compact
							icon={AlignCenter}
							label="Center"
							selected={type.align === "center"}
							onPress={() => edit({ ...type, align: "center" })}
						/>
						<Button
							grow
							compact
							icon={AlignRight}
							label="Right"
							selected={type.align === "right"}
							onPress={() => edit({ ...type, align: "right" })}
						/>
					</View>
					<ScrollView
						keyboardShouldPersistTaps="handled"
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[2] }}
					>
						<Button compact label="Edge L" onPress={() => alignCanvas("left")} />
						<Button compact label="Center H" onPress={() => alignCanvas("centerH")} />
						<Button compact label="Edge R" onPress={() => alignCanvas("right")} />
						<Button compact label="Top" onPress={() => alignCanvas("top")} />
						<Button compact label="Center V" onPress={() => alignCanvas("centerV")} />
						<Button compact label="Bottom" onPress={() => alignCanvas("bottom")} />
					</ScrollView>
				</View>
			)}

			{tab === "Opacity" && (
				<View style={s.row}>
					<Text style={[s.label, { width: 52 }]}>
						{Math.round((node.opacity ?? 1) * 100)}%
					</Text>
					<Slider
						style={{ flex: 1, height: 48 }}
						accessibilityLabel="Text opacity"
						minimumValue={0}
						maximumValue={1}
						step={0.02}
						value={node.opacity ?? 1}
						minimumTrackTintColor={palette.text}
						maximumTrackTintColor={palette.divider}
						thumbTintColor={palette.text}
						onValueChange={(v) =>
							change(updateNode(doc, id, (n) => ({ ...n, opacity: v })))
						}
					/>
				</View>
			)}

			{tab === "Transform" && (
				<View style={{ gap: space[2] }}>
					<View style={s.row}>
						<Text style={[s.label, { width: 52 }]}>
							{Math.round(node.rotation ?? 0)}°
						</Text>
						<Slider
							style={{ flex: 1, height: 44 }}
							accessibilityLabel="Text rotation"
							minimumValue={-180}
							maximumValue={180}
							step={1}
							value={node.rotation ?? 0}
							minimumTrackTintColor={palette.text}
							maximumTrackTintColor={palette.divider}
							thumbTintColor={palette.text}
							onValueChange={(v) =>
								change(
									updateNode(doc, id, (n) => ({ ...n, rotation: Math.round(v) })),
								)
							}
						/>
					</View>
					<ScrollView
						keyboardShouldPersistTaps="handled"
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[2] }}
					>
						<Button compact label="←" onPress={() => nudge(-8, 0)} />
						<Button compact label="→" onPress={() => nudge(8, 0)} />
						<Button compact label="↑" onPress={() => nudge(0, -8)} />
						<Button compact label="↓" onPress={() => nudge(0, 8)} />
						<Button
							compact
							label="Reset 0°"
							onPress={() =>
								change(updateNode(doc, id, (n) => ({ ...n, rotation: 0 })))
							}
						/>
						<Button
							compact
							label="Center"
							onPress={() => {
								alignCanvas("centerH");
								alignCanvas("centerV");
							}}
						/>
					</ScrollView>
				</View>
			)}

			<View style={s.row}>
				<Button grow compact label="Cancel" onPress={cancel} />
				<Button
					grow
					compact
					kind="primary"
					disabled={!!error}
					label="Done"
					onPress={save}
				/>
			</View>
		</View>
	);
}

const shapeOptions: readonly [ShapeKind, string][] = [
	["rounded", "Rounded"],
	["rect", "Rect"],
	["ellipse", "Circle"],
	["triangle", "Triangle"],
	["line", "Line"],
	["arrow", "Arrow"],
];

export function Shapes({
	doc,
	id,
	recentColors,
	onUseColor,
	select,
	change,
	save,
	cancel,
	uuid,
}: {
	doc: Project;
	id: string;
	recentColors: string[];
	onUseColor: (hex: string) => void;
	select: (id: string) => void;
	change: (p: Project) => void;
	save: () => void;
	cancel: () => void;
	uuid: () => string;
}) {
	const [sub, setSub] = useState<"fill" | "border" | "shadow" | "size">("fill");
	const scene = doc.scene;
	const page = scene?.pages[0];
	const canvas = doc.canvas;
	const shapes = (scene?.nodes ?? []).filter(
		(n) =>
			(n.paint.kind === "rect" ||
				n.paint.kind === "rounded" ||
				n.paint.kind === "ellipse" ||
				n.paint.kind === "triangle" ||
				n.paint.kind === "line" ||
				n.paint.kind === "arrow") &&
			!n.hidden &&
			page?.children.includes(n.id),
	);
	const node = shapes.find((n) => n.id === id);

	function createShape(kind: ShapeKind) {
		const { doc: next, id: newId } = addShapeLayer(doc, uuid, kind);
		change(next);
		select(newId);
	}

	function patchShape(
		fn: (
			paint: Extract<
				SceneNode["paint"],
				{ kind: ShapeKind }
			>,
		) => Extract<SceneNode["paint"], { kind: ShapeKind }>,
	) {
		if (!node) return;
		change(
			updateNode(doc, node.id, (n) => {
				if (
					n.paint.kind === "group" ||
					n.paint.kind === "layer" ||
					n.paint.kind === "svg" ||
					n.paint.kind === "texture"
				)
					return n;
				return { ...n, paint: fn(n.paint) };
			}),
		);
	}

	function resize(key: "width" | "height" | "opacity" | "rotation", v: number) {
		if (!node || !canvas) return;
		const next: SceneNode = {
			...node,
			[key]: key === "opacity" ? v : Math.round(v),
		};
		const b = transform(next);
		if (key === "width" || key === "height") {
			if (b.width > canvas.width * 1.5 || b.height > canvas.height * 1.5) return;
			next.x = Math.round(node.x + (node.width - next.width) / 2);
			next.y = Math.round(node.y + (node.height - next.height) / 2);
		}
		change(updateNode(doc, node.id, () => next));
	}

	const shapePaint =
		node &&
		(node.paint.kind === "rect" ||
			node.paint.kind === "rounded" ||
			node.paint.kind === "ellipse" ||
			node.paint.kind === "triangle" ||
			node.paint.kind === "line" ||
			node.paint.kind === "arrow")
			? node.paint
			: undefined;

	return (
		<View style={{ gap: space[2] }}>
			<ScrollView
				keyboardShouldPersistTaps="handled"
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				{shapeOptions.map(([kind, label]) => (
					<Button
						key={kind}
						compact
						icon={Plus}
						label={label}
						onPress={() => createShape(kind)}
					/>
				))}
			</ScrollView>

			{node && shapePaint && canvas && (
				<>
					<ScrollView
						keyboardShouldPersistTaps="handled"
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[1] }}
					>
						{(
							[
								["fill", "Fill"],
								["border", "Border"],
								["shadow", "Shadow"],
								["size", "Size"],
							] as const
						).map(([key, label]) => (
							<Button
								key={key}
								compact
								kind={sub === key ? "plain" : "quiet"}
								selected={sub === key}
								label={label}
								onPress={() => setSub(key)}
							/>
						))}
					</ScrollView>

					{sub === "fill" && (
						<View style={{ gap: space[2] }}>
							<View style={s.row}>
								<Button
									compact
									label={
										(shapePaint.fillOpacity ?? 1) === 0
											? "Transparent fill"
											: "Make transparent"
									}
									selected={(shapePaint.fillOpacity ?? 1) === 0}
									onPress={() =>
										patchShape((p) => ({
											...p,
											fillOpacity: (p.fillOpacity ?? 1) === 0 ? 1 : 0,
											strokeColor:
												(p.fillOpacity ?? 1) === 0
													? p.strokeColor
													: p.strokeColor ?? p.color,
											strokeWidth:
												(p.fillOpacity ?? 1) === 0
													? p.strokeWidth
													: p.strokeWidth || 6,
										}))
									}
								/>
							</View>
							<ColorBar
								value={shapePaint.color}
								recents={recentColors}
								onChange={(hex) => {
									onUseColor(hex);
									patchShape((p) => ({ ...p, color: hex }));
								}}
							/>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Opacity</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Shape opacity"
									minimumValue={0}
									maximumValue={1}
									step={0.02}
									value={node.opacity ?? 1}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) => resize("opacity", v)}
								/>
							</View>
						</View>
					)}

					{sub === "border" && (
						<View style={{ gap: space[2] }}>
							<ColorBar
								value={shapePaint.strokeColor ?? "#ffffff"}
								recents={recentColors}
								onChange={(hex) => {
									onUseColor(hex);
									patchShape((p) => ({
										...p,
										strokeColor: hex,
										strokeWidth: p.strokeWidth || 6,
									}));
								}}
							/>
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Border</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Border thickness"
									minimumValue={0}
									maximumValue={40}
									step={1}
									value={shapePaint.strokeWidth ?? 0}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
									thumbTintColor={palette.text}
									onValueChange={(v) =>
										patchShape((p) => ({
											...p,
											strokeWidth: Math.round(v),
											strokeColor: p.strokeColor ?? "#ffffff",
										}))
									}
								/>
							</View>
							{(shapePaint.kind === "rect" || shapePaint.kind === "rounded") && (
								<View style={s.row}>
									<Text style={[s.label, { width: 64 }]}>Radius</Text>
									<Slider
										style={{ flex: 1, height: 44 }}
										accessibilityLabel="Corner radius"
										minimumValue={0}
										maximumValue={Math.round(Math.min(node.width, node.height) / 2)}
										step={1}
										value={shapePaint.radius ?? 0}
										minimumTrackTintColor={palette.text}
										maximumTrackTintColor={palette.divider}
										thumbTintColor={palette.text}
										onValueChange={(v) =>
											patchShape((p) => ({ ...p, radius: Math.round(v) }))
										}
									/>
								</View>
							)}
						</View>
					)}

					{sub === "shadow" && (
						<View style={{ gap: space[2] }}>
							<Button
								compact
								label={shapePaint.shadow ? "Shadow on" : "Enable shadow"}
								selected={!!shapePaint.shadow}
								onPress={() =>
									patchShape((p) => ({
										...p,
										shadow: p.shadow
											? undefined
											: {
													color: "#000000",
													opacity: 0.45,
													offsetX: 0,
													offsetY: 8,
													blur: 18,
												},
									}))
								}
							/>
							{shapePaint.shadow && (
								<View style={s.row}>
									<Text style={[s.label, { width: 64 }]}>Blur</Text>
									<Slider
										style={{ flex: 1, height: 44 }}
										accessibilityLabel="Shape shadow blur"
										minimumValue={0}
										maximumValue={64}
										step={1}
										value={shapePaint.shadow.blur}
										minimumTrackTintColor={palette.text}
										maximumTrackTintColor={palette.divider}
										thumbTintColor={palette.text}
										onValueChange={(v) =>
											patchShape((p) => ({
												...p,
												shadow: p.shadow
													? { ...p.shadow, blur: Math.round(v) }
													: undefined,
											}))
										}
									/>
								</View>
							)}
						</View>
					)}

					{sub === "size" && (
						<View style={{ gap: space[1] }}>
							{(["width", "height", "rotation"] as const).map((k) => (
								<View key={k} style={s.row}>
									<Text style={[s.label, { width: 68 }]}>{k}</Text>
									<Slider
										accessibilityLabel={`Shape ${k}`}
										style={{ flex: 1, height: 44 }}
										minimumTrackTintColor={palette.text}
										maximumTrackTintColor={palette.divider}
										thumbTintColor={palette.text}
										minimumValue={k === "rotation" ? -180 : 16}
										maximumValue={k === "rotation" ? 180 : canvas[k]}
										value={node[k] ?? 0}
										onValueChange={(v) => resize(k, v)}
									/>
								</View>
							))}
						</View>
					)}
				</>
			)}

			<View style={s.row}>
				<Button grow compact label="Cancel" onPress={cancel} />
				<Button grow compact kind="primary" label="Done" onPress={save} />
			</View>
		</View>
	);
}
