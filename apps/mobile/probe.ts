import { openDatabaseAsync } from "expo-sqlite";
import { Directory, File, Paths } from "expo-file-system";
import { mobile } from "./storage.ts";
import { check } from "../../packages/offline/storage.ts";
import {
	createGuest,
	legacyAsset,
	pixels,
	populated,
	rejects,
	verifyClaimed,
	verifyRestart,
	verifyUpgrade,
} from "../../tests/storage-probe.ts";

// Used exclusively by the isolated Android verification host.
export async function probe(name: string) {
	check(/^kroma-probe-[a-f0-9-]+\.db$/.test(name), "invalid probe name");
	let owner: string | null = null;
	const principal = () => owner;
	const seed = await openDatabaseAsync(name);
	const version = async (db: typeof seed) =>
		(await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version"))
			?.user_version;
	const initial = (await version(seed)) === 0;
	try {
		if (initial) {
			const root = new Directory(Paths.document, name.slice(0, -3));
			root.create({ idempotent: true });
			const file = new File(root, legacyAsset.file + "-0");
			file.create({ overwrite: false });
			await file.write(pixels);
			await seed.withExclusiveTransactionAsync(async (tx) => {
				await tx.execAsync(
					"CREATE TABLE records(k TEXT PRIMARY KEY,v TEXT NOT NULL) WITHOUT ROWID",
				);
				for (const row of populated())
					await tx.runAsync("INSERT INTO records VALUES(?,?)", row.k, row.v);
				await tx.execAsync(
					"CREATE TRIGGER stop_upgrade BEFORE DELETE ON records BEGIN SELECT RAISE(ABORT,'probe_abort'); END; PRAGMA user_version=1;",
				);
			});
		}
	} finally {
		await seed.closeAsync();
	}
	if (initial) {
		await rejects(mobile(principal, name), "probe_abort");
		const old = await openDatabaseAsync(name);
		try {
			check((await version(old)) === 1, "migration version advanced");
			for (const { k, v } of populated())
				check(
					(
						await old.getFirstAsync<{ v: string }>(
							"SELECT v FROM records WHERE k=?",
							k,
						)
					)?.v === v,
					"rollback data mismatch",
				);
			check(
				!(await old.getFirstAsync(
					"SELECT name FROM sqlite_master WHERE name='checkpoints'",
				)),
				"partial migration",
			);
			await old.execAsync("DROP TRIGGER stop_upgrade");
		} finally {
			await old.closeAsync();
		}
	}
	const spaces = await mobile(principal, name);
	try {
		await verifyUpgrade(spaces);
		if (
			!initial &&
			(await verifyClaimed(spaces, (id) => {
				owner = id;
			}))
		)
			return "CLAIM_PERSISTED";
		if (initial) await createGuest(spaces);
		else
			await verifyRestart(spaces, (id) => {
				owner = id;
			});
	} finally {
		await spaces.close();
	}
	return initial ? "UPGRADE_WRITE" : "RESTART_CLAIM";
}
