import {stylesProbe} from "./styles-probe.ts";
import {graphicsProbe,type Reference} from "./graphics-probe.ts"
import { Dexie } from "dexie";
import { schema, web } from "../apps/web/storage.ts";
import { probeOwner, verifySyncRestart } from "./sync-probe.ts";
import { Workspaces } from "../packages/offline/workspace.ts";
import { Projects } from "../packages/offline/projects.ts";
import { available, importMedia } from "../packages/offline/media.ts";
import { check } from "../packages/offline/storage.ts";
import { Autosave } from "../packages/offline/autosave.ts";
import {compressWeb,downloadImage} from "../apps/web/export.ts"
import {exportProbe} from "./export-probe.ts"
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

import { seedRecoveryProbe, verifyRecoveryProbe } from "./recovery-probe.ts";

export async function seed02c({ opfs }: { opfs: boolean }) {
	const name = "recovery-02c-" + (opfs ? "opfs" : "blob");
	const store = await web(name, opfs);
	check(store.opfs === opfs, "storage backend");
	const spaces = new Workspaces(store.database, store.files);
	try {
		await seedRecoveryProbe(spaces, opfs ? "web-opfs" : "web-blob", () =>
			crypto.randomUUID(),
		);
	} finally {
		await spaces.close();
	}
}

export async function verify02c({
	opfs,
	peerArchive,
	expectedPeerPrefix,
}: {
	opfs: boolean;
	peerArchive?: number[];
	expectedPeerPrefix?: string;
}) {
	const name = "recovery-02c-" + (opfs ? "opfs" : "blob");
	const store = await web(name, opfs);
	check(store.opfs === opfs, "storage backend");
	const spaces = new Workspaces(store.database, store.files);
	try {
		const result = await verifyRecoveryProbe(
			spaces,
			peerArchive ? new Uint8Array(peerArchive) : undefined,
			expectedPeerPrefix,
		);
		return {
			exported: [...result.exported],
			exportedDigest: result.exportedDigest,
		};
	} finally {
		await spaces.close();
	}
}

export async function verifySync(initial: boolean, opfs: boolean) {
 const store = await web('sync-restart-'+(opfs?'opfs':'blob'),opfs)
 let principal: string|null = initial ? null : probeOwner
 const spaces = new Workspaces(store.database,store.files,()=>principal)
 try {
 await verifySyncRestart(spaces,initial,()=>{principal=probeOwner})
 }finally{await spaces.close()}
}

export {photoProbe} from "./photo-probe.ts";

export async function verifyGraphics(initial:boolean,opfs:boolean,bytes:number[],ref:Reference){
 const store=await web("graphics-"+opfs,opfs)
 check(store.opfs===opfs,"graphics storage")
 const spaces=new Workspaces(store.database,store.files)
 try{return await graphicsProbe(spaces,initial,bytes,ref)}
 finally{await spaces.close()}
}

export async function verifyStyles(initial:boolean,opfs:boolean,bytes:number[],ref:Parameters<typeof stylesProbe>[3]){
 const store=await web("styles-"+opfs,opfs)
 check(store.opfs===opfs,"styles storage")
 const spaces=new Workspaces(store.database,store.files)
 try{return await stylesProbe(spaces,initial,bytes,ref)}
 finally{await spaces.close()}
}

export async function verifyExport(opfs:boolean,bytes:number[],format:"png"|"jpeg"|"webp"){
 const store=await web("export-"+opfs,opfs)
 check(store.opfs===opfs,"export storage")
 const spaces=new Workspaces(store.database,store.files)
 try{return await exportProbe(spaces,bytes,format,compressWeb,downloadImage)}
 finally{await spaces.close()}
}
