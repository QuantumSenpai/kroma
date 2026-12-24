# Headless offline core · partial implementation

The 02B and 02C [gates](../roadmap.md) passed on Android emulator and Chrome ([02B](../verification/02b.md), [02C](../verification/02c.md)). 02D passed the local gate. See [04 scene verification](../verification/04.md) for the current headless rendering boundary. [Early interface sketches](../../packages/contracts/offline.ts) describe the intended external boundary. The running package uses [transaction and file interfaces](../../packages/offline/storage.ts) with injected principal and UUID functions. Future renderers take immutable snapshots, source streams and an output sink, with no backend requirement.

| Work unit | Found in this checkout | Still to qualify |
| --- | --- | --- |
| 02B | Workspace UUIDs scope profiles, preferences, heads, dirty records, assets and indexes. Explicit in-place guest claim checks collisions and invalidates old handles. Node and Expo share SQLite queries and v1→v2 backup migration. Dexie upgrades, OPFS and Blob storage have a browser harness. | Physical phone, production host and real disk exhaustion remain unverified. See [02B checks](../verification/02b.md). |
| 02C | Photo, poster, carousel, design and mixed static projects. Layer references share source bytes. Revisions, grouped opacity/exposure operations, redo invalidation, snapshots, trash and autosave journal. | Verify termination on devices, archive compatibility, cache budget enforcement and bounded inventory scans. Undo depth limits do not prune revision data. |
| 02D | Consent, per-resource queue, descriptor registration, operation IDs, retry, deferred acknowledgements, cursor and conflict records. [Protocol](sync.md). | Two independent SQLite clients, interrupted loopback delivery, native and browser restart. [02D evidence and limits](../verification/02d.md). |

Managed import writes 256 KiB parts under opaque keys, checks structural signatures for PNG, selected JPEG and extended WebP, hashes incrementally and publishes descriptors after staging. No full decoding guarantee. Only disposable thumbnail/download caches are eviction candidates. Startup cleanup targets abandoned stages before imports resume. Gallery originals are never owned by cleanup. Do not infer encryption, quota guarantees or OS durability. Earlier Chrome failure exposed early transaction completion. Retain the asynchronous Dexie transaction wrapper.

Unsupported local heads fail closed during open, update and recovery. Legacy jobs stay in the outbox. Pull retains opaque data under the workspace unsupported prefix while advancing to compatible items. Unsupported archives fail validation before publication. Do not convert or purge older records. The cleanup safety check conservatively retains even UUIDs in opaque metadata, including unrecognized legacy references. This can protect an unrelated file if its exact UUID appears as plain text.

Dependency review — [Expo SQLite](https://docs.expo.dev/versions/latest/sdk/sqlite/), [FileSystem](https://docs.expo.dev/versions/latest/sdk/filesystem/), [SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/), [Crypto UUIDs](https://docs.expo.dev/versions/latest/sdk/crypto/), [Dexie](https://dexie.org/docs/Dexie/Dexie.version()), [OPFS](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system), [StorageManager](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager), [incremental hashes](https://github.com/paulmillr/noble-hashes), [Node SQLite](https://nodejs.org/api/sqlite.html), [Playwright](https://playwright.dev/docs/browsers). Use existing Zod, Vitest and Vite tooling. Storage itself performs no rendering, analytics, AI, remote changes or UI. No assumptions about native execution, storage durability under OS eviction or full codec integrity.

## Portable format v1 and edge cases to verify

Use an 80-byte ASCII prefix with KROMA1, a 10-digit zero-padded UTF-8 manifest length and 64 lowercase SHA-256 hex characters over those exact bytes. Store one strict JSON manifest with schemaVersion 1, project, optional named snapshots, selected presets and templates and an ordered assets array. Each embedded entry has the exact relative name assets/{lowercase UUID} and descriptor. Null path means metadata only. Concatenate raw files in manifest order at declared lengths without compression. Reject unknown schema versions until an explicit migration exists, unexpected paths, extra data, incomplete references, digest mismatch and oversize manifests. Default limits are 1 MiB of metadata and 8 GiB total. Hashing detects accidental corruption and does not authenticate the sender. Export only explicitly requested content. Keep full undo logs and synchronization state on device.

## 02B implementation

The storage schema remains v2. Native and Node use WAL and transaction-wrapped migrations. A conflicting backup prevents upgrade. Dexie upgrades the records and checkpoints stores atomically. Images stay in device files, OPFS where available, or Blob records. Opening the adapter does not request persistent storage. A host may explicitly call persist() and must handle a false grant.

Workspaces.guest() requires no principal. Persisted workspace IDs are rediscovered with list(). open(id) replaces the previous session. See [identity transitions](../security.md). Only claim(id, true) changes ownership. Claim checks other local workspaces for resource ID collisions and changes one record atomically without touching asset IDs or original bytes. Retry with the same owner is idempotent. Preferences and opaque future documents are protected from incompatible writes. Claim does not grant synchronization consent. Local collision checks cannot establish remote uniqueness.

Reserve a fresh opaque file UUID and stage record before ingest. Session file access requires a current identity and authorized stage, cache or asset. The optional by-file lookup is populated during publication and on legacy reads. Each part is read back and compared before publishing the descriptor. This adds IO cost. A full read verifies SHA-256. A missing or damaged original remains referenced. Relink explicitly with matching bytes. Call cleanup(session) only during exclusive startup before accepting imports, including after interrupted IO. Coordinate tabs at host level before cleanup. No physical erasure guarantees or protection from arbitrary code running as the host. No new server data model.

Browser compatibility decision — the future-schema test exposed Dexie's automatic retry after a VersionError. Inspect existing version without declaring tables before opening the adapter, and guard the opened database. Otherwise a newer schema could be patched by an older client. Refuse incompatible versions and leave every row intact.

### 04 verified reference handling

An optional scene links the existing layer pool by ID. Validate placement coverage before save, recovery, archive publication and rendering. Retain descriptor-only imports and history. Reject unresolved scene media without a local, imported or sync descriptor.

04 review — apply asset checks to direct rendering too, before allocating the page. Require a digest-bearing descriptor for scene assets in archives, including snapshots. Metadata-only cloud records without a digest require explicit local relink before packing. Existing non-scene v1 nullable descriptors stay valid. Verify embedded transfer into an empty guest per archive.

### 05 local style records

Keep local presets and templates in the existing library and selected .kroma manifest arrays. Templates contain placeholders, bound project layers own the references. Save resolved scenes and photo recipes through existing history. No DB or archive version change.

Standalone JSON packs hold no user slot values, asset UUIDs or original bytes. To preserve reusable settings in a .kroma file, explicitly save each via library and pass the preset and template IDs in pack options. Only resolved project layers reference managed media. Import assigns fresh library IDs. The current head and its history do not depend on the continued presence of the source template. See the [restart and reapplication test](../../tests/styles-probe.ts).

### 06 image files

[Export](../../packages/offline/export.ts) reads a validated snapshot and existing hash-checked media streams. Rendering and encoding do not touch project state, the outbox or original files. Output bytes are separate from backup archives. Browser downloads and Android Gallery are explicit destinations outside workspace ownership. The shared media inspector now reads VP8X height at offset 27 and recognizes simple VP8 and VP8L headers. Previously stored descriptors are unchanged. Structural recognition does not enable decoding WebP originals.
