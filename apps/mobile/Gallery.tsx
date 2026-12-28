import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
const { default: Slider } =
	require("@react-native-community/slider") as typeof import("@react-native-community/slider");
import { Maximize2, Minimize2 } from "lucide-react-native";
import type { Preset } from "../../packages/contracts/media.ts";
import type { Raster } from "../../packages/offline/photo/decode.ts";
import type { State } from "../../packages/offline/projects.ts";
import { suggest } from "../../packages/offline/styles/auto.ts";
import { previewLook } from "../../packages/offline/styles/preset.ts";
import type { Project, Session } from "../../packages/offline/workspace.ts";
import { gradeSlot, signatureId, slots } from "./collage.ts";
import { fitsWhole, withGrade, type Point } from "./designs.ts";
import { samplePhoto, type Sample } from "./native.ts";
import { Preview } from "./Preview.tsx";
import { designSize, designSizes, media } from "./project.ts";
import { previousFrame, regions } from "./recommend.ts";
import {
	composeEditorial,
	currentEditorialId,
	editorialTemplates,
	type EditorialTemplateDef,
	type EditorialTemplateId,
} from "./templates.ts";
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

type Props = {
	slot: number;
	session: Session;
	item: State;
	looks: boolean;
	preview: (p?: Project) => void;
	apply: (p: Project) => void;
	cancel: () => void;
	expanded: boolean;
	expand: (value: boolean) => void;
};

export function Gallery(props: Props) {
	const [sample, set] = useState<Raster | null>();
	const { session, item } = props;
	useEffect(() => {
		let live = true;
		samplePhoto(session, item, props.slot)
			.then((v) => {
				if (live) set(v);
			})
			.catch(() => {
				if (live) set(null);
			});
		return () => {
			live = false;
		};
	}, [session, item, props.slot]);
	if (!sample)
		return (
			<Text style={s.note}>
				{sample === null ? "Could not read this photo." : "Preparing previews…"}
			</Text>
		);
	return <Browse {...props} sample={sample} />;
}

const VariantTile = memo(function VariantTile({
	session,
	item,
	document,
	id,
	label,
	tag,
	picked,
	expanded,
	onPick,
}: {
	session: Session;
	item: State;
	document?: Project;
	id: string;
	label: string;
	tag?: string;
	picked: boolean;
	expanded: boolean;
	onPick: (id: string) => void;
}) {
	const reduced = useReduced();
	const tileItem = useMemo(
		() => (document ? { ...item, document } : undefined),
		[item, document],
	);
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ selected: picked }}
			accessibilityLabel={label}
			onPress={() => {
				haptic("select");
				onPick(id);
			}}
			style={({ pressed }) => ({
				width: expanded ? 168 : 108,
				gap: space[1],
				opacity: pressed ? 0.76 : 1,
				transform: [{ scale: pressed && !reduced ? 0.97 : 1 }],
			})}
		>
			<View
				style={{
					height: expanded ? 210 : 132,
					padding: 2,
					borderRadius: radius.sm,
					borderWidth: picked ? 2 : 1,
					borderColor: picked ? palette.text : palette.divider,
					backgroundColor: palette.elevated,
					overflow: "hidden",
				}}
			>
				{tileItem ? (
					<Preview small contain session={session} item={tileItem} />
				) : (
					<View
						style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
					>
						<Text style={s.note}>Edit copy</Text>
					</View>
				)}
			</View>
			<Text
				numberOfLines={1}
				style={[
					s.body,
					{
						fontSize: 13,
						lineHeight: 17,
						fontFamily: picked ? "Bold" : "Geist",
						color: picked ? palette.text : palette.secondary,
					},
				]}
			>
				{label}
			</Text>
			{!!tag && (
				<Text numberOfLines={1} style={[s.note, { fontSize: 11, lineHeight: 14 }]}>
					{tag}
				</Text>
			)}
		</Pressable>
	);
});

const TEMPLATE_CATEGORIES: readonly ("All" | EditorialTemplateDef["category"])[] = [
	"All",
	"Editorial",
	"Poster",
	"Cinema",
	"Print",
	"Banner",
];

const RATIO_LABELS = ["1:1", "4:5", "9:16", "16:9", "3:2"] as const;

