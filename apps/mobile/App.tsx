import { useEffect, useState } from "react";
import {
	ActivityIndicator,
	BackHandler,
	Image,
	KeyboardAvoidingView,
	ScrollView,
	StatusBar,
	Text,
	View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import Animated, {
	FadeIn,
	FadeInUp,
	useReducedMotion,
} from "react-native-reanimated";
import { useFonts } from "expo-font";
import { Geist_400Regular } from "@expo-google-fonts/geist/400Regular/index.js";
import { Geist_600SemiBold } from "@expo-google-fonts/geist/600SemiBold/index.js";
import { GeistPixel_400Regular } from "@expo-google-fonts/geist-pixel/400Regular/index.js";
import { IBMPlexMono_400Regular } from "@expo-google-fonts/ibm-plex-mono/400Regular/index.js";
import { InstrumentSerif_400Regular_Italic } from "@expo-google-fonts/instrument-serif/400Regular_Italic/index.js";
import { ArrowRight, LogIn, WifiOff } from "lucide-react-native";
import { account } from "../../packages/domain/auth.ts";
import type { Session } from "../../packages/offline/workspace.ts";
import { cleanup } from "../../packages/offline/media.ts";
import { engine } from "./native.ts";
import { mobile } from "./storage.ts";
import {
	Button,
	Field,
	Mark,
	Reveal,
	accent,
	coral,
	ink,
	paper,
	styles as s,
} from "./ui.tsx";
import { Studio } from "./Studio.tsx";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const configured = !!(
	url &&
	key &&
	(/^https:\/\//.test(url) || (__DEV__ && url === "http://127.0.0.1:54321"))
);
let principal: string | null = null;
let store: ReturnType<typeof mobile> | undefined;
let client: ReturnType<typeof account> | undefined;

function Opening() {
	const reduce = useReducedMotion();
	return (
		<View
			style={{
				flex: 1,
				alignItems: "center",
				justifyContent: "center",
				gap: 28,
			}}
		>
			<Mark size={108} animated />
			<Animated.View
				entering={reduce ? undefined : FadeInUp.delay(350).duration(300)}
				style={s.row}
			>
				{[accent, "#F5E889", coral, "#55A69A"].map((color) => (
					<View
						key={color}
						style={{ width: 16, height: 4, backgroundColor: color }}
					/>
				))}
			</Animated.View>
		</View>
	);
}

function Welcome({ enter }: { enter: (session: Session) => void }) {
	const [login, setLogin] = useState(false);
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		const sub = BackHandler.addEventListener("hardwareBackPress", () => {
			if (busy) return true;
			if (!login) return false;
			setLogin(false);
			setError("");
			setPassword("");
			return true;
		});
		return () => sub.remove();
	}, [busy, login]);
	async function start() {
		if (busy) return;
		setBusy(true);
		setError("");
		try {
			store ??= mobile(() => principal, "kroma-studio.db");
			const spaces = await store;
			spaces.lock();
			principal = null;
			if (login) {
				if (!url || !key || !configured) throw Error();
				client = account(url, key);
				const { data, error } = await client.login(email.trim(), password);
				setPassword("");
				if (error || !data.user?.email_confirmed_at || data.user.is_anonymous)
					throw Error();
				principal = data.user.id;
			}
			let wid = (await spaces.list())[0];
			if (!wid) {
				const owner = principal;
				principal = null;
				wid = await spaces.guest();
				if (owner) {
					principal = owner;
					await spaces.claim(wid, true);
				}
			}
			const active = await spaces.open(wid);
 await cleanup(active);
 enter(active);
		} catch {
			principal = null;
			client = undefined;
			setError(
				login
					? "Could not sign in. Check your details and connection."
					: "Could not open your library. Check free space and try again.",
			);
			setBusy(false);
		}
	}
	return (
		<KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
			<ScrollView
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={{
					flexGrow: 1,
					padding: 23,
					gap: 20,
					justifyContent: "space-between",
				}}
			>
				<Reveal>
					<View style={s.bar}>
						<View style={s.row}>
							<Mark size={32} />
							<Text style={[s.strong, { fontSize: 29, letterSpacing: -1.2 }]}>
								kroma
							</Text>
						</View>
						<Text style={s.label}>Photo studio</Text>
					</View>
				</Reveal>
				{login ? (
					<View
						style={{
							height: 192,
							flexDirection: "row",
							gap: 5,
							alignItems: "center",
						}}
					>
						{[0, 1, 2, 3, 4].map((i) => (
							<Animated.View
								key={i}
								entering={FadeIn.duration(300).delay(i * 55)}
								style={{
									flex: 1,
									height: 192 - Math.abs(i - 2) * 32,
									overflow: "hidden",
									justifyContent: "center",
								}}
							>
								<Image
									source={require("./art/ridge.png")}
									style={{
										position: "absolute",
										width: "500%",
										height: 192,
										left: (-100 * i + "%") as `${number}%`,
									}}
								/>
							</Animated.View>
						))}
					</View>
				) : (
					<Reveal delay={90}>
						<View style={{ marginVertical: 10 }}>
							<View
								style={{
									backgroundColor: accent,
									position: "absolute",
									top: 0,
									bottom: 0,
									left: 6,
									right: 6,
									transform: [{ rotate: "-6deg" }],
								}}
							/>
							<View
								style={{
									backgroundColor: paper,
									padding: 12,
									transform: [{ rotate: "3deg" }],
								}}
							>
								<Image
									source={require("./art/ridge.png")}
									style={{
										width: "100%",
										height: undefined,
										aspectRatio: 1.58,
									}}
								/>
								<View style={[s.bar, { minHeight: 40, paddingTop: 8 }]}>
									<Text
										style={{ fontFamily: "Serif", fontSize: 29, color: ink }}
									>
										Afterlight
									</Text>
									<Text style={[s.label, { color: ink }]}>01 / 04</Text>
								</View>
							</View>
						</View>
					</Reveal>
				)}
				<Reveal key={String(login)} delay={login ? 0 : 160}>
					<View style={{ gap: 14 }}>
						<Text style={[s.title, { fontSize: 44, lineHeight: 49 }]}>
							{login ? "Welcome back" : "Your studio, "}
							{!login && (
								<Text
									style={{ fontFamily: "Serif", color: accent, fontSize: 51 }}
								>
									offline.
								</Text>
							)}
						</Text>
						{login ? (
							<>
								<Text style={s.note}>
									Sign in to a separate library on this device. Your guest work
									stays here.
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
							</>
						) : (
							<Text style={s.note}>
								Edit photos and make posters. Your originals stay on this
								device.
							</Text>
						)}
						{error && (
							<Text
								accessibilityLiveRegion="polite"
								style={[s.note, { color: coral }]}
							>
								{error}
							</Text>
						)}
						<Button
							kind="primary"
							label={
								busy ? "Opening…" : login ? "Sign in" : "Continue as guest"
							}
							icon={ArrowRight}
							onPress={start}
							disabled={busy || (login && (!password || !email.trim()))}
						/>
						{configured ? (
							<Button
								kind="quiet"
								icon={login ? WifiOff : LogIn}
								label={login ? "Back to guest" : "Sign in"}
								disabled={busy}
								onPress={() => {
									setLogin(!login);
									setError("");
									setPassword("");
								}}
							/>
						) : (
							<Text
								style={[s.label, { textAlign: "center", paddingVertical: 10 }]}
							>
								No account needed
							</Text>
						)}
					</View>
				</Reveal>
			</ScrollView>
		</KeyboardAvoidingView>
	);
}

