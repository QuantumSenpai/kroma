import { Sync } from "../packages/offline/sync.ts";
import { push } from "../packages/contracts/api.ts";
import { Projects } from "../packages/offline/projects.ts";
import { consent, type Workspaces } from "../packages/offline/workspace.ts";
import { check } from "../packages/offline/storage.ts";
import { rejects } from "./storage-probe.ts";

export const probeOwner = "d909bbdf-1cf3-44b8-b094-7ed88a163983";
export async function verifySyncRestart(
	spaces: Workspaces,
	initial: boolean,
	bindOwner: () => void,
) {
	const owner = probeOwner;
	let wid: string | undefined;
	if (initial) {
		wid = await spaces.guest();
		bindOwner();
		await spaces.claim(wid, true);
	} else wid = (await spaces.list())[0];
	check(wid, "missing workspace");
	const s = await spaces.open(wid);
	if (initial) {
		await consent(s, true);
		await new Projects(s).create("queued");
		await s.run((tx) => tx.put("registered", "true"));
	}
	const sync = new Sync(s, owner, async (_, path, body) => {
		if (path.startsWith("sync/pull"))
			return { status: 200, data: { items: [], next: "0" } };
		check(path === "sync/push", "unexpected endpoint");
		const [op] = push.parse(body).operations;
		check(op, "empty batch");
		if (initial) {
			await consent(s, false);
			await consent(s, true);
			throw Error("response lost");
		}
		return {
			status: 200,
			data: {
				results: [{ id: op.id, operationId: op.operationId, revision: 1 }],
			},
		};
	});
	const jobs = (await sync.status()).jobs;
	check(jobs.length === 1 && jobs[0]?.attempts === 0, "outbox changed");
	if (initial) {
		await rejects(sync.run(), "paused");
		check((await sync.status()).jobs[0]?.attempts === 0, "stale retry");
	} else {
		await sync.run();
		check((await sync.status()).state === "synced", "receipt missing");
	}
}
