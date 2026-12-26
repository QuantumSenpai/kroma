import { pickPhoto } from "./import.ts";
import { slots, gradeSlot } from "./collage.ts";
import { Layouts, PhotoFrames } from "./Layouts.tsx";
import { DragText, Lettering, Shapes } from "./Lettering.tsx";
import { ExportScreen } from "./ExportScreen.tsx";
import {
	useEffect,
	useRef,
	useState,
	useImperativeHandle,
	type Ref,
} from "react";
import {
	ActivityIndicator,
	Alert,
	BackHandler,
	KeyboardAvoidingView,
	Pressable,
	ScrollView,
	Text,
	View,
} from "react-native";
import {
	Type,
	Shapes as ShapesIcon,
	LayoutGrid,
	Blend,
	Copy,
	Crop as CropIcon,
	Download,
	Ellipsis,
	Eye,
	History,
	PanelsTopLeft,
	Redo2,
	SlidersHorizontal,
	Trash2,
	Undo2,
} from "lucide-react-native";
import type { Projects, State } from "../../packages/offline/projects.ts";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import { media, history, type Format } from "./project.ts";
import { Preview } from "./Preview.tsx";
import { Gallery } from "./Gallery.tsx";
import { withGrade, currentFamily } from "./designs.ts";
import type { Project } from "../../packages/offline/workspace.ts";
import { Adjust, Crop } from "./Tools.tsx";
import {
	Button,
	Field,
	Header,
	accent,
	muted,
	panel,
	styles as s,
} from "./ui.tsx";

