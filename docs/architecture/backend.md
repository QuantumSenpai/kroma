# Backend guide

Run the [local setup](../../README.md) and read the [API guide](../api/README.md). The [OpenAPI document](../api/openapi.json) defines the wire format for 32 operations, including two public probes.

| Code | Responsibility |
| --- | --- |
| apps/api | Hono routes, session checks, request limits, safe errors, signing and OpenAPI generation |
| packages/contracts | Versioned media declarations, API schemas and offline interfaces |
| packages/database | Generated row types, transactions, revision checks and sync receipts |
| packages/domain and packages/config | Auth helpers, errors and validated server settings |
| packages/test-utils and tests | Local isolated accounts, synthetic media, regression tests and benchmark |

For optional cloud sync, Hono owns HTTP and limits. Shared Zod shapes encode v1 documents and generate OpenAPI 3.1. Domain handles identity and failures. Database handles queries, transactions and replay. Supabase provides Auth, Postgres, Storage. Node 26 LTS runs erasable TS in development and tsc emits JavaScript. pnpm freezes the dependency graph. Turbo runs workspace checks. No background worker or queue service is needed yet.

For each write, validate the document and check the expected revision inside the user transaction. A conflicting save returns 409. Preserve local work until resolution. See [sync](sync.md). Only projects, presets and templates support batch push. Register asset metadata before referencing it. File bytes go directly to private storage by signed URL.

Regenerate types with `pnpm db:types` after applying migrations and the OpenAPI file with `pnpm openapi` after contract changes. Run both test suites and check [security](../security.md).


See [database ownership](database.md), [decision](../decisions/0001.md) and [regression matrix](../api/regression.md). V1 accepts optional static canvas and export metadata. Linked assets cannot be deleted through the API while referenced by a current project. Unknown project and media documents are read-only. Identifiers, wire revisions and server cursors remain independent of local undo position.

The [usage extension](developer-usage.md) could reuse the authenticated backend after a separate isolation review. No routes, jobs or SDKs exist for it. Remote [assistant](graphics-engine.md) credentials would remain server-side.
