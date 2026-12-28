import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, Text, View } from "react-native";
import {
	Copy,
	Lock,
	Move,
	Pencil,
	RotateCw,
	Trash2,
} from "lucide-react-native";
import type { SceneNode } from "../../packages/contracts/scene.ts";
import type { Project, Session } from "../../packages/offline/workspace.ts";
import { frameSpec } from "./frames.ts";
import { Surface, sourceSpec } from "./native.ts";
import { canvasMetrics, type ViewportState } from "./placement.ts";
import {
	canDeleteLayer,
	snapPosition,
	snapRotation,
	updateNode,
} from "./sceneOps.ts";
import { haptic, palette, radius, space, styles as s } from "./ui.tsx";

type LiveTransform = {
	x: number;
	y: number;
	width: number;
	height: number;
	rotation: number;
	size?: number;
	vertical?: number;
	horizontal?: number;
	snappedAngle?: number;
};

type Props = {
	session: Session;
	doc: Project;
	selectedId: string;
	viewport: ViewportState;
	onCommit: (next: Project) => void;
	onDoubleTapTextDelete: (id: string) => void;
	onEditText: (id: string) => void;
	onLock: (id: string) => void;
	onDuplicate: (id: string) => void;
	onDelete: (id: string) => void;
	onActiveGesture?: (active: boolean) => void;
};

function applyLiveToDoc(doc: Project, node: SceneNode, live: LiveTransform) {
	return updateNode(doc, node.id, (n) => {
		const next: SceneNode = {
			...n,
			x: Math.max(-8192, Math.min(8192, Math.round(live.x))),
			y: Math.max(-8192, Math.min(8192, Math.round(live.y))),
			width: Math.max(16, Math.round(live.width)),
			height: Math.max(16, Math.round(live.height)),
			rotation: live.rotation,
		};
		if (
			live.size !== undefined &&
			next.paint.kind === "layer" &&
			next.paint.type
		) {
			next.paint = {
				kind: "layer",
				type: {
					...next.paint.type,
					size: Math.max(8, Math.min(512, Math.round(live.size))),
				},
			};
		}
		return next;
	});
}

