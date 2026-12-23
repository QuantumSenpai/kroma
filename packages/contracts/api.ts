import { z } from "zod";
import { id, MediaAsset, ProjectDocument, Preset, Template } from "./media.ts";
const obj = z.strictObject;
export const documents = {
	profiles: obj({
		schemaVersion: z.literal(1),
		displayName: z.string().max(100),
	}),
	user_preferences: obj({
		schemaVersion: z.literal(1),
		theme: z.enum(["light", "dark", "system"]),
	}),
	devices: obj({
		schemaVersion: z.literal(1),
		name: z.string().min(1).max(80),
		platform: z.enum(["android", "ios", "web"]),
	}),
	projects: ProjectDocument,
	media_assets: MediaAsset,
	presets: Preset,
	templates: Template,
};
export type Resource = keyof typeof documents;
export const resources = Object.keys(documents) as Resource[];
export const revision = z.int().positive().max(2147483647);
export const base = obj({ baseRevision: revision });
export const create = (r: Resource) => obj({ id, document: documents[r] });
export const update = (r: Resource) => base.extend({ document: documents[r] });
// Only responses can carry opaque, read-only documents from earlier clients.
const stored = (r: Resource) =>
	r === "projects" || r === "media_assets"
		? z.union([
				documents[r],
				z
					.looseObject({ schemaVersion: z.int().positive() })
					.describe("Unsupported document, read only"),
			])
		: documents[r];
export const entity = (r: Resource) =>
	obj({
		id,
		revision,
		document: stored(r),
		deleted: z.boolean(),
		...(r === "media_assets" ? { uploaded: z.boolean() } : {}),
	});
const limit = z
	.string()
	.regex(/^([1-9]|10)$/)
	.optional();
export const page = obj({ after: id.optional(), limit });
export const history = obj({
	after: z
		.string()
		.regex(/^[0-9]{1,9}$/)
		.optional(),
	limit,
});
export const cursor = z
	.string()
	.regex(/^\d{1,19}$/)
	.refine((s) => /^\d{1,19}$/.test(s) && BigInt(s) <= 9223372036854775807n);
export const pull = obj({ deviceId: id, after: cursor.optional(), limit });
export const Change = z.union(
	resources.map((resource) =>
		obj({
			cursor,
			resource: z.literal(resource),
			id,
			revision,
			document: stored(resource).nullable(),
			deleted: z.boolean(),
			uploaded: z.boolean().nullable(),
		}),
	),
);
export const changes = obj({ items: z.array(Change), next: cursor });
const editable = ["projects", "presets", "templates"] as const;
export const Mutation = z.union(
	editable.flatMap((resource) => {
		const common = { operationId: id, resource: z.literal(resource), id };
		return [
			obj({
				...common,
				action: z.literal("create"),
				document: documents[resource],
			}),
			obj({
				...common,
				action: z.literal("update"),
				baseRevision: revision,
				document: documents[resource],
			}),
			obj({ ...common, action: z.literal("delete"), baseRevision: revision }),
		];
	}),
);
export const push = obj({
	deviceId: id,
	operations: z.array(Mutation).min(1).max(20),
});
export const receipt = obj({ operationId: id, id, revision });
export const pushed = obj({ results: z.array(receipt) });
export const failure = obj({ error: obj({ code: z.string(), requestId: id }) });
export const signed = obj({ url: z.url() });
export const status = obj({ ok: z.literal(true) });
