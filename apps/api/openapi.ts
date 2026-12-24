import {Scene} from "../../packages/contracts/scene.ts";
import { writeFileSync } from "node:fs";
import { z } from "zod";
import { routes } from "./routes.ts";
import { failure, status } from "../../packages/contracts/api.ts";
import { id } from "../../packages/contracts/media.ts";
import { PhotoRecipe } from "../../packages/contracts/photo.ts";
const photoRef = "#/components/schemas/PhotoRecipe";
const schema = (s: z.ZodType) => z.toJSONSchema(s, { io: "input", override(ctx) {
 if(ctx.zodSchema===PhotoRecipe||ctx.zodSchema===Scene){
 for(const key of Object.keys(ctx.jsonSchema))delete ctx.jsonSchema[key];
 ctx.jsonSchema.$ref=ctx.zodSchema===Scene?"#/components/schemas/Scene":photoRef;
 }
} });
const content = (s: z.ZodType) => ({
	"application/json": { schema: schema(s) },
});
const paths: Record<string, Record<string, unknown>> = {};
for (const r of [
	...routes,
	...["health", "ready"].map((name) => ({
		method: "GET",
		path: `/${name}`,
		input: z.strictObject({}),
		output: status,
	})),
]) {
	const path = r.path.replace(":id", "{id}");
	const props = schema(r.input).properties ?? {};
	const query = r.method === "GET";
	paths[path] ??= {};
	const entry = paths[path];
	entry[r.method.toLowerCase()] = {
		security: path.startsWith("/v1/") ? [{ bearer: [] }] : [],
		parameters: [
			...(path.includes("{id}")
				? [{ name: "id", in: "path", required: true, schema: schema(id) }]
				: []),
			...(query
				? Object.entries(props).map(([name, schema]) => ({
						name,
						in: "query",
						required: name === "deviceId",
						schema,
					}))
				: []),
		],
		requestBody:
			!query && Object.keys(props).length
				? { required: true, content: content(r.input) }
				: undefined,
		responses: {
			200: { description: "Success", content: content(r.output) },
			default: { description: "Request failed", content: content(failure) },
		},
	};
}
writeFileSync(
	"docs/api/openapi.json",
	`${JSON.stringify({ openapi: "3.1.0", info: { title: "Kroma", version: "1.0.0" }, components: { schemas: { Scene:z.toJSONSchema(Scene,{io:"input"}), PhotoRecipe: z.toJSONSchema(PhotoRecipe,{io:"input"}) }, securitySchemes: { bearer: { type: "http", scheme: "bearer" } } }, paths }, null, 2)}\n`,
);
