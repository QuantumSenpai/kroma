import { File, Paths } from "expo-file-system";
import { sharing, saveFullPhoto } from "./native.ts";
const configured = process.env.EXPO_PUBLIC_FACEBOOK_APP_ID ?? "";
const appId = /^[1-9][0-9]{3,31}$/.test(configured) ? configured : "";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	Alert,
	BackHandler,
	Image,
	ScrollView,
	Text,
	View,
} from "react-native";
const { default: Slider } =
	require("@react-native-community/slider") as typeof import("@react-native-community/slider");
import { Check, Download, Lock, Share2, Unlock } from "lucide-react-native";
import { exportImage } from "../../packages/offline/export.ts";
import type { Asset } from "../../packages/offline/media.ts";
import type { State } from "../../packages/offline/projects.ts";
import { read } from "../../packages/offline/storage.ts";
import type { Session } from "../../packages/offline/workspace.ts";
import { clampExportSize, exportPresets } from "./draftLifecycle.ts";
import { compressAndroid, saveGallery, staged } from "./export.ts";
import { media, type Format } from "./project.ts";
import {
	Button,
	Field,
	Header,
	Reveal,
	palette,
	space,
	styles as s,
} from "./ui.tsx";
import { Preview } from "./Preview.tsx";

const progress = {
	save: "Saving…",
	share: "Sharing…",
	full: "Preparing story…",
	card: "Preparing story…",
	instagram: "Opening Instagram…",
};

