import { Dexie } from "dexie";
import { schema, web } from "../apps/web/storage.ts";
import { Workspaces } from "../packages/offline/workspace.ts";
import { Projects } from "../packages/offline/projects.ts";
import { available, importMedia } from "../packages/offline/media.ts";
import { check } from "../packages/offline/storage.ts";
import { Autosave } from "../packages/offline/autosave.ts";
export async function verify({
	opfs,
	initial,
	bytes,
}: {
	opfs: boolean;
	initial: boolean;
	bytes: number[];
}) {
	const name = opfs ? "opfs-test" : "fallback-test";
	if (initial) {
		const old = new Dexie(name);
		old.version(1).stores({ records: "k" });
		await old.table("records").put({ k: "legacy/backup/a", v: "unchanged" });
		old.close();
	}
	const store = await web(name, opfs);
	check(store.opfs === opfs, "storage unavailable");
	check(
		(await store.database.run((tx) => tx.get("legacy/backup/a"))) ===
			"unchanged",
		"upgrade lost row",
	);
	const spaces = new Workspaces(store.database, store.files);
	if (initial) {
		const s = await spaces.open(await spaces.guest());
		const a = await importMedia(
			s,
			(async function* () {
				yield new Uint8Array(bytes);
			})(),
		);
		const p = new Projects(s);
		const h = await p.create("before", "photo", {
			layers: [
				{
					schemaVersion: 1,
					id: crypto.randomUUID(),
					opacity: 1,
					edits: [],
					content: { kind: "media", assetId: a.id },
				},
			],
		});
		const autosave = new Autosave(p, 60000);
		await autosave.stage(h.id, 1, { ...h.document, name: "reloaded" });
		autosave.cancelTimer(h.id);
	} else {
		const s = await spaces.open((await spaces.list())[0] ?? "");
		const p = new Projects(s);
		const h = await new Autosave(p).recover((await p.list())[0]?.id ?? "");
		const content = h.document.layers[0]?.content;
		check(
			h.document.name === "reloaded" &&
				content?.kind === "media" &&
				(await available(s, content.assetId)),
			"reload failure",
		);
		check(
			typeof (await store.files.available()) === "number",
			"quota unavailable",
		);
	}
	await store.database.close();
}

import {
	createGuest,
	legacyAsset,
	pixels,
	populated,
	rejects,
	verifyClaimed,
	verifyRestart,
	verifyUpgrade,
} from "./storage-probe.ts";

export async function qualify({
	initial,
	opfs,
}: {
	initial: boolean;
	opfs: boolean;
}) {
	const name = "qualification-" + (opfs ? "opfs" : "blob");
	if (initial) {
		const old = new Dexie(name);
		old.version(1).stores({ records: "k" });
		await old.table("records").bulkAdd(populated());
		old.close();
		const broken = schema(name);
		broken.version(2).upgrade(() => {
			throw Error("interrupted upgrade");
		});
		await rejects(broken.open(), "interrupted upgrade");
		broken.close();
		const previous = new Dexie(name);
		await previous.open();
		check(
			previous.verno === 1 &&
				!previous.tables.some((t) => t.name === "checkpoints"),
			"upgrade did not roll back",
		);
		for (const row of populated())
			check(
				(await previous.table("records").get(row.k)).v === row.v,
				"rollback data mismatch",
			);
		previous.close();
	}
	const store = await web(name, opfs);
	check(store.opfs === opfs, "storage backend");
	let owner: string | null = null;
	const spaces = new Workspaces(store.database, store.files, () => owner);
	try {
		if (initial && opfs)
			await store.files.write(legacyAsset.file + "-0", pixels);
		await verifyUpgrade(spaces, initial && !opfs);
		if (initial) await createGuest(spaces);
		else {
			await verifyRestart(spaces, (id) => {
				owner = id;
			});
			await spaces.close();
			owner = null;
			const reopen = await web(name, opfs);
			const again = new Workspaces(reopen.database, reopen.files, () => owner);
			try {
				check(
					await verifyClaimed(again, (id) => {
						owner = id;
					}),
					"claim not durable",
				);
			} finally {
				await again.close();
			}
		}
	} finally {
		await spaces.close();
	}
}

export async function checkStorageBoundaries() {
	const future = new Dexie("future");
	future.version(3).stores({ records: "k", extra: "id" });
	await future.table("records").put({ k: "unknown", v: "preserve" });
	future.close();
	await rejects(web("future"), "newer database");
	await future.open();
	check(
		future.backendDB().version === 30 &&
			future.backendDB().objectStoreNames.length === 2,
		"schema changed",
	);
	check(
		(await future.table("records").get("unknown")).v === "preserve",
		"future data changed",
	);
	future.close();
	const storage = navigator.storage;
	Object.defineProperty(storage, "getDirectory", {
		configurable: true,
		value: async () => {
			throw new DOMException("denied", "NotAllowedError");
		},
	});
	try {
		const fallback = await web("denied");
		check(!fallback.opfs, "failed to fall back");
		const key = crypto.randomUUID() + "-0";
		await fallback.files.write(key, pixels);
		await rejects(fallback.files.write(key, pixels.slice(1)));
		check(
			(await fallback.files.read(key)).length === pixels.length,
			"original overwritten",
		);
		await fallback.database.close();
	} finally {
		Reflect.deleteProperty(storage, "getDirectory");
	}
}
