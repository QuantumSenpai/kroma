import { signed, signature, signatureId, slots, gradeSlot } from "./collage.ts";
import type { Preset } from "../../packages/contracts/media.ts";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View, ScrollView, Alert } from "react-native";
const { default: Slider } =
	require("@react-native-community/slider") as typeof import("@react-native-community/slider");
import { Maximize2, Minimize2 } from "lucide-react-native";
import type { Session, Project } from "../../packages/offline/workspace.ts";
import type { State } from "../../packages/offline/projects.ts";
import { suggest } from "../../packages/offline/styles/auto.ts";
import { previewLook } from "../../packages/offline/styles/preset.ts";
import type { Raster } from "../../packages/offline/photo/decode.ts";
import { regions, score, previousFrame } from "./recommend.ts";
import { samplePhoto, type Sample } from "./native.ts";
import { design, designSizes, designSize, media } from "./project.ts";
import {
	composePage,
	collections,
	slideNames,
	fitsWhole,
	currentFamily,
	families,
	withGrade,
	type Point,
} from "./designs.ts";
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
				{sample === null ? "Could not read this photo." : "Preparing looks…"}
			</Text>
		);
	return <Browse {...props} sample={sample} />;
}

const VariantTile = memo(function VariantTile({
	session,
	item,
	document,
	name,
	label,
	reason,
	picked,
	expanded,
	onPick,
}: {
	session: Session;
	item: State;
	document?: Project;
	name: string;
	label: string;
	reason?: string;
	picked: boolean;
	expanded: boolean;
	onPick: (name: string) => void;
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
				onPick(name);
			}}
			style={({ pressed }) => ({
				width: expanded ? 184 : 112,
				gap: space[1],
				opacity: pressed ? 0.76 : 1,
				transform: [{ scale: pressed && !reduced ? 0.97 : 1 }],
			})}
		>
			<View
				style={{
					height: expanded ? 232 : 136,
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
						<Text style={s.note}>Check text</Text>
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
			{!!reason && (
				<Text numberOfLines={2} style={[s.note, { fontSize: 11, lineHeight: 14 }]}>
					{reason}
				</Text>
			)}
		</Pressable>
	);
});

const destinations = ["Square", "Feed", "Story", "Wide"];
const intents = {
	Portfolio: "portfolio",
	Announcement: "launch",
	Journal: "story",
} as const;

