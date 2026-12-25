import {
	useRef,
	useEffect,
	useState,
	useImperativeHandle,
	type Ref,
} from "react";
import {
	ActivityIndicator,
	Image,
	Text,
	View,
	useWindowDimensions,
} from "react-native";
import { File, Paths } from "expo-file-system";
import { encodePng } from "../../packages/offline/encode-png.ts";
import type { Session } from "../../packages/offline/workspace.ts";
import { Projects, type State } from "../../packages/offline/projects.ts";
import { frameSpec } from "./frames.ts";
import { pixels } from "./project.ts";
import { accent, styles as s } from "./ui.tsx";

import { Surface, sourceSpec } from "./native.ts";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";

type Props = {
	session: Session;
	item: State | { id: string; revision: number };
	before?: boolean;
	small?: boolean;
	contain?: boolean;
	guides?: boolean;
	cropRatio?: number;
	draftRef?: Ref<(value?: PhotoRecipe) => void>;
};
export function Preview(props: Props) {
	return <Frame key={props.session.id + props.item.id} {...props} />;
}
function Frame(props: Props) {
	const { item, session, small, before, cropRatio } = props;
	const [draft, setDraft] = useState<PhotoRecipe>();
	const surface = useRef<{
		draft(value: string, revision: number): Promise<void>;
	}>(null);
	const [resolved, setResolved] = useState<State>();
	const [failed, fail] = useState(false);
	useEffect(() => {
		if ("document" in item) return;
		let live = true;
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
	const assetId = state?.document.layers.find(
		(l) => l.content.kind === "media",
	)?.content;
	const id = assetId?.kind === "media" ? assetId.assetId : undefined;
	const [source, setSource] =
		useState<Awaited<ReturnType<typeof sourceSpec>>>();
	useEffect(() => {
		if (!id || !Surface) return;
		fail(false);
		let live = true;
		sourceSpec(session, id)
			.then((value) => {
				if (live) setSource(value);
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [id, session]);
	const [frame, setFrame] = useState({ width: 0, height: 0 });
	useImperativeHandle(props.draftRef, () => (next) => {
		if (
			surface.current?.draft &&
			state &&
			!state.document.scene &&
			!before &&
			!draft &&
			(!next || frameSpec(state.document, false, next))
		) {
			surface.current
				.draft(next ? JSON.stringify(next) : "", state.revision)
				.catch(() => fail(true));
		} else setDraft(next);
	});
	if (failed) return <Text style={s.note}>Preview unavailable</Text>;
	if (!state) return <ActivityIndicator color={accent} />;
	const spec = frameSpec(state.document, before, draft);
	if (!Surface || !id || !spec) return <Reference {...props} item={state} />;
	return (
		<View
			style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
			onLayout={cropRatio ? (e) => setFrame(e.nativeEvent.layout) : undefined}
		>
			{source && source.assetId === id ? (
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
					spec={JSON.stringify({
						...source,
						...spec,
						revision: state.revision,
						small,
						edge: small ? (props.contain ? 420 : 220) : draft ? 480 : 800,
						guides: props.guides
							? state.document.scene?.pages[0]?.safe
							: undefined,
						cover: (!!small && !props.contain) || !!cropRatio,
					})}
					onFailure={() => fail(true)}
				/>
			) : (
				<ActivityIndicator color={accent} />
			)}
		</View>
	);
}

function Reference({
	session,
	item,
	before = false,
	small = false,
	cropRatio,
}: {
	session: Session;
	item: State | { id: string; revision: number };
	before?: boolean;
	small?: boolean;
	cropRatio?: number;
}) {
	const [uri, setUri] = useState("");
	const [failed, fail] = useState(false);
	const [loading, setLoading] = useState(true);
	const [frame, setFrame] = useState({ width: 0, height: 0 });
	const screen = useWindowDimensions();
	const edge = small
		? 320
		: Math.min(1600, Math.round(screen.width * screen.scale * 1.25));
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
				<ActivityIndicator style={{ position: "absolute" }} color={accent} />
			)}
			{failed && <Text style={s.note}>Preview unavailable</Text>}
		</View>
	);
}
