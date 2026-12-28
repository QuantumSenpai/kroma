import {
	memo,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	ActivityIndicator,
	Alert,
	BackHandler,
	FlatList,
	Keyboard,
	KeyboardAvoidingView,
	Pressable,
	ScrollView,
	Text,
	View,
	useWindowDimensions,
} from "react-native";
import {
	LogIn,
	LogOut,
	Plus,
	Search,
	Settings2,
	Trash2,
	X,
} from "lucide-react-native";
import { Projects, type State } from "../../packages/offline/projects.ts";
import { settings, type Session } from "../../packages/offline/workspace.ts";
import { Surface } from "./native.ts";
import { pickPhoto } from "./import.ts";
import {
	greetingPrefs,
	preferences,
	timeGreeting,
	type Format,
	type GreetingPrefs,
	type Summary,
} from "./project.ts";
import { Preview } from "./Preview.tsx";
import { Editor } from "./Editor.tsx";
import {
	Button,
	Field,
	Header,
	Mark,
	haptic,
	palette,
	radius,
	space,
	styles as s,
	useReduced,
} from "./ui.tsx";

const ProjectCard = memo(function ProjectCard({
	session,
	item,
	trash,
	disabled,
	width,
	onOpen,
}: {
	session: Session;
	item: Summary;
	trash: boolean;
	disabled: boolean;
	width: number;
	onOpen: (item: Summary) => void;
}) {
	const reduced = useReduced();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={(trash ? "Restore " : "Open ") + item.name}
			disabled={disabled}
			onPress={() => {
				haptic("tap");
				onOpen(item);
			}}
			style={({ pressed }) => ({
				width,
				gap: space[2],
				opacity: pressed ? 0.72 : 1,
				transform: [{ scale: pressed && !reduced ? 0.98 : 1 }],
			})}
		>
			<View
				style={{
					backgroundColor: palette.surface,
					aspectRatio: 0.84,
					borderRadius: radius.md,
					overflow: "hidden",
				}}
			>
				<Preview session={session} item={item} small />
			</View>
			<View style={{ gap: 2, paddingHorizontal: 2 }}>
				<Text numberOfLines={1} style={[s.strong, { fontSize: 14 }]}>
					{item.name}
				</Text>
				{trash && <Text style={s.note}>Tap to restore</Text>}
			</View>
		</Pressable>
	);
});

type LibraryAction = "pick" | "open" | "restore" | "greeting" | "format" | "signIn" | "signOut";

