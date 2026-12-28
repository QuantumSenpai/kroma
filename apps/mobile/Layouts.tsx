import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
const { default: Slider } =
	require("@react-native-community/slider") as typeof import("@react-native-community/slider");
import { ArrowLeftRight, ImagePlus, RefreshCw } from "lucide-react-native";
import type { State } from "../../packages/offline/projects.ts";
import type { Project, Session } from "../../packages/offline/workspace.ts";
import {
	bestFit,
	collage,
	collageLayouts,
	collageStyle,
	frameSettings,
	layoutIndex,
	reframe,
	replaceCollageSlot,
	signature,
	slots,
	swapCollageSlots,
	words,
	type CollageStyle,
} from "./collage.ts";
import { pickOverlayImage } from "./import.ts";
import { Preview } from "./Preview.tsx";
import { designSize } from "./project.ts";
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

const COLLAGE_BG_SWATCHES = [
	"#0A0A0A",
	"#141416",
	"#272727",
	"#EFECE6",
	"#F5F3EE",
	"#FFFFFF",
] as const;

type CollageTab = "Layouts" | "Style" | "Photos" | "Copy";

export function Layouts({
	item,
	session,
	preview,
	apply,
	cancel,
	onAddPhotos,
}: {
	item: State;
	session: Session;
	preview: (doc?: Project) => void;
	apply: (p: Project) => void;
	cancel: () => void;
	onAddPhotos?: () => void;
}) {
	const reduced = useReduced();
	const doc = item.document;
	const initialStyle = useMemo(() => collageStyle(doc), [doc]);
	const [tab, setTab] = useState<CollageTab>("Layouts");
	const [layout, choose] = useState(Math.max(0, layoutIndex(doc)));
	const [size, resize] = useState(designSize(doc));
	const [title, setTitle] = useState(words(doc)[0] ?? "");
	const [caption, setCaption] = useState(words(doc)[1] ?? "");
	const [mark, setMark] = useState(signature(doc));
	const [margin, setMargin] = useState(initialStyle.margin);
	const [gap, setGap] = useState(initialStyle.gap);
	const [border, setBorder] = useState(initialStyle.border);
	const [cornerRadius, setCornerRadius] = useState(initialStyle.radius);
	const [background, setBackground] = useState(initialStyle.background);
	const [workingDoc, setWorkingDoc] = useState<Project>(doc);
	const [busyPhoto, setBusyPhoto] = useState(false);

	useEffect(() => {
		setWorkingDoc(doc);
	}, [doc]);

	const styleObj = useMemo<CollageStyle>(
		() => ({ margin, gap, background, border, radius: cornerRadius }),
		[margin, gap, background, border, cornerRadius],
	);

	const photos = useMemo(() => slots(workingDoc), [workingDoc]);
	const choices = useMemo(
		() =>
			collageLayouts.map((_, i) => {
				try {
					return collage(
						workingDoc,
						photos,
						i,
						size,
						title,
						caption,
						mark,
						styleObj,
					);
				} catch {
					return undefined;
				}
			}),
		[workingDoc, photos, size, title, caption, mark, styleObj],
	);

	const changed =
		workingDoc !== doc ||
		layout !== layoutIndex(doc) ||
		size !== designSize(doc) ||
		title !== (words(doc)[0] ?? "") ||
		caption !== (words(doc)[1] ?? "") ||
		mark !== signature(doc) ||
		margin !== initialStyle.margin ||
		gap !== initialStyle.gap ||
		border !== initialStyle.border ||
		cornerRadius !== initialStyle.radius ||
		background !== initialStyle.background;

	const selected = changed ? choices[layout] : undefined;
	const best = bestFit(choices);

	useEffect(() => {
		preview(selected);
	}, [preview, selected]);

	async function replaceSlot(index: number) {
		if (busyPhoto) return;
		setBusyPhoto(true);
		try {
			const picked = await pickOverlayImage(
				session,
				new AbortController().signal,
			);
			if (!picked) return;
			const next = replaceCollageSlot(
				workingDoc,
				index,
				picked.assetId,
				picked.width / picked.height,
				styleObj,
			);
			setWorkingDoc(next);
		} finally {
			setBusyPhoto(false);
		}
	}

	return (
		<View style={{ gap: space[2] }}>
			<View style={s.bar}>
				<Text style={s.label}>
					{photos.length} photos ·{" "}
					{best < 0 ? "Edit copy" : "Best · " + collageLayouts[best]}
				</Text>
				{onAddPhotos && photos.length < 6 && (
					<Button
						compact
						icon={ImagePlus}
						label="Add photos"
						onPress={onAddPhotos}
					/>
				)}
			</View>

			<ScrollView
				keyboardShouldPersistTaps="handled"
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				{(["Layouts", "Style", "Photos", "Copy"] as const).map((t) => (
					<Button
						key={t}
						compact
						label={t}
						selected={tab === t}
						onPress={() => setTab(t)}
					/>
				))}
			</ScrollView>

			{tab === "Layouts" && (
				<>
					<ScrollView
						keyboardShouldPersistTaps="handled"
						horizontal
						contentContainerStyle={{ gap: space[2] }}
						showsHorizontalScrollIndicator={false}
					>
						{collageLayouts.map((name, i) => {
							const active = layout === i;
							return (
								<Pressable
									key={name}
									accessibilityRole="button"
									accessibilityState={{ selected: active }}
									onPress={() => {
										haptic("select");
										choose(i);
									}}
									style={({ pressed }) => ({
										width: 92,
										gap: space[1],
										opacity: pressed ? 0.76 : 1,
										transform: [{ scale: pressed && !reduced ? 0.97 : 1 }],
									})}
								>
									<View
										style={{
											height: 82,
											borderRadius: radius.sm,
											borderWidth: active ? 2 : 1,
											borderColor: active ? palette.text : palette.divider,
											backgroundColor: palette.elevated,
											padding: 3,
											overflow: "hidden",
										}}
									>
										{choices[i] && (
											<Preview
												session={session}
												item={{ ...item, document: choices[i] }}
												small
												contain
											/>
										)}
									</View>
									<Text
										numberOfLines={1}
										style={[
											s.note,
											{
												color: active ? palette.text : palette.secondary,
												fontFamily: active ? "Bold" : "Geist",
												textAlign: "center",
											},
										]}
									>
										{name}
									</Text>
								</Pressable>
							);
						})}
					</ScrollView>
					<ScrollView
						keyboardShouldPersistTaps="handled"
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[2] }}
					>
						{["1:1", "4:5", "9:16", "16:9", "3:2"].map((label, i) => (
							<Button
								compact
								label={label}
								selected={size === i}
								key={label}
								onPress={() => resize(i)}
							/>
						))}
					</ScrollView>
					{layout === 11 && (
						<Text style={s.note}>
							Apply Freeform to drag, resize and rotate each photo directly on
							the canvas.
						</Text>
					)}
				</>
			)}

			{tab === "Style" && (
				<View style={{ gap: space[2] }}>
					<View style={s.row}>
						<Text style={[s.label, { width: 64 }]}>Margin</Text>
						<Slider
							style={{ flex: 1, height: 42 }}
							accessibilityLabel="Outer margin"
							minimumValue={0}
							maximumValue={96}
							step={2}
							value={margin}
							onValueChange={setMargin}
							thumbTintColor={palette.text}
							minimumTrackTintColor={palette.text}
							maximumTrackTintColor={palette.divider}
						/>
						<Text style={[s.label, { width: 34, textAlign: "right" }]}>
							{margin}
						</Text>
					</View>
					<View style={s.row}>
						<Text style={[s.label, { width: 64 }]}>Gap</Text>
						<Slider
							style={{ flex: 1, height: 42 }}
							accessibilityLabel="Inner spacing"
							minimumValue={0}
							maximumValue={56}
							step={2}
							value={gap}
							onValueChange={setGap}
							thumbTintColor={palette.text}
							minimumTrackTintColor={palette.text}
							maximumTrackTintColor={palette.divider}
						/>
						<Text style={[s.label, { width: 34, textAlign: "right" }]}>
							{gap}
						</Text>
					</View>
					<View style={s.row}>
						<Text style={[s.label, { width: 64 }]}>Border</Text>
						<Slider
							style={{ flex: 1, height: 42 }}
							accessibilityLabel="Frame border"
							minimumValue={0}
							maximumValue={24}
							step={2}
							value={border}
							onValueChange={setBorder}
							thumbTintColor={palette.text}
							minimumTrackTintColor={palette.text}
							maximumTrackTintColor={palette.divider}
						/>
						<Text style={[s.label, { width: 34, textAlign: "right" }]}>
							{border}
						</Text>
					</View>
					<View style={s.row}>
						<Text style={[s.label, { width: 64 }]}>Radius</Text>
						<Slider
							style={{ flex: 1, height: 42 }}
							accessibilityLabel="Frame corner radius"
							minimumValue={0}
							maximumValue={36}
							step={2}
							value={cornerRadius}
							onValueChange={setCornerRadius}
							thumbTintColor={palette.text}
							minimumTrackTintColor={palette.text}
							maximumTrackTintColor={palette.divider}
						/>
						<Text style={[s.label, { width: 34, textAlign: "right" }]}>
							{cornerRadius}
						</Text>
					</View>
					<ScrollView
						keyboardShouldPersistTaps="handled"
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[2] }}
					>
						{COLLAGE_BG_SWATCHES.map((hex) => (
							<Button
								key={hex}
								compact
								label={hex.toUpperCase()}
								swatch={hex}
								selected={background.toLowerCase() === hex.toLowerCase()}
								onPress={() => setBackground(hex)}
							/>
						))}
					</ScrollView>
				</View>
			)}

			{tab === "Photos" && (
				<View style={{ gap: space[2] }}>
					{photos.map((slotItem, idx) => (
						<View key={`${slotItem.assetId}-${workingDoc.layers[idx]?.id ?? idx}`} style={s.row}>
							<Text style={[s.strong, { flex: 1 }]}>Photo {idx + 1}</Text>
							{idx < photos.length - 1 && (
								<Button
									compact
									icon={ArrowLeftRight}
									label={`Swap ${idx + 1}↔${idx + 2}`}
									onPress={() =>
										setWorkingDoc(
											swapCollageSlots(workingDoc, idx, idx + 1, styleObj),
										)
									}
								/>
							)}
							<Button
								compact
								icon={RefreshCw}
								label="Replace"
								disabled={busyPhoto}
								onPress={() => replaceSlot(idx)}
							/>
						</View>
					))}
				</View>
			)}

			{tab === "Copy" && (
				<View style={{ gap: space[2] }}>
					<Field
						accessibilityLabel="Headline"
						placeholder="Headline (optional)"
						value={title}
						onChangeText={setTitle}
						maxLength={90}
					/>
					<Field
						accessibilityLabel="Caption"
						placeholder="Caption (optional)"
						value={caption}
						onChangeText={setCaption}
						maxLength={120}
					/>
					<Field
						accessibilityLabel="Signature"
						placeholder="Signature (optional)"
						value={mark}
						onChangeText={setMark}
						maxLength={24}
					/>
				</View>
			)}

			{changed && !selected && (
				<Text style={s.note}>
					Use shorter text and simple Latin characters.
				</Text>
			)}
			<View style={s.row}>
				<Button grow label="Cancel" onPress={cancel} />
				<Button
					grow
					kind="primary"
					label="Apply"
					disabled={!selected}
					onPress={() => selected && apply(selected)}
				/>
			</View>
		</View>
	);
}

