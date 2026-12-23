import { execFileSync } from "node:child_process";
import { config } from "../config/env.ts";
import { account } from "../domain/auth.ts";
export function local() {
	const env = config();
	const db = new URL(env.DATABASE_URL);
	if (
		env.SUPABASE_URL !== "http://127.0.0.1:54321" ||
		db.host !== "127.0.0.1:54322" ||
		db.search
	)
		throw Error("Local Kroma stack required");
	return env;
}
export function status() {
	const data = JSON.parse(
		execFileSync("supabase", ["status", "--output-format", "json"], {
			encoding: "utf8",
		}),
	);
	return data;
}
export async function mailbox(email: string, type: string) {
	for (let i = 0; i < 40; i++) {
		const list = await (
			await fetch("http://127.0.0.1:54324/api/v1/messages?limit=100")
		).json();
		for (const msg of list.messages) {
			if (msg.To[0]?.Address !== email) continue;
			const full = await (
				await fetch(`http://127.0.0.1:54324/api/v1/message/${msg.ID}`)
			).json();
			for (const link of String(full.HTML).matchAll(/href="([^"]+)"/g)) {
				const url = new URL((link[1] ?? "").replaceAll("&amp;", "&"));
				if (url.searchParams.get("type") === type)
					return url.searchParams.get("token") ?? "";
			}
		}
		await new Promise((resolve) => setTimeout(resolve, 150));
	}
	throw Error("Local verification mail missing");
}
export async function signup() {
	const env = local();
	const auth = account(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);
	const email = `${crypto.randomUUID()}@example.com`;
	const password = crypto.randomUUID();
	const result = await auth.register(email, password);
	if (result.error || result.data.session)
		throw Error(
			`Registration failed or confirmation disabled ${result.error?.code}`,
		);
	const confirmation = await auth.verify(
		await mailbox(email, "signup"),
		"signup",
	);
	if (confirmation.error)
		throw Error(`Verification failed ${confirmation.error.code}`);
	const { data, error } = await auth.login(email, password);
	if (error || !data.session) throw Error("Login failed");
	return { auth, email, token: data.session.access_token, user: data.user.id };
}
