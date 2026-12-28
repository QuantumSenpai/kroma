import { File, Paths } from "expo-file-system";
import { RotateCw } from "lucide-react-native";
import {
	memo,
	type Ref,
	useCallback,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	ActivityIndicator,
	Image,
	PanResponder,
	Pressable,
	Text,
	useWindowDimensions,
	View,
} from "react-native";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";
import { encodePng } from "../../packages/offline/encode-png.ts";
import { Projects, type State } from "../../packages/offline/projects.ts";
import type { Session } from "../../packages/offline/workspace.ts";
import { gradeSlot, slots } from "./collage.ts";
import { withGrade } from "./designs.ts";
import { adaptiveEdge, frameSpec } from "./frames.ts";
import { Surface, sourceSpec } from "./native.ts";
import type { ViewportState } from "./placement.ts";
import { pixels } from "./project.ts";
import { haptic, palette, styles as s, space } from "./ui.tsx";

type Props = {
	session: Session;
	item: State | { id: string; revision: number };
	before?: boolean;
	cropRef?: Ref<(page?: State["document"]) => void>;
	slot?: number;
	floating?: string;
	small?: boolean;
	contain?: boolean;
	guides?: boolean;
	cropRatio?: number;
	interactive?: boolean;
	onTapCanvas?: (point?: { x: number; y: number; areaWidth: number; areaHeight: number }) => void;
	onZoomChange?: (zoomed: boolean) => void;
	onViewportChange?: (viewport: ViewportState) => void;
	draftRef?: Ref<(value?: PhotoRecipe) => void>;
	flushDraftRef?: Ref<() => PhotoRecipe | undefined>;
	resetZoomRef?: Ref<() => void>;
};

export const Preview = memo(function Preview(props: Props) {
	const [attempt, retry] = useState(0);
	const handleRetry = useCallback(() => retry((n) => n + 1), []);
	return (
		<Frame
			key={`${props.session.id}-${props.item.id}-${attempt}`}
			{...props}
			onRetry={handleRetry}
		/>
	);
});