export function PhotoFrames({
	doc,
	page,
	slot,
	choose,
	drag,
	change,
	save,
	cancel,
}: {
	doc: Project;
	page: Project;
	slot: number;
	choose: (index: number) => void;
	drag: (p: Project) => void;
	change: (p: Project) => void;
	save: () => void;
	cancel: () => void;
}) {
	const boxes = useMemo(() => {
		const photos = slots(doc);
		const layout = collage(
			doc,
			photos,
			Math.max(0, layoutIndex(doc)),
			designSize(doc),
			...words(doc).map((t) => (t.trim() ? "A" : "")),
		);
		return photos.map(
			(_, i) =>
				layout.scene!.nodes.find(
					(n) => n.id === layout.layers[photos.length + i]!.id,
				)!,
		);
	}, [doc]);
	const [settings, set] = useState<
		Record<number, { x: number; y: number; zoom: number; fit: boolean }>
	>({});
	const defaults = { x: 0.5, y: 0.5, zoom: 1, fit: false };
	const value = settings[slot] ?? frameSettings(doc, slot, boxes[slot]!);
	const sliding = useRef(false);
	function update(next: typeof value) {
		const image = reframe(
			page,
			slot,
			boxes[slot]!,
			next.x,
			next.y,
			next.zoom,
			next.fit,
		);
		if (sliding.current) return drag(image);
		set({ ...settings, [slot]: next });
		change(image);
	}
	return (
		<View style={{ gap: space[2] }}>
			<ScrollView
				keyboardShouldPersistTaps="handled"
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				{boxes.map((box, i) => (
					<Button
						key={box.id}
						compact
						selected={slot === i}
						label={"Photo " + (i + 1)}
						onPress={() => choose(i)}
					/>
				))}
			</ScrollView>
			<View style={s.row}>
				<Button
					grow
					compact
					label="Fit"
					selected={value.fit}
					onPress={() => update({ ...defaults, fit: true })}
				/>
				<Button
					grow
					compact
					label="Fill"
					selected={!value.fit}
					onPress={() => update({ ...value, fit: false })}
				/>
				<Button grow compact label="Reset" onPress={() => update(defaults)} />
			</View>
			{!value.fit &&
				(["zoom", "x", "y"] as const).map((key, i) => (
					<View key={key} style={s.row}>
						<Text style={[s.label, { width: 78 }]}>
							{["Zoom", "Horizontal", "Vertical"][i]}
						</Text>
						<Slider
							style={{ flex: 1, height: 48 }}
							accessibilityLabel={["Zoom", "Horizontal", "Vertical"][i]}
							minimumValue={i === 0 ? 1 : 0}
							maximumValue={i === 0 ? 4 : 1}
							value={value[key]}
							minimumTrackTintColor={palette.text}
							maximumTrackTintColor={palette.divider}
							thumbTintColor={palette.text}
							onSlidingStart={() => {
								sliding.current = true;
							}}
							onValueChange={(n) => update({ ...value, [key]: n })}
							onSlidingComplete={(n) => {
								sliding.current = false;
								update({ ...value, [key]: n });
							}}
						/>
					</View>
				))}
			<View style={s.row}>
				<Button grow label="Cancel" onPress={cancel} />
				<Button
					grow
					label="Apply"
					disabled={page === doc}
					kind="primary"
					onPress={save}
				/>
			</View>
		</View>
	);
}
