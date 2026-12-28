import { Surface } from "./native.ts";
import { frameSpec } from "./frames.ts";
import { useMemo, useState } from "react";
import { View, ScrollView, Text, PanResponder, Alert } from "react-native";
import type { Project } from "../../packages/offline/workspace.ts";
import type { SceneNode, Typography } from "../../packages/contracts/scene.ts";
import { layoutText } from "../../packages/offline/graphics/text.ts";
import { transform } from "../../packages/offline/graphics/layout.ts";
import { place } from "./placement.ts";
import { signatureId } from "./collage.ts";
import { Button, Field, palette, space, styles as s } from "./ui.tsx";

type Props = { doc: Project; id: string; change: (p: Project) => void };
function update(doc: Project, node: SceneNode) {
	const scene = doc.scene!;
	return {
		...doc,
		scene: {
			...scene,
			nodes: scene.nodes.map((n) => (n.id === node.id ? node : n)),
		},
	};
}

export function DragText({ doc, id, change }: Props) {
	const [area, measure] = useState({ width: 0, height: 0 });

	const node = useMemo(() => {
		const n = doc.scene?.nodes.find((n) => n.id === id);
		const l = doc.layers.find((l) => l.id === id);
		if (
			!n ||
			n.rotation ||
			n.paint.kind !== "layer" ||
			!n.paint.type ||
			l?.content.kind !== "text"
		)
			return n;
		// Snap to the lettering rather than the original full-width template column.
		const t = n.paint.type;
		const layout = layoutText(l.content.text, t, n.width, n.height);
		const width = Math.min(
			n.width,
			Math.ceil(Math.max(...layout.lines.map((line) => line.width))) + 4,
		);
		const offset = t.align === "right" ? 1 : t.align === "center" ? 0.5 : 0;
		return { ...n, width, x: Math.round(n.x + (n.width - width) * offset) };
	}, [doc, id]);
	if (!node || node.hidden || !doc.canvas) return null;
	return (
		<Handle
			node={node}
			doc={doc}
			change={change}
			area={area}
			measure={measure}
		/>
	);
}