function Browse(props: Props & { sample: Sample }) {
	const { session, looks, preview, apply, cancel, expanded, expand } = props;
	const item = props.item;
	const sample = props.sample;
	const doc = item.document;

	const current = useMemo(() => slots(doc)[props.slot], [doc, props.slot]);
	const graded = useCallback(
		(p: Project, recipe: ReturnType<typeof media>["recipe"]) =>
			current ? gradeSlot(p, props.slot, recipe) : withGrade(p, recipe),
		[current, props.slot],
	);

	const existingTexts = useMemo(
		() =>
			doc.layers
				.filter((l) => l.id !== signatureId && l.content.kind === "text")
				.map((l) => (l.content.kind === "text" ? l.content.text : "")),
		[doc.layers],
	);

	const [category, setCategory] = useState<
		"All" | EditorialTemplateDef["category"]
	>("All");
	const [title, setTitle] = useState(existingTexts[0] ?? "");
	const [subtitle, setSubtitle] = useState(existingTexts[1] ?? "");
	const [strength, changeStrength] = useState(1);
	const [choice, select] = useState<string | undefined>(() =>
		looks ? undefined : currentEditorialId(doc),
	);

	const areas = useMemo(() => regions(sample), [sample]);
	const [size, resize] = useState(() =>
		doc.scene
			? designSize(doc)
			: sample.width > sample.height * 1.55
				? 3
				: sample.width > sample.height * 1.25
					? 4
					: sample.height > sample.width * 1.55
						? 2
						: Math.abs(sample.width - sample.height) < 4
							? 0
							: 1,
	);
	const [focus, move] = useState<Point>(
		() => previousFrame(doc) ?? areas.focus,
	);
	const [fit, showWhole] = useState(() =>
		currentEditorialId(doc) ? fitsWhole(doc) : areas.uncertain,
	);

	const [width, height] = designSizes[size]!;
	const info = useMemo(() => {
		try {
			return suggest(sample, { width, height, purpose: "portfolio" });
		} catch {
			return undefined;
		}
	}, [sample, width, height]);

	const filteredTemplates = useMemo(
		() =>
			category === "All"
				? editorialTemplates
				: editorialTemplates.filter((t) => t.category === category),
		[category],
	);

	const variants = useMemo<
		{
			id: string;
			label: string;
			tag?: string;
			document?: Project;
			preset?: Preset;
		}[]
	>(() => {
		if (!info) return [];
		const base = current?.recipe ?? media(doc).recipe;
		if (looks) {
			const presets = info.suggestions.map((s) => s.pack.preset);
			presets.push(
				{
					schemaVersion: 1,
					name: "Silver",
					edits: [],
					intensity: 1,
					look: {
						version: 1,
						colour: { saturation: -1 },
						light: { contrast: 0.24 },
					},
				},
				{
					schemaVersion: 1,
					name: "Noir",
					edits: [],
					intensity: 1,
					look: {
						version: 1,
						colour: { saturation: -1 },
						light: { contrast: 0.42, shadows: -0.18 },
					},
				},
				{
					schemaVersion: 1,
					name: "Amber",
					edits: [],
					intensity: 1,
					look: {
						version: 1,
						colour: { temperature: 0.65, saturation: 0.22 },
						light: { shadows: 0.24 },
					},
				},
			);
			return [
				{
					id: "Original",
					label: "Original",
					document: graded(doc, { version: 1, geometry: base.geometry }),
				},
				...presets.map((p) => ({
					id: p.name,
					label: p.name,
					preset: p,
					document: graded(doc, previewLook(base, p, 1)),
				})),
			];
		}

		return filteredTemplates.map((tpl) => {
			try {
				const composed = composeEditorial(doc, tpl.id as EditorialTemplateId, {
					size,
					title: title || tpl.defaultTitle,
					subtitle: !title && !subtitle ? tpl.defaultSubtitle : subtitle,
					aspect: info.stats.aspect,
					sourceAspect: sample.sourceAspect,
					focus,
					fit,
				});
				return {
					id: tpl.id,
					label: tpl.name,
					tag: tpl.category,
					document: composed,
				};
			} catch {
				return { id: tpl.id, label: tpl.name, tag: tpl.category };
			}
		});
	}, [
		info,
		current?.recipe,
		doc,
		looks,
		graded,
		filteredTemplates,
		size,
		title,
		subtitle,
		sample.sourceAspect,
		focus,
		fit,
	]);

	const chosen = variants.find((v) => v.id === choice);
	const selected = useMemo(() => {
		if (chosen?.preset && strength !== 1) {
			return graded(
				doc,
				previewLook(
					current?.recipe ?? media(doc).recipe,
					chosen.preset,
					strength,
				),
			);
		}
		return chosen?.document;
	}, [chosen, doc, strength, graded, current?.recipe]);

	useEffect(() => {
		preview(selected);
	}, [preview, selected]);

	if (!info)
		return <Text style={s.note}>Choose a photo with visible tones.</Text>;

	function commitSelection() {
		if (!selected) return;
		const nextDoc = { ...doc, ...selected, name: doc.name };
		if (!looks && doc.scene && currentEditorialId(doc) !== choice) {
			Alert.alert(
				"Apply this template?",
				"Replaces the current layout. Undo restores your previous layers.",
				[
					{ text: "Cancel", style: "cancel" },
					{ text: "Apply", onPress: () => apply(nextDoc) },
				],
			);
		} else {
			apply(nextDoc);
		}
	}

	return (
		<View style={{ gap: space[2] }}>
			{!looks && (
				<View style={s.row}>
					<ScrollView
						keyboardShouldPersistTaps="handled"
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[2] }}
					>
						{TEMPLATE_CATEGORIES.map((cat) => (
							<Button
								key={cat}
								compact
								label={cat}
								selected={category === cat}
								onPress={() => setCategory(cat)}
							/>
						))}
					</ScrollView>
					<Button
						only
						icon={expanded ? Minimize2 : Maximize2}
						label={expanded ? "Collapse" : "Expand"}
						onPress={() => expand(!expanded)}
					/>
				</View>
			)}

			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={{ gap: space[2] }}
			>
				{variants.map((row) => (
					<VariantTile
						key={row.id}
						session={session}
						item={item}
						document={row.document}
						id={row.id}
						label={row.label}
						tag={row.tag}
						picked={choice === row.id}
						expanded={expanded}
						onPick={select}
					/>
				))}
			</ScrollView>

			{looks && choice && choice !== "Original" && (
				<View style={s.row}>
					<Text style={[s.label, { width: 88 }]}>
						Strength {Math.round(strength * 100)}%
					</Text>
					<Slider
						accessibilityLabel="Look strength"
						style={{ flex: 1, height: 48 }}
						value={strength}
						step={0.01}
						minimumValue={0}
						maximumValue={1}
						onValueChange={changeStrength}
						minimumTrackTintColor={palette.text}
						maximumTrackTintColor={palette.divider}
						thumbTintColor={palette.text}
					/>
				</View>
			)}

			{!looks && (
				<>
					<ScrollView
						keyboardShouldPersistTaps="handled"
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[2] }}
					>
						{RATIO_LABELS.map((label, i) => (
							<Button
								compact
								selected={i === size}
								key={label}
								label={label}
								onPress={() => resize(i)}
							/>
						))}
					</ScrollView>

					{choice && (
						<>
							<Field
								accessibilityLabel="Headline"
								multiline
								placeholder="Headline (editable on canvas after applying)"
								value={title}
								onChangeText={setTitle}
							/>
							<Field
								accessibilityLabel="Subtitle"
								multiline
								placeholder="Subtitle (optional)"
								value={subtitle}
								onChangeText={setSubtitle}
							/>
							<View style={s.row}>
								<Button
									compact
									label="Fit whole photo"
									selected={fit}
									onPress={() => showWhole(!fit)}
								/>
							</View>
							{!fit &&
								(["x", "y"] as const).map((axis) => (
									<View key={axis} style={s.row}>
										<Text style={[s.label, { width: 72 }]}>
											{axis === "x" ? "Crop X" : "Crop Y"}
										</Text>
										<Slider
											style={{ flex: 1, height: 42 }}
											accessibilityLabel={"Focus " + axis}
											value={focus[axis]}
											step={0.02}
											onValueChange={(v) => move({ ...focus, [axis]: v })}
											thumbTintColor={palette.text}
											minimumTrackTintColor={palette.text}
											maximumTrackTintColor={palette.divider}
										/>
									</View>
								))}
						</>
					)}
				</>
			)}

			{choice && (
				<View style={s.row}>
					<Button label="Cancel" grow onPress={cancel} />
					<Button
						label={looks ? "Apply look" : "Apply template"}
						grow
						kind="primary"
						disabled={!selected}
						onPress={commitSelection}
					/>
				</View>
			)}
		</View>
	);
}