const tools = [
	["Adjust", SlidersHorizontal],
	["Crop", CropIcon],
	["Looks", Blend],
	["Design", PanelsTopLeft],
	["Text", Type],
	["Shapes", ShapesIcon],
	["Project", Ellipsis],
] as const;
type Tool = (typeof tools)[number][0];
function SaveStatus({
	display,
	pending,
}: {
	display: Ref<(draft: boolean) => void>;
	pending: boolean;
}) {
	const [draft, setDraft] = useState(false);
	useImperativeHandle(display, () => setDraft, []);
	return <Text style={s.label}>{draft || pending ? "Preview" : "Saved"}</Text>;
}
export function Editor({
	startDesign,
	projects,
	item,
	change,
	close,
	format,
}: {
	projects: Projects;
	startDesign: boolean;
	item: State;
	change: (state: State) => void;
	close: () => void;
	format: Format;
}) {
	const [exporting, setExporting] = useState(false);
	const draft = useRef(false);
	const status = useRef<(value: boolean) => void>(null);
	const cropPreview = useRef<((page?: Project) => void) | null>(null);
	const surface = useRef<((p?: PhotoRecipe) => void) | null>(null);
	function preview(next?: PhotoRecipe) {
		cropPreview.current?.();
		surface.current?.(next);
		if (!!next !== draft.current) {
			draft.current = !!next;
			status.current?.(!!next);
		}
	}
	const [backPending, queueBack] = useState(false);

	const [busy, setBusy] = useState(false);
	const [before, setBefore] = useState(false);
	const [stack, setStack] = useState<{
		item: State;
		undo: boolean;
		redo: boolean;
	}>();
	const [name, setName] = useState(item.document.name);
	const [tool, select] = useState<Tool>(startDesign ? "Design" : "Adjust");
	const [photoIndex, choosePhoto] = useState(0);
	const [grid, setGrid] = useState(false);
	const [textId, chooseText] = useState("");
	const [proposal, show] = useState<Project>();
	const [expanded, expand] = useState(false);
	function switchTo(t: Tool) {
		setGrid(false);
		setBefore(false);
		preview(undefined);
		if (t !== tool) {
			show(undefined);
			chooseText("");
		}
		select(t);
		expand(false);
	}
	const [revisions, setRevisions] = useState<State[]>();
	const { id, revision, document: doc } = item;
	const session = projects.s;
	useEffect(() => {
		let live = true;
		history(session, item)
			.then((next) => {
				if (live) setStack({ item, ...next });
			})
			.catch(() => {
				if (live) setStack(undefined);
			});
		setName(item.document.name);
		setBefore(false);
		return () => {
			live = false;
		};
	}, [item, session]);
	function back() {
		if (busy) {
			queueBack(true);
			return;
		}
		preview(undefined);
		if (grid) setGrid(false);
		else if (exporting) setExporting(false);
		else if (revisions) setRevisions(undefined);
		else if (tool !== "Adjust") switchTo("Adjust");
		else close();
	}
	useEffect(() => {
		if (backPending && !busy) {
			queueBack(false);
			back();
			return;
		}
		const sub = BackHandler.addEventListener("hardwareBackPress", () => {
			back();
			return true;
		});
		return () => sub.remove();
	});
	async function run(task: () => Promise<State | void>) {
		if (busy) return;
		setBusy(true);
		try {
			const result = await task();
			if (result) {
				show(undefined);
				change(result);
			}
		} catch {
			Alert.alert(
				"Could not save that change",
				tool === "Design"
					? "Check the selected photos and free space, or use shorter text. Your saved version is safe."
					: "Check the photo and available space. Your last saved version is safe.",
			);
		} finally {
			preview(undefined);
			setBusy(false);
		}
	}
	function openHistory() {
		run(async () =>
			setRevisions(
				(await projects.revisions(id, Math.max(0, revision - 100), 100))
					.filter((h) => !h.deleted)
					.reverse(),
			),
		);
	}
	if (exporting)
		return (
			<ExportScreen
				session={session}
				item={item}
				format={format}
				back={() => setExporting(false)}
			/>
		);
	if (revisions)
		return (
			<View style={s.page}>
				<Header name="History" back={back} />
				<ScrollView contentContainerStyle={{ gap: 14, paddingVertical: 14 }}>
					<Text style={s.note}>
						Choose a version to restore. You can undo the change.
					</Text>
					{revisions.map((h) => (
						<View key={h.revision} style={s.bar}>
							<View style={{ flex: 1, gap: 4 }}>
								<Text style={s.strong} numberOfLines={1}>
									{h.document.name}
								</Text>
								<Text style={s.label}>
									{h.document.kind} · Version {h.revision}
								</Text>
							</View>
							{h.revision === revision ? (
								<Text style={[s.label, { color: accent }]}>Current</Text>
							) : (
								<Button
									label={"Restore " + h.revision}
									disabled={busy}
									onPress={() =>
										run(async () => {
											const next = await projects.restore(
												id,
												revision,
												h.revision,
											);
											setRevisions(undefined);
											select("Adjust");
											return next;
										})
									}
								/>
							)}
						</View>
					))}
				</ScrollView>
			</View>
		);
	if (!doc.layers.some((l) => l.content.kind === "media"))
		return (
			<View style={s.page}>
				<Header name={doc.name} back={close} />
				<Text style={s.note}>This document has no photo to edit.</Text>
				<Button label="History" onPress={openHistory} />
			</View>
		);
	const photos = slots(doc);
	const slot = photos[photoIndex] ? photoIndex : 0;
	const photo = photos[slot] ?? media(doc);
	const page = proposal ?? doc;
	const activeText =
		page.layers.find((l) => l.id === textId && l.content.kind === "text")?.id ??
		page.layers.find((l) => l.content.kind === "text")?.id ??
		"";
	function commit(document: Project) {
		run(async () => {
			const next = await projects.update(id, revision, document);
			switchTo("Adjust");
			return next;
		});
	}
	function append() {
		const open = () =>
			run(async () => {
				const next = await pickPhoto(
					session,
					() => {},
					new AbortController().signal,
					item,
				);
				if (next) switchTo("Design");
				return next;
			});
		if (doc.scene)
			Alert.alert(
				"Reflow as a collage?",
				"Photos keep their grades. Layout and text positions will reset. Undo restores this version.",
				[{ text: "Cancel" }, { text: "Add photos", onPress: open }],
			);
		else open();
	}

	function adjust(recipe: PhotoRecipe) {
		run(() =>
			projects.update(
				id,
				revision,
				photos.length ? gradeSlot(doc, slot, recipe) : withGrade(doc, recipe),
			),
		);
	}
	function remove() {
		Alert.alert("Move to trash?", "Restore this project anytime in Settings.", [
			{ text: "Cancel", style: "cancel" },
			{
				text: "Move to trash",
				onPress: () =>
					run(async () => {
						await projects.update(id, revision, {}, true);
						close();
					}),
			},
		]);
	}
	return (
		<KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
			<View style={{ flex: 1 }}>
				<Header name={doc.name} back={back}>
					<Button
						only
						label="History"
						icon={History}
						kind="quiet"
						disabled={busy}
						onPress={openHistory}
					/>
					<Button
						kind="primary"
						label="Export"
						disabled={busy}
						icon={Download}
						onPress={() =>
							proposal || draft.current
								? Alert.alert(
										"Apply your preview first",
										"Choose Apply or Cancel before exporting.",
									)
								: setExporting(true)
						}
					/>
				</Header>
				<View style={{ flex: 1, marginHorizontal: 4 }}>
					<Preview
						session={session}
						item={proposal ? { ...item, document: proposal } : item}
						cropRef={cropPreview}
						guides={!!proposal && tool === "Design"}
						before={before}
						slot={slot}
						floating={tool === "Text" && !before ? activeText : undefined}
						draftRef={surface}
					/>
					{tool === "Shapes" && !before && (
						<DragText doc={page} id={textId} change={show} />
					)}
					{tool === "Text" && !before && (
						<DragText doc={page} id={activeText} change={show} />
					)}
				</View>
				<View style={[s.bar, { paddingHorizontal: 10 }]}>
					<Button
						icon={Eye}
						label={before ? "Edits" : "Original"}
						selected={before}
						kind="quiet"
						onPress={() => setBefore(!before)}
					/>
					{busy ? (
						<ActivityIndicator color={accent} />
					) : (
						<SaveStatus display={status} pending={!!proposal} />
					)}
					<View style={s.row}>
						<Button
							only
							label="Undo"
							icon={Undo2}
							kind="quiet"
							disabled={
								busy || !!proposal || stack?.item !== item || !stack.undo
							}
							onPress={() => run(() => projects.step(id, revision, "undo"))}
						/>
						<Button
							only
							label="Redo"
							icon={Redo2}
							kind="quiet"
							disabled={
								busy || !!proposal || stack?.item !== item || !stack.redo
							}
							onPress={() => run(() => projects.step(id, revision, "redo"))}
						/>
					</View>
				</View>
				<ScrollView
					pointerEvents={busy ? "none" : "auto"}
					key={grid ? "grid" : tool}
					style={{
						maxHeight:
							grid ||
							tool === "Shapes" ||
							tool === "Crop" ||
							tool === "Design" ||
							tool === "Looks" ||
							tool === "Text"
								? expanded
									? "74%"
									: tool === "Shapes" || tool === "Text"
										? "50%"
										: "43%"
								: tool === "Project"
									? 215
									: photos.length
										? 194
										: 144,
						flexGrow: 0,
						backgroundColor: panel,
					}}
					keyboardShouldPersistTaps="handled"
					contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 10 }}
				>
					{grid ? (
						<View style={{ flexDirection: "row", flexWrap: "wrap" }}>
							{tools.map(([label, Icon]) => (
								<Pressable
									key={label}
									accessibilityRole="button"
									onPress={() => switchTo(label)}
									style={({ pressed }) => ({
										width: "25%",
										alignItems: "center",
										paddingVertical: 18,
										gap: 8,
										opacity: pressed ? 0.55 : 1,
									})}
								>
									<Icon size={24} color={label === tool ? accent : muted} />
									<Text style={s.note}>{label}</Text>
								</Pressable>
							))}
						</View>
					) : (
						<>
							{tool === "Shapes" && (
								<Shapes
									doc={page}
									id={textId}
									select={chooseText}
									change={show}
									uuid={() => session.uuid()}
									save={() => commit(page)}
									cancel={() => switchTo("Adjust")}
								/>
							)}
							{tool === "Text" && (
								<Lettering
									key={activeText + revision}
									doc={page}
									id={activeText}
									change={show}
									select={chooseText}
									save={() => commit(page)}
									cancel={() => switchTo("Adjust")}
								/>
							)}
							{photos.length > 0 && (tool === "Adjust" || tool === "Looks") && (
								<ScrollView
									horizontal
									showsHorizontalScrollIndicator={false}
									style={{ marginBottom: 6 }}
								>
									{photos.map((_, i) => (
										<Button
											key={doc.layers[i]!.id}
											label={"Photo " + (i + 1)}
											selected={i === slot}
											onPress={() => {
												preview();
												show(undefined);
												choosePhoto(i);
												setBefore(false);
											}}
										/>
									))}
									<Button
										label="Apply to all"
										disabled={!!proposal}
										onPress={() =>
											run(() =>
												projects.update(
													id,
													revision,
													gradeSlot(doc, slot, photo.recipe, true),
												),
											)
										}
									/>
								</ScrollView>
							)}
							{tool === "Design" && photos.length < 6 && (
								<Button label="Add photos" onPress={append} />
							)}
							{tool === "Adjust" && (
								<Adjust
									key={slot}
									preview={preview}
									recipe={photo.recipe}
									apply={adjust}
								/>
							)}
							{tool === "Crop" &&
								(photos.length ? (
									<PhotoFrames
										doc={doc}
										page={page}
										slot={slot}
										choose={choosePhoto}
										drag={(next) => cropPreview.current?.(next)}
										change={(next) => {
											cropPreview.current?.();
											show(next);
										}}
										save={() => commit(page)}
										cancel={() => switchTo("Adjust")}
									/>
								) : currentFamily(doc) ? (
									<Button
										label="Frame photo in Design"
										onPress={() => switchTo("Design")}
									/>
								) : (
									<Crop recipe={photo.recipe} apply={adjust} />
								))}
							{tool === "Design" && photos.length > 0 && (
								<Layouts
									key={revision}
									session={session}
									item={item}
									preview={show}
									apply={commit}
									cancel={() => switchTo("Adjust")}
								/>
							)}
							{(tool === "Looks" || (tool === "Design" && !photos.length)) && (
								<Gallery
									slot={slot}
									key={id + revision + tool + slot}
									session={session}
									item={item}
									preview={show}
									expanded={expanded}
									expand={expand}
									looks={tool === "Looks"}
									cancel={() => switchTo("Adjust")}
									apply={commit}
								/>
							)}
							{tool === "Project" && (
								<View style={{ gap: 10 }}>
									<Field
										accessibilityLabel="Project name"
										value={name}
										onChangeText={setName}
										maxLength={120}
									/>
									<View style={s.row}>
										<Button
											grow
											label="Rename"
											disabled={!name.trim() || name.trim() === doc.name}
											onPress={() =>
												run(() =>
													projects.update(id, revision, { name: name.trim() }),
												)
											}
										/>
										<Button
											grow
											label="Duplicate"
											icon={Copy}
											onPress={() =>
												run(async () => {
													const copy = await projects.duplicate(id);
													select("Adjust");
													return copy;
												})
											}
										/>
									</View>
									<Button
										label="Move to trash"
										kind="danger"
										icon={Trash2}
										onPress={remove}
									/>
								</View>
							)}
						</>
					)}
				</ScrollView>
				<View style={{ flexDirection: "row", paddingVertical: 9 }}>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="All tools"
						disabled={!!proposal}
						onPress={() => setGrid(!grid)}
						style={{
							width: 48,
							alignItems: "center",
							justifyContent: "center",
							gap: 5,
						}}
					>
						<LayoutGrid
							color={proposal ? "#565c5c" : grid ? accent : muted}
							size={21}
						/>
						<Text style={[s.note, { fontSize: 11 }]}>Tools</Text>
					</Pressable>
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ flexGrow: 1 }}
					>
						{tools.map(([label, Icon]) => {
							const color = tool === label ? accent : muted;
							return (
								<Pressable
									key={label}
									accessibilityRole="tab"
									accessibilityState={{ selected: tool === label }}
									accessibilityLabel={label}
									onPress={() => {
										switchTo(label);
									}}
									style={({ pressed }) => ({
										alignItems: "center",
										flex: 1,
										gap: 5,
										minHeight: 50,
										minWidth: 66,
										justifyContent: "center",
										opacity: pressed ? 0.55 : 1,
									})}
								>
									<Icon color={color} size={21} strokeWidth={1.7} />
									<Text style={[s.body, { color, fontSize: 11 }]}>{label}</Text>
								</Pressable>
							);
						})}
					</ScrollView>
				</View>
			</View>
		</KeyboardAvoidingView>
	);
}
