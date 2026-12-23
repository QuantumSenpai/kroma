# Engineering rules

Follow the mandatory [session protocol](../../AGENTS.md). Maintain one current [handoff](../handoff.md) and durable, dated evidence. Each plan states objective, boundaries, affected data structures and dependencies, security implications, limitations and tests. If evidence changes the approach, revise the plan first. Label actual, reported, planned and unverified behavior. Never depend on access to the workbook.

Use strict TypeScript, Node 26 and pinned pnpm, review official documentation and licensing before selecting dependencies. Keep the Hono surface in apps/api, versions and Zod validation in packages/contracts, SQL transactions in packages/database, platform-free offline logic in packages/offline. Avoid unrelated changes. Protect guest use, original bytes and explicit media consent. Keep templates inert. Use public evidence and independently created fixtures.

Run [local checks](../../README.md), include regressions for security and conflicts. Generate OpenAPI from routes, types from local Postgres. Never hand-edit generated files or applied migrations. Use the pinned CLI and additive migrations. Check the database destination locally and test upgrades on disposable fixtures, including ordinary users and rollback. Only reset an explicitly disposable, authorized database. Preserve existing local data. Do not print secrets or raw CLI status.

Record build/platform, exact commands, counts, limitations and the next reproducible check. Separate device, browser, synthetic and hosted evidence.
