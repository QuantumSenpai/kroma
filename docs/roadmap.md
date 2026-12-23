# Kroma roadmap

Local mirror of the approved [Roadmap](https://docs.google.com/spreadsheets/d/1GcE7val6WIUFdNmrWYlrPi4r_Oa1UfEn1QyFF2K4eBo/edit#gid=559978251) and [Extensions](https://docs.google.com/spreadsheets/d/1GcE7val6WIUFdNmrWYlrPi4r_Oa1UfEn1QyFF2K4eBo/edit#gid=195994864), with the [scope clarification](decisions/0002-static-scope.md). [Handoff](handoff.md) and [protocol](../AGENTS.md) implement the recovery and prompt tabs. Stop at each gate. Record actual build, platform, outcomes and open issues before asking to advance.

**Current authorization ends at 02D (local gate passed).** 02A-01 audit, 02A-02 static boundary and 02A-03 compatibility covered in [verification](verification/02a.md). 02A-04 canonical guides and 02A-05 automation and local verification passed. Phase 02A closed at the local gate. 02B storage and guest gate passed on Android emulator and Chrome. [02B evidence](verification/02b.md). 02C history, autosave, project recovery and bidirectional `.kroma` exchange passed on Node, Chrome (OPFS & Blob) and Android emulator (Expo Go) after resolving all three [review blockers](verification/02c-review.md). [02C evidence](verification/02c.md). Phase 02D passed local acceptance with two independent SQLite clients, loopback Supabase, Chrome and Android emulator restart checks. [02D verification](verification/02d.md). Stop before Phase 03. Later implementation found on disk is partial evidence only. Reuse it after review. All creative work must function offline without AI or an account.

| Phase | Astra 6.3 | Scope and required evidence |
| --- | --- | --- |
| 00 Research | Medium | Reported. [Public sources only](research/evidence.md). No direct application testing established. |
| 01 Backend foundation | High | Reported Hono and Supabase, 32 endpoints, 12 RLS tables, 14 tests. [Earlier results](verification/01.md). Recheck the actual checkout, generated contracts, lint, types, build, unit tests, two ordinary accounts, rollback and isolation. [Current evidence](verification/02a.md). |
| 02A Scope cleanup and documentation | High | Audit, remove video-only paths, protect original bytes, migrations and unknown legacy fields. Clean dependency audit, static round trip, recorded checks, working links, documentation-only extensions and independent recovery. |
| 02B Offline storage and guest workspaces | High | [Offline guest projects](architecture/offline.md) on both platforms. Expo SQLite and file storage, Dexie and OPFS with fallback. Restart, populated migrations, asset references, claim and account isolation passed. [Test boundaries](verification/02b.md). Physical phone checks remain in 07–08. |
| 02C History, autosave and project recovery | High | Interrupt autosave, restore edits, undo/redo, snapshots, duplicate/trash and recover. Export and reimport portable .kroma archives, compare original hashes and reject unsafe archives. |
| 02D Optional cloud synchronisation | High | Edit offline on two devices. Reconnect with explicit consent, durable outbox, cursors, retry and idempotency. Recover both conflicting versions. No automatic original uploads. [Protocol](architecture/sync.md). |
| 03 Professional photo editing engine | High | Crop/rotation, exposure, contrast, white balance, HSL, RGB curves, blur, grading, grain and sharpening. Verify neutral settings, orientation, colour changes and preview/export agreement with charts and real reference images. |
| 04 Graphics and typography engine | High | Static layers, alignment, type, masks, blends, SVG, textures, safe bounds and multi-page/carousel graphics. Round-trip poster and carousel, check font metrics, line wrapping and clipping across platforms. |
| 05 Presets and template engine | Medium | Editable declarative templates, adjustable presets/LUTs and custom JSON themes. Apply, customize, undo, save and reload offline. Reject executable or invalid templates. High for analysis or rendering. |
| 06 Image export engine | High | Full-size PNG, high-quality JPEG, supported WebP, social ratios, metadata controls, Gallery save. Decode and verify size, alpha, colour and file type. Test low storage and source integrity. |
| 07 Android studio frontend | High | Expo guest onboarding, library, editor, templates, history and share. On OPPO Find X9 Pro in airplane mode import, compose, reopen and save PNG to Gallery. |
| 08 Android daily-use readiness | High | Install actual release build on phone. Repeat offline flow. Document permissions, accessibility, memory pressure, crash recovery, timings, build and blockers. |
| 09 Web studio and PWA | High | React PWA with offline assets/fonts, shortcuts, file handling and responsive canvas. Restart offline after first load, edit and export. Exchange .kroma both ways with phone. |
| 10 Graphics release verification | High | Real phone and web checks, build IDs, usability, migration, backups and restore, security, release instructions and limitations. No open data-loss defects. |

## Independent extensions · all PLANNED

None gate graphics v1. [Graphics specification](architecture/graphics-engine.md) defines image tests, Auto and AI gates.

- **Advanced photo tools and image enhancement · High** — reversible selective edits, healing, perspective and optional local enhancement. Compare real crops, time and peak memory.
- **AI post assistant · High** — opt-in only. Verify grounding, corrections, quality, privacy, costs, offline fallback and repeatable device benchmarks.
- **Social media analytics · High** — authorized metrics only, including LinkedIn, Instagram and YouTube. [Research](research/evidence.md). Cache last successful observations. Test metric definitions, permissions, expiry, disconnect and stale labels. No publishing automation or scraping.
- **Developer usage dashboard · High** — private, read-only, online-only. [DU-01 through DU-05](architecture/developer-usage.md) have separate gates. No real connections in 02A.
- **Additional design packs · Medium** — Pixel Editorial, Print Studio, Signal. Licensed fonts and original artwork. Test long titles, missing fonts and portrait and landscape sources.
- **iOS qualification · High** — record hardware and build with independent storage, recovery, permissions and export evidence.
