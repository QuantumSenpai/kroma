import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { expect, it } from "vitest";
import { fixture, png, source } from "./fixture.ts";
import { sqlite } from "../packages/offline/node.ts";
import { Workspaces, settings } from "../packages/offline/workspace.ts";
import { Projects } from "../packages/offline/projects.ts";
import { available, importMedia, stream } from "../packages/offline/media.ts";
import {
	populated,
	legacyAsset,
	pixels,
	verifyUpgrade,
	createGuest,
	verifyRestart,
} from "./storage-probe.ts";

it("rolls back a populated migration, preserves unsupported documents and reopens owned assets", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const path = join(f.root, "upgrade.sqlite");
	const old = new DatabaseSync(path);
	old.exec(
		"CREATE TABLE records(k TEXT PRIMARY KEY,v TEXT NOT NULL);PRAGMA user_version=1",
	);
	for (const row of populated())
		old.prepare("INSERT INTO records VALUES(?,?)").run(row.k, row.v);
	old.exec(
		"CREATE TRIGGER interrupt BEFORE DELETE ON records BEGIN SELECT RAISE(ABORT,'probe_abort'); END",
	);
	old.close();
	await f.files.write(legacyAsset.file + "-0", pixels);
	await expect(sqlite(path)).rejects.toThrow("probe_abort");
	const before = new DatabaseSync(path);
	expect(before.prepare("PRAGMA user_version").get()?.user_version).toBe(1);
	expect(
		before.prepare("SELECT k,v FROM records ORDER BY rowid").all(),
	).toEqual(populated());
	expect(
		before
			.prepare("SELECT name FROM sqlite_master WHERE name='checkpoints'")
			.get(),
	).toBeUndefined();
	before.exec("DROP TRIGGER interrupt");
	before.close();
	let owner: string | null = null;
	const open = async () =>
		new Workspaces(await sqlite(path), f.files, () => owner);
	const a = await open();
	await verifyUpgrade(a);
	await createGuest(a);
	await a.close();
	const b = await open();
	await verifyRestart(b, (v) => {
		owner = v;
	});
	await b.close();
	const c = await open();
	try {
		const [wid] = await c.list();
		const s = await c.open(wid ?? "");
		expect(await settings(s, "preferences")).toMatchObject({ theme: "dark" });
		expect(await new Projects(s).list()).toHaveLength(1);
	} finally {
		await c.close();
	}
});

it("refuses two incompatible checkpoint values without hiding either", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const path = join(f.root, "conflict.sqlite");
	const db = new DatabaseSync(path);
	db.exec(
		"CREATE TABLE records(k TEXT PRIMARY KEY,v TEXT NOT NULL);CREATE TABLE checkpoints(k TEXT PRIMARY KEY,v TEXT NOT NULL);INSERT INTO records VALUES('w/backup/key','old');INSERT INTO checkpoints VALUES('w/backup/key','other');PRAGMA user_version=1",
	);
	db.close();
	await expect(sqlite(path)).rejects.toThrow("conflicting backup");
	const original = new DatabaseSync(path);
	expect(original.prepare("SELECT v FROM records").get()?.v).toBe("old");
	expect(original.prepare("SELECT v FROM checkpoints").get()?.v).toBe("other");
	expect(original.prepare("PRAGMA user_version").get()?.user_version).toBe(1);
	original.close();
});

it("protects an existing original if a new file identifier collides", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const first = await importMedia(f.s, source(png()));
	f.spaces.uuid = () => first.file;
	await expect(importMedia(f.s, source(png(2)))).rejects.toThrow("file exists");
	expect(await available(f.s, first.id)).toBe(true);
	expect(await f.s.run((tx) => tx.scan("stage/"))).toEqual([]);
});

it("rejects incomplete writes and preserves published data across permission loss", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	const files = {
		...f.s.files,
		write: (name: string, data: Uint8Array) =>
			f.files.write(name, data.slice(1)),
	};
	await expect(
		importMedia({ ...f.s, files }, source(png(320))),
	).rejects.toThrow("incomplete write");
	expect(await f.s.run((tx) => tx.scan("asset/"))).toEqual([]);
	const a = await importMedia(f.s, source(png(320)));
	expect(a.count).toBeGreaterThan(1);
	const denied = {
		...f.s,
		files: {
			...f.s.files,
			read: async () => {
				throw new Error("permission");
			},
		},
	};
	expect(await available(denied, a.id)).toBe(false);
	await expect(Array.fromAsync(stream(denied, a))).rejects.toThrow(
		"permission",
	);
	expect(await available(f.s, a.id)).toBe(true);
	await f.files.remove(a.file + "-0");
	await f.files.write(a.file + "-0", new Uint8Array([42]));
	expect(await available(f.s, a.id)).toBe(false);
	await expect(
		importMedia(f.s, source(png()), undefined, a.id),
	).rejects.toThrow("wrong media");
	await importMedia(f.s, source(png(320)), undefined, a.id);
	expect(await available(f.s, a.id)).toBe(true);
});

it("rejects a switch inside a transaction and refuses stale or future settings", async ({
	onTestFinished,
}) => {
	const f = await fixture();
	onTestFinished(f.close);
	await expect(
		f.s.run(async (tx) => {
			await tx.put("preferences", "corrupt");
			f.user.id = crypto.randomUUID();
		}),
	).rejects.toThrow("locked");
	await expect(f.spaces.guest()).rejects.toThrow("locked");
	f.user.id = null;
	await expect(settings(f.s, "preferences")).rejects.toThrow("locked");
	const s = await f.spaces.open(f.wid);
	expect(await settings(s, "preferences")).toMatchObject({ theme: "system" });
	const future = '{"schemaVersion":2,"additional":"keep"}';
	await s.run((tx) => tx.put("preferences", future));
	await expect(
		settings(s, "preferences", { schemaVersion: 1, theme: "light" }),
	).rejects.toThrow("unsupported_document");
	expect(await s.run((tx) => tx.get("preferences"))).toBe(future);
});
