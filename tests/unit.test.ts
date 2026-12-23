import { expect, it } from "vitest";
import * as m from "../packages/contracts/media.ts";
import { createApp } from "../apps/api/app.ts";
import { routes } from "../apps/api/routes.ts";
const v = { schemaVersion: 1 };
const point = { ...v, x: 0, y: 0 };
const adj = {
	...v,
	exposure: 0,
	contrast: 0,
	saturation: 0,
	curve: [point, { ...point, x: 1 }],
};
const edit = {
	...v,
	kind: "adjust",
	settings: adj,
	mask: {
		...v,
		kind: "linear",
		start: point,
		end: { ...point, y: 1 },
		feather: 0,
	},
};
const id = crypto.randomUUID();
const layer = {
	...v,
	id,
	opacity: 1,
	content: { kind: "media", assetId: id },
	edits: [edit],
};
const project = { ...v, name: "fixture", layers: [layer] };
it("round trips a versioned edit tree", () => {
	expect(m.readProject(project)).toEqual(project);
	expect(
		m.Preset.parse({ ...v, name: "fixture", intensity: 1, edits: [edit] })
			.edits,
	).toEqual([edit]);
	expect(
		m.ExportSettings.parse({
			...v,
			width: 1,
			height: 1,
			format: "png",
			metadata: "strip",
			range: "SDR",
		}).format,
	).toBe("png");
});
it("rejects incompatible versions, unordered knots and retired inputs", () => {
	expect(() => m.readProject({ ...project, schemaVersion: 2 })).toThrow();
	expect(
		m.ImageAdjustment.safeParse({ ...adj, curve: [point, point] }).success,
	).toBe(false);
	for (const extra of [
		{ kind: "video" },
		{ timeline: {} },
		{
			export: {
				...v,
				width: 1,
				height: 1,
				format: "h264",
				metadata: "strip",
				range: "SDR",
			},
		},
	]) {
		expect(m.ProjectDocument.safeParse({ ...project, ...extra }).success).toBe(
			false,
		);
	}
	expect(
		m.MediaAsset.safeParse({
			...v,
			width: 1,
			height: 1,
			bytes: 100,
			mime: "video/mp4",
		}).success,
	).toBe(false);
});
it("blocks script fields even in nested templates", () => {
	const t = { ...v, width: 1, height: 1, name: "test", layers: [layer] };
	expect(m.Template.safeParse(t).success).toBe(true);
	expect(
		m.Template.safeParse({ ...t, layers: [{ ...layer, script: "alert()" }] })
			.success,
	).toBe(false);
	expect(
		m.MediaAsset.safeParse({
			...v,
			width: 0,
			height: 1,
			mime: "image/png",
			bytes: -1,
		}).success,
	).toBe(false);
});
it("protects every route, caps bodies and rate, omits secrets", async () => {
	const logs: string[] = [];
	const key = "dummy".repeat(5);
	const { app, close } = createApp(
		{
			DATABASE_URL: "postgres://localhost/test",
			SUPABASE_URL: "http://localhost:54321",
			SUPABASE_ANON_KEY: key,
			SUPABASE_SERVICE_ROLE_KEY: key,
			CORS_ORIGIN: "https://example.org",
			PORT: 8787,
		},
		routes.length + 1,
		(line) => logs.push(line),
	);
	for (const r of routes)
		expect(
			(await app.request(r.path.replace(":id", id), { method: r.method }))
				.status,
		).toBe(401);
	expect(
		(
			await app.request("/v1/projects", {
				method: "POST",
				body: key.repeat(11000),
			})
		).status,
	).toBe(413);
	const res = await app.request("/health", {
		headers: { Origin: "https://other.example" },
	});
	expect(res.status).toBe(429);
	expect(res.headers.get("x-request-id")).toBeTruthy();
	expect(res.headers.get("access-control-allow-origin")).not.toBe(
		"https://other.example",
	);
	expect(logs.join("")).not.toContain(key);
	await close();
});
