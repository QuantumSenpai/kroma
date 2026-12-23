import { openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";
import { Directory, File, Paths, FileMode } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { id } from "../../packages/contracts/media.ts";
import { Workspaces } from "../../packages/offline/workspace.ts";
import {
	safeName,
	queries,
	migrate,
	serial,
	type Sql,
	type Tx,
	type HostFiles,
	type Database,
} from "../../packages/offline/storage.ts";
function connection(db: SQLiteDatabase): Sql {
	return {
		execute: async (sql, ...args) => {
			await db.runAsync(sql, ...args);
		},
		rows: (sql, ...args) => db.getAllAsync(sql, ...args),
	};
}
export async function mobile(
	principal: () => string | null,
	name = "kroma.db",
) {
	if (!/^[a-z0-9-]+\.db$/.test(name)) throw Error("invalid database name");
	const db = await openDatabaseAsync(name);
	try {
		await db.execAsync("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000");
		await db.withExclusiveTransactionAsync(async (tx) => {
			const version = await tx.getFirstAsync<{ user_version: number }>(
				"PRAGMA user_version",
			);
			await migrate(connection(tx), version?.user_version ?? 0);
		});
		const schedule = serial();
		const database: Database = {
			run: <T>(work: (tx: Tx) => Promise<T>) =>
				schedule(async () => {
					let result: { value: T } | undefined;
					await db.withExclusiveTransactionAsync(async (tx) => {
						result = { value: await work(queries(connection(tx))) };
					});
					if (!result) throw Error("Transaction did not run");
					return result.value;
				}),
			close: () => schedule(() => db.closeAsync()),
		};
		const root = new Directory(Paths.document, name.slice(0, -3));
		root.create({ idempotent: true });
		const path = (k: string) => new File(root, safeName(k));
		const files: HostFiles = {
			exists: async (k) => path(k).exists,
			write: async (k, data) => {
				const f = path(k);
				f.create({ overwrite: false });
				await f.write(data);
			},
			read: (k) => path(k).bytes(),
			remove: async (k) => {
				const f = path(k);
				if (f.exists) f.delete();
			},
			available: async () => Paths.availableDiskSpace,
		};
		return new Workspaces(database, files, principal, randomUUID, "android");
	} catch (error) {
		await db.closeAsync();
		throw error;
	}
}
export async function* source(file: File) {
	const handle = file.open(FileMode.ReadOnly);
	try {
		while (true) {
			const chunk = await handle.readBytes(256 * 1024);
			if (!chunk.length) return;
			yield chunk;
		}
	} finally {
		handle.close();
	}
}
export function secrets(user: string) {
	const key = "kroma.refresh." + id.parse(user);
	return {
		read: () => SecureStore.getItemAsync(key),
		save: (token: string) =>
			SecureStore.setItemAsync(key, token, {
				keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
			}),
		clear: () => SecureStore.deleteItemAsync(key),
	};
}
