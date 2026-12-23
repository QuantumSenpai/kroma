import { writeFileSync } from "node:fs";
import { status } from "../packages/test-utils/local.ts";
const data = status();
const values = {
	SUPABASE_URL: data.API_URL,
	SUPABASE_ANON_KEY: data.ANON_KEY,
	SUPABASE_SERVICE_ROLE_KEY: data.SERVICE_ROLE_KEY,
	DATABASE_URL: data.DB_URL,
	CORS_ORIGIN: "http://127.0.0.1:3000",
};
if (Object.values(values).some((v) => !v))
	throw Error("Missing local configuration");
writeFileSync(
	".env",
	Object.entries(values)
		.map(([k, v]) => `${k}=${v}\n`)
		.join(""),
	{ flag: "wx", mode: 0o600 },
);
