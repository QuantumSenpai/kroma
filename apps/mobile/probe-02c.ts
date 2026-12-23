import { openDatabaseAsync } from "expo-sqlite";
import { randomUUID } from "expo-crypto";
import { mobile } from "./storage.ts";
import { check } from "../../packages/offline/storage.ts";
import {
	seedRecoveryProbe,
	verifyRecoveryProbe,
} from "../../tests/recovery-probe.ts";

const B64 =
	"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function toBase64(bytes: Uint8Array) {
	let out = "";
	for (let i = 0; i < bytes.length; i += 3) {
		const a = bytes[i] ?? 0;
		const b = bytes[i + 1] ?? 0;
		const c = bytes[i + 2] ?? 0;
		const n = (a << 16) | (b << 8) | c;
		out += B64[(n >> 18) & 63];
		out += B64[(n >> 12) & 63];
		out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=";
		out += i + 2 < bytes.length ? B64[n & 63] : "=";
	}
	return out;
}

export function fromBase64(input: string) {
	const clean = input.replace(/[^A-Za-z0-9+/=]/g, "");
	const pad = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
	const out = new Uint8Array((clean.length * 3) / 4 - pad);
	let o = 0;
	for (let i = 0; i < clean.length; i += 4) {
		const n =
			(B64.indexOf(clean[i] ?? "A") << 18) |
			(B64.indexOf(clean[i + 1] ?? "A") << 12) |
			(B64.indexOf(clean[i + 2] ?? "A") << 6) |
			B64.indexOf(clean[i + 3] ?? "A");
		if (o < out.length) out[o++] = (n >> 16) & 255;
		if (o < out.length) out[o++] = (n >> 8) & 255;
		if (o < out.length) out[o++] = n & 255;
	}
	return out;
}

// Used exclusively by the isolated Android 02C verification host.
export async function probe02c(
	name: string,
	peerArchiveBase64?: string,
	expectedPeerPrefix?: string,
) {
	check(/^kroma-probe-02c-[a-f0-9-]+\.db$/.test(name), "invalid probe name");
	const db = await openDatabaseAsync(name);
	let initial = false;
	try {
		const version =
			(await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version"))
				?.user_version ?? 0;
		initial = version === 0;
	} finally {
		await db.closeAsync();
	}
	const spaces = await mobile(() => null, name);
	try {
		if (initial) {
			await seedRecoveryProbe(spaces, "android", randomUUID);
			return { stage: "SEED" as const };
		}
		const peer = peerArchiveBase64 ? fromBase64(peerArchiveBase64) : undefined;
		const { exported, exportedDigest } = await verifyRecoveryProbe(
			spaces,
			peer,
			expectedPeerPrefix,
		);
		return {
			stage: peer ? ("VERIFY_AND_EXCHANGE" as const) : ("VERIFY" as const),
			exportedBase64: toBase64(exported),
			exportedDigest,
		};
	} finally {
		await spaces.close();
	}
}
