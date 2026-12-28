import {
	useCallback,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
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
	Blend,
	ChevronLeft,
	Copy,
	Crop as CropIcon,
	Download,
	Ellipsis,
	Eye,
	History,
	PanelsTopLeft,
	Redo2,
	Shapes as ShapesIcon,
	SlidersHorizontal,
	Sparkles,
	Trash2,
	Type,
	Undo2,
} from "lucide-react-native";
import type { Projects, State } from "../../packages/offline/projects.ts";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import type { Project } from "../../packages/offline/workspace.ts";
import { pickPhoto } from "./import.ts";
import { slots, gradeSlot } from "./collage.ts";
import { Layouts, PhotoFrames } from "./Layouts.tsx";
import { DragText, Lettering, Shapes } from "./Lettering.tsx";
import { ExportScreen } from "./ExportScreen.tsx";
import {
	availableEditorTools,
	media,
	history,
	type EditorTool,
	type Format,
} from "./project.ts";
import { Preview } from "./Preview.tsx";
import { Gallery } from "./Gallery.tsx";
import { withGrade, currentFamily } from "./designs.ts";
import { Adjust, Crop, Effects } from "./Tools.tsx";
import {
	Button,
	Field,
	Header,
	haptic,
	palette,
	radius,
	space,
	styles as s,
	useReduced,
} from "./ui.tsx";

const allTools: readonly (readonly [EditorTool, typeof SlidersHorizontal])[] = [
	["Adjust", SlidersHorizontal],
	["Looks", Blend],
	["Crop", CropIcon],
	["Effects", Sparkles],
	["Layouts", PanelsTopLeft],
	["Text", Type],
	["Shapes", ShapesIcon],
] as const;