export function ExportScreen({
	session,
	item,
	format,
	back,
}: {
	session: Session;
	item: State;
	format: Format;
	back: () => void;
}) {
	const [story, show] = useState<{ key: string; card: boolean }>();
	const [available, enable] = useState(false);
	const [sourceDims, setSourceDims] = useState<readonly [number, number]>();

	useEffect(() => {
		if (appId)
			sharing
				?.available(appId)
				.then(enable)
				.catch(() => enable(false));
	}, []);

	useEffect(() => {
		let live = true;
		try {
			const photo = media(item.document);
			session
				.run((tx) => read<Asset>(tx, "asset/" + photo.assetId))
				.then((asset) => {
					if (live && asset?.info)
						setSourceDims([asset.info.width, asset.info.height]);
				})
				.catch(() => {});
		} catch {
			// Scene without media layer
		}
		return () => {
			live = false;
		};
	}, [session, item.document]);

	function flat(key: string) {
		return new File(Paths.cache, "kroma-share", key, "story.png");
	}
	const [named, include] = useState(false);
	const title = named ? item.document.name : undefined;
	const [type, setType] = useState<Format>(format);
	const [quality, setQuality] = useState(0.95);
	const [presetId, setPresetId] = useState("original");
	const [customMode, setCustomMode] = useState(false);
	const [lockAspect, setLockAspect] = useState(true);
	const [actionInProgress, setActionInProgress] = useState<keyof typeof progress>();
	const busy = actionInProgress !== undefined;
	const [saved, setSaved] = useState(false);
	const job = useRef<AbortController | null>(null);

	const presets = useMemo(
		() => exportPresets(item.document, sourceDims),
		[item.document, sourceDims],
	);
	const activePreset =
		presets.find((p) => p.id === presetId) ?? presets[0]!;
	const baseAspect = presets[0]!.width / presets[0]!.height;

	const [customW, setCustomW] = useState(String(activePreset.width));
	const [customH, setCustomH] = useState(String(activePreset.height));

	const [width, height] = useMemo(() => {
		if (!customMode) return [activePreset.width, activePreset.height] as const;
		const pw = Number.parseInt(customW, 10);
		const ph = Number.parseInt(customH, 10);
		if (!Number.isFinite(pw) || !Number.isFinite(ph) || pw < 64 || ph < 64) {
			return [activePreset.width, activePreset.height] as const;
		}
		return clampExportSize(pw, ph);
	}, [customMode, customW, customH, activePreset]);

	const leave = useCallback(() => {
		if (story && !job.current) {
			show(undefined);
			setSaved(false);
			return;
		}
		job.current?.abort();
		back();
	}, [story, back]);

	useEffect(() => () => job.current?.abort(), []);
	useEffect(() => {
		if (!busy && !story) return;
		const sub = BackHandler.addEventListener("hardwareBackPress", () => {
			leave();
			return true;
		});
		return () => sub.remove();
	}, [busy, story, leave]);

	async function deliver(
		action: keyof typeof progress,
	) {
		if (job.current) return;
		const controller = new AbortController();
		job.current = controller;
		const { signal } = controller;
		setActionInProgress(action);
		setSaved(false);
		try {
			const building = action === "card" || action === "full";
			if (story && !building) {
				session.valid();
				const file = flat(story.key);
				if (!file.exists) {
					show(undefined);
					Alert.alert("Preview expired", "Open Story again.");
					return;
				}
				if (action === "save") {
					await saveGallery(
						session,
						{
							bytes: await file.bytes(),
							width: 1080,
							height: 1920,
							extension: "png",
							mime: "image/png",
						},
						signal,
						title,
					);
					setSaved(true);
				} else if (action === "instagram") {
					if (!appId || !available || !(await sharing!.send(story.key, appId)))
						enable(false);
					else
						Alert.alert("Opened Instagram", "Finish or cancel in Instagram.");
				} else await sharing!.send(story.key, "");
				return;
			}
			if (
				action === "save" &&
				(await saveFullPhoto(
					session,
					item,
					type,
					signal,
					width,
					height,
					title,
					quality,
				))
			) {
				setSaved(true);
				return;
			}
			const image = await exportImage(
				session,
				item.document,
				{
					schemaVersion: 1,
					width,
					height,
					format: building ? "png" : type,
					quality: building || type === "png" ? undefined : quality,
					metadata: "strip",
					range: "SDR",
				},
				{
					pageId: item.document.scene?.pages[0]?.id,
					compress: compressAndroid,
					sampleLayers: true,
					signal,
				},
			);
			if (signal.aborted) return;
			if (action !== "save") {
				await staged(image.bytes, image.extension, signal, async (uri) => {
					session.valid();
					const key = await sharing!.prepare(uri, building ? action : "image");
					session.valid();
					if (signal.aborted) return;
					if (building) show({ key, card: action === "card" });
					else await sharing!.send(key, "");
				});
			} else {
				await saveGallery(session, image, signal, title);
				setSaved(true);
			}
		} catch (e) {
			if (signal.aborted) return;
			if (action === "instagram") {
				enable(false);
				return;
			}
			Alert.alert(
				action === "save" ? "Could not save" : "Could not share",
				e instanceof Error && e.message === "low storage"
					? "Free some space on this device."
					: "Check free space and permissions, or try PNG.",
			);
		} finally {
			job.current = null;
			setActionInProgress(undefined);
		}
	}

	const mp = ((width * height) / 1_000_000).toFixed(1);

	return (
		<View style={[s.page, { paddingHorizontal: 0 }]}>
			<Header name={story ? "Instagram Story" : "Export"} back={leave} />
			<View
				style={{
					flex: 1,
					backgroundColor: palette.canvas,
					padding: space[3],
				}}
			>
				{story ? (
					<Image
						style={{ flex: 1 }}
						accessibilityLabel="Story preview"
						resizeMode="contain"
						source={{ uri: flat(story.key).uri }}
					/>
				) : (
					<Preview session={session} item={item} cropRatio={width / height} />
				)}
			</View>
			<ScrollView
				style={{
					flexGrow: 0,
					maxHeight: "48%",
					backgroundColor: palette.surface,
					borderTopWidth: 1,
					borderTopColor: palette.divider,
				}}
				contentContainerStyle={{
					paddingHorizontal: space[4],
					paddingVertical: space[3],
					gap: space[3],
				}}
				keyboardShouldPersistTaps="handled"
			>
				{story ? (
					<>
						<View style={s.row}>
							{(["card", "full"] as const).map((t) => (
								<Button
									grow
									key={t}
									label={t === "card" ? "Art card" : "Full frame"}
									selected={story.card === (t === "card")}
									disabled={busy}
									onPress={() => {
										if (story.card !== (t === "card")) deliver(t);
									}}
								/>
							))}
						</View>
						<Text style={s.note}>
							{story.card
								? "Approximate card placement. Instagram controls the final position."
								: "Fits the entire image on one background."}{" "}
							Saved and shared images are flat.
						</Text>
						{available ? (
							<Button
								label="Open Instagram"
								disabled={busy}
								onPress={() => deliver("instagram")}
							/>
						) : (
							<Text style={s.note}>
								{appId
									? "Instagram could not open this Story."
									: "Direct Instagram sharing isn't configured."}{" "}
								Save or share the image instead.
							</Text>
						)}
					</>
				) : (
					<>
						<Text style={[s.label, { textAlign: "center", color: palette.text }]}>
							{width} × {height} PX · {mp} MP · {type.toUpperCase()}
							{type !== "png" ? ` · ${Math.round(quality * 100)}%` : " · LOSSLESS"}
						</Text>
						<View style={s.row}>
							{(["png", "jpeg", "webp"] as const).map((f) => (
								<Button
									grow
									compact
									disabled={busy}
									key={f}
									label={f.toUpperCase()}
									selected={f === type}
									onPress={() => {
										setType(f);
										setSaved(false);
									}}
								/>
							))}
						</View>
						{type !== "png" && (
							<View style={s.row}>
								<Text style={[s.label, { width: 64 }]}>Quality</Text>
								<Slider
									style={{ flex: 1, height: 44 }}
									accessibilityLabel="Export quality"
									minimumValue={0.6}
									maximumValue={1}
									step={0.01}
									value={quality}
									onValueChange={(v) => {
										setQuality(Math.round(v * 100) / 100);
										setSaved(false);
									}}
									thumbTintColor={palette.text}
									minimumTrackTintColor={palette.text}
									maximumTrackTintColor={palette.divider}
								/>
								<Text style={[s.label, { width: 42, textAlign: "right" }]}>
									{Math.round(quality * 100)}%
								</Text>
							</View>
						)}
						<ScrollView
							keyboardShouldPersistTaps="handled"
							horizontal
							showsHorizontalScrollIndicator={false}
							contentContainerStyle={{ gap: space[2] }}
						>
							{presets.map((preset) => (
								<Button
									key={preset.id}
									compact
									disabled={busy}
									label={preset.label}
									selected={!customMode && presetId === preset.id}
									onPress={() => {
										setCustomMode(false);
										setPresetId(preset.id);
										setCustomW(String(preset.width));
										setCustomH(String(preset.height));
										setSaved(false);
									}}
								/>
							))}
							<Button
								compact
								disabled={busy}
								label="Custom"
								selected={customMode}
								onPress={() => {
									setCustomW(String(width));
									setCustomH(String(height));
									setCustomMode(true);
									setSaved(false);
								}}
							/>
						</ScrollView>
						{customMode && (
							<View style={s.row}>
								<View style={{ flex: 1 }}>
									<Field
										accessibilityLabel="Custom width"
										keyboardType="number-pad"
										placeholder="Width"
										value={customW}
										onChangeText={(text) => {
											const clean = text.replace(/[^0-9]/g, "");
											setCustomW(clean);
											if (lockAspect) {
												const n = Number.parseInt(clean, 10);
												if (Number.isFinite(n) && n > 0) {
													setCustomH(String(Math.round(n / baseAspect)));
												}
											}
											setSaved(false);
										}}
									/>
								</View>
								<Button
									only
									icon={lockAspect ? Lock : Unlock}
									label={lockAspect ? "Unlock aspect ratio" : "Lock aspect ratio"}
									selected={lockAspect}
									onPress={() => setLockAspect((v) => !v)}
								/>
								<View style={{ flex: 1 }}>
									<Field
										accessibilityLabel="Custom height"
										keyboardType="number-pad"
										placeholder="Height"
										value={customH}
										onChangeText={(text) => {
											const clean = text.replace(/[^0-9]/g, "");
											setCustomH(clean);
											if (lockAspect) {
												const n = Number.parseInt(clean, 10);
												if (Number.isFinite(n) && n > 0) {
													setCustomW(String(Math.round(n * baseAspect)));
												}
											}
											setSaved(false);
										}}
									/>
								</View>
							</View>
						)}
						<Text style={s.note}>
							{!customMode && activePreset.crops
								? "Center-cropped to ratio. "
								: ""}
							{type === "png"
								? "Preserves transparency. "
								: type === "jpeg"
									? "Opaque white backing. "
									: "Supports transparency. "}
							Text and shapes render at output resolution. Metadata stripped.
						</Text>
						{sharing && (
							<Button
								label="Instagram Story"
								disabled={busy}
								onPress={() => deliver("card")}
							/>
						)}
					</>
				)}
				<Button
					label={
						named
							? "Filename includes project name"
							: "Include project name in filename"
					}
					selected={named}
					disabled={busy}
					onPress={() => {
						include(!named);
						setSaved(false);
					}}
				/>
				{saved && (
					<Reveal>
						<View style={s.row}>
							<Check size={18} color={palette.text} />
							<Text accessibilityLiveRegion="polite" style={s.strong}>
								Saved to Gallery
							</Text>
						</View>
					</Reveal>
				)}
			</ScrollView>
			<View
				style={[
					s.row,
					{
						paddingHorizontal: space[4],
						paddingVertical: space[3],
						backgroundColor: palette.bg,
						borderTopWidth: 1,
						borderTopColor: palette.surface,
					},
				]}
			>
				<Button
					grow
					label={actionInProgress ? progress[actionInProgress] : saved ? "Saved · Save again" : "Save to Gallery"}
					disabled={busy}
					kind="primary"
					icon={Download}
					onPress={() => deliver("save")}
				/>
				{sharing && (
					<Button
						only
						label="Share image"
						icon={Share2}
						disabled={busy}
						onPress={() => deliver("share")}
					/>
				)}
			</View>
		</View>
	);
}
