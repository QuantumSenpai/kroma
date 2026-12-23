import { createClient } from "@supabase/supabase-js";
import type { Database } from "../database/generated.ts";
export function account(url: string, publicKey: string) {
	const { auth } = createClient<Database>(url, publicKey, {
		auth: {
			persistSession: false,
			autoRefreshToken: false,
			detectSessionInUrl: false,
		},
	});
	return {
		register: (email: string, password: string) =>
			auth.signUp({ email, password }),
		verify: (token_hash: string, type: "signup" | "recovery") =>
			auth.verifyOtp({ type, token_hash }),
		login: (email: string, password: string) =>
			auth.signInWithPassword({ email, password }),
		reset: (email: string) => auth.resetPasswordForEmail(email),
		changePassword: (password: string) => auth.updateUser({ password }),
		refresh: () => auth.refreshSession(),
		logout: () => auth.signOut({ scope: "local" }),
		google: (redirectTo: string) =>
			auth.signInWithOAuth({
				provider: "google",
				options: { redirectTo, skipBrowserRedirect: true },
			}),
	};
}
