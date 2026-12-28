import { useRef, useState, useMemo, useEffect } from "react";
import { ScrollView, View, Text, Pressable } from "react-native";
import type { Project, Session } from "../../packages/offline/workspace.ts";
import type { State } from "../../packages/offline/projects.ts";
import { designSize } from "./project.ts";
import {
	collage,
	reframe,
	frameSettings,
	bestFit,
	layoutIndex,
	layouts,
	slots,
	words,
	signature,
} from "./collage.ts";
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
import { Preview } from "./Preview.tsx";

export function Layouts({
	item,
	session,
	preview,
	apply,
	cancel,
}: {
	item: State;
	session: Session;
	preview: (doc?: Project) => void;
	apply: (p: Project) => void;
	cancel: () => void;
}) {
	const reduced = useReduced();
	const doc = item.document;
	const [layout, choose] = useState(layoutIndex(doc));
	const [size, resize] = useState(designSize(doc));
	const [title, setTitle] = useState(words(doc)[0] ?? "");
	const [caption, setCaption] = useState(words(doc)[1] ?? "");
	const [mark, setMark] = useState(signature(doc));
	const photos = useMemo(() => slots(doc), [doc]);
	const choices = useMemo(
		() =>
			layouts.map((_, i) => {
				try {
					return collage(doc, photos, i, size, title, caption, mark);
				} catch {
					return undefined;
				}
			}),
		[doc, photos, size, title, caption, mark],
	);
	const changed =
		layout !== layoutIndex(doc) ||
		size !== designSize(doc) ||
		title !== (words(doc)[0] ?? "") ||
		caption !== (words(doc)[1] ?? "") ||
		mark !== signature(doc);
	const selected = changed ? choices[layout] : undefined;
	const best = bestFit(choices);
	useEffect(() => {
		preview(selected);
	}, [preview, selected]);
	return (
		<View style={{ gap: space[2] }}>
			<Text style={s.label}>
				{photos.length} photos ·{" "}
				{best < 0 ? "Edit copy" : "Best fit · " + layouts[best]}
			</Text>
			<ScrollView
				horizontal
				contentContainerStyle={{ gap: space[2] }}
				showsHorizontalScrollIndicator={false}
			>
				{layouts.map((name, i) => {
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
								width: 96,
								gap: space[1],
								opacity: pressed ? 0.76 : 1,
								transform: [{ scale: pressed && !reduced ? 0.97 : 1 }],
							})}
						>
							<View
								style={{
									height: 84,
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
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				{["1:1", "4:5", "9:16", "16:9"].map((label, i) => (
					<Button
						compact
						label={label}
						selected={size === i}
						key={label}
						onPress={() => resize(i)}
					/>
				))}
			</ScrollView>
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

const { default: Slider } =
	require("@react-native-community/slider") as typeof import("@react-native-community/slider");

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
		// Recover the cell bounds even when a previously fitted image has letterboxing.
		const layout = collage(
			doc,
			photos,
			layoutIndex(doc),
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
		// Keep the settings panel and rest of the editor out of the slider's frame loop.
		if (sliding.current) return drag(image);
		set({ ...settings, [slot]: next });
		change(image);
	}
	return (
		<View style={{ gap: space[2] }}>
			<ScrollView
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
