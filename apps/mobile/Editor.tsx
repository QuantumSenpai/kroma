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
const { default: Slider } =
	require("@react-native-community/slider") as typeof import("@react-native-community/slider");
import {
	Blend,
	Check,
	ChevronLeft,
	Copy,
	Crop as CropIcon,
	Download,
	Ellipsis,
	Eye,
	Grid2x2,
	History,
	ImagePlus,
	Layers as LayersIcon,
	Lock,
	Maximize2,
	Minimize2,
	PanelsTopLeft,
	Redo2,
	Shapes as ShapesIcon,
	SlidersHorizontal,
	Sparkles,
	Trash2,
	Type,
	Undo2,
	Unlock,
	Wand2,
} from "lucide-react-native";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import type { Projects, State } from "../../packages/offline/projects.ts";
import type { Project } from "../../packages/offline/workspace.ts";
import { CanvasOverlay } from "./CanvasOverlay.tsx";
import { gradeSlot, slots } from "./collage.ts";
import { isTemplateScene, withGrade } from "./designs.ts";
import { resolveDraftForExport } from "./draftLifecycle.ts";
import { ExportScreen } from "./ExportScreen.tsx";
import {
	fontPrefs,
	recordRecentFont,
	toggleFavouriteFont,
	type FontPreferences,
} from "./fonts.ts";
import { Gallery } from "./Gallery.tsx";
import { pickOverlayImage, pickPhoto } from "./import.ts";
import { LayersSheet } from "./LayersSheet.tsx";
import { Layouts, PhotoFrames } from "./Layouts.tsx";
import { Lettering, Shapes } from "./Lettering.tsx";
import { screenToDoc, type ViewportState } from "./placement.ts";
import { Preview } from "./Preview.tsx";
import {
	availableEditorTools,
	history,
	media,
	type EditorTool,
	type Format,
} from "./project.ts";
import {
	addImageLayer,
	addShapeLayer,
	addTextLayer,
	canDeleteLayer,
	deleteLayer,
	duplicateLayer,
	hitTestLayer,
	setLayerOpacity,
	toggleLayerLock,
} from "./sceneOps.ts";
import { Adjust, Crop, Effects, Enhance } from "./Tools.tsx";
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
	["Text", Type],
	["Shapes", ShapesIcon],
	["Elements", ImagePlus],
	["Layouts", PanelsTopLeft],
	["Collage", Grid2x2],
	["Enhance", Wand2],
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
				{before ? "Original" : busy ? "Saving" : "Editing"}
			</Text>
		</View>
	);
}

