import { File, Paths } from "expo-file-system";
import { sharing, saveFullPhoto } from "./native.ts";
const configured = process.env.EXPO_PUBLIC_FACEBOOK_APP_ID ?? "";
const appId = /^[1-9][0-9]{3,31}$/.test(configured) ? configured : "";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	Alert,
	BackHandler,
	Image,
	ScrollView,
	Text,
	View,
} from "react-native";
import { Check, Download, Share2 } from "lucide-react-native";
import { exportImage, socialSizes } from "../../packages/offline/export.ts";
import type { Session } from "../../packages/offline/workspace.ts";
import type { State } from "../../packages/offline/projects.ts";
import { compressAndroid, saveGallery, staged } from "./export.ts";
import { nativeSize, type Format } from "./project.ts";
import { Button, Header, Reveal, palette, space, styles as s } from "./ui.tsx";
import { Preview } from "./Preview.tsx";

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
	useEffect(() => {
		if (appId)
			sharing
				?.available(appId)
				.then(enable)
				.catch(() => enable(false));
	}, []);
	function flat(key: string) {
		return new File(Paths.cache, "kroma-share", key, "story.png");
	}
	const [named, include] = useState(false);
	const title = named ? item.document.name : undefined;
	const [type, setType] = useState(format);
	const [size, setSize] = useState(0);
	const [busy, setBusy] = useState(false);
	const [saved, setSaved] = useState(false);
	const job = useRef<AbortController | null>(null);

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

	const options = [nativeSize(item.document), ...Object.values(socialSizes)];
	const [width, height] = options[size]!;
	async function deliver(
		action: "save" | "share" | "full" | "card" | "instagram",
	) {
		if (job.current) return;
		const controller = new AbortController();
		job.current = controller;
		const { signal } = controller;
		setBusy(true);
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
				(await saveFullPhoto(session, item, type, signal, width, height, title))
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
			setBusy(false);
		}
	}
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
					maxHeight: "46%",
					backgroundColor: palette.surface,
					borderTopWidth: 1,
					borderTopColor: palette.divider,
				}}
				contentContainerStyle={{
					paddingHorizontal: space[4],
					paddingVertical: space[4],
					gap: space[3],
				}}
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
						<Text style={[s.label, { textAlign: "center" }]}>
							{width} × {height} PX · {type.toUpperCase()}
						</Text>
						<View style={s.row}>
							{(["png", "jpeg", "webp"] as const).map((f) => (
								<Button
									grow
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
						<ScrollView
							horizontal
							showsHorizontalScrollIndicator={false}
							contentContainerStyle={{ gap: space[2] }}
						>
							{["Full size", "1:1", "4:5", "9:16", "16:9"].map((label, i) => (
								<Button
									key={label}
									compact
									disabled={busy}
									label={label}
									selected={size === i}
									onPress={() => {
										setSize(i);
										setSaved(false);
									}}
								/>
							))}
						</ScrollView>
						<Text style={s.note}>
							{size ? "Crops from the center. " : ""}
							{type === "jpeg" ? "White background. " : ""}Location and personal
							details stripped.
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
					label={busy ? "Preparing…" : saved ? "Save again" : "Save to Gallery"}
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
