# Kroma · session recovery

**2026-12-23T13:53:57Z · 02B-10 · local acceptance passed on Android emulator and Chrome.** No work in flight. Stop before 02C. [Gate](roadmap.md) · [Detailed evidence and commands](verification/02b.md) · [Previous review](verification/02a.md).

**Next action** — wait for explicit authorization. If 02C is requested, compare live Git and file contents with this checkpoint before changing anything. Start with `git status -sb && pnpm docs:check && pnpm test:offline`. Inspect the existing history, journal and archive implementation and record a new plan. Never reset an existing database.

## Context and state

Kroma is a personal offline-first photo editor and static graphics studio. Guest work requires no cloud authentication, network or AI. [Permanent exclusions](decisions/0002-static-scope.md) include video production, encoding and After Effects integration. Preserve static reel covers and [Pixel Editorial](architecture/frontend.md). AI and usage tools remain plans.

- Main has no HEAD or commits, origin/main gone. 95 untracked files, 86 at entry. No staged changes or nested AGENTS. Preserve all untracked work. Only REVIEW-01 updates differed from the earlier 02A snapshot at entry.
- Node 26, TypeScript, pnpm/Turbo, Hono/Zod and Supabase. 02B reused [SQLite, Expo FileSystem, Dexie and OPFS/Blob](architecture/offline.md). Local v2 migration hardened. No Supabase migration changes. Applied 20261221191250 confirmed on loopback.
- Changed workspace and media authorization, migration checks, mobile/web adapters and storage tests. Added a separate locked Expo verification host and shared fixtures. Updated docs, scripts, Docker and CI pin. pnpm 12.10.0 replaces vulnerable 12.9.1. No application dependency additions.
- 02B-01–10 verified guest persistence, populated upgrade rollback, immutable file integrity, failure handling, explicit claim, collisions and owner isolation. [Security](security.md) requires host lock on every identity change. Earlier Dexie version acceptance and fixture path collisions corrected. Temporary host, emulator and forwarding stopped.
- Final passes — pnpm typecheck, build, lint (198 infos), test 4, test:offline 11, test:recovery 7, test:sync 5, test:integration 12. Zero failed. test:browser 9 groups with full Chrome restart. Expo Go emulator three cold-launch markers. Both audits zero. benchmark and bench passed. Last check `pnpm docs:check` passed.
- No 02B blocker. Physical OPPO, packaged offline launch, iOS, real exhaustion and OS permission revocation, hosted CI and Google OAuth remain unverified. Airplane-mode Android used local Metro over ADB. Existing 02C and 02D code remains partial. No feature work authorized beyond 02B.

## Suggested next prompt

Execute Kroma Phase 02C only — History, Autosave and Project Recovery. Follow AGENTS.md, read docs/index.md and docs/handoff.md, and verify the 02B evidence against the live checkout. Document the plan before editing. Reuse the existing history, journal and archive code. Test interrupted saves, undo/redo, snapshots, duplicate/trash, portable .kroma exchange, original file hashes and unsafe archive rejection on Android and web. Preserve legacy data and user changes. Record results and blockers, then stop before 02D.

Recommend GPT-6.3 Astra High for 02C and all cross-storage, rendering, security, architecture, native, migration, sync and release work. Astra 6.3 Medium for isolated documentation, packs, forms or simple tests. This session had no model picker.