function Frame(props: Props & { onRetry: () => void }) {
	const {
		item,
		session,
		small,
		before,
		cropRatio,
		interactive = false,
		onTapCanvas,
		onZoomChange,
		onViewportChange,
		onRetry,
	} = props;
	const [crop, setCrop] = useState<State["document"]>();
	useImperativeHandle(props.cropRef, () => setCrop, []);
	const [draft, setDraft] = useState<PhotoRecipe>();
	const surface = useRef<{
		draft(value: string, revision: number): Promise<void>;
		viewport?(zoom: number, panX: number, panY: number): Promise<void>;
	}>(null);
	const [resolved, setResolved] = useState<State>();
	const [failed, fail] = useState(false);

	// Latest-wins rAF coalescing for rapid slider events.
	const raf = useRef<number | null>(null);
	const pendingDraft = useRef<PhotoRecipe | undefined>(undefined);
	const hasPending = useRef(false);

	useEffect(() => {
		return () => {
			if (raf.current !== null) cancelAnimationFrame(raf.current);
		};
	}, []);

	useEffect(() => {
		if ("document" in item) return;
		let live = true;
		fail(false);
		new Projects(session)
			.open(item.id)
			.then((state) => {
				if (live) setResolved(state);
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [session, item]);

	const state = "document" in item ? item : resolved;
	const photos = useMemo(() => (state ? slots(state.document) : []), [state]);
	const ids = useMemo(
		() => state?.document.layers.flatMap((l) =>
			l.content.kind === "media" ? [l.content.assetId] : [],
		) ?? [],
		[state],
	);
	const id = (before ? photos[props.slot ?? 0]?.assetId : undefined) ?? ids[0];
	const keys = useMemo(() => [...new Set(ids)].join(","), [ids]);
	const [sources, setSources] = useState<
		Record<string, Awaited<ReturnType<typeof sourceSpec>>>
	>({});

	useEffect(() => {
		if (!keys || !Surface) return;
		fail(false);
		let live = true;
		Promise.all(keys.split(",").map((key) => sourceSpec(session, key)))
			.then((rows) => {
				if (live)
					setSources(Object.fromEntries(rows.map((row) => [row.assetId, row])));
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [keys, session]);

	const source = id ? sources[id] : undefined;
	const [frame, setFrame] = useState({ width: 0, height: 0 });

	// Interactive pinch-to-zoom, pan and double-tap zoom/fit state (kept in refs for 60fps).
	const view = useRef({ zoom: 1, panX: 0, panY: 0 });
	const gesture = useRef({
		startZoom: 1,
		startPanX: 0,
		startPanY: 0,
		startDist: 0,
		moved: false,
		lastTap: 0,
		singleTapTimer: null as ReturnType<typeof setTimeout> | null,
	});
	const applyViewport = useCallback(
		(zoom: number, panX: number, panY: number) => {
			const clamped = Math.max(1, Math.min(4.5, zoom));
			const maxPanX = frame.width > 0 ? ((clamped - 1) * frame.width) / 2 : 600;
			const maxPanY =
				frame.height > 0 ? ((clamped - 1) * frame.height) / 2 : 600;
			const nextX =
				clamped <= 1.01 ? 0 : Math.max(-maxPanX, Math.min(maxPanX, panX));
			const nextY =
				clamped <= 1.01 ? 0 : Math.max(-maxPanY, Math.min(maxPanY, panY));
			const wasZoomed = view.current.zoom > 1.02;
			view.current = { zoom: clamped, panX: nextX, panY: nextY };
			surface.current?.viewport?.(clamped, nextX, nextY).catch(() => {});
			onViewportChange?.(view.current);
			const nowZoomed = clamped > 1.02;
			if (wasZoomed !== nowZoomed) onZoomChange?.(nowZoomed);
		},
		[frame.width, frame.height, onZoomChange, onViewportChange],
	);

	const resetZoom = useCallback(() => {
		applyViewport(1, 0, 0);
	}, [applyViewport]);
	useImperativeHandle(props.resetZoomRef, () => resetZoom, [resetZoom]);

	const panResponder = useMemo(() => {
		if (!interactive) return null;
		const dist = (touches: readonly { pageX: number; pageY: number }[]) => {
			const a = touches[0]!;
			const b = touches[1]!;
			return Math.hypot(b.pageX - a.pageX, b.pageY - a.pageY);
		};
		return PanResponder.create({
			onStartShouldSetPanResponder: () => interactive,
			onMoveShouldSetPanResponder: (_, g) =>
				interactive &&
				(g.numberActiveTouches >= 2 ||
					(view.current.zoom > 1.02 && Math.hypot(g.dx, g.dy) > 4)),
			onPanResponderGrant: (e) => {
				const touches = e.nativeEvent.touches;
				gesture.current.startZoom = view.current.zoom;
				gesture.current.startPanX = view.current.panX;
				gesture.current.startPanY = view.current.panY;
				gesture.current.moved = false;
				gesture.current.startDist = touches.length >= 2 ? dist(touches) : 0;
			},
			onPanResponderMove: (e, g) => {
				const touches = e.nativeEvent.touches;
				if (touches.length >= 2) {
					const currentDist = dist(touches);
					if (gesture.current.startDist <= 0) {
						gesture.current.startDist = currentDist;
						gesture.current.startZoom = view.current.zoom;
						gesture.current.startPanX = view.current.panX;
						gesture.current.startPanY = view.current.panY;
					} else {
						gesture.current.moved = true;
						const nextZoom =
							gesture.current.startZoom *
							(currentDist / gesture.current.startDist);
						applyViewport(
							nextZoom,
							gesture.current.startPanX + g.dx,
							gesture.current.startPanY + g.dy,
						);
					}
					return;
				}
				if (view.current.zoom > 1.02 && Math.hypot(g.dx, g.dy) > 3) {
					gesture.current.moved = true;
					applyViewport(
						view.current.zoom,
						gesture.current.startPanX + g.dx,
						gesture.current.startPanY + g.dy,
					);
				}
			},
			onPanResponderRelease: (e, g) => {
				if (gesture.current.moved || Math.hypot(g.dx, g.dy) > 8) return;
				const tapX = e.nativeEvent.locationX;
				const tapY = e.nativeEvent.locationY;
				const now = Date.now();
				if (now - gesture.current.lastTap < 270) {
					if (gesture.current.singleTapTimer) {
						clearTimeout(gesture.current.singleTapTimer);
						gesture.current.singleTapTimer = null;
					}
					gesture.current.lastTap = 0;
					haptic("select");
					if (view.current.zoom > 1.05) applyViewport(1, 0, 0);
					else applyViewport(2.4, 0, 0);
				} else {
					gesture.current.lastTap = now;
					if (onTapCanvas) {
						gesture.current.singleTapTimer = setTimeout(() => {
							gesture.current.singleTapTimer = null;
							onTapCanvas({
								x: tapX,
								y: tapY,
								areaWidth: frame.width,
								areaHeight: frame.height,
							});
						}, 270);
					}
				}
			},
		});
	}, [interactive, applyViewport, onTapCanvas, frame.width, frame.height]);

	useEffect(() => {
		return () => {
			if (gesture.current.singleTapTimer) {
				clearTimeout(gesture.current.singleTapTimer);
			}
		};
	}, []);

	const pushDraft = useCallback(
		(next?: PhotoRecipe) => {
			pendingDraft.current = next;
			hasPending.current = true;
			if (raf.current !== null) return;
			raf.current = requestAnimationFrame(() => {
				raf.current = null;
				if (!hasPending.current) return;
				hasPending.current = false;
				const value = pendingDraft.current;
				if (
					surface.current?.draft &&
					state &&
					!state.document.scene &&
					!before &&
					!draft &&
					(!value || frameSpec(state.document, false, value))
				) {
					surface.current
						.draft(value ? JSON.stringify(value) : "", state.revision)
						.catch(() => fail(true));
				} else {
					setDraft(value);
				}
			});
		},
		[state, before, draft],
	);
	useImperativeHandle(props.draftRef, () => pushDraft, [pushDraft]);
	useImperativeHandle(
		props.flushDraftRef,
		() => () => {
			if (raf.current !== null) {
				cancelAnimationFrame(raf.current);
				raf.current = null;
			}
			const latest = hasPending.current ? pendingDraft.current : draft;
			hasPending.current = false;
			return latest;
		},
		[draft],
	);

	const previewState = useMemo(() => {
		if (!state) return;
		if (crop) return { ...state, document: crop };
		if (!draft) return state;
		const document = photos.length
			? gradeSlot(state.document, props.slot ?? 0, draft)
			: withGrade(state.document, draft);
		return { ...state, document };
	}, [state, crop, draft, photos.length, props.slot]);
	const doc = previewState?.document;
	const spec = useMemo(() => doc && frameSpec(doc, before), [doc, before]);

	const allSourcesReady = !!(source && ids.every((k) => sources[k]));
	const specJson = useMemo(() => {
		if (!allSourcesReady || !source || !spec || !state) return "";
		const edge = adaptiveEdge({
			small,
			contain: props.contain,
			interactive: !!(draft || (crop && !before)),
		});
		return JSON.stringify({
			...source,
			sources: ids.length > 1 ? sources : undefined,
			...spec,
			nodes: props.floating
				? spec.nodes?.filter((n) => !("id" in n && n.id === props.floating))
				: spec.nodes,
			framing: !!crop && !before,
			revision: state.revision,
			small,
			edge,
			guides: props.guides ? state.document.scene?.pages[0]?.safe : undefined,
			cover: (!!small && !props.contain) || !!cropRatio,
		});
	}, [
		allSourcesReady,
		source,
		ids,
		sources,
		spec,
		props.floating,
		crop,
		before,
		state,
		small,
		props.contain,
		draft,
		props.guides,
		cropRatio,
	]);

	if (failed)
		return (
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Retry preview"
				onPress={onRetry}
				style={{
					flex: 1,
					alignItems: "center",
					justifyContent: "center",
					gap: space[2],
					padding: space[3],
				}}
			>
				<RotateCw size={small ? 18 : 22} color={palette.secondary} />
				<Text style={[s.note, { textAlign: "center" }]}>
					{small ? "Tap to retry" : "Preview unavailable · Tap to retry"}
				</Text>
			</Pressable>
		);
	if (!state)
		return (
			<View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
				<ActivityIndicator color={palette.secondary} />
			</View>
		);
	if (!Surface || !id || !spec || !doc)
		return (
			<Reference
				{...props}
				onRetry={onRetry}
				item={previewState ?? state}
				editing={!!(draft || crop) && !before}
			/>
		);

	return (
		<View
			{...(panResponder ? panResponder.panHandlers : undefined)}
			style={{
				flex: 1,
				alignItems: "center",
				justifyContent: "center",
				overflow: "hidden",
			}}
			onLayout={
				cropRatio || interactive
					? (e) => setFrame(e.nativeEvent.layout)
					: undefined
			}
		>
			{specJson ? (
				<Surface
					ref={surface}
					key={id}
					style={
						cropRatio
							? {
									width: Math.min(frame.width, frame.height * cropRatio),
									height: Math.min(frame.height, frame.width / cropRatio),
								}
							: { width: "100%", height: "100%" }
					}
					spec={specJson}
					onFailure={() => fail(true)}
				/>
			) : (
				<ActivityIndicator color={palette.secondary} />
			)}
		</View>
	);
}

function Reference({
	editing,
	session,
	item,
	before = false,
	small = false,
	cropRatio,
	onRetry,
}: {
	session: Session;
	item: State | { id: string; revision: number };
	before?: boolean;
	slot?: number;
	floating?: string;
	small?: boolean;
	cropRatio?: number;
	onRetry: () => void;
	editing: boolean;
}) {
	const [uri, setUri] = useState("");
	const [failed, fail] = useState(false);
	const [loading, setLoading] = useState(true);
	const [frame, setFrame] = useState({ width: 0, height: 0 });
	const screen = useWindowDimensions();
	const edge = adaptiveEdge({
		small,
		viewportEdge: screen.width,
		interactive: editing,
		pixelRatio: screen.scale,
	});
	useEffect(() => {
		const controller = new AbortController();
		const { signal } = controller;
		const file = new File(Paths.cache, "kroma-" + session.uuid() + ".png");
		let writing = false;
		function remove() {
			if (!writing && file.exists) file.delete();
		}
		async function load() {
			fail(false);
			setLoading(true);
			const state =
				"document" in item ? item : await new Projects(session).open(item.id);
			const data = await encodePng(
				await pixels(session, state.document, edge, signal, before),
				signal,
			);
			if (signal.aborted) return;
			session.valid();
			file.create({ overwrite: false });
			writing = true;
			try {
				await file.write(data);
			} finally {
				writing = false;
				if (signal.aborted) remove();
			}
			if (!signal.aborted) {
				session.valid();
				setUri(file.uri);
				setLoading(false);
			}
		}
		load().catch(() => {
			if (!signal.aborted) {
				fail(true);
				setLoading(false);
			}
		});
		return () => {
			controller.abort();
			remove();
		};
	}, [session, item, before, edge]);
	return (
		<View
			onLayout={cropRatio ? (e) => setFrame(e.nativeEvent.layout) : undefined}
			style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
		>
			{!!uri && !failed && (
				<Image
					source={{ uri }}
					resizeMode={small || cropRatio ? "cover" : "contain"}
					style={
						cropRatio
							? {
									width: Math.min(frame.width, frame.height * cropRatio),
									height: Math.min(frame.height, frame.width / cropRatio),
								}
							: { width: "100%", height: "100%" }
					}
				/>
			)}
			{loading && (
				<ActivityIndicator
					style={{ position: "absolute" }}
					color={palette.secondary}
				/>
			)}
			{failed && (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Retry preview"
					onPress={onRetry}
					style={{ alignItems: "center", gap: space[2] }}
				>
					<RotateCw size={small ? 18 : 22} color={palette.secondary} />
					<Text style={s.note}>{small ? "Retry" : "Preview unavailable"}</Text>
				</Pressable>
			)}
		</View>
	);
}