export function Studio({
	session,
	guest,
	accountEnabled,
	signIn,
	signOut,
}: {
	session: Session;
	guest: boolean;
	accountEnabled: boolean;
	signIn: (email: string, password: string) => Promise<void>;
	signOut: () => Promise<void>;
}) {
	const projects = useMemo(() => new Projects(session), [session]);
	const { width: windowWidth } = useWindowDimensions();
	const columns = windowWidth >= 720 ? 3 : 2;
	const cardWidth = Math.floor(
		(windowWidth - space[4] * 2 - space[3] * (columns - 1)) / columns,
	);

	const [screen, setScreen] = useState<"library" | "settings" | "trash">(
		"library",
	);
	const [pending, setPending] = useState<{
		uri: string;
		controller: AbortController;
	}>();
	const [state, setState] = useState<State>();
	const [rows, setRows] = useState<Summary[]>();
	const [action, setAction] = useState<LibraryAction>();
	const running = useRef(false);
	const [notice, setNotice] = useState("");
	useEffect(() => {
		if (!notice) return;
		const timer = setTimeout(() => setNotice(""), 1800);
		return () => clearTimeout(timer);
	}, [notice]);
	const busy = action !== undefined;
	const [format, setFormat] = useState<Format>("png");
	const [profile, setProfile] = useState("");
	const [name, setName] = useState("");
	const [greeting, setGreeting] = useState<GreetingPrefs>({
		hidden: false,
		message: "",
	});
	const [welcomeInput, setWelcomeInput] = useState("");
	const [hideGreeting, setHideGreeting] = useState(false);
	const [query, setQuery] = useState("");
	const [searching, search] = useState(false);
	const [limit, setLimit] = useState(24);
	const [showLogin, setShowLogin] = useState(false);
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [authError, setAuthError] = useState("");

	const listRef = useRef<FlatList<Summary>>(null);
	const scrollOffset = useRef(0);
	const trash = screen === "trash";

	const home = useCallback(() => {
		setState(undefined);
		setScreen("library");
		setQuery("");
		search(false);
		setShowLogin(false);
		setAuthError("");
		setPassword("");
	}, []);

	const run = useCallback(
		async (kind: LibraryAction, task: () => Promise<void>) => {
			if (running.current) return;
			running.current = true;
			setAction(kind);
			setNotice("");
			try {
				await task();
			} catch (e) {
				if (kind === "greeting") {
					Alert.alert("Greeting not saved", "Your edits are still here. Try saving again.");
					return;
				}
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
				running.current = false;
				setAction(undefined);
			}
		},
		[],
	);

	useEffect(() => {
		let live = true;
		Promise.all([
			preferences(session),
			settings(session, "profile"),
			greetingPrefs(session),
		])
			.then(([type, data, greet]) => {
				if (!live) return;
				setFormat(type);
				if ("displayName" in data) {
					setName(data.displayName);
					setProfile(data.displayName);
				}
				setGreeting(greet);
				setWelcomeInput(greet.message);
				setHideGreeting(greet.hidden);
			})
			.catch(() => {
				if (live) Alert.alert("Could not load your settings");
			});
		return () => {
			live = false;
		};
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

	// Restore scroll position when returning to the gallery.
	useEffect(() => {
		if (!state && screen === "library" && rows && scrollOffset.current > 0) {
			const id = requestAnimationFrame(() => {
				listRef.current?.scrollToOffset({
					offset: scrollOffset.current,
					animated: false,
				});
			});
			return () => cancelAnimationFrame(id);
		}
	}, [state, screen, rows]);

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
	}, [state, pending, busy, screen, searching, home]);

	const [startDesign, design] = useState(false);
	const pick = useCallback(
		(layout = false) => {
			run("pick", async () => {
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
		},
		[run, session],
	);

	const openProject = useCallback(
		(item: Summary) => {
			run(trash ? "restore" : "open", async () => {
				const h = await projects.open(item.id);
				if (trash) {
					await projects.update(h.id, h.revision, {}, false);
					setRows((prev) => prev?.filter((row) => row.id !== h.id));
					setNotice("Project restored");
				} else {
					design(false);
					setState(h);
				}
			});
		},
		[run, projects, trash],
	);

	const headerGreeting = useMemo(
		() => timeGreeting(profile, greeting),
		[profile, greeting],
	);

	const renderItem = useCallback(
		({ item }: { item: Summary }) => (
			<ProjectCard
				session={session}
				item={item}
				trash={trash}
				disabled={busy}
				width={cardWidth}
				onOpen={openProject}
			/>
		),
		[session, trash, busy, cardWidth, openProject],
	);

	if (pending && Surface)
		return (
			<View style={[s.page, { paddingVertical: space[4], gap: space[4] }]}>
				<View
					style={{
						flex: 1,
						backgroundColor: palette.canvas,
						borderRadius: radius.md,
						overflow: "hidden",
					}}
				>
					<Surface
						style={{ flex: 1 }}
						spec={JSON.stringify({ key: pending.uri, uri: pending.uri })}
						onFailure={() => {}}
					/>
				</View>
				<View style={s.bar}>
					<Text accessibilityLiveRegion="polite" style={s.note}>
						Preparing private working copy…
					</Text>
					<Button
						label="Cancel"
						onPress={() => {
							pending.controller.abort();
							setPending(undefined);
						}}
					/>
				</View>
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

	if (screen === "settings") {
		const greetingDirty =
			name.trim() !== profile ||
			welcomeInput.trim() !== greeting.message ||
			hideGreeting !== greeting.hidden;
		return (
			<KeyboardAvoidingView behavior="padding" style={s.page}>
				<Header name="Settings" back={home} />
				<ScrollView
					keyboardShouldPersistTaps="handled"
					contentContainerStyle={{
						paddingVertical: space[4],
						gap: space[5],
						paddingBottom: space[8],
					}}
				>
					<View style={{ gap: space[3] }}>
						<Text style={s.label}>Gallery greeting</Text>
						<Field
							value={name}
							editable={!busy}
							onChangeText={setName}
							maxLength={60}
							placeholder="Display name (optional)"
							accessibilityLabel="Display name"
						/>
						<Field
							value={welcomeInput}
							editable={!busy}
							onChangeText={setWelcomeInput}
							maxLength={100}
							placeholder="Custom welcome note (optional)"
							accessibilityLabel="Custom welcome note"
						/>
						<View style={s.row}>
							<Button
								grow
								label={hideGreeting ? "Greeting hidden" : "Greeting visible"}
								selected={!hideGreeting}
								disabled={busy}
								onPress={() => setHideGreeting(!hideGreeting)}
							/>
							<Button
								grow
								kind="primary"
								label={action === "greeting" ? "Saving…" : "Save"}
								disabled={busy || !greetingDirty}
								onPress={() =>
									run("greeting", async () => {
										const cleanName = name.trim();
										Keyboard.dismiss();
										const savedGreet = await greetingPrefs(session, {
											displayName: cleanName,
											hidden: hideGreeting,
											message: welcomeInput.trim(),
										});
										setProfile(cleanName);
										setName(cleanName);
										setGreeting(savedGreet);
										setWelcomeInput(savedGreet.message);
										setHideGreeting(savedGreet.hidden);
										home();
										setNotice("Greeting saved");
									})
								}
							/>
						</View>
					</View>

					<View style={s.line} />

					<View style={{ gap: space[3] }}>
						<Text style={s.label}>Default export format</Text>
						<View style={s.row}>
							{(["png", "jpeg", "webp"] as const).map((f) => (
								<Button
									grow
									key={f}
									label={f.toUpperCase()}
									selected={format === f}
									disabled={busy}
									onPress={() =>
										run("format", async () => {
											setFormat(await preferences(session, f));
										})
									}
								/>
							))}
						</View>
						<Text style={s.note}>
							Location and camera metadata are stripped on export. JPEG fills
							transparency with white.
						</Text>
					</View>

					<View style={s.line} />

					<View style={{ gap: space[3] }}>
						<Text style={s.label}>Library</Text>
						<Button
							label="Trash"
							disabled={busy}
							icon={Trash2}
							onPress={() => {
								setRows(undefined);
								setQuery("");
								search(false);
								setScreen("trash");
							}}
						/>
						<Text style={s.note}>
							{guest
								? "Local device library · Originals stay private and offline."
								: "Signed-in library · Kept strictly separate from local guest work."}
						</Text>
					</View>

					{accountEnabled && (
						<>
							<View style={s.line} />
							<View style={{ gap: space[3] }}>
								<Text style={s.label}>Account</Text>
								{!guest ? (
									<Button
										kind="quiet"
										label={action === "signOut" ? "Signing out…" : "Sign out to local library"}
										icon={LogOut}
										disabled={busy}
										onPress={() =>
											run("signOut", async () => {
												await signOut();
												home();
											})
										}
									/>
								) : !showLogin ? (
									<Button
										kind="quiet"
										label="Sign in to account library"
										icon={LogIn}
										disabled={busy}
										onPress={() => setShowLogin(true)}
									/>
								) : (
									<View style={{ gap: space[3] }}>
										<Text style={s.note}>
											Opens a separate account library on this device. Local
											projects are never merged automatically.
										</Text>
										<Field
											value={email}
											onChangeText={setEmail}
											autoCapitalize="none"
											autoCorrect={false}
											keyboardType="email-address"
											accessibilityLabel="Email"
											placeholder="Email"
										/>
										<Field
											value={password}
											onChangeText={setPassword}
											secureTextEntry
											accessibilityLabel="Password"
											placeholder="Password"
										/>
										{!!authError && (
											<Text
												accessibilityLiveRegion="polite"
												style={[s.note, { color: palette.danger }]}
											>
												{authError}
											</Text>
										)}
										<View style={s.row}>
											<Button
												grow
												label="Cancel"
												disabled={busy}
												onPress={() => {
													setShowLogin(false);
													setPassword("");
													setAuthError("");
												}}
											/>
											<Button
												grow
												kind="primary"
												label={action === "signIn" ? "Signing in…" : "Sign in"}
												disabled={busy || !email.trim() || !password}
												onPress={() =>
													run("signIn", async () => {
														setAuthError("");
														try {
															await signIn(email, password);
															setPassword("");
															setShowLogin(false);
															home();
														} catch {
															setPassword("");
															setAuthError(
																"Could not sign in. Check your details and connection.",
															);
														}
													})
												}
											/>
										</View>
									</View>
								)}
							</View>
						</>
					)}
				</ScrollView>
			</KeyboardAvoidingView>
		);
	}

	return (
		<View style={s.page}>
			{trash ? (
				<Header name="Trash" back={home} />
			) : (
				<View
					style={[
						s.bar,
						{
							paddingTop: space[3],
							paddingBottom: space[2],
							alignItems: "flex-start",
						},
					]}
				>
					<View style={{ flex: 1, gap: space[1], paddingRight: space[2] }}>
						{headerGreeting ? (
							<>
								<Text
									numberOfLines={2}
									style={[
										s.title,
										{ fontSize: 26, lineHeight: 32, letterSpacing: -0.6 },
									]}
								>
									{headerGreeting.headline}
								</Text>
								{!!headerGreeting.subtitle && (
									<Text numberOfLines={2} style={s.note}>
										{headerGreeting.subtitle}
									</Text>
								)}
							</>
						) : (
							<View style={[s.row, { minHeight: 48 }]}>
								<Mark size={24} />
								<Text style={[s.strong, { fontSize: 18, letterSpacing: -0.3 }]}>
									Kroma
								</Text>
							</View>
						)}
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
							disabled={busy}
							onPress={() => {
								setName(profile);
								setWelcomeInput(greeting.message);
								setHideGreeting(greeting.hidden);
								setScreen("settings");
							}}
						/>
					</View>
				</View>
			)}

			{searching && (
				<View style={{ paddingBottom: space[3] }}>
					<Field
						autoFocus
						accessibilityLabel="Search projects"
						placeholder="Search projects"
						value={query}
						onChangeText={setQuery}
					/>
				</View>
			)}

			<FlatList
				ref={listRef}
				key={`${screen}-${columns}`}
				data={rows ?? []}
				keyboardShouldPersistTaps="handled"
				numColumns={columns}
				keyExtractor={(r) => r.id}
				columnWrapperStyle={{ gap: space[3] }}
				contentContainerStyle={{
					paddingTop: space[2],
					paddingBottom: 96,
					gap: space[5],
					flexGrow: 1,
				}}
				initialNumToRender={8}
				maxToRenderPerBatch={6}
				windowSize={5}
				removeClippedSubviews
				onScroll={(e) => {
					if (screen === "library" && !searching) {
						scrollOffset.current = e.nativeEvent.contentOffset.y;
					}
				}}
				scrollEventThrottle={64}
				ListHeaderComponent={
					!trash && !searching && rows && rows.length > 0 ? (
						<Text style={s.label}>Recent projects</Text>
					) : undefined
				}
				ListEmptyComponent={
					<View
						style={{
							flex: 1,
							justifyContent: "center",
							alignItems: "center",
							paddingVertical: space[8],
							gap: space[4],
						}}
					>
						{!rows ? (
							<ActivityIndicator color={palette.secondary} />
						) : trash || searching ? (
							<Text style={s.note}>
								{trash ? "Trash is empty." : "No matching projects."}
							</Text>
						) : (
							<>
								<Mark size={48} color={palette.secondary} />
								<View style={{ alignItems: "center", gap: space[2] }}>
									<Text
										style={[
											s.strong,
											{ fontSize: 18, textAlign: "center" },
										]}
									>
										Start your first edit
									</Text>
									<Text
										style={[s.note, { textAlign: "center", maxWidth: 260 }]}
									>
										Select one photo to edit, or up to six for a collage.
										Originals remain untouched.
									</Text>
								</View>
								<Button
									kind="primary"
									icon={Plus}
									label={action === "pick" ? "Opening…" : "New edit"}
									disabled={busy}
									onPress={() => pick(false)}
								/>
							</>
						)}
					</View>
				}
				renderItem={renderItem}
				ListFooterComponent={
					rows?.length === limit && limit < 200 ? (
						<View style={{ paddingTop: space[2] }}>
							<Button
								label="Load more"
								onPress={() => setLimit((n) => n + 24)}
							/>
						</View>
					) : undefined
				}
			/>

			{(notice || action === "open" || action === "restore") && (
				<View
					pointerEvents="none"
					style={{
						position: "absolute",
						alignSelf: "center",
						bottom: 84,
						backgroundColor: palette.elevated,
						paddingHorizontal: space[4],
						paddingVertical: space[2],
						borderRadius: radius.md,
					}}
				>
					<Text accessibilityLiveRegion="polite" style={s.strong}>
						{notice || (action === "open" ? "Opening project…" : "Restoring project…")}
					</Text>
				</View>
			)}

			{!trash && !searching && rows && rows.length > 0 && (
				<View
					pointerEvents="box-none"
					style={{
						position: "absolute",
						right: space[4],
						bottom: space[5],
					}}
				>
					<Button
						label={action === "pick" ? "Opening…" : "New edit"}
						icon={Plus}
						kind="primary"
						disabled={busy}
						onPress={() => pick(false)}
					/>
				</View>
			)}
		</View>
	);
}