export default function App() {
	const [ready, error] = useFonts({
		Geist: Geist_400Regular,
		Bold: Geist_600SemiBold,
		Pixel: GeistPixel_400Regular,
		Mono: IBMPlexMono_400Regular,
		Serif: InstrumentSerif_400Regular_Italic,
	});
	const [session, setSession] = useState<Session>();
	const [opening, setOpening] = useState(true);
	const reduced = useReducedMotion();
	useEffect(() => {
		const t = setTimeout(() => setOpening(false), reduced ? 120 : 1250);
		return () => clearTimeout(t);
	}, [reduced]);
	async function leave() {
		const spaces = await store;
		spaces?.lock();
 engine?.clear();
		principal = null;
		const previous = client;
		client = undefined;
		setSession(undefined);
		if (previous) await previous.logout().catch(() => {});
	}
	return (
		<SafeAreaProvider>
			<StatusBar barStyle="light-content" />
			<SafeAreaView style={{ flex: 1, backgroundColor: ink }}>
				{opening ? (
					<Opening />
				) : !ready && !error ? (
					<ActivityIndicator color={accent} />
				) : session ? (
					<Studio session={session} guest={principal === null} leave={leave} />
				) : (
					<Welcome enter={setSession} />
				)}
			</SafeAreaView>
		</SafeAreaProvider>
	);
}
