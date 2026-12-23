import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { getConnInfo } from "@hono/node-server/conninfo";
import { createClient } from "@supabase/supabase-js";
import type { Config } from "../../packages/config/env.ts";
import { failure, status } from "../../packages/contracts/api.ts";
import { Failure } from "../../packages/domain/errors.ts";
import { database } from "../../packages/database/store.ts";
import { params, routes } from "./routes.ts";

type Env = { Variables: { requestId: string } };
function fail(c: Context<Env>, err: Failure) {
	return c.json(
		failure.parse({
			error: { code: err.message, requestId: c.get("requestId") },
		}),
		err.status,
	);
}
export function createApp(
	env: Config,
	maxRequests = 120,
	log = (line: string) => console.info(line),
) {
	const app = new Hono<Env>();
	const db = database(env.DATABASE_URL);
	const options = {
		auth: {
			persistSession: false,
			autoRefreshToken: false,
			detectSessionInUrl: false,
		},
		global: {
			fetch: (url: RequestInfo | URL, init?: RequestInit) =>
				fetch(url, { ...init, signal: AbortSignal.timeout(6000) }),
		},
	};
	const { auth } = createClient(
		env.SUPABASE_URL,
		env.SUPABASE_ANON_KEY,
		options,
	);
	const { storage } = createClient(
		env.SUPABASE_URL,
		env.SUPABASE_SERVICE_ROLE_KEY,
		options,
	);
	const counts = new Map<string, number>();
	let windowEnd = Date.now() + 60000;
	app.use("*", async (c, next) => {
		const requestId = crypto.randomUUID();
		c.set("requestId", requestId);
		c.header("X-Request-Id", requestId);
		c.header("Cache-Control", "no-store");
		const start = performance.now();
		await next();
		log(
			JSON.stringify({
				requestId,
				status: c.res.status,
				ms: Math.round(performance.now() - start),
			}),
		);
	});
	app.use(
		"*",
		secureHeaders(),
		cors({
			origin: env.CORS_ORIGIN,
			allowHeaders: ["Authorization", "Content-Type"],
			allowMethods: ["GET", "PATCH", "POST", "DELETE", "OPTIONS"],
		}),
	);
	app.use(
		"*",
		async (c, next) => {
			if (Date.now() >= windowEnd) {
				counts.clear();
				windowEnd = Date.now() + 60000;
			}
			const ip = c.env ? (getConnInfo(c).remote.address ?? "unknown") : "local";
			const key = counts.size >= 10000 && !counts.has(ip) ? "overflow" : ip;
			const count = (counts.get(key) ?? 0) + 1;
			counts.set(key, count);
			if (count > maxRequests) throw new Failure(429, "rate_limit");
			await next();
		},
		bodyLimit({
			maxSize: 262144,
			onError: (c) => fail(c, new Failure(413, "too_large")),
		}),
	);
	app.onError((e, c) => {
		if (e instanceof Failure) return fail(c, e);
		if ("code" in e) {
			if (e.code === "23505" || e.code === "40P01")
				return fail(c, new Failure(409, "conflict"));
			if (["23514", "22P02", "22003", "22P05"].includes(String(e.code)))
				return fail(c, new Failure(400, "invalid_data"));
		}
		return c.json(
			failure.parse({
				error: { code: "internal", requestId: c.get("requestId") },
			}),
			500,
		);
	});
	app.notFound((c) => fail(c, new Failure(404, "not_found")));
	app.get("/health", (c) => c.json(status.parse({ ok: true })));
	app.get("/ready", async (c) => {
		try {
			await db.ready();
		} catch {
			throw new Failure(503, "database_unavailable");
		}
		return c.json(status.parse({ ok: true }));
	});
	for (const route of routes)
		app.on(route.method, route.path, async (c) => {
			const token = c.req
				.header("Authorization")
				?.match(/^Bearer (\S+)$/i)?.[1];
			if (!token || token.length > 8192) throw new Failure(401, "unauthorized");
			const { data, error } = await auth.getUser(token);
			if (
				error ||
				!data.user ||
				data.user.is_anonymous ||
				!data.user.email_confirmed_at
			)
				throw new Failure(401, "unauthorized");
			const user = data.user.id;
			const path = params.safeParse(c.req.param());
			if (route.path.includes(":id") && !path.success)
				throw new Failure(400, "invalid_id");
			let raw: unknown = c.req.query();
			if (route.method !== "GET") {
				const text = await c.req.text();
				if (
					text &&
					!/^application\/json(?:;|$)/i.test(c.req.header("content-type") ?? "")
				)
					throw new Failure(400, "expected_json");
				try {
					raw = text ? JSON.parse(text) : {};
				} catch {
					throw new Failure(400, "invalid_json");
				}
			}
			const result = await db.run(user, async (tx) => {
				if (route.method !== "GET" && !route.path.endsWith("upload-url"))
					await tx`select pg_advisory_xact_lock(hashtextextended(current_setting('request.jwt.claim.sub')::uuid::text,0))`;
				return route.run({ tx, user, id: path.data?.id ?? user, storage }, raw);
			});
			return c.body(JSON.stringify(result), 200, {
				"Content-Type": "application/json",
			});
		});
	return { app, close: db.close };
}