export function CanvasOverlay({
	session,
	doc,
	selectedId,
	viewport,
	onCommit,
	onDoubleTapTextDelete,
	onEditText,
	onLock,
	onDuplicate,
	onDelete,
	onActiveGesture,
}: Props) {
	const [area, setArea] = useState({ width: 0, height: 0 });
	const [live, setLive] = useState<LiveTransform>();
	const lastSnapRef = useRef("");
	const lastTapRef = useRef(0);

	const node = useMemo(
		() => doc.scene?.nodes.find((n) => n.id === selectedId),
		[doc.scene, selectedId],
	);

	const layer = useMemo(
		() => doc.layers.find((l) => l.id === selectedId),
		[doc.layers, selectedId],
	);

	const isText = !!(
		node?.paint.kind === "layer" &&
		node.paint.type &&
		layer?.content.kind === "text"
	);

	const canvas = doc.canvas;
	const metrics = useMemo(
		() =>
			canvas
				? canvasMetrics(
						area.width,
						area.height,
						canvas.width,
						canvas.height,
						viewport,
					)
				: { scale: 0, originX: 0, originY: 0, drawW: 0, drawH: 0 },
		[area.width, area.height, canvas, viewport],
	);

	const assetId = layer?.content.kind === "media" ? layer.content.assetId : undefined;
	const [source, setSource] = useState<Awaited<ReturnType<typeof sourceSpec>>>();
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		if (!assetId || !Surface) return;
		let current = true;
		sourceSpec(session, assetId)
			.then((result) => { if (current) setSource(result); })
			.catch(() => { if (current) setFailed(true); });
		return () => { current = false; };
	}, [assetId, session]);

	// Translation and rotation only move the surface. Rebuild pixels on resize.
	const target = useMemo(() =>
		Surface && frameSpec(doc)?.nodes?.find((n) => "id" in n && n.id === selectedId),
		[doc, selectedId],
	);
	const width = Math.max(1, Math.round(live?.width ?? 0));
	const height = Math.max(1, Math.round(live?.height ?? 0));
	const size = live?.size;
	const moving = !!live;
	const overlaySpec = useMemo(() => {
		if (!moving || failed || !target || (assetId && source?.assetId !== assetId)) return;
		return JSON.stringify({
			key: "overlay-" + selectedId,
			overlay: true,
			sources: assetId ? { [assetId]: source } : undefined,
			nodes: [{ ...target, assetId, x: 0, y: 0, rotation: 0, width, height,
				...(size === undefined ? {} : { size: Math.round(size) }) }],
			width, height,
			edge: Math.min(1200, Math.max(96, width, height)),
		});
	}, [moving, failed, target, assetId, source, selectedId, width, height, size]);
	const floating = !!overlaySpec;
	useEffect(() => {
		if (!floating) return;
		onActiveGesture?.(true);
		return () => onActiveGesture?.(false);
	}, [floating, onActiveGesture]);

	const triggerSnapHaptic = useCallback(
		(v?: number, h?: number, a?: number) => {
			const key = `${v ?? ""}|${h ?? ""}|${a ?? ""}`;
			if (key !== "||" && key !== lastSnapRef.current) {
				haptic("select");
			}
			lastSnapRef.current = key;
		},
		[],
	);

	// Body drag + double-tap text deletion responder
	const dragHandlers = useMemo(() => {
		if (!node || !canvas || metrics.scale <= 0 || node.locked) return null;
		const startSize =
			node.paint.kind === "layer" && node.paint.type
				? node.paint.type.size
				: undefined;
		let moved = false;
		let latest: LiveTransform | undefined;

		return PanResponder.create({
			onStartShouldSetPanResponder: () => true,
			onMoveShouldSetPanResponder: (_, g) => Math.hypot(g.dx, g.dy) > 3,
			onPanResponderGrant: () => {
				moved = false;
				latest = undefined;
				lastSnapRef.current = "";
			},
			onPanResponderMove: (_, g) => {
				if (g.numberActiveTouches > 1) return;
				if (!moved && Math.hypot(g.dx, g.dy) < 4) return;
				if (!moved) {
					moved = true;
				}
				const snapped = snapPosition(
					doc,
					node.id,
					node.x + g.dx / metrics.scale,
					node.y + g.dy / metrics.scale,
					node.width,
					node.height,
					node.rotation ?? 0,
					7 / metrics.scale,
				);
				triggerSnapHaptic(snapped.vertical, snapped.horizontal);
				latest = {
					x: snapped.x,
					y: snapped.y,
					width: node.width,
					height: node.height,
					rotation: node.rotation ?? 0,
					size: startSize,
					vertical: snapped.vertical,
					horizontal: snapped.horizontal,
				};
				setLive(latest);
			},
			onPanResponderTerminate: () => {
				setLive(undefined);
			},
			onPanResponderRelease: (_, g) => {
				setLive(undefined);
				if (moved && latest) {
					onCommit(applyLiveToDoc(doc, node, latest));
					return;
				}
				// Fast double-tap on unlocked text deletes it cleanly with instant Undo.
				if (isText && !node.locked && Math.hypot(g.dx, g.dy) < 8) {
					const now = Date.now();
					if (now - lastTapRef.current < 280) {
						lastTapRef.current = 0;
						haptic("confirm");
						onDoubleTapTextDelete(node.id);
					} else {
						lastTapRef.current = now;
					}
				}
			},
		});
	}, [
		node,
		canvas,
		metrics.scale,
		doc,
		isText,
		onCommit,
		onDoubleTapTextDelete,
		triggerSnapHaptic,
	]);

	// Dedicated corner resize handlers (proportional for text/images, free/proportional for shapes)
	const resizeHandlers = useMemo(() => {
		if (!node || !canvas || metrics.scale <= 0 || node.locked) return {};
		const corners = ["tl", "tr", "bl", "br"] as const;
		const startSize =
			node.paint.kind === "layer" && node.paint.type
				? node.paint.type.size
				: undefined;
		const proportional = node.paint.kind === "layer";
		const rad = ((node.rotation ?? 0) * Math.PI) / 180;
		const cos = Math.cos(rad);
		const sin = Math.sin(rad);

		const make = (corner: (typeof corners)[number]) => {
			let latest: LiveTransform | undefined;
			const sx = corner === "tl" || corner === "bl" ? -1 : 1;
			const sy = corner === "tl" || corner === "tr" ? -1 : 1;
			return PanResponder.create({
				onStartShouldSetPanResponder: () => true,
				onMoveShouldSetPanResponder: () => true,
				onPanResponderGrant: () => {
					latest = undefined;
					haptic("tap");
				},
				onPanResponderMove: (_, g) => {
					// Transform screen delta into rotated node local space
					const dxDoc = g.dx / metrics.scale;
					const dyDoc = g.dy / metrics.scale;
					const localDx = dxDoc * cos + dyDoc * sin;
					const localDy = dyDoc * cos - dxDoc * sin;

					let nextW = Math.max(36, node.width + sx * localDx);
					let nextH = Math.max(24, node.height + sy * localDy);
					let nextSize = startSize;

					if (proportional) {
						const ratio = Math.max(
							0.25,
							Math.min(
								4,
								Math.max(nextW / node.width, nextH / node.height),
							),
						);
						nextW = Math.max(36, Math.min(canvas.width * 1.5, node.width * ratio));
						nextH = Math.max(24, Math.min(canvas.height * 1.5, node.height * ratio));
						if (startSize !== undefined) {
							nextSize = Math.max(10, Math.min(512, startSize * ratio));
						}
					} else {
						nextW = Math.min(canvas.width * 1.5, nextW);
						nextH = Math.min(canvas.height * 1.5, nextH);
					}

					const dw = nextW - node.width;
					const dh = nextH - node.height;
					const shiftLocalX = sx < 0 ? -dw / 2 : dw / 2;
					const shiftLocalY = sy < 0 ? -dh / 2 : dh / 2;
					const worldShiftX = shiftLocalX * cos - shiftLocalY * sin;
					const worldShiftY = shiftLocalX * sin + shiftLocalY * cos;

					latest = {
						x: node.x + (node.width - nextW) / 2 + worldShiftX,
						y: node.y + (node.height - nextH) / 2 + worldShiftY,
						width: nextW,
						height: nextH,
						rotation: node.rotation ?? 0,
						size: nextSize,
					};
					setLive(latest);
				},
				onPanResponderTerminate: () => {
					setLive(undefined);
				},
				onPanResponderRelease: () => {
					setLive(undefined);
					if (latest) onCommit(applyLiveToDoc(doc, node, latest));
				},
			});
		};

		return {
			tl: make("tl"),
			tr: make("tr"),
			bl: make("bl"),
			br: make("br"),
		};
	}, [node, canvas, metrics.scale, doc, onCommit]);

	// Dedicated rotation handle responder
	const rotateHandlers = useMemo(() => {
		if (!node || !canvas || metrics.scale <= 0 || node.locked) return null;
		const angle = ((node.rotation ?? 0) * Math.PI) / 180;
		const radius = (node.height * metrics.scale) / 2 + 24;
		const x = (14 + space[3] / 2) * Math.cos(angle) - radius * Math.sin(angle);
		const y = (14 + space[3] / 2) * Math.sin(angle) + radius * Math.cos(angle);
		let latest: LiveTransform | undefined;
		return PanResponder.create({
			onStartShouldSetPanResponder: () => true,
			onMoveShouldSetPanResponder: () => true,
			onPanResponderGrant: () => {
				latest = undefined;
				haptic("tap");
				lastSnapRef.current = "";
			},
			onPanResponderMove: (_, g) => {
				const delta = Math.atan2(y + g.dy, x + g.dx) - Math.atan2(y, x);
				const raw = (node.rotation ?? 0) + delta * 180 / Math.PI;
				const snapped = snapRotation(raw);
				triggerSnapHaptic(undefined, undefined, snapped.snapped);
				latest = {
					x: node.x,
					y: node.y,
					width: node.width,
					height: node.height,
					rotation: snapped.rotation,
					snappedAngle: snapped.snapped,
				};
				setLive(latest);
			},
			onPanResponderTerminate: () => {
				setLive(undefined);
			},
			onPanResponderRelease: () => {
				setLive(undefined);
				if (latest) onCommit(applyLiveToDoc(doc, node, latest));
			},
		});
	}, [
		node,
		canvas,
		metrics.scale,
		doc,
		onCommit,
		triggerSnapHaptic,
	]);

	if (!node || node.hidden || !canvas || node.locked) {
		return (
			<View
				pointerEvents="none"
				style={{ position: "absolute", inset: 0 }}
				onLayout={(e) => setArea(e.nativeEvent.layout)}
			/>
		);
	}

	const curX = live?.x ?? node.x;
	const curY = live?.y ?? node.y;
	const curW = live?.width ?? node.width;
	const curH = live?.height ?? node.height;
	const curRot = live?.rotation ?? node.rotation ?? 0;

	const screenLeft = metrics.originX + curX * metrics.scale;
	const screenTop = metrics.originY + curY * metrics.scale;
	const screenW = curW * metrics.scale;
	const screenH = curH * metrics.scale;
	const deletable = canDeleteLayer(doc, node.id);

	// Place compact action bar cleanly above or below selection without clipping off-screen.
	const barTop =
		screenTop > 56
			? screenTop - 46
			: Math.min(area.height - 48, screenTop + screenH + 46);
	const barLeft = Math.max(
		space[2],
		Math.min(area.width - 196, screenLeft + screenW / 2 - 92),
	);

	return (
		<View
			pointerEvents="box-none"
			style={{ position: "absolute", inset: 0 }}
			onLayout={(e) => setArea(e.nativeEvent.layout)}
		>
			{metrics.scale > 0 && (
				<>
					{/* Active snapping guides */}
					{live?.vertical !== undefined && (
						<View
							pointerEvents="none"
							style={{
								position: "absolute",
								left: metrics.originX + live.vertical * metrics.scale,
								top: metrics.originY,
								width: 1.5,
								height: metrics.drawH,
								backgroundColor: palette.text,
							}}
						/>
					)}
					{live?.horizontal !== undefined && (
						<View
							pointerEvents="none"
							style={{
								position: "absolute",
								left: metrics.originX,
								top: metrics.originY + live.horizontal * metrics.scale,
								width: metrics.drawW,
								height: 1.5,
								backgroundColor: palette.text,
							}}
						/>
					)}

					{/* Rotation angle badge while rotating */}
					{live?.snappedAngle !== undefined && (
						<View
							pointerEvents="none"
							style={{
								position: "absolute",
								top: space[3],
								alignSelf: "center",
								backgroundColor: "#0A0A0ADD",
								borderRadius: radius.pill,
								paddingHorizontal: space[3],
								paddingVertical: 4,
							}}
						>
							<Text style={[s.label, { color: palette.text }]}>
								{Math.round(live.rotation)}°
							</Text>
						</View>
					)}

					{/* Selected transformed bounding box */}
					<View
						pointerEvents="box-none"
						style={{
							position: "absolute",
							left: screenLeft - 48,
							top: screenTop - 48,
							width: screenW + 96,
							height: screenH + 96,
							padding: 48,
							transform: [{ rotate: `${curRot}deg` }],
						}}
					>
						{/* Draggable body */}
						<View
							{...(dragHandlers ? dragHandlers.panHandlers : undefined)}
							hitSlop={10}
							accessibilityLabel={
								isText
									? "Selected text. Drag to move, double tap to delete."
									: "Selected layer. Drag to move."
							}
							style={{ flex: 1 }}
						>
							{overlaySpec && Surface && (
								<Surface
									pointerEvents="none"
									style={{ flex: 1 }}
									spec={overlaySpec}
									onFailure={() => setFailed(true)}
								/>
							)}
							{/* Dual-tone contrasting selection outline (readable on light and dark photos) */}
							<View
								pointerEvents="none"
								style={{
									position: "absolute",
									inset: -1,
									borderWidth: 1.5,
									borderColor: "#FFFFFF",
								}}
							/>
							<View
								pointerEvents="none"
								style={{
									position: "absolute",
									inset: 0.5,
									borderWidth: 1,
									borderColor: "#0A0A0ACC",
								}}
							/>
						</View>

						{/* Four corner resize handles (constant physical size regardless of zoom) */}
						{(
							[
								["tl", { top: 40, left: 40 }],
								["tr", { top: 40, right: 40 }],
								["bl", { bottom: 40, left: 40 }],
								["br", { bottom: 40, right: 40 }],
							] as const
						).map(([corner, posStyle]) => (
							<View
								key={corner}
								{...(resizeHandlers[corner]?.panHandlers ?? {})}
								hitSlop={16}
								accessibilityLabel={`Resize ${corner}`}
								style={[
									{
										position: "absolute",
										width: 16,
										height: 16,
										borderRadius: 8,
										backgroundColor: "#FFFFFF",
										borderWidth: 2,
										borderColor: "#0A0A0A",
									},
									posStyle,
								]}
							/>
						))}

						{/* Bottom-center rotation handle + dedicated move handle */}
						<View
							pointerEvents="box-none"
							style={{
								position: "absolute",
								bottom: 10,
								alignSelf: "center",
								flexDirection: "row",
								gap: space[3],
							}}
						>
							<View
								{...(dragHandlers ? dragHandlers.panHandlers : undefined)}
								hitSlop={12}
								accessibilityLabel="Move element"
								style={{
									width: 28,
									height: 28,
									borderRadius: 14,
									backgroundColor: "#0A0A0AE6",
									borderWidth: 1.5,
									borderColor: "#FFFFFF",
									alignItems: "center",
									justifyContent: "center",
								}}
							>
								<Move size={14} color="#FFFFFF" />
							</View>
							<View
								{...(rotateHandlers ? rotateHandlers.panHandlers : undefined)}
								hitSlop={12}
								accessibilityLabel="Rotate element"
								style={{
									width: 28,
									height: 28,
									borderRadius: 14,
									backgroundColor: "#0A0A0AE6",
									borderWidth: 1.5,
									borderColor: "#FFFFFF",
									alignItems: "center",
									justifyContent: "center",
								}}
							>
								<RotateCw size={14} color="#FFFFFF" />
							</View>
						</View>
					</View>

					{/* Compact floating contextual actions when not mid-drag */}
					{!live && (
						<View
							style={{
								position: "absolute",
								top: Math.max(space[2], barTop),
								left: barLeft,
								flexDirection: "row",
								alignItems: "center",
								backgroundColor: "#141414EB",
								borderWidth: 1,
								borderColor: palette.divider,
								borderRadius: radius.pill,
								paddingHorizontal: space[1],
								gap: 2,
							}}
						>
							{isText && (
								<Pressable
									accessibilityRole="button"
									accessibilityLabel="Edit text"
									hitSlop={6}
									onPress={() => {
										haptic("tap");
										onEditText(node.id);
									}}
									style={{
										minWidth: 38,
										minHeight: 38,
										alignItems: "center",
										justifyContent: "center",
									}}
								>
									<Pencil size={16} color={palette.text} />
								</Pressable>
							)}
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Duplicate layer"
								hitSlop={6}
								onPress={() => {
									haptic("tap");
									onDuplicate(node.id);
								}}
								style={{
									minWidth: 38,
									minHeight: 38,
									alignItems: "center",
									justifyContent: "center",
								}}
							>
								<Copy size={16} color={palette.text} />
							</Pressable>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Lock layer"
								hitSlop={6}
								onPress={() => {
									haptic("tap");
									onLock(node.id);
								}}
								style={{
									minWidth: 38,
									minHeight: 38,
									alignItems: "center",
									justifyContent: "center",
								}}
							>
								<Lock size={16} color={palette.text} />
							</Pressable>
							{deletable && (
								<Pressable
									accessibilityRole="button"
									accessibilityLabel="Delete layer"
									hitSlop={6}
									onPress={() => {
										haptic("confirm");
										onDelete(node.id);
									}}
									style={{
										minWidth: 38,
										minHeight: 38,
										alignItems: "center",
										justifyContent: "center",
									}}
								>
									<Trash2 size={16} color={palette.danger} />
								</Pressable>
							)}
						</View>
					)}
				</>
			)}
		</View>
	);
}
