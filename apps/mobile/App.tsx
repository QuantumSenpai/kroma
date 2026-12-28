import { Geist_300Light } from "@expo-google-fonts/geist/300Light/index.js";
import { Geist_400Regular } from "@expo-google-fonts/geist/400Regular/index.js";
import { Geist_500Medium } from "@expo-google-fonts/geist/500Medium/index.js";
import { Geist_600SemiBold } from "@expo-google-fonts/geist/600SemiBold/index.js";
import { Geist_900Black } from "@expo-google-fonts/geist/900Black/index.js";
import { GeistPixel_400Regular } from "@expo-google-fonts/geist-pixel/400Regular/index.js";
import { IBMPlexMono_400Regular } from "@expo-google-fonts/ibm-plex-mono/400Regular/index.js";
import { IBMPlexMono_700Bold } from "@expo-google-fonts/ibm-plex-mono/700Bold/index.js";
import { InstrumentSerif_400Regular } from "@expo-google-fonts/instrument-serif/400Regular/index.js";
import { InstrumentSerif_400Regular_Italic } from "@expo-google-fonts/instrument-serif/400Regular_Italic/index.js";
import { useFonts } from "expo-font";
import { useCallback, useEffect, useRef, useState } from "react";
import { StatusBar, Text, View } from "react-native";
import Animated, { FadeOut, useReducedMotion } from "react-native-reanimated";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { account } from "../../packages/domain/auth.ts";
import { cleanup } from "../../packages/offline/media.ts";
import type { Session } from "../../packages/offline/workspace.ts";
import { engine } from "./native.ts";
import { Studio } from "./Studio.tsx";
import { mobile } from "./storage.ts";
import {
	AnimatedMark,
	Button,
	Mark,
	motion,
	palette,
	ReducedMotionContext,
	styles as s,
	space,
} from "./ui.tsx";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
export const accountConfigured = !!(
	url &&
	key &&
	(/^https:\/\//.test(url) || (__DEV__ && url === "http://127.0.0.1:54321"))
);

let principal: string | null = null;
let store: ReturnType<typeof mobile> | undefined;
let client: ReturnType<typeof account> | undefined;

async function openLocalSession() {
	store ??= mobile(() => principal, "kroma-studio.db").catch((error) => {
		store = undefined;
		throw error;
	});
	const spaces = await store;
	spaces.lock();
	principal = null;
	const list = await spaces.list();
	const wid = list[0] ?? (await spaces.guest());
	const active = await spaces.open(wid);
	cleanup(active).catch(() => {});
	return active;
}

async function openAccountSession(
	email: string,
	password: string,
	recover: () => void,
) {
	if (!url || !key || !accountConfigured || !store)
		throw Error("account unavailable");
	const spaces = await store;
	const auth = account(url, key);
	const { data, error } = await auth.login(email.trim(), password);
	if (error || !data.user?.email_confirmed_at || data.user.is_anonymous)
		throw Error("auth failed");
	spaces.lock();
	engine?.clear();
	principal = data.user.id;
	client = auth;
	try {
		let wid = (await spaces.list())[0];
		if (!wid) {
			const owner = principal;
			principal = null;
			wid = await spaces.guest();
			principal = owner;
			await spaces.claim(wid, true);
		}
		const active = await spaces.open(wid);
		cleanup(active).catch(() => {});
		return active;
	} catch (e) {
		principal = null;
		client = undefined;
		spaces.lock();
		recover();
		await auth.logout().catch(() => {});
		throw e;
	}
}

export default function App() {
	const [fontsReady, fontError] = useFonts({
		Geist: Geist_400Regular,
		GeistLight: Geist_300Light,
		GeistMedium: Geist_500Medium,
		Bold: Geist_600SemiBold,
		GeistBlack: Geist_900Black,
		Pixel: GeistPixel_400Regular,
		Mono: IBMPlexMono_400Regular,
		MonoBold: IBMPlexMono_700Bold,
		Serif: InstrumentSerif_400Regular_Italic,
		SerifRegular: InstrumentSerif_400Regular,
	});
	const reduced = useReducedMotion();
	const [session, setSession] = useState<Session>();
	const [guest, setGuest] = useState(true);
	const [bootError, setBootError] = useState(false);
	const [introDone, setIntroDone] = useState(false);
	const started = useRef(false);

	const bootLocal = useCallback(() => {
		setSession(undefined);
		setBootError(false);
		openLocalSession()
			.then((active) => {
				setGuest(true);
				setSession(active);
			})
			.catch(() => {
				setBootError(true);
			});
	}, []);

	// Open local guest workspace immediately on cold start without a guest gate.
	useEffect(() => {
		if (started.current) return;
		started.current = true;
		bootLocal();
	}, [bootLocal]);

	// 540ms aperture-K reveal runs concurrently with workspace boot and never replays on resume.
	useEffect(() => {
		if (introDone) return;
		const t = setTimeout(() => setIntroDone(true), reduced ? 0 : 540);
		return () => clearTimeout(t);
	}, [reduced, introDone]);

	const signIn = useCallback(
		async (email: string, password: string) => {
			const active = await openAccountSession(email, password, bootLocal);
			setGuest(false);
			setSession(active);
		},
		[bootLocal],
	);

	const signOut = useCallback(async () => {
		setSession(undefined);
		const spaces = await store;
		spaces?.lock();
		engine?.clear();
		principal = null;
		const previous = client;
		client = undefined;
		if (previous) await previous.logout().catch(() => {});
		bootLocal();
	}, [bootLocal]);

	const ready = (fontsReady || !!fontError) && !!session;
	const showIntro = !bootError && (!ready || !introDone);

	return (
		<ReducedMotionContext.Provider value={!!reduced}>
			<SafeAreaProvider>
				<StatusBar barStyle="light-content" />
				<SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }}>
					{ready && session ? (
						<Studio
							key={session.id}
							session={session}
							guest={guest}
							accountEnabled={accountConfigured}
							signIn={signIn}
							signOut={signOut}
						/>
					) : bootError ? (
						<View
							style={[
								s.page,
								{
									alignItems: "center",
									justifyContent: "center",
									gap: space[5],
								},
							]}
						>
							<Mark size={56} />
							<Text style={[s.strong, { textAlign: "center" }]}>
								Could not open your local library
							</Text>
							<Text style={[s.note, { textAlign: "center", maxWidth: 260 }]}>
								Check available device storage and try again. Your existing
								photos remain safe.
							</Text>
							<Button kind="primary" label="Try again" onPress={bootLocal} />
						</View>
					) : null}

					{showIntro && (
						<Animated.View
							pointerEvents="none"
							exiting={reduced ? undefined : FadeOut.duration(motion.screen)}
							style={{
								position: "absolute",
								inset: 0,
								backgroundColor: palette.bg,
								alignItems: "center",
								justifyContent: "center",
							}}
						>
							<AnimatedMark size={76} />
						</Animated.View>
					)}
				</SafeAreaView>
			</SafeAreaProvider>
		</ReducedMotionContext.Provider>
	);
}
