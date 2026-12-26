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
import { gradeSlot, slots } from "./collage.ts";
import { pixels } from "./project.ts";
import { accent, styles as s } from "./ui.tsx";

import { Surface, sourceSpec } from "./native.ts";
import type { PhotoRecipe } from "../../packages/contracts/photo.ts";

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
	draftRef?: Ref<(value?: PhotoRecipe) => void>;
};
export function Preview(props: Props) {
	return <Frame key={props.session.id + props.item.id} {...props} />;
}
function Frame(props: Props) {
	const { item, session, small, before, cropRatio } = props;
	const [crop, setCrop] = useState<State["document"]>();
	useImperativeHandle(props.cropRef, () => setCrop, []);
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
	const photos = state ? slots(state.document) : [];
	const ids = photos.length
		? photos.map((p) => p.assetId)
		: (state?.document.layers.flatMap((l) =>
				l.content.kind === "media" ? [l.content.assetId] : [],
			) ?? []);
	const id = ids[before ? (props.slot ?? 0) : 0] ?? ids[0];
	const keys = [...new Set(ids)].join(",");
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
	const doc =
		crop ??
		(draft && photos.length
			? gradeSlot(state.document, props.slot ?? 0, draft)
			: state.document);
	const spec = frameSpec(doc, before, photos.length ? undefined : draft);
	if (!Surface || !id || !spec)
		return (
			<Reference
				{...props}
				item={doc === state.document ? state : { ...state, document: doc }}
			/>
		);
	return (
		<View
			style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
			onLayout={cropRatio ? (e) => setFrame(e.nativeEvent.layout) : undefined}
		>
			{source && ids.every((k) => sources[k]) ? (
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
						sources: ids.length > 1 ? sources : undefined,
						...spec,
						nodes: props.floating
							? spec.nodes?.filter(
									(n) => !("id" in n && n.id === props.floating),
								)
							: spec.nodes,
						framing: !!crop && !before,
						revision: state.revision,
						small,
						edge: small
							? props.contain
								? 420
								: 220
							: draft || (crop && !before)
								? 720
								: 800,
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
	slot?: number;
	floating?: string;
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