function Handle({
	node,
	doc,
	change,
	area,
	measure,
}: {
	node: SceneNode;
	doc: Project;
	change: Props["change"];
	area: { width: number; height: number };
	measure: (v: { width: number; height: number }) => void;
}) {
	const [drag, move] = useState<ReturnType<typeof place>>();
	const overlay = useMemo(() => {
		const spec = Surface && frameSpec(update(doc, node));
		const label = spec?.nodes?.find((n) => "id" in n && n.id === node.id);
		if (!label) return;
		return JSON.stringify({
			key: "lettering",
			overlay: true,
			nodes: [{ ...label, x: 0, y: 0, rotation: 0 }],
			width: node.width,
			height: node.height,
			edge: Math.min(1600, Math.max(96, node.width, node.height)),
		});
	}, [doc, node]);
	const { width, height } = doc.canvas!;
	const scale = Math.min(area.width / width, area.height / height);
	const left = (area.width - width * scale) / 2,
		top = (area.height - height * scale) / 2;
	const safe = doc.scene?.pages[0]?.safe ?? 0;
	const handlers = useMemo(() => {
		const point = (x: number, y: number) =>
			place(node, width, height, safe, x / scale, y / scale, 6 / scale);
		return PanResponder.create({
			onStartShouldSetPanResponder: () => true,
			onPanResponderMove: (_, g) => {
				const next = point(g.dx, g.dy);
				move(next);
			},
			onPanResponderTerminate: () => {
				move(undefined);
			},
			onPanResponderRelease: (_, g) => {
				move(undefined);
				if (Math.abs(g.dx) + Math.abs(g.dy) < 2) return;
				const { x, y } = point(g.dx, g.dy);
				change(update(doc, { ...node, x, y }));
			},
		});
	}, [doc, node, width, height, safe, scale, change]);
	return (
		<View
			pointerEvents="box-none"
			style={{ position: "absolute", inset: 0 }}
			onLayout={(e) => measure(e.nativeEvent.layout)}
		>
			{scale > 0 && (
				<View
					pointerEvents="box-none"
					style={{
						position: "absolute",
						left,
						top,
						width: width * scale,
						height: height * scale,
					}}
				>
					{drag &&
						[1 / 3, 1 / 2, 2 / 3].map((v) => (
							<View
								key={v}
								pointerEvents="none"
								style={{ position: "absolute", inset: 0 }}
							>
								<View
									style={{
										position: "absolute",
										top: height * scale * v,
										height: 1,
										width: "100%",
										backgroundColor: "#ffffff55",
									}}
								/>
								<View
									style={{
										position: "absolute",
										left: width * scale * v,
										width: 1,
										height: "100%",
										backgroundColor: "#ffffff55",
									}}
								/>
							</View>
						))}
					{drag?.vertical !== undefined && (
						<View
							pointerEvents="none"
							style={{
								position: "absolute",
								left: drag.vertical * scale,
								width: 1.5,
								height: "100%",
								backgroundColor: palette.text,
							}}
						/>
					)}
					{drag?.horizontal !== undefined && (
						<View
							pointerEvents="none"
							style={{
								position: "absolute",
								top: drag.horizontal * scale,
								height: 1.5,
								width: "100%",
								backgroundColor: palette.text,
							}}
						/>
					)}
					<View
						{...handlers.panHandlers}
						hitSlop={14}
						accessibilityLabel={
							node.paint.kind === "rect" ? "Drag shape" : "Drag selected text"
						}
						style={{
							position: "absolute",
							left: (drag?.x ?? node.x) * scale,
							top: (drag?.y ?? node.y) * scale,
							width: node.width * scale,
							height: node.height * scale,
							borderColor: palette.text,
							backgroundColor: drag
								? node.paint.kind === "rect"
									? node.paint.color
									: "#ffffff22"
								: "transparent",
							transform: [{ rotate: (node.rotation ?? 0) + "deg" }],
						}}
					>
						{overlay && Surface && (
							<Surface
								pointerEvents="none"
								style={{ flex: 1 }}
								spec={overlay}
								onFailure={() => {}}
							/>
						)}
						<View
							pointerEvents="none"
							style={{
								position: "absolute",
								inset: 0,
								borderWidth: 1.5,
								borderColor: palette.text,
							}}
						/>
					</View>
				</View>
			)}
		</View>
	);
}