function StatusPill({
	display,
	pending,
	busy,
	before,
}: {
	display: Ref<(draft: boolean) => void>;
	pending: boolean;
	busy: boolean;
	before: boolean;
}) {
	const [draft, setDraft] = useState(false);
	useImperativeHandle(display, () => setDraft, []);
	if (!busy && !before && !draft && !pending) return null;
	return (
		<View
			pointerEvents="none"
			style={{
				position: "absolute",
				top: space[3],
				alignSelf: "center",
				backgroundColor: "#0A0A0ACC",
				borderRadius: radius.pill,
				paddingHorizontal: space[3],
				paddingVertical: space[1] + 2,
				flexDirection: "row",
				alignItems: "center",
				gap: space[2],
			}}
		>
			{busy && <ActivityIndicator size="small" color={palette.text} />}
			<Text style={[s.label, { color: palette.text }]}>
				{before ? "Original" : busy ? "Saving" : "Preview"}
			</Text>
		</View>
	);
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
	const reduced = useReduced();
	const [exporting, setExporting] = useState(false);
	const [projectSheet, setProjectSheet] = useState(false);
	const [immersed, setImmersed] = useState(false);
	const [zoomed, setZoomed] = useState(false);
	const draft = useRef(false);
	const status = useRef<(value: boolean) => void>(null);
	const cropPreview = useRef<((page?: Project) => void) | null>(null);
	const surface = useRef<((p?: PhotoRecipe) => void) | null>(null);
	const resetZoom = useRef<(() => void) | null>(null);

	const preview = useCallback((next?: PhotoRecipe) => {
		cropPreview.current?.();
		surface.current?.(next);
		if (!!next !== draft.current) {
			draft.current = !!next;
			status.current?.(!!next);
		}
	}, []);

	const [backPending, queueBack] = useState(false);
	const [busy, setBusy] = useState(false);
	const [before, setBefore] = useState(false);
	const [stack, setStack] = useState<{
		item: State;
		undo: boolean;
		redo: boolean;
	}>();
	const [name, setName] = useState(item.document.name);
	const [tool, select] = useState<EditorTool>(
		startDesign ? "Layouts" : "Adjust",
	);
	const [photoIndex, choosePhoto] = useState(0);
	const [textId, chooseText] = useState("");
	const [proposal, show] = useState<Project>();
	const [expanded, expand] = useState(false);
	const [revisions, setRevisions] = useState<State[]>();

	const { id, revision, document: doc } = item;
	const session = projects.s;

	const visibleToolNames = useMemo(() => availableEditorTools(doc), [doc]);
	const visibleTools = useMemo(
		() => allTools.filter(([name]) => visibleToolNames.includes(name)),
		[visibleToolNames],
	);

	// Keep selected tool valid if undo/restore removes a scene.
	useEffect(() => {
		if (!visibleToolNames.includes(tool)) {
			select("Adjust");
		}
	}, [visibleToolNames, tool]);

	const switchTo = useCallback(
		(t: EditorTool) => {
			setProjectSheet(false);
			setBefore(false);
			setImmersed(false);
			preview(undefined);
			if (t === "Text" || t === "Shapes") {
				resetZoom.current?.();
			}
			if (t !== tool) {
				show(undefined);
				chooseText("");
			}
			select(t);
			expand(false);
		},
		[preview, tool],
	);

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

	const back = useCallback(() => {
		if (busy) {
			queueBack(true);
			return;
		}
		preview(undefined);
		if (immersed) setImmersed(false);
		else if (projectSheet) setProjectSheet(false);
		else if (exporting) setExporting(false);
		else if (revisions) setRevisions(undefined);
		else if (tool !== "Adjust") switchTo("Adjust");
		else close();
	}, [
		busy,
		preview,
		immersed,
		projectSheet,
		exporting,
		revisions,
		tool,
		switchTo,
		close,
	]);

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
	}, [backPending, busy, back]);

	const run = useCallback(
		async (task: () => Promise<State | void>) => {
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
					tool === "Layouts"
						? "Check the selected photos and free space, or use shorter text. Your saved version is safe."
						: "Check the photo and available space. Your last saved version is safe.",
				);
			} finally {
				preview(undefined);
				setBusy(false);
			}
		},
		[busy, change, preview, tool],
	);

	const openHistory = useCallback(() => {
		setProjectSheet(false);
		run(async () =>
			setRevisions(
				(await projects.revisions(id, Math.max(0, revision - 100), 100))
					.filter((h) => !h.deleted)
					.reverse(),
			),
		);
	}, [run, projects, id, revision]);

	const toggleImmersed = useCallback(() => {
		setImmersed((v) => !v);
	}, []);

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
				<ScrollView
					contentContainerStyle={{ gap: space[3], paddingVertical: space[4] }}
				>
					<Text style={s.note}>
						Choose a version to restore. You can undo the change.
					</Text>
					{revisions.map((h) => (
						<View
							key={h.revision}
							style={[
								s.bar,
								{
									backgroundColor: palette.surface,
									borderRadius: radius.md,
									paddingHorizontal: space[4],
									paddingVertical: space[3],
								},
							]}
						>
							<View style={{ flex: 1, gap: 2 }}>
								<Text style={s.strong} numberOfLines={1}>
									{h.document.name}
								</Text>
								<Text style={s.label}>
									{h.document.kind} · v{h.revision}
								</Text>
							</View>
							{h.revision === revision ? (
								<Text style={[s.label, { color: palette.text }]}>Current</Text>
							) : (
								<Button
									compact
									label="Restore"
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
			<View style={[s.page, { gap: space[4] }]}>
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
	const draggingOverlay = (tool === "Shapes" || tool === "Text") && !before;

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
				if (next) switchTo("Layouts");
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
				style: "destructive",
				onPress: () =>
					run(async () => {
						await projects.update(id, revision, {}, true);
						close();
					}),
			},
		]);
	}

	const canUndo =
		!busy && !proposal && stack?.item === item && stack.undo;
	const canRedo =
		!busy && !proposal && stack?.item === item && stack.redo;

	return (
		<KeyboardAvoidingView
			style={{ flex: 1, backgroundColor: palette.canvas }}
			behavior="padding"
		>
			<View style={{ flex: 1, backgroundColor: palette.canvas }}>
				{!immersed && (
					<View
						style={[
							s.bar,
							{
								backgroundColor: palette.bg,
								paddingHorizontal: space[2],
								paddingVertical: space[1],
								minHeight: 54,
								borderBottomWidth: 1,
								borderBottomColor: palette.surface,
							},
						]}
					>
						<Button
							only
							icon={ChevronLeft}
							label="Back"
							kind="quiet"
							onPress={back}
						/>
						<View style={s.row}>
							<Button
								only
								label="Undo"
								icon={Undo2}
								kind="quiet"
								disabled={!canUndo}
								onPress={() => run(() => projects.step(id, revision, "undo"))}
							/>
							<Button
								only
								label="Redo"
								icon={Redo2}
								kind="quiet"
								disabled={!canRedo}
								onPress={() => run(() => projects.step(id, revision, "redo"))}
							/>
							<Button
								only
								icon={Eye}
								label="Hold to compare original"
								selected={before}
								kind="quiet"
								onPressIn={() => setBefore(true)}
								onPressOut={() => setBefore(false)}
								onPress={() => {}}
							/>
							<Button
								only
								label="Project options"
								icon={Ellipsis}
								selected={projectSheet}
								kind="quiet"
								disabled={busy}
								onPress={() => setProjectSheet((v) => !v)}
							/>
							<Button
								compact
								kind="primary"
								label="Export"
								icon={Download}
								disabled={busy}
								onPress={() =>
									proposal || draft.current
										? Alert.alert(
												"Apply your preview first",
												"Choose Apply or Cancel before exporting.",
											)
										: setExporting(true)
								}
							/>
						</View>
					</View>
				)}

				<View
					style={{
						flex: 1,
						backgroundColor: palette.canvas,
						paddingHorizontal: immersed ? 0 : space[1],
						paddingVertical: immersed ? 0 : space[1],
					}}
				>
					<Preview
						session={session}
						item={proposal ? { ...item, document: proposal } : item}
						cropRef={cropPreview}
						guides={!!proposal && tool === "Layouts"}
						before={before}
						slot={slot}
						floating={tool === "Text" && !before ? activeText : undefined}
						interactive={!draggingOverlay}
						onTapCanvas={toggleImmersed}
						onZoomChange={setZoomed}
						resetZoomRef={resetZoom}
						draftRef={surface}
					/>
					{tool === "Shapes" && !before && (
						<DragText doc={page} id={textId} change={show} />
					)}
					{tool === "Text" && !before && (
						<DragText doc={page} id={activeText} change={show} />
					)}
					<StatusPill
						display={status}
						pending={!!proposal}
						busy={busy}
						before={before}
					/>
					{zoomed && !immersed && (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Reset zoom"
							onPress={() => {
								haptic("select");
								resetZoom.current?.();
							}}
							style={{
								position: "absolute",
								top: space[3],
								right: space[3],
								backgroundColor: "#141414DD",
								borderWidth: 1,
								borderColor: palette.divider,
								borderRadius: radius.pill,
								paddingHorizontal: space[3],
								paddingVertical: space[1] + 2,
								minHeight: 36,
								justifyContent: "center",
							}}
						>
							<Text style={[s.label, { color: palette.text }]}>Fit</Text>
						</Pressable>
					)}
				</View>

				{!immersed && (
					<>
						<ScrollView
							pointerEvents={busy ? "none" : "auto"}
							key={projectSheet ? "project" : tool}
							style={{
								maxHeight: projectSheet
									? 240
									: tool === "Shapes" ||
											tool === "Crop" ||
											tool === "Layouts" ||
											tool === "Looks" ||
											tool === "Text"
										? expanded
											? "66%"
											: tool === "Shapes" || tool === "Text"
												? "44%"
												: "38%"
										: photos.length
											? 176
											: 128,
								flexGrow: 0,
								backgroundColor: palette.surface,
								borderTopWidth: 1,
								borderTopColor: palette.divider,
							}}
							keyboardShouldPersistTaps="handled"
							contentContainerStyle={{
								paddingHorizontal: space[4],
								paddingVertical: space[3],
								gap: space[2],
							}}
						>
							{projectSheet ? (
								<View style={{ gap: space[3] }}>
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
													setProjectSheet(false);
													select("Adjust");
													return copy;
												})
											}
										/>
									</View>
									<View style={s.row}>
										<Button
											grow
											label="History"
											icon={History}
											onPress={openHistory}
										/>
										<Button
											grow
											label="Trash"
											kind="danger"
											icon={Trash2}
											onPress={remove}
										/>
									</View>
								</View>
							) : (
								<>
									{photos.length > 0 &&
										(tool === "Adjust" ||
											tool === "Effects" ||
											tool === "Looks") && (
											<ScrollView
												horizontal
												showsHorizontalScrollIndicator={false}
												contentContainerStyle={{ gap: space[2] }}
												style={{ marginBottom: space[1] }}
											>
												{photos.map((_, i) => (
													<Button
														key={doc.layers[i]!.id}
														compact
														label={`Photo ${i + 1}`}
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
													compact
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

									{tool === "Adjust" && (
										<Adjust
											key={slot}
											preview={preview}
											recipe={photo.recipe}
											apply={adjust}
										/>
									)}

									{tool === "Effects" && (
										<Effects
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
												label="Frame photo in Layouts"
												onPress={() => switchTo("Layouts")}
											/>
										) : (
											<Crop recipe={photo.recipe} apply={adjust} />
										))}

									{tool === "Layouts" && photos.length < 6 && (
										<Button label="Add photos for collage" onPress={append} />
									)}

									{tool === "Layouts" && photos.length > 0 && (
										<Layouts
											key={revision}
											session={session}
											item={item}
											preview={show}
											apply={commit}
											cancel={() => switchTo("Adjust")}
										/>
									)}

									{(tool === "Looks" ||
										(tool === "Layouts" && !photos.length)) && (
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
								</>
							)}
						</ScrollView>

						<View
							style={{
								backgroundColor: palette.bg,
								borderTopWidth: 1,
								borderTopColor: palette.surface,
								paddingVertical: space[1],
							}}
						>
							<ScrollView
								horizontal
								showsHorizontalScrollIndicator={false}
								contentContainerStyle={{
									flexGrow: 1,
									paddingHorizontal: space[2],
									gap: space[1],
								}}
							>
								{visibleTools.map(([label, Icon]) => {
									const active = !projectSheet && tool === label;
									const color = active ? palette.text : palette.secondary;
									return (
										<Pressable
											key={label}
											accessibilityRole="tab"
											accessibilityState={{ selected: active }}
											accessibilityLabel={label}
											onPress={() => {
												haptic("select");
												switchTo(label);
											}}
											style={({ pressed }) => ({
												alignItems: "center",
												flex: 1,
												gap: space[1],
												minHeight: 52,
												minWidth: 64,
												paddingHorizontal: space[2],
												justifyContent: "center",
												borderRadius: radius.sm,
												backgroundColor: pressed
													? palette.active
													: "transparent",
												opacity: pressed ? 0.78 : 1,
												transform: [
													{ scale: pressed && !reduced ? 0.96 : 1 },
												],
											})}
										>
											<Icon
												color={color}
												size={20}
												strokeWidth={active ? 2 : 1.6}
											/>
											<Text
												style={[
													s.body,
													{
														color,
														fontSize: 11,
														lineHeight: 14,
														fontFamily: active ? "Bold" : "Geist",
													},
												]}
											>
												{label}
											</Text>
											<View
												style={{
													width: 16,
													height: 2,
													borderRadius: 1,
													backgroundColor: active
														? palette.text
														: "transparent",
												}}
											/>
										</Pressable>
									);
								})}
							</ScrollView>
						</View>
					</>
				)}
			</View>
		</KeyboardAvoidingView>
	);
}
