import { z } from "zod";
const env = z.object({
	SUPABASE_URL: z.url({ protocol: /^https?$/ }),
	SUPABASE_ANON_KEY: z.string().min(16),
	SUPABASE_SERVICE_ROLE_KEY: z.string().min(16),
	DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
	CORS_ORIGIN: z
		.url({ protocol: /^https?$/ })
		.refine((x) => new URL(x).origin === x),
	PORT: z.coerce.number().int().min(1).max(65535).default(8787),
});
export type Config = z.infer<typeof env>;
export function config() {
	const parsed = env.safeParse(process.env);
	if (!parsed.success)
		throw Error(
			`Check environment variables ${parsed.error.issues.map((i) => i.path.join(".")).join(",")}`,
		);
	return parsed.data;
}