export function Lettering({
	doc,
	id,
	change,
	select,
	save,
	cancel,
}: Props & {
	select: (id: string) => void;
	save: () => void;
	cancel: () => void;
}) {
	const labels = doc.layers.filter((l) => l.content.kind === "text");
	const node = doc.scene?.nodes.find((n) => n.id === id);
	const layer = labels.find((l) => l.id === id)?.content;
	const [error, setError] = useState("");
	const [input, setInput] = useState(layer?.kind === "text" ? layer.text : "");
	if (
		!node ||
		node.paint.kind !== "layer" ||
		!node.paint.type ||
		layer?.kind !== "text"
	)
		return <Text style={s.note}>Apply a layout to edit its text.</Text>;
	const type = node.paint.type;
	function edit(
		style: Typography = type,
		text = input,
		color = layer!.kind === "text" ? layer!.color : "#ffffff",
	) {
		const canvas = doc.canvas!;
		const max = layoutText(text, style, canvas.width, canvas.height);
		const width = !layoutText(text, style, node!.width, node!.height).overflow
			? node!.width
			: Math.min(
					canvas.width,
					Math.max(
						node!.width,
						Math.ceil(Math.max(...max.lines.map((l) => l.width))) + 4,
					),
				);
		const fit = layoutText(text, style, width, canvas.height);
		const height = Math.max(
			node!.height,
			Math.ceil(fit.lines.at(-1)!.baseline + fit.descent) + 2,
		);
		const resized = {
			...node!,
			width,
			height,
			hidden: !text.trim(),
			paint: { kind: "layer" as const, type: style },
		};
		const b = transform(resized);
		if (
			fit.missing ||
			fit.overflow ||
			b.width > canvas.width ||
			b.height > canvas.height
		)
			return setError(
				"Shorten the text or reduce the size. Use Latin characters.",
			);
		setError("");
		const { x, y } = place(resized, canvas.width, canvas.height, 0, 0, 0, 0);
		const next = update(doc, { ...resized, x, y });
		change({
			...next,
			layers: doc.layers.map((l) =>
				l.id === id ? { ...l, content: { kind: "text", text, color } } : l,
			),
		});
	}
	function rotate(value: number) {
		const next = { ...node!, rotation: value };
		const b = transform(next),
			{ width, height } = doc.canvas!;
		if (b.width > width || b.height > height)
			return Alert.alert("Angle would clip the text");
		const { x, y } = place(next, width, height, 0, 0, 0, 0);
		change(update(doc, { ...next, x, y }));
	}
	return (
		<View style={{ gap: space[2] }}>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				{labels.map((l, i) => (
					<Button
						key={l.id}
						compact
						label={l.id === signatureId ? "Signature" : "Text " + (i + 1)}
						selected={id === l.id}
						onPress={() => select(l.id)}
					/>
				))}
			</ScrollView>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				{(
					[
						["manrope", "Manrope", undefined],
						["dmserifdisplay", "DM Serif Display", undefined],
						["spacegrotesk", "Space Grotesk", undefined],
						["bebasneue", "Bebas Neue", undefined],
						["display", "Geist Bold", "Bold"],
						["regular", "Geist", "Geist"],
						["serif", "Instrument Serif", "Serif"],
						["mono", "Plex Mono", "Mono"],
						["pixel", "Geist Pixel", "Pixel"],
						["signature", "Yellowtail", undefined],
					] as const
				).map(([font, name, face]) => (
					<Button
						key={font}
						compact
						label={name}
						face={face}
						selected={type.font === font}
						onPress={() =>
							edit({ ...type, font, tracking: 0, lineHeight: 1.18 })
						}
					/>
				))}
			</ScrollView>
			<Field
				accessibilityLabel="Selected text"
				value={input}
				multiline
				maxLength={180}
				onChangeText={(text) => {
					setInput(text);
					edit(type, text);
				}}
			/>
			{!!error && (
				<Text style={[s.note, { color: palette.danger }]}>{error}</Text>
			)}
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				<Button
					compact
					label="A−"
					onPress={() => edit({ ...type, size: Math.max(8, type.size - 4) })}
				/>
				<Button
					compact
					label="A+"
					onPress={() => edit({ ...type, size: Math.min(256, type.size + 4) })}
				/>
				{(["left", "center", "right"] as const).map((align) => (
					<Button
						key={align}
						compact
						label={align}
						selected={type.align === align}
						onPress={() => edit({ ...type, align })}
					/>
				))}
				{swatches.map(([name, color]) => (
					<Button
						key={color}
						compact
						label={name}
						swatch={color}
						selected={layer.color === color}
						onPress={() => edit(type, input, color)}
					/>
				))}
			</ScrollView>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				{[-45, -15, -5, 0, 5, 15, 45].map((n) => (
					<Button
						key={n}
						compact
						label={n + "°"}
						selected={(node.rotation ?? 0) === n}
						onPress={() => rotate(n)}
					/>
				))}
			</ScrollView>
			<View style={s.row}>
				<Button grow label="Cancel" onPress={cancel} />
				<Button
					grow
					kind="primary"
					disabled={!!error}
					label="Apply"
					onPress={save}
				/>
			</View>
		</View>
	);
}

const { default: Slider } =
	require("@react-native-community/slider") as typeof import("@react-native-community/slider");
const swatches = [
	["Snow", "#fffdf6"],
	["Ink", "#101820"],
	["Jade", "#046453"],
	["Mint", "#88edbf"],
	["Coral", "#fc7356"],
	["Sun", "#ffda58"],
	["Cobalt", "#284bac"],
	["Lilac", "#cbbeff"],
] as const;