const emptyFontPrefs: FontPreferences = {
	recents: [],
	favourites: [],
	imported: [],
};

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
	const [exporting, setExporting] = useState<State | null>(null);
	const [projectSheet, setProjectSheet] = useState(false);
	const [layersOpen, setLayersOpen] = useState(false);
	const [fullscreen, setFullscreen] = useState(false);
	const [zoomed, setZoomed] = useState(false);
	const [viewport, setViewport] = useState<ViewportState>({
		zoom: 1,
		panX: 0,
		panY: 0,
	});
	const [activeGesture, setActiveGesture] = useState(false);
	const [toast, setToast] = useState<{ label: string; undoable: boolean }>();
	const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const draftRecipeRef = useRef<PhotoRecipe | undefined>(undefined);
	const status = useRef<(value: boolean) => void>(null);
	const cropPreview = useRef<((page?: Project) => void) | null>(null);
	const surface = useRef<((p?: PhotoRecipe) => void) | null>(null);
	const flushDraft = useRef<(() => PhotoRecipe | undefined) | null>(null);
	const resetZoom = useRef<(() => void) | null>(null);
	const actionGuard = useRef(false);

	const showToast = useCallback((label: string, undoable = false) => {
		if (toastTimer.current) clearTimeout(toastTimer.current);
		setToast({ label, undoable });
		toastTimer.current = setTimeout(() => setToast(undefined), undoable ? 4800 : 1800);
	}, []);

	useEffect(() => {
		return () => {
			if (toastTimer.current) clearTimeout(toastTimer.current);
		};
	}, []);

	const preview = useCallback((next?: PhotoRecipe) => {
		cropPreview.current?.();
		surface.current?.(next);
		const hadDraft = !!draftRecipeRef.current;
		draftRecipeRef.current = next;
		if (!!next !== hadDraft) {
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
	const [selectedId, setSelectedId] = useState("");
	const [textTabHint, setTextTabHint] = useState<"Edit" | undefined>();
	const [proposal, show] = useState<Project>();
	const [expanded, expand] = useState(false);
	const [revisions, setRevisions] = useState<State[]>();
	const [fontPreferences, setFontPreferences] =
		useState<FontPreferences>(emptyFontPrefs);
	const [recentColors, setRecentColors] = useState<string[]>([
		"#ffffff",
		"#0a0a0a",
	]);

	const { id, revision, document: doc } = item;
	const session = projects.s;

	useEffect(() => {
		let live = true;
		fontPrefs(session)
			.then((prefs) => {
				if (live) setFontPreferences(prefs);
			})
			.catch(() => {});
		return () => {
			live = false;
		};
	}, [session]);

	const visibleToolNames = useMemo(() => availableEditorTools(doc), [doc]);
	const visibleTools = useMemo(
		() => allTools.filter(([t]) => visibleToolNames.includes(t)),
		[visibleToolNames],
	);

	const run = useCallback(
		async (task: () => Promise<State | void>) => {
			if (actionGuard.current) return;
			actionGuard.current = true;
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
					tool === "Layouts" || tool === "Collage"
						? "Check the selected photos and free space, or use shorter text. Your saved version is safe."
						: "Check the photo and available space. Your last saved version is safe.",
				);
			} finally {
				preview(undefined);
				actionGuard.current = false;
				setBusy(false);
			}
		},
		[change, preview, tool],
	);

	const commitDoc = useCallback(
		(nextDoc: Project, nextTool?: EditorTool, confirmation?: string) => {
			run(async () => {
				const next = await projects.update(id, revision, nextDoc);
				if (nextTool) select(nextTool);
				if (confirmation) showToast(confirmation);
				return next;
			});
		},
		[run, projects, id, revision, showToast],
	);

	const switchTo = useCallback(
		(t: EditorTool) => {
			setProjectSheet(false);
			setLayersOpen(false);
			setBefore(false);
			setTextTabHint(undefined);
			preview(undefined);
			if (t !== tool) {
				// Auto-commit valid canvas/text/shape edits on tool switch so work isn't lost.
				if (
					proposal &&
					(tool === "Text" || tool === "Shapes" || tool === "Elements")
				) {
					const resolved = resolveDraftForExport({
						saved: doc,
						proposal,
						slot: photoIndex,
						isCollage: slots(doc).length > 0,
					});
					if (resolved.status === "commit") {
						commitDoc(resolved.document, t);
						expand(false);
						return;
					}
				}
				show(undefined);
			}
			select(t);
			expand(false);
		},
		[preview, tool, proposal, doc, photoIndex, commitDoc],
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
		if (layersOpen) setLayersOpen(false);
		else if (fullscreen) setFullscreen(false);
		else if (projectSheet) setProjectSheet(false);
		else if (exporting) setExporting(null);
		else if (revisions) setRevisions(undefined);
		else if (proposal) show(undefined);
		else if (tool !== "Adjust") switchTo("Adjust");
		else close();
	}, [
		busy,
		preview,
		layersOpen,
		fullscreen,
		projectSheet,
		exporting,
		revisions,
		proposal,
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

	const onUseColor = useCallback((hex: string) => {
		setRecentColors((prev) => [
			hex,
			...prev.filter((c) => c.toLowerCase() !== hex.toLowerCase()),
		].slice(0, 8));
	}, []);

	const onRecordFont = useCallback(
		(key: string) => {
			recordRecentFont(session, key)
				.then(setFontPreferences)
				.catch(() => {});
		},
		[session],
	);

	const onToggleFavFont = useCallback(
		(key: string) => {
			toggleFavouriteFont(session, key)
				.then(setFontPreferences)
				.catch(() => {});
		},
		[session],
	);

	const photos = slots(doc);
	const slot = photos[photoIndex] ? photoIndex : 0;
	const photo = photos[slot] ?? media(doc);
	const page = proposal ?? doc;

	// Authoritative immediate export: flushes active animation-frame drafts, validates and
	// atomically commits unambiguous valid changes as one undoable revision before exporting.
	const openExport = useCallback(async () => {
		if (busy || actionGuard.current) return;
		actionGuard.current = true;
		setBefore(false);
		setLayersOpen(false);
		setProjectSheet(false);
		try {
			const flushed = flushDraft.current?.() ?? draftRecipeRef.current;
			const resolved = resolveDraftForExport({
				saved: doc,
				proposal,
				recipeDraft: flushed,
				slot,
				isCollage: photos.length > 0,
			});
			if (resolved.status === "invalid") {
				Alert.alert("Cannot export yet", resolved.reason);
				return;
			}
			if (resolved.status === "unchanged") {
				preview(undefined);
				setExporting(item);
				return;
			}
			setBusy(true);
			const next = await projects.update(id, revision, resolved.document);
			show(undefined);
			preview(undefined);
			change(next);
			setExporting(next);
		} catch {
			Alert.alert(
				"Could not prepare export",
				"Check free storage and try again. Your edits are still intact.",
			);
		} finally {
			setBusy(false);
			actionGuard.current = false;
		}
	}, [busy, doc, proposal, slot, photos.length, preview, item, projects, id, revision, change]);

	const handleTapCanvas = useCallback(
		(pt?: { x: number; y: number; areaWidth: number; areaHeight: number }) => {
			if (before) return;
			if (pt && page.scene && page.canvas) {
				const docPt = screenToDoc(
					pt.x,
					pt.y,
					pt.areaWidth,
					pt.areaHeight,
					page.canvas.width,
					page.canvas.height,
					viewport,
				);
				const hitId = hitTestLayer(page, docPt.x, docPt.y);
				if (hitId) {
					haptic("select");
					setSelectedId(hitId);
					if (!fullscreen) {
						const hitLayer = page.layers.find((l) => l.id === hitId);
						const hitNode = page.scene.nodes.find((n) => n.id === hitId);
						if (hitLayer?.content.kind === "text") select("Text");
						else if (hitLayer?.content.kind === "media") select("Elements");
						else if (
							hitNode &&
							hitNode.paint.kind !== "layer" &&
							hitNode.paint.kind !== "group" &&
							hitNode.paint.kind !== "texture"
						)
							select("Shapes");
					}
					return;
				}
			}
			if (selectedId) {
				setSelectedId("");
			} else if (!fullscreen) {
				setFullscreen(true);
			}
		},
		[before, page, viewport, fullscreen, selectedId],
	);

	const handleAddText = useCallback(() => {
		const { doc: next, id: newId } = addTextLayer(page, () => session.uuid());
		setSelectedId(newId);
		setTextTabHint("Edit");
		setLayersOpen(false);
		if (!fullscreen) select("Text");
		commitDoc(next);
	}, [page, session, fullscreen, commitDoc]);

	const handleAddShape = useCallback(() => {
		const { doc: next, id: newId } = addShapeLayer(
			page,
			() => session.uuid(),
			"rounded",
		);
		setSelectedId(newId);
		setLayersOpen(false);
		if (!fullscreen) select("Shapes");
		commitDoc(next);
	}, [page, session, fullscreen, commitDoc]);

	const handleAddImageLayer = useCallback(() => {
		setLayersOpen(false);
		run(async () => {
			const picked = await pickOverlayImage(
				session,
				new AbortController().signal,
			);
			if (!picked) return;
			const { doc: next, id: newId } = addImageLayer(
				page,
				() => session.uuid(),
				picked.assetId,
				picked.width,
				picked.height,
			);
			setSelectedId(newId);
			if (!fullscreen) select("Elements");
			return projects.update(id, revision, next);
		});
	}, [run, session, page, fullscreen, projects, id, revision]);

	const handleDoubleTapTextDelete = useCallback(
		(targetId: string) => {
			const next = deleteLayer(page, targetId);
			if (!next) return;
			haptic("confirm");
			setSelectedId("");
			run(async () => {
				const saved = await projects.update(id, revision, next);
				showToast("Text deleted", true);
				return saved;
			});
		},
		[page, run, projects, id, revision, showToast],
	);

	const handleDeleteLayer = useCallback(
		(targetId: string) => {
			if (!canDeleteLayer(page, targetId)) {
				Alert.alert(
					"Base photo required",
					"Keep at least one photograph layer in the project.",
				);
				return;
			}
			const next = deleteLayer(page, targetId);
			if (!next) return;
			haptic("confirm");
			if (selectedId === targetId) setSelectedId("");
			run(async () => {
				const saved = await projects.update(id, revision, next);
				showToast("Layer deleted", true);
				return saved;
			});
		},
		[page, selectedId, run, projects, id, revision, showToast],
	);

	const handleDuplicateLayer = useCallback(
		(targetId: string) => {
			const dup = duplicateLayer(page, targetId, () => session.uuid());
			if (!dup) return;
			haptic("select");
			setSelectedId(dup.id);
			commitDoc(dup.doc);
		},
		[page, session, commitDoc],
	);

	const handleToggleLock = useCallback(
		(targetId: string) => {
			const next = toggleLayerLock(page, targetId);
			haptic("select");
			commitDoc(next);
		},
		[page, commitDoc],
	);

	if (exporting)
		return (
			<ExportScreen
				session={session}
				item={exporting}
				format={format}
				back={() => setExporting(null)}
			/>
		);

	if (revisions)
		return (
			<View style={s.page}>
				<Header name="History" back={back} />
				<ScrollView
					keyboardShouldPersistTaps="handled"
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
											setSelectedId("");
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

	const activeText =
		page.layers.find((l) => l.id === selectedId && l.content.kind === "text")
			?.id ??
		page.layers.find((l) => l.content.kind === "text")?.id ??
		"";
	const selectedNode = page.scene?.nodes.find((n) => n.id === selectedId);
	const selectedLayer = page.layers.find((l) => l.id === selectedId);
	const canSelectOverlay = !!page.scene && !before;

	function appendCollagePhotos() {
		const open = () =>
			run(async () => {
				const next = await pickPhoto(
					session,
					() => {},
					new AbortController().signal,
					item,
				);
				if (next) {
					setSelectedId("");
					select("Collage");
				}
				return next;
			});
		if (doc.scene && !photos.length)
			Alert.alert(
				"Create a collage?",
				"Your photo keeps its color edits. Current layout and overlays will reset, and Undo restores this version.",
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

	function removeProject() {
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

	const canUndo = !busy && stack?.item === item && stack.undo;
	const canRedo = !busy && stack?.item === item && stack.redo;

	const runUndo = () => {
		setToast(undefined);
		show(undefined);
		run(() => projects.step(id, revision, "undo"));
	};
	const runRedo = () => {
		setToast(undefined);
		show(undefined);
		run(() => projects.step(id, revision, "redo"));
	};

	return (
		<KeyboardAvoidingView
			style={{ flex: 1, backgroundColor: palette.canvas }}
			behavior="padding"
		>
			<View style={{ flex: 1, backgroundColor: palette.canvas }}>
				{!fullscreen && (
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
						<ScrollView
							keyboardShouldPersistTaps="handled"
							horizontal
							showsHorizontalScrollIndicator={false}
							contentContainerStyle={{
								alignItems: "center",
								gap: space[1],
								marginLeft: "auto",
							}}
						>
							<Button
								only
								label="Undo"
								icon={Undo2}
								kind="quiet"
								disabled={!canUndo}
								onPress={runUndo}
							/>
							<Button
								only
								label="Redo"
								icon={Redo2}
								kind="quiet"
								disabled={!canRedo}
								onPress={runRedo}
							/>
							<Button
								only
								label="Fullscreen"
								icon={Maximize2}
								kind="quiet"
								onPress={() => {
									haptic("select");
									setLayersOpen(false);
									setProjectSheet(false);
									setFullscreen(true);
								}}
							/>
							<Button
								only
								label="Layers"
								icon={LayersIcon}
								selected={layersOpen}
								kind="quiet"
								onPress={() => {
									haptic("select");
									setProjectSheet(false);
									setLayersOpen((v) => !v);
								}}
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
								onPress={() => {
									setLayersOpen(false);
									setProjectSheet((v) => !v);
								}}
							/>
							<Button
								compact
								kind="primary"
								label="Export"
								icon={Download}
								disabled={busy}
								onPress={openExport}
							/>
						</ScrollView>
					</View>
				)}

				<View
					style={{
						flex: 1,
						backgroundColor: palette.canvas,
						paddingHorizontal: fullscreen ? 0 : space[1],
						paddingVertical: fullscreen ? 0 : space[1],
					}}
				>
					<Preview
						session={session}
						item={proposal ? { ...item, document: proposal } : item}
						cropRef={cropPreview}
						guides={!!proposal && (tool === "Layouts" || tool === "Collage")}
						before={before}
						slot={slot}
						floating={activeGesture && selectedId ? selectedId : undefined}
						interactive={!activeGesture}
						onTapCanvas={handleTapCanvas}
						onZoomChange={setZoomed}
						onViewportChange={setViewport}
						resetZoomRef={resetZoom}
						draftRef={surface}
						flushDraftRef={flushDraft}
					/>

					{canSelectOverlay && selectedId && (
						<CanvasOverlay
							key={selectedId}
							session={session}
							doc={page}
							selectedId={selectedId}
							viewport={viewport}
							onActiveGesture={setActiveGesture}
							onCommit={commitDoc}
							onDoubleTapTextDelete={handleDoubleTapTextDelete}
							onEditText={(tid) => {
								setSelectedId(tid);
								setTextTabHint("Edit");
								setFullscreen(false);
								select("Text");
							}}
							onLock={handleToggleLock}
							onDuplicate={handleDuplicateLayer}
							onDelete={handleDeleteLayer}
						/>
					)}

					<StatusPill
						display={status}
						pending={!!proposal}
						busy={busy}
						before={before}
					/>

					{fullscreen && (
						<View
							style={{
								position: "absolute",
								top: space[3],
								right: space[3],
								left: space[3],
								flexDirection: "row",
								justifyContent: "space-between",
								alignItems: "center",
								pointerEvents: "box-none",
							}}
						>
							<View
								style={{
									flexDirection: "row",
									gap: space[1],
									backgroundColor: "#0A0A0ADD",
									borderRadius: radius.md,
									borderWidth: 1,
									borderColor: palette.divider,
									padding: space[1],
								}}
							>
								<Button
									only
									icon={Undo2}
									label="Undo"
									kind="quiet"
									disabled={!canUndo}
									onPress={runUndo}
								/>
								<Button
									only
									icon={Redo2}
									label="Redo"
									kind="quiet"
									disabled={!canRedo}
									onPress={runRedo}
								/>
								<Button
									only
									icon={LayersIcon}
									label="Layers"
									selected={layersOpen}
									kind="quiet"
									onPress={() => setLayersOpen((v) => !v)}
								/>
								{selectedNode && (
									<Button
										only
										icon={selectedNode.locked ? Lock : Unlock}
										label={selectedNode.locked ? "Unlock" : "Lock"}
										selected={!!selectedNode.locked}
										kind="quiet"
										onPress={() => handleToggleLock(selectedNode.id)}
									/>
								)}
							</View>
							<View
								style={{
									flexDirection: "row",
									gap: space[1],
									backgroundColor: "#0A0A0ADD",
									borderRadius: radius.md,
									borderWidth: 1,
									borderColor: palette.divider,
									padding: space[1],
								}}
							>
								{proposal && (
									<Button
										compact
										kind="primary"
										icon={Check}
										label="Done"
										onPress={() => commitDoc(proposal)}
									/>
								)}
								<Button
									only
									icon={Minimize2}
									label="Exit fullscreen"
									kind="quiet"
									onPress={() => setFullscreen(false)}
								/>
							</View>
						</View>
					)}

					{zoomed && !fullscreen && (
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

					{toast && (
						<View
							style={{
								position: "absolute",
								bottom: space[3],
								alignSelf: "center",
								flexDirection: "row",
								alignItems: "center",
								gap: space[3],
								backgroundColor: "#141414EE",
								borderWidth: 1,
								borderColor: palette.divider,
								borderRadius: radius.md,
								paddingLeft: space[4],
								paddingRight: space[2],
								paddingVertical: space[2],
							}}
						>
							<Text accessibilityLiveRegion="polite" style={s.body}>{toast.label}</Text>
							{toast.undoable && canUndo && (
								<Button
									compact
									kind="primary"
									label="Undo"
									onPress={runUndo}
								/>
							)}
						</View>
					)}
				</View>

				{layersOpen && (
					<View
						style={{
							maxHeight: fullscreen ? "62%" : "52%",
							backgroundColor: palette.surface,
							borderTopWidth: 1,
							borderTopColor: palette.divider,
						}}
					>
						<LayersSheet
							doc={page}
							selectedId={selectedId}
							onSelect={(lid) => {
								setSelectedId(lid);
								const target = page.layers.find((l) => l.id === lid);
								const tNode = page.scene?.nodes.find((n) => n.id === lid);
								if (!fullscreen) {
									if (target?.content.kind === "text") select("Text");
									else if (
										tNode &&
										tNode.paint.kind !== "layer" &&
										tNode.paint.kind !== "texture" &&
										tNode.paint.kind !== "group"
									)
										select("Shapes");
									else if (target?.content.kind === "media") select("Elements");
								}
							}}
							onChange={(nextDoc) => commitDoc(nextDoc)}
							onDuplicate={handleDuplicateLayer}
							onDelete={handleDeleteLayer}
							onAddText={handleAddText}
							onAddShape={handleAddShape}
							onAddImage={handleAddImageLayer}
							onClose={() => setLayersOpen(false)}
						/>
					</View>
				)}

				{!fullscreen && !layersOpen && (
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
											tool === "Collage" ||
											tool === "Looks" ||
											tool === "Text"
										? expanded
											? "66%"
											: tool === "Shapes" || tool === "Text" || tool === "Collage"
												? "46%"
												: "40%"
										: tool === "Enhance"
											? 236
											: photos.length
												? 176
												: 136,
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
											onPress={removeProject}
										/>
									</View>
								</View>
							) : (
								<>
									{photos.length > 0 &&
										(tool === "Adjust" ||
											tool === "Effects" ||
											tool === "Looks" ||
											tool === "Enhance") && (
											<ScrollView
												keyboardShouldPersistTaps="handled"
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

									{tool === "Enhance" && (
										<Enhance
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
												save={() => commitDoc(page, "Adjust")}
												cancel={() => switchTo("Adjust")}
											/>
										) : isTemplateScene(doc) ? (
											<Button
												label="Adjust photo framing in Layouts"
												onPress={() => switchTo("Layouts")}
											/>
										) : (
											<Crop recipe={photo.recipe} apply={adjust} />
										))}

									{tool === "Collage" &&
										(photos.length > 0 ? (
											<Layouts
												key={revision}
												session={session}
												item={item}
												preview={show}
												apply={(next) => commitDoc(next)}
												cancel={() => switchTo("Adjust")}
												onAddPhotos={
													photos.length < 6 ? appendCollagePhotos : undefined
												}
											/>
										) : (
											<View style={{ gap: space[2], paddingVertical: space[1] }}>
												<Text style={s.note}>
													Combine 2 to 6 photographs into customizable grids,
													polaroids, editorial spreads or freeform layouts.
												</Text>
												<Button
													kind="primary"
													icon={ImagePlus}
													label="Add photos for collage"
													onPress={appendCollagePhotos}
												/>
											</View>
										))}

									{(tool === "Looks" || tool === "Layouts") && (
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
											apply={(next) =>
												commitDoc(next, undefined, tool === "Layouts"
													? "Template applied · Tap text to edit"
													: "Look applied")
											}
										/>
									)}

									{tool === "Text" && (
										<Lettering
											key={activeText + revision}
											doc={page}
											id={activeText}
											session={session}
											fontPreferences={fontPreferences}
											recentColors={recentColors}
											initialTab={textTabHint}
											onFontPrefsChange={setFontPreferences}
											onUseColor={onUseColor}
											onRecordFont={onRecordFont}
											onToggleFavFont={onToggleFavFont}
											change={show}
											select={setSelectedId}
											save={() => commitDoc(page, undefined, "Text saved")}
											cancel={() => {
												show(undefined);
												select("Adjust");
											}}
										/>
									)}

									{tool === "Shapes" && (
										<Shapes
											doc={page}
											id={selectedId}
											recentColors={recentColors}
											onUseColor={onUseColor}
											select={setSelectedId}
											change={show}
											save={() => commitDoc(page, undefined, "Shape saved")}
											cancel={() => {
												show(undefined);
												select("Adjust");
											}}
											uuid={() => session.uuid()}
										/>
									)}

									{tool === "Elements" && (
										<View style={{ gap: space[3] }}>
											<View style={s.row}>
												<Button
													grow
													kind="primary"
													icon={ImagePlus}
													label="Import image / PNG"
													onPress={handleAddImageLayer}
												/>
												<Button
													compact
													icon={LayersIcon}
													label="Layers"
													onPress={() => setLayersOpen(true)}
												/>
											</View>
											{selectedNode && selectedLayer?.content.kind === "media" ? (
												<View style={{ gap: space[2] }}>
													<View style={s.row}>
														<Text style={[s.label, { width: 64 }]}>
															Opacity
														</Text>
														<Slider
															style={{ flex: 1, height: 42 }}
															accessibilityLabel="Layer opacity"
															minimumValue={0.05}
															maximumValue={1}
															step={0.02}
															value={selectedNode.opacity ?? 1}
															onValueChange={(v) =>
																show(
																	setLayerOpacity(page, selectedNode.id, v),
																)
															}
															onSlidingComplete={(v) =>
																commitDoc(
																	setLayerOpacity(page, selectedNode.id, v),
																)
															}
															thumbTintColor={palette.text}
															minimumTrackTintColor={palette.text}
															maximumTrackTintColor={palette.divider}
														/>
														<Text
															style={[s.label, { width: 38, textAlign: "right" }]}
														>
															{Math.round((selectedNode.opacity ?? 1) * 100)}%
														</Text>
													</View>
													<View style={s.row}>
														<Button
															grow
															compact
															icon={selectedNode.locked ? Lock : Unlock}
															label={selectedNode.locked ? "Unlock" : "Lock"}
															onPress={() => handleToggleLock(selectedNode.id)}
														/>
														<Button
															grow
															compact
															icon={Copy}
															label="Duplicate"
															onPress={() =>
																handleDuplicateLayer(selectedNode.id)
															}
														/>
														{canDeleteLayer(page, selectedNode.id) && (
															<Button
																grow
																compact
																kind="danger"
																icon={Trash2}
																label="Delete"
																onPress={() =>
																	handleDeleteLayer(selectedNode.id)
																}
															/>
														)}
													</View>
												</View>
											) : (
												<Text style={s.note}>
													Import an additional photo or transparent PNG as a
													movable, resizable layer.
												</Text>
											)}
										</View>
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
								keyboardShouldPersistTaps="handled"
								horizontal
								showsHorizontalScrollIndicator={false}
								contentContainerStyle={{
									paddingHorizontal: space[2],
									gap: space[1],
								}}
							>
								{visibleTools.map(([t, Icon]) => {
									const active = !projectSheet && tool === t;
									return (
										<Pressable
											key={t}
											accessibilityRole="button"
											accessibilityState={{ selected: active }}
											accessibilityLabel={t}
											disabled={busy}
											onPress={() => {
												haptic("select");
												switchTo(t);
											}}
											style={({ pressed }) => ({
												minWidth: 60,
												minHeight: 54,
												paddingHorizontal: space[2],
												paddingVertical: space[1] + 2,
												borderRadius: radius.sm,
												alignItems: "center",
												justifyContent: "center",
												gap: 4,
												backgroundColor: active
													? palette.active
													: pressed
														? palette.surface
														: "transparent",
												opacity: busy ? 0.4 : pressed ? 0.78 : 1,
												transform: [
													{ scale: pressed && !reduced ? 0.96 : 1 },
												],
											})}
										>
											<Icon
												size={20}
												strokeWidth={active ? 2 : 1.7}
												color={active ? palette.text : palette.secondary}
											/>
											<Text
												numberOfLines={1}
												style={{
													fontFamily: active ? "Bold" : "Geist",
													fontSize: 11,
													lineHeight: 14,
													color: active ? palette.text : palette.secondary,
												}}
											>
												{t}
											</Text>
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