function Browse(props: Props & { sample: Sample }) {
	const { session, looks, preview, apply, cancel, expanded, expand } = props;
	const [grade, setGrade] = useState<{
		item: State;
		sample: Sample;
		name: string;
	}>();
	const item = grade?.item ?? props.item,
		sample = grade?.sample ?? props.sample;
	const doc = item.document;
	const current = useMemo(() => slots(doc)[props.slot], [doc, props.slot]);
	const graded = useCallback(
		(p: Project, recipe: ReturnType<typeof media>["recipe"]) =>
			current ? gradeSlot(p, props.slot, recipe) : withGrade(p, recipe),
		[current, props.slot],
	);

	const [grading, loading] = useState(false);
	const existing = currentFamily(doc);
	const words = doc.layers
		.filter((l) => l.id !== signatureId)
		.flatMap((l) => (l.content.kind === "text" ? [l.content.text] : []));
	if (!existing) words.reverse();
	const [mark, setMark] = useState(signature(doc));
	const [title, setTitle] = useState(words[0] ?? "");
	const [caption, setCaption] = useState(words[1] ?? "");
	const [all, showAll] = useState(true);
	const [slide, setSlide] = useState<0 | 1 | 2 | 3>(() => {
		const role = existing ? Number(doc.scene?.pages[0]?.id.slice(-2, -1)) : 3;
		return role === 1 || role === 2 || role === 3 ? role : 0;
	});
	const areas = useMemo(() => regions(sample), [sample]);
	const [size, resize] = useState(() =>
		doc.scene
			? designSize(doc)
			: sample.width > sample.height * 1.6
				? 3
				: sample.height > sample.width * 1.6
					? 2
					: Math.abs(sample.width - sample.height) < 4
						? 0
						: 1,
	);
	const [purpose, intent] = useState<"portfolio" | "launch" | "story">(
		"portfolio",
	);
	const [strength, change] = useState(1);
	const [choice, select] = useState<string>();
	const [focus, move] = useState<Point>(
		() => previousFrame(doc) ?? areas.focus,
	);
	const [fit, showWhole] = useState(() =>
		existing ? fitsWhole(doc) : areas.uncertain,
	);
	const [width, height] = designSizes[size]!;
	const info = useMemo(() => {
		try {
			return suggest(sample, { width, height, purpose });
		} catch {
			return undefined;
		}
	}, [sample, width, height, purpose]);
	const classicKey = JSON.stringify([
		title,
		caption,
		size,
		purpose,
		grade?.name,
	]);
	const [classics, setLegacy] = useState<
		{ name: string; document: Project; key: string }[]
	>([]);
	const legacy = useMemo(
		() => classics.filter((p) => p.key === classicKey),
		[classics, classicKey],
	);
	useEffect(() => {
		if (
			slide !== 0 ||
			(!all && choice !== "Dispatch" && choice !== "Horizon") ||
			looks ||
			legacy.length
		)
			return;
		let live = true;

		Promise.all(
			["Dispatch", "Horizon"].map(async (name, i) => ({
				name,
				key: classicKey,
				document: await design(
					session,
					item,
					i,
					title || "Your title",
					caption || "Caption",
					width,
					height,
					sample,
					purpose,
				),
			})),
		)
			.then((rows) => {
				if (live) setLegacy(rows);
			})
			.catch(() => {
				if (live) setLegacy((prev) => (prev.length ? [] : prev));
			});
		return () => {
			live = false;
		};
	}, [
		all,
		slide,
		looks,
		choice,
		session,
		item,
		sample,
		width,
		height,
		title,
		caption,
		purpose,
		classicKey,
		legacy,
	]);
	const anchor = useMemo(
		() =>
			areas.anchor(sample.width / sample.height, width / height, focus, fit),
		[areas, sample, width, height, focus, fit],
	);
	const variants = useMemo<
		{
			name: string;
			document?: Project;
			preset?: Preset;
			error?: string;
			reason?: string;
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
					name: "Amber",
					edits: [],
					intensity: 1,
					look: {
						version: 1,
						colour: { temperature: 0.72, saturation: 0.28 },
						light: { shadows: 0.28 },
					},
				},
			);
			return [
				{
					name: "Original",
					document: graded(doc, { version: 1, geometry: base.geometry }),
				},
				...presets.map((p) => ({
					name: p.name,
					preset: p,
					document: graded(doc, previewLook(base, p, 1)),
				})),
			];
		}
		const bin = info.stats.dominant;
		const color =
			"#" +
			[bin >> 4, (bin >> 2) & 3, bin & 3]
				.map((v) => (32 + 64 * v).toString(16))
				.join("");
		const rows = families.map((name) => {
			try {
				const document = composePage(doc, name, {
					slide,
					size,
					title: title || collections[name][1],
					caption: !title && !caption ? collections[name][2] : caption,
					aspect: info.stats.aspect,
					sourceAspect: sample.sourceAspect,
					focus,
					fit,
					color,
					...anchor,
				});
				return {
					name,
					document,
					...score(
						document,
						name,
						focus,
						anchor,
						size,
						purpose,
						info.stats.median,
						fit,
						info.stats.aspect,
					),
				};
			} catch (error) {
				return { name, score: -1, error: (error as Error).message };
			}
		});
		return [
			...(all ? rows : rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1))),
			...(slide === 0 ? legacy : []),
		];
	}, [
		doc,
		graded,
		current?.recipe,
		looks,
		info,
		all,
		slide,
		legacy,
		size,
		focus,
		fit,
		title,
		caption,
		sample,
		anchor,
		purpose,
	]);
	const chosen = variants.find((row) => row.name === choice);
	const selected = useMemo(() => {
		if (chosen?.preset && strength !== 1)
			return graded(
				doc,
				previewLook(
					current?.recipe ?? media(doc).recipe,
					chosen.preset,
					strength,
				),
			);
		if (!chosen?.document || looks) return chosen?.document;
		try {
			return signed(chosen.document, mark);
		} catch {
			return undefined;
		}
	}, [chosen, doc, strength, mark, looks, graded, current?.recipe]);
	useEffect(() => {
		preview(selected);
	}, [preview, selected]);
	if (!info)
		return <Text style={s.note}>Choose a photo with visible colors.</Text>;
	const classic = choice === "Horizon" || choice === "Dispatch";
	function save() {
		if (!selected) return;
		const commit = () => apply({ ...doc, ...selected, name: doc.name });
		if (!looks && doc.scene)
			Alert.alert(
				"Replace this layout?",
				"This replaces all pages and their layers. Undo restores them.",
				[{ text: "Cancel" }, { text: "Replace", onPress: commit }],
			);
		else commit();
	}
	const disabled =
		grading ||
		!selected ||
		(!looks && (!title.trim() || (classic && !caption.trim())));
	const rows =
		all || looks
			? variants
			: variants.filter((v) => "document" in v && v.document).slice(0, 3);
	if (!all && !looks && chosen && !rows.includes(chosen)) rows.push(chosen);
	return (
		<View style={{ gap: space[2] }}>
			{!looks && (
				<View style={s.row}>
					<Button
						grow
						compact
						selected={!all}
						label="Recommended"
						onPress={() => showAll(false)}
					/>
					<Button
						grow
						compact
						selected={all}
						label="Categories"
						onPress={() => showAll(true)}
					/>
					<Button
						only
						icon={expanded ? Minimize2 : Maximize2}
						label={expanded ? "Collapse" : "Expand"}
						onPress={() => expand(!expanded)}
					/>
				</View>
			)}
			{!looks && (
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={{ gap: space[2] }}
				>
					{([3, 0, 1, 2] as const).map((index) => (
						<Button
							key={index}
							compact
							label={slideNames[index]}
							selected={slide === index}
							onPress={() => {
								if (classic) select(undefined);
								setSlide(index);
							}}
						/>
					))}
				</ScrollView>
			)}
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={{ gap: space[2] }}
			>
				{rows.map((row) => {
					const label =
						collections[row.name as keyof typeof collections]?.[0] ?? row.name;
					return (
						<VariantTile
							key={label}
							session={session}
							item={item}
							document={"document" in row ? row.document : undefined}
							name={row.name}
							label={label}
							reason={"reason" in row ? row.reason : undefined}
							picked={choice === row.name}
							expanded={expanded}
							onPick={select}
						/>
					);
				})}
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
						onValueChange={change}
						minimumTrackTintColor={palette.text}
						maximumTrackTintColor={palette.divider}
						thumbTintColor={palette.text}
					/>
				</View>
			)}
			{!looks && (
				<>
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[2] }}
					>
						{destinations.map((d, i) => (
							<Button
								compact
								selected={i === size}
								key={d}
								label={d + " " + ["1:1", "4:5", "9:16", "16:9"][i]}
								onPress={() => resize(i)}
							/>
						))}
					</ScrollView>
					{choice && (
						<>
							<Text style={s.label}>
								{collections[choice as keyof typeof collections]?.[0] ?? choice}{" "}
								· Copy
							</Text>
							<Field
								accessibilityLabel="Title"
								multiline
								placeholder="Your title"
								value={title}
								onChangeText={setTitle}
							/>
							<Field
								accessibilityLabel="Caption"
								multiline
								placeholder={
									classic ? "Caption required" : "Caption (optional)"
								}
								value={caption}
								onChangeText={setCaption}
							/>
							<Field
								accessibilityLabel="Signature"
								placeholder="Signature (optional)"
								value={mark}
								onChangeText={setMark}
								maxLength={24}
							/>
							{chosen?.document && !selected && (
								<Text style={s.note}>
									Shorten the signature or use Latin letters.
								</Text>
							)}
							{chosen && "error" in chosen && (
								<Text style={s.note}>{chosen.error}</Text>
							)}
						</>
					)}
				</>
			)}
			{choice && (
				<View style={s.row}>
					<Button label="Cancel" grow onPress={cancel} />
					<Button
						label="Apply"
						grow
						kind="primary"
						disabled={disabled}
						onPress={save}
					/>
				</View>
			)}
			{!looks && (
				<>
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[2] }}
					>
						{Object.entries(intents).map(([label, key]) => (
							<Button
								compact
								key={key}
								label={label}
								selected={purpose === key}
								onPress={() => intent(key)}
							/>
						))}
					</ScrollView>
					<View style={s.row}>
						<Button
							grow
							compact
							label="My edits"
							disabled={grading}
							selected={!grade}
							onPress={() => setGrade(undefined)}
						/>
						{info.suggestions.map(({ pack }, i) => (
							<Button
								key={pack.preset.name}
								grow
								compact
								label={pack.preset.name}
								disabled={grading}
								selected={grade?.name === pack.preset.name}
								onPress={async () => {
									loading(true);
									try {
										const base = props.item.document;
										const preset = suggest(props.sample, {
											width,
											height,
											purpose,
										}).suggestions[i]!.pack.preset;
										const nextItem = {
											...props.item,
											document: withGrade(
												base,
												previewLook(media(base).recipe, preset, 1),
											),
										};
										setGrade({
											item: nextItem,
											sample: await samplePhoto(session, nextItem),
											name: preset.name,
										});
									} catch {
										Alert.alert("Could not preview this look");
									} finally {
										loading(false);
									}
								}}
							/>
						))}
					</View>
					{choice && !classic && (
						<>
							<Button
								label="Fit whole photo"
								selected={fit}
								onPress={() => showWhole(!fit)}
							/>
							{!fit &&
								(["x", "y"] as const).map((axis) => (
									<View key={axis} style={s.row}>
										<Text style={[s.label, { width: 78 }]}>
											{axis === "x" ? "Horizontal" : "Vertical"}
										</Text>
										<Slider
											style={{ flex: 1, height: 48 }}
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
		</View>
	);
}
