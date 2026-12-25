import { useState, useMemo, useEffect } from "react";
import { ScrollView, View, Text, Pressable } from "react-native";
import type { Project, Session } from "../../packages/offline/workspace.ts";
import type { State } from "../../packages/offline/projects.ts";
import { designSize } from "./project.ts";
import {
	collage,
	bestFit,
	layoutIndex,
	layouts,
	slots,
	words,
	signature,
} from "./collage.ts";
import { Button, Field, styles as s, accent, muted } from "./ui.tsx";
import { Preview } from "./Preview.tsx";

export function Layouts({
	item,
	session,
	preview,
	apply,
	cancel,
}: {
	item: State;
	session: Session;
	preview: (doc?: Project) => void;
	apply: (p: Project) => void;
	cancel: () => void;
}) {
	const doc = item.document;
	const [layout, choose] = useState(layoutIndex(doc));
	const [size, resize] = useState(designSize(doc));
	const [title, setTitle] = useState(words(doc)[0] ?? "");
	const [caption, setCaption] = useState(words(doc)[1] ?? "");
	const [mark, setMark] = useState(signature(doc));
	const photos = useMemo(() => slots(doc), [doc]);
	const choices = useMemo(
		() =>
			layouts.map((_, i) => {
				try {
					return collage(doc, photos, i, size, title, caption, mark);
				} catch {
					return undefined;
				}
			}),
		[doc, photos, size, title, caption, mark],
	);
	const changed =
		layout !== layoutIndex(doc) ||
		size !== designSize(doc) ||
		title !== (words(doc)[0] ?? "") ||
		caption !== (words(doc)[1] ?? "") ||
		mark !== signature(doc);
	const selected = changed ? choices[layout] : undefined;
	const best = bestFit(choices);
	useEffect(() => {
		preview(selected);
	}, [preview, selected]);
	return (
		<View style={{ gap: 10 }}>
			<Text style={s.label}>
				{photos.length} photos ·{" "}
				{best < 0 ? "Edit copy" : "Best fit · " + layouts[best]}
			</Text>
			<View style={s.row}>
				{layouts.map((name, i) => (
					<Pressable
						key={name}
						accessibilityRole="button"
						accessibilityState={{ selected: i === layout }}
						onPress={() => choose(i)}
						style={{ flex: 1, gap: 5 }}
					>
						<View
							style={{
								height: 84,
								borderRadius: 6,
								borderWidth: 1,
								borderColor: layout === i ? accent : "#383838",
								padding: 4,
							}}
						>
							{choices[i] && (
								<Preview
									session={session}
									item={{ ...item, document: choices[i] }}
									small
									contain
								/>
							)}
						</View>
						<Text
							style={[
								s.note,
								{
									color: layout === i ? accent : muted,
									textAlign: "center",
								},
							]}
						>
							{name}
						</Text>
					</Pressable>
				))}
			</View>
			<ScrollView horizontal showsHorizontalScrollIndicator={false}>
				{["1:1", "4:5", "9:16", "16:9"].map((label, i) => (
					<Button
						label={label}
						selected={size === i}
						key={label}
						onPress={() => resize(i)}
					/>
				))}
			</ScrollView>
			<Field
				accessibilityLabel="Headline"
				placeholder="Headline (optional)"
				value={title}
				onChangeText={setTitle}
				maxLength={90}
			/>
			<Field
				accessibilityLabel="Caption"
				placeholder="Caption (optional)"
				value={caption}
				onChangeText={setCaption}
				maxLength={120}
			/>
			<Field
				accessibilityLabel="Signature"
				placeholder="Signature (optional)"
				value={mark}
				onChangeText={setMark}
				maxLength={24}
			/>
			{changed && !selected && (
				<Text style={s.note}>
					Use shorter text and simple Latin characters.
				</Text>
			)}
			<View style={s.row}>
				<Button grow label="Cancel" onPress={cancel} />
				<Button
					grow
					kind="primary"
					label="Apply"
					disabled={!selected}
					onPress={() => selected && apply(selected)}
				/>
			</View>
		</View>
	);
}
