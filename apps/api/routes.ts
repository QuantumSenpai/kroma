import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as api from "../../packages/contracts/api.ts";
import { id, MediaAsset } from "../../packages/contracts/media.ts";
import {
	get,
	list,
	revisions,
	write,
	type Tx,
} from "../../packages/database/store.ts";
import { apply, pullPage } from "../../packages/database/sync.ts";
import { Failure } from "../../packages/domain/errors.ts";

type Context = {
	tx: Tx;
	user: string;
	id: string;
	storage: SupabaseClient["storage"];
};
export type Route = {
	method: string;
	path: string;
	input: z.ZodType;
	output: z.ZodType;
	run: (ctx: Context, raw: unknown) => Promise<unknown>;
};
export const routes: Route[] = [];
function add<T extends z.ZodType>(
	method: string,
	path: string,
	input: T,
	output: z.ZodType,
	handler: (ctx: Context, data: z.infer<T>) => Promise<unknown>,
) {
	routes.push({
		method,
		path: `/v1/${path}`,
		input,
		output,
		run: async (ctx, raw) => {
			const value = input.safeParse(raw);
			if (!value.success) throw new Failure(400, "invalid_input");
			return output.parse(await handler(ctx, value.data));
		},
	});
}
const empty = z.strictObject({});
const page = (r: api.Resource) =>
	z.strictObject({
		items: z.array(api.entity(r)),
		next: z.string().nullable(),
	});
for (const r of api.resources) {
	const path =
		(
			{
				profiles: "me",
				user_preferences: "preferences",
				media_assets: "assets",
			} as Partial<Record<api.Resource, string>>
		)[r] ?? r;
	const out = api.entity(r);
	if (r === "profiles" || r === "user_preferences") {
		add("GET", path, empty, out, (c) => get(c.tx, r, c.user));
		add("PATCH", path, api.update(r), out, (c, d) =>
			write(c.tx, r, { ...d, id: c.user }),
		);
		continue;
	}
	add("POST", path, api.create(r), out, (c, d) => write(c.tx, r, d));
	if (r !== "media_assets")
		add("GET", path, api.page, page(r), (c, d) =>
			list(c.tx, r, d.after, Number(d.limit ?? 5)),
		);
	if (r === "media_assets" || r === "projects")
		add("GET", `${path}/:id`, empty, out, (c) => get(c.tx, r, c.id));
	if (r !== "media_assets" && r !== "devices")
		add("PATCH", `${path}/:id`, api.update(r), out, (c, d) =>
			write(c.tx, r, { ...d, id: c.id }),
		);
	add("DELETE", `${path}/:id`, api.base, out, (c, d) =>
		write(c.tx, r, { ...d, id: c.id }),
	);
}
add("GET", "projects/:id/revisions", api.history, page("projects"), (c, d) =>
	revisions(c.tx, c.id, d.after ?? "0", Number(d.limit ?? 5)),
);
add(
	"POST",
	"projects/:id/revisions",
	api.update("projects"),
	api.entity("projects"),
	(c, d) => write(c.tx, "projects", { ...d, id: c.id }),
);
add("POST", "sync/push", api.push, api.pushed, (c, d) => apply(c.tx, d));
add("GET", "sync/pull", api.pull, api.changes, (c, d) =>
	pullPage(c.tx, d.deviceId, d.after ?? "0", Number(d.limit ?? 5)),
);

async function asset(c: Context, uploaded: boolean) {
	const row = await get(c.tx, "media_assets", c.id);
	if (!MediaAsset.safeParse(row.document).success)
		throw new Failure(409, "unsupported_document");
	if (row.uploaded !== uploaded) throw new Failure(409, "asset_state");
	return {
		bucket: c.storage.from("originals"),
		path: `${c.user}/${c.id}`,
		row,
	};
}
add("POST", "assets/:id/upload-url", empty, api.signed, async (c) => {
	const { bucket, path } = await asset(c, false);
	const { data, error } = await bucket.createSignedUploadUrl(path, {
		upsert: false,
	});
	if (error) throw new Failure(503, "storage_unavailable");
	return { url: data.signedUrl };
});
add(
	"POST",
	"assets/:id/complete",
	api.base,
	api.entity("media_assets"),
	async (c, d) => {
		const { bucket, path, row } = await asset(c, false);
		const expected = MediaAsset.parse(row.document);
		const { data, error } = await bucket.info(path);
		if (
			error ||
			Number(data.size) !== expected.bytes ||
			data.contentType !== expected.mime
		)
			throw new Failure(409, "object_mismatch");
		return write(c.tx, "media_assets", { ...d, id: c.id }, true);
	},
);
add("GET", "assets/:id/download-url", empty, api.signed, async (c) => {
	const { bucket, path } = await asset(c, true);
	const { data, error } = await bucket.createSignedUrl(path, 60, {
		download: true,
	});
	if (error) throw new Failure(503, "storage_unavailable");
	return { url: data.signedUrl };
});
export const params = z.strictObject({ id });
