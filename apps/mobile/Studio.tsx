import { useEffect, useMemo, useState } from "react";
import {
	ActivityIndicator,
	Alert,
	BackHandler,
	FlatList,
	Pressable,
	ScrollView,
	Text,
	View,
} from "react-native";
import {
	LogOut,
	Plus,
	PanelsTopLeft,
	Images,
	Search,
	Settings2,
	Trash2,
	X,
} from "lucide-react-native";
import { Projects, type State } from "../../packages/offline/projects.ts";
import { settings, type Session } from "../../packages/offline/workspace.ts";
import { Surface } from "./native.ts";
import { pickPhoto } from "./import.ts";
import { preferences, type Format, type Summary } from "./project.ts";
import { Preview } from "./Preview.tsx";
import { Editor } from "./Editor.tsx";
import {
	Button,
	Field,
	Header,
	Reveal,
	accent,
	panel,
	styles as s,
} from "./ui.tsx";

export function Studio({
	session,
	guest,
	leave,
}: {
	session: Session;
	guest: boolean;
	leave: () => void;
}) {
	const projects = useMemo(() => new Projects(session), [session]);
	const [screen, setScreen] = useState<"library" | "settings" | "trash">(
		"library",
	);
	const [pending, setPending] = useState<{
		uri: string;
		controller: AbortController;
	}>();
	const [state, setState] = useState<State>();
	const [rows, setRows] = useState<Summary[]>();
	const [busy, setBusy] = useState(true);
	const [format, setFormat] = useState<Format>("png");
	const [profile, setProfile] = useState("");
	const [name, setName] = useState("");
	const [query, setQuery] = useState("");
	const [searching, search] = useState(false);
	const [limit, setLimit] = useState(20);
	const trash = screen === "trash";
	function home() {
		if (state || screen !== "library") setRows(undefined);
		setState(undefined);
		setScreen("library");
		setQuery("");
		search(false);
		setLimit(20);
	}
	async function run(task: () => Promise<void>) {
		if (busy) return;
		setBusy(true);
		try {
			await task();
		} catch (e) {
			const message = e instanceof Error ? e.message : "";
			Alert.alert(
				"Could not finish",
				/budget|too large/.test(message)
					? "Choose a file under 128 MB. Large photos are resized on Android."
					: /space|quota|storage/i.test(message)
						? "Free some space and try again."
						: /unsupported|PNG|EXIF|store|decode/.test(message)
							? "Try a different photo. This file is not supported."
							: "Check the file and try again. Your original is safe.",
			);
		} finally {
			setBusy(false);
		}
	}
	useEffect(() => {
		Promise.all([preferences(session), settings(session, "profile")])
			.then(([type, data]) => {
				setFormat(type);
				if ("displayName" in data) {
					setName(data.displayName);
					setProfile(data.displayName);
				}
			})
			.catch(() => Alert.alert("Could not load your settings"))
			.finally(() => setBusy(false));
	}, [session]);
	useEffect(() => {
		if (state || screen === "settings") return;
		let live = true;
		projects
			.list({ deleted: trash, search: query.trim(), limit })
			.then((data) => {
				if (live) setRows(data);
			})
			.catch(() => {
				if (live) {
					setRows([]);
					Alert.alert("Could not open your library");
				}
			});
		return () => {
			live = false;
		};
	}, [projects, state, screen, trash, query, limit]);
	useEffect(() => {
		if (state) return;
		const sub = BackHandler.addEventListener("hardwareBackPress", () => {
			if (pending) {
				pending.controller.abort();
				setPending(undefined);
				return true;
			}
			if (busy) return true;
			if (screen !== "library" || searching) {
				home();
				return true;
			}
			return false;
		});
		return () => sub.remove();
	});
	const [startDesign, design] = useState(false);
	function pick(layout = false) {
		run(async () => {
			const controller = new AbortController();
			try {
				const h = await pickPhoto(
					session,
					(uri) => setPending({ uri, controller }),
					controller.signal,
				);
				if (h) {
					design(layout || !!h.document.scene);
					setState(h);
				}
			} catch (error) {
				if (!controller.signal.aborted) throw error;
			} finally {
				setPending(undefined);
			}
		});
	}
	if (pending && Surface)
		return (
			<View style={s.page}>
				<Surface
					style={{ flex: 1 }}
					spec={JSON.stringify({ key: pending.uri, uri: pending.uri })}
					onFailure={() => {}}
				/>
				<Text accessibilityLiveRegion="polite" style={s.note}>
					Saving a private copy…
				</Text>
				<Button
					label="Cancel"
					onPress={() => {
						pending.controller.abort();
						setPending(undefined);
					}}
				/>
			</View>
		);
	if (state)
		return (
			<Editor
				startDesign={startDesign}
				projects={projects}
				item={state}
				change={setState}
				close={home}
				format={format}
			/>
		);
	if (screen === "settings")
		return (
			<View style={s.page}>
				<Header name="Settings" back={home} />
				<ScrollView
					keyboardShouldPersistTaps="handled"
					contentContainerStyle={{ paddingVertical: 22, gap: 20 }}
				>
					<Text style={s.label}>Your library</Text>
					<Field
						value={name}
						onChangeText={setName}
						maxLength={60}
						placeholder="Display name"
						accessibilityLabel="Display name"
					/>
					<Button
						label="Save name"
						disabled={busy || name.trim() === profile}
						onPress={() =>
							run(async () => {
								await settings(session, "profile", {
									schemaVersion: 1,
									displayName: name.trim(),
								});
								setProfile(name.trim());
								setName(name.trim());
							})
						}
					/>
					<View style={s.line} />
					<Text style={s.strong}>Default file type</Text>
					<View style={s.row}>
						{(["png", "jpeg", "webp"] as const).map((f) => (
							<Button
								grow
								key={f}
								label={f.toUpperCase()}
								selected={format === f}
								disabled={busy}
								onPress={() =>
									run(async () => {
										setFormat(await preferences(session, f));
									})
								}
							/>
						))}
					</View>
					<Text style={s.note}>
						Exports leave out location and personal details. JPEG uses a white
						background.
					</Text>
					<View style={s.line} />
					<Button
						label="Trash"
						icon={Trash2}
						onPress={() => {
							setRows(undefined);
							setQuery("");
							search(false);
							setScreen("trash");
						}}
					/>
					<Text style={s.note}>
						{guest ? "Guest library" : "Account library"} · Stored on this
						device. No automatic uploads.
					</Text>
					<Button
						kind="quiet"
						label={guest ? "Leave guest mode" : "Sign out"}
						icon={LogOut}
						onPress={leave}
						disabled={busy}
					/>
				</ScrollView>
			</View>
		);
	return (
		<View style={s.page}>
			{trash ? (
				<Header name="Trash" back={home} />
			) : (
				<View style={s.bar}>
					<View style={s.row}>
						<Text
							style={{
								fontFamily: "Serif",
								fontSize: 52,
								letterSpacing: -2,
								color: "#faf9f5",
							}}
						>
							kroma<Text style={{ color: accent }}>.</Text>
						</Text>
					</View>
					<View style={s.row}>
						<Button
							only
							kind="quiet"
							icon={searching ? X : Search}
							label={searching ? "Close search" : "Search"}
							onPress={() => {
								search(!searching);
								setQuery("");
							}}
						/>
						<Button
							only
							kind="quiet"
							icon={Settings2}
							label="Settings"
							onPress={() => {
								setName(profile);
								setScreen("settings");
							}}
						/>
					</View>
				</View>
			)}
			{searching && (
				<Field
					autoFocus
					accessibilityLabel="Search projects"
					placeholder="Search projects"
					value={query}
					onChangeText={setQuery}
				/>
			)}
			<FlatList
				key={screen}
				data={rows ?? []}
				keyboardShouldPersistTaps="handled"
				numColumns={2}
				keyExtractor={(r) => r.id}
				columnWrapperStyle={{ gap: 12 }}
				contentContainerStyle={{ paddingBottom: 30, gap: 18 }}
				ListHeaderComponent={
					!trash && !searching ? (
						<View
							style={[
								s.row,
								{ justifyContent: "space-between", paddingTop: 12 },
							]}
						>
							<Text style={[s.strong, { fontSize: 21, letterSpacing: -0.6 }]}>
								Library
							</Text>
							<Text numberOfLines={1} style={[s.label, { flexShrink: 1 }]}>
								{profile || (guest ? "Guest" : "Account")} · Local
							</Text>
						</View>
					) : undefined
				}
				ListEmptyComponent={
					<View style={{ marginTop: 22, gap: 17 }}>
						{!rows ? (
							<ActivityIndicator color={accent} />
						) : trash || searching ? (
							<Text style={s.note}>
								{trash ? "Trash is empty." : "No matching projects."}
							</Text>
						) : (
							<Reveal>
								<View
									style={{ paddingVertical: 55, alignItems: "center", gap: 18 }}
								>
									<Images size={38} strokeWidth={1.25} color={accent} />
									<Text
										style={[s.title, { textAlign: "center", fontSize: 30 }]}
									>
										Your first edit
									</Text>
									<Text
										style={[s.note, { textAlign: "center", maxWidth: 255 }]}
									>
										Choose one photo to edit, or up to six to build a collage.
										Originals stay untouched.
									</Text>
								</View>
							</Reveal>
						)}
					</View>
				}
				renderItem={({ item }) => (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={(trash ? "Restore " : "Open ") + item.name}
						disabled={busy}
						onPress={() =>
							run(async () => {
								const h = await projects.open(item.id);
								if (trash) {
									await projects.update(h.id, h.revision, {}, false);
									setRows((rows) => rows?.filter((row) => row.id !== h.id));
								} else {
									design(false);
									setState(h);
								}
							})
						}
						style={({ pressed }) => ({
							width: "48%",
							gap: 7,
							opacity: pressed ? 0.65 : 1,
						})}
					>
						<View
							style={{
								backgroundColor: panel,
								aspectRatio: 0.88,
								borderRadius: 7,
								overflow: "hidden",
							}}
						>
							<Preview session={session} item={item} small />
						</View>
						<Text numberOfLines={1} style={s.strong}>
							{item.name}
						</Text>
						<Text style={s.label}>{trash ? "Restore" : item.kind}</Text>
					</Pressable>
				)}
				ListFooterComponent={
					rows?.length === limit && limit < 200 ? (
						<Button
							label="More projects"
							onPress={() => setLimit((n) => n + 20)}
						/>
					) : undefined
				}
			/>
			{!trash && !searching && (
				<View style={[s.row, { paddingVertical: 12 }]}>
					<Button
						label="Add photos"
						grow
						icon={Plus}
						kind="primary"
						disabled={busy}
						onPress={() => pick()}
					/>
					<Button
						label="Design"
						icon={PanelsTopLeft}
						disabled={busy}
						onPress={() => pick(true)}
					/>
				</View>
			)}
			{busy && (
				<ActivityIndicator
					size="large"
					style={{ position: "absolute", top: "50%", alignSelf: "center" }}
					color={accent}
				/>
			)}
		</View>
	);
}
