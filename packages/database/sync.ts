import { createHash } from "node:crypto";
import type { z } from "zod";
import { receipt, type push } from "../contracts/api.ts";
import { Failure } from "../domain/errors.ts";
import { get, write, type Tx } from "./store.ts";

export async function apply(tx: Tx, batch: z.infer<typeof push>) {
	await get(tx, "devices", batch.deviceId);
	const results = [];
	for (const op of batch.operations) {
		const fingerprint = createHash("sha256")
			.update(JSON.stringify(op))
			.digest("hex");
		const [prev] =
			await tx`select fingerprint,result from idempotency_keys where owner_id=current_setting('request.jwt.claim.sub')::uuid and id=${op.operationId}`;
		if (prev) {
			if (prev.fingerprint !== fingerprint)
				throw new Failure(409, "idempotency_conflict");
			results.push(receipt.parse(prev.result));
			continue;
		}
		const { id, revision } = await write(tx, op.resource, op);
		const result = { operationId: op.operationId, id, revision };
		await tx`insert into idempotency_keys(owner_id,id,fingerprint,result) values(current_setting('request.jwt.claim.sub')::uuid,${op.operationId},${fingerprint},${tx.json(result)})`;
		results.push(result);
	}
	return { results };
}
export async function pullPage(
	tx: Tx,
	device: string,
	after: string,
	limit: number,
) {
	await get(tx, "devices", device);
	const items =
		await tx`select cursor::text as cursor,resource,resource_id as id,revision,deleted,uploaded,document from sync_changes where owner_id=current_setting('request.jwt.claim.sub')::uuid and cursor>${after}::bigint order by sync_changes.cursor limit ${limit}`;
	return { items, next: items.at(-1)?.cursor ?? after };
}