export function Shapes({
	doc,
	id,
	select,
	change,
	save,
	cancel,
	uuid,
}: Props & {
	select: (id: string) => void;
	save: () => void;
	cancel: () => void;
	uuid: () => string;
}) {
	const canvas = doc.canvas,
		scene = doc.scene,
		page = scene?.pages[0];
	if (!canvas || !scene || !page)
		return <Text style={s.note}>Apply a layout first.</Text>;
	const shapes = scene.nodes.filter(
		(n) => n.paint.kind === "rect" && !n.hidden && page.children.includes(n.id),
	);
	const node = shapes.find((n) => n.id === id);
	function add() {
		if (!canvas || !scene || !page || page.children.length >= 128) return;
		const n: SceneNode = {
			id: uuid(),
			x: Math.round(canvas.width * 0.25),
			y: Math.round(canvas.height * 0.4),
			width: Math.round(canvas.width * 0.5),
			height: Math.round(canvas.height * 0.2),
			paint: { kind: "rect", color: "#fffdf6" },
		};
		change({
			...doc,
			scene: {
				...scene,
				nodes: [...scene.nodes, n],
				pages: scene.pages.map((p) =>
					p === page ? { ...p, children: [...p.children, n.id] } : p,
				),
			},
		});
		select(n.id);
	}
	function resize(key: "width" | "height" | "opacity", v: number) {
		if (!node || !canvas) return;
		const next = { ...node, [key]: key === "opacity" ? v : Math.round(v) };
		const b = transform(next);
		if (b.width > canvas.width || b.height > canvas.height) return;
		const { x, y } = place(
			next,
			canvas.width,
			canvas.height,
			0,
			(node.width - next.width) / 2,
			(node.height - next.height) / 2,
			0,
		);
		change(update(doc, { ...next, x, y }));
	}
	return (
		<View style={{ gap: space[2] }}>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={{ gap: space[2] }}
			>
				<Button
					compact
					label="+ Rectangle"
					disabled={page.children.length >= 128}
					onPress={add}
				/>
				{shapes.map((n, i) => (
					<Button
						key={n.id}
						compact
						selected={n === node}
						label={
							n.width === canvas.width && n.height === canvas.height
								? "Backdrop " + (i + 1)
								: "Shape " + (i + 1)
						}
						onPress={() => select(n.id)}
					/>
				))}
			</ScrollView>
			{node && node.paint.kind === "rect" && (
				<>
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ gap: space[2] }}
					>
						{swatches.map(([name, color]) => (
							<Button
								key={name}
								compact
								label={name}
								swatch={color}
								selected={
									node.paint.kind === "rect" && node.paint.color === color
								}
								onPress={() =>
									change(
										update(doc, { ...node, paint: { kind: "rect", color } }),
									)
								}
							/>
						))}
					</ScrollView>
					{(["width", "height", "opacity"] as const).map((k) => (
						<View key={k} style={s.row}>
							<Text style={[s.label, { width: 68 }]}>{k}</Text>
							<Slider
								accessibilityLabel={"Shape " + k}
								style={{ flex: 1, height: 48 }}
								minimumTrackTintColor={palette.text}
								maximumTrackTintColor={palette.divider}
								thumbTintColor={palette.text}
								minimumValue={k === "opacity" ? 0 : 1}
								maximumValue={k === "opacity" ? 1 : canvas[k]}
								value={node[k] ?? 1}
								onValueChange={(v) => resize(k, v)}
							/>
						</View>
					))}
					<Button
						label="Remove shape"
						kind="danger"
						onPress={() => {
							change({
								...doc,
								scene: {
									...scene,
									nodes: scene.nodes.filter((n) => n !== node),
									pages: scene.pages.map((p) => ({
										...p,
										children: p.children.filter((child) => child !== id),
									})),
								},
							});
							select("");
						}}
					/>
				</>
			)}
			<View style={s.row}>
				<Button grow label="Cancel" onPress={cancel} />
				<Button grow kind="primary" label="Apply" onPress={save} />
			</View>
		</View>
	);
}
