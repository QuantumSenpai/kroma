import type { z } from "zod";
import type { ExportSettings, ProjectDocument } from "./media.ts";
import type { Mutation, Change } from "./api.ts";
export interface Pending {
	operation: z.infer<typeof Mutation>;
	attempts: number;
	retryAfter: number;
	state: "queued" | "conflict" | "sending";
}
export interface LocalStore {
	// SQLite transaction or IndexedDB readwrite transaction
	commit(change: Pending): Promise<void>;
	queue(limit: number): Promise<Pending[]>;
	cursor(device: string): Promise<string>;
	apply(
		device: string,
		cursor: string,
		changes: readonly z.infer<typeof Change>[],
	): Promise<void>;
}
export interface Originals {
	open(assetId: string): Promise<ReadableStream<Uint8Array>>;
}
export type Render = (
	snapshot: z.infer<typeof ProjectDocument>,
	sources: Originals,
	settings: z.infer<typeof ExportSettings>,
	output: WritableStream<Uint8Array>,
) => Promise<void>;
