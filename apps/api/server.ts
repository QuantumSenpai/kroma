import { serve } from "@hono/node-server";
import { config } from "../../packages/config/env.ts";
import { createApp } from "./app.ts";
const env = config();
const { app, close } = createApp(env);
const server = serve({
	fetch: app.fetch,
	port: env.PORT,
	hostname: process.env.HOST ?? "127.0.0.1",
});
for (const signal of ["SIGTERM", "SIGINT"])
	process.once(signal, () => server.close(() => void close()));
