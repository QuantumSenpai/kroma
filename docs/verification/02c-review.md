# 02C independent review · 2026-12-23 UTC

Review only, before Android qualification. Main at 2129808 matched the local origin/main reference. At review entry there were 95 tracked paths, 12 modified and 3 new files, nothing staged. No changes to migrations or dependency locks. The review adds this report and a handoff note only.

## Reproduced blockers

Each case used Node 26.9.0 with `node --input-type=module`, disposable SQLite via fixture() in tests/fixture.ts, Autosave(f.p) and cleanup via f.close(). The checks below were ad hoc and need permanent regression tests.

1. **High — fallback leaves the project unable to save.** In packages/offline/autosave.ts lines 260–306, recovery reinstates the old revision number. Reproduce the backup case in tests/history-recovery.test.ts by creating a project, editing to revision 2, and corrupting both head and revision 2 with malformed JSON. Recovery returns revision 1. Calling f.p.update with the recovered revision fails with `revision exists` at packages/offline/workspace.ts line 146. The occupied corrupt row blocks all edits targeting 2. Preserve damaged evidence and allocate a safe revision, reconcile history, then test edit, restart and undo after recovery.
2. **High — replacement of an unsupported draft.** The existing check in packages/offline/autosave.ts lines 175–182 still compares only the expected revision. On a new project, write a journal with expected 1 and a schemaVersion 2 document containing a future field. Call stage with the current v1 document and expected 1, then cancelAll. The original journal bytes are gone. The current unsupported-draft test exercises recover only. Reject replacement of unreadable or unsupported existing entries and assert byte preservation.
3. **High — wrong revision accepted during recovery.** Create two revisions. Remove only the head and change the revision number inside the revision 2 row to 900. Keep the index, document and hashes intact. recover returns revision 900. In packages/offline/autosave.ts lines 62–100 and 249–276, the candidate controls the hash lookup. Compare the row identity with the indexed revision or scanned key before accepting it. Preserve valid pre-hash history.

## Independent checks

macOS arm64, pnpm 12.10.0. Passed `git diff --check`, `pnpm docs:check`, `pnpm typecheck`, `pnpm test` (4), `pnpm test:offline` (11), `pnpm test:recovery` (12), `pnpm test:sync` (5), `pnpm test:browser` (13 Chrome 158.0.8127.108 groups). Browser run used no Android peer. The peer import assertion in tests/recovery-probe.ts is conditional.

Did not rerun integration, build, lint, audit, benchmarks or native probes. Emulator and localhost Metro observed running while Expo Go was downloading. No Android 02C pass or bidirectional transfer established during review. Recheck live state before starting any duplicate host. Keep 02C open. Use only synthetic archives for the Android probe as it prints archive bytes in base64.

## 2026-12-23 · 02C-STATUS after final fixes

The three findings above now have fixes and passing regression tests in tests/history-recovery.test.ts. On main at 2129808 the live count was 13 modified plus 5 untracked files. Corrected the handoff count. No implementation changes during this review. Passed `git diff --check`, `pnpm docs:check`, `pnpm typecheck`, `pnpm test` (4), `pnpm test:offline` (11), `pnpm test:sync` (5), `pnpm test:recovery` (15), `pnpm test:browser` (13 Chrome 158 groups without peer input). No attached emulator or active Metro on 8097. Stopped the review log reader waiting for the removed emulator. Android, exchange, integration, audit, lint, build and benchmarks rely on [final evidence](02c.md) and were not rerun here. No 02D work started.
