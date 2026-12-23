import { Dexie, type Table } from "dexie";
import {
	safeName,
	type Pair,
	type Database,
	type HostFiles,
	check,
} from "../../packages/offline/storage.ts";
export function schema(name: string) {
	const db = new Dexie(name);
	db.version(1).stores({ records: "k" });
	db.version(2)
		.stores({ records: "k", checkpoints: "k", blobs: "" })
		.upgrade(async (tx) => {
			const old = tx.table<Pair>("records");
			const backups = await old
				.filter((r) => r.k.includes("/backup/"))
				.toArray();
			await tx.table("checkpoints").bulkAdd(backups);
			await old.bulkDelete(backups.map((row) => row.k));
		});
	return db;
}
export async function web(name = "kroma", useOPFS = true) {
	// A declared Dexie schema may retry VersionError with the current native version.
	const existing = new Dexie(name);
	try {
		await existing.open();
		check(existing.verno <= 2, "newer database");
	} catch (error) {
		if (!(error instanceof Error && error.name === "NoSuchDatabaseError"))
			throw error;
	} finally {
		existing.close();
	}
	const db = schema(name);
	try {
		await db.open();
		check(db.backendDB().version === 20, "newer database");
	} catch (error) {
		db.close();
		throw error;
	}
	const records: Table<Pair, string> = db.table("records");
	const checkpoints: Table<Pair, string> = db.table("checkpoints");
	const blobs: Table<Blob, string> = db.table("blobs");
	const table = (k: string) => (k.includes("/backup/") ? checkpoints : records);
	const database: Database = {
		run: (work) =>
			db.transaction(
				"rw",
				records,
				checkpoints,
				async () =>
					await work({
						get: async (k) => (await table(k).get(k))?.v,
						put: async (k, v) => {
							await table(k).put({ k, v });
						},
						del: (k) => table(k).delete(k),
						scan: (k, after = "", limit = 2147483647) =>
							table(k)
								.where("k")
								.between(after > k ? after : k, k + "\uffff", after < k, false)
								.limit(limit)
								.toArray(),
					}),
			),
		close: async () => db.close(),
	};
	let dir: FileSystemDirectoryHandle | undefined;
	if (useOPFS && navigator.storage?.getDirectory) {
		try {
			dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(
				"kroma-v1",
				{ create: true },
			);
		} catch {
			dir = undefined;
		}
	}
	const files: HostFiles = {
		exists: async (k) => {
			safeName(k);
			if (await blobs.get(k)) return true;
			if (!dir) return false;
			try {
				await dir.getFileHandle(k);
				return true;
			} catch (e) {
				if (e instanceof DOMException && e.name === "NotFoundError")
					return false;
				throw e;
			}
		},
		write: async (k, data) => {
			safeName(k);
			const blob = new Blob([new Uint8Array(data)]);
			if (!dir) {
				await blobs.add(blob, k);
				return;
			}
			check(!(await files.exists(k)), "file exists");
			const handle = await dir.getFileHandle(k, { create: true });
			const writable = await handle.createWritable();
			try {
				await writable.write(blob);
				await writable.close();
			} catch (e) {
				await writable.abort().catch(() => {});
				throw e;
			}
		},
		read: async (k) => {
			safeName(k);
			const file =
				(await blobs.get(k)) ??
				(await (await dir?.getFileHandle(k))?.getFile());
			check(file, "missing");
			return new Uint8Array(await file.arrayBuffer());
		},
		remove: async (k) => {
			safeName(k);
			await blobs.delete(k);
			try {
				await dir?.removeEntry(k);
			} catch (e) {
				if (!(e instanceof DOMException && e.name === "NotFoundError")) throw e;
			}
		},
		available: async () => {
			const usage = await navigator.storage
				?.estimate?.()
				.catch(() => undefined);
			if (usage?.quota !== undefined) return usage.quota - (usage.usage ?? 0);
		},
	};
	return {
		database,
		files,
		opfs: !!dir,
		persist: async () =>
			(await navigator.storage?.persist?.().catch(() => false)) ?? false,
	};
}
