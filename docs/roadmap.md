# Kroma roadmap

Local mirror of the approved [Roadmap](https://docs.google.com/spreadsheets/d/1GcE7val6WIUFdNmrWYlrPi4r_Oa1UfEn1QyFF2K4eBo/edit#gid=559978251) and [Extensions](https://docs.google.com/spreadsheets/d/1GcE7val6WIUFdNmrWYlrPi4r_Oa1UfEn1QyFF2K4eBo/edit#gid=195994864), with the [scope clarification](decisions/0002-static-scope.md). [Handoff](handoff.md) and [protocol](../AGENTS.md) implement the recovery and prompt tabs. Stop at each gate. Record actual build, platform, outcomes and open issues before asking to advance.

**Current authorization ends at Phase 07 (open, stop before 08).** 02A-01 audit, 02A-02 static boundary and 02A-03 compatibility covered in [verification](verification/02a.md). 02A-04 canonical guides and 02A-05 automation and local verification passed. Phase 02A closed at the local gate. 02B storage and guest gate passed on Android emulator and Chrome. [02B evidence](verification/02b.md). 02C history, autosave, project recovery and bidirectional `.kroma` exchange passed on Node, Chrome (OPFS & Blob) and Android emulator (Expo Go) after resolving all three [review blockers](verification/02c-review.md). [02C evidence](verification/02c.md). Phase 02D passed local acceptance with two independent SQLite clients, loopback Supabase, Chrome and Android emulator restart checks. [02D verification](verification/02d.md). Phase 03 CPU reference passed on Node, Chrome (dedicated ES module worker + CPU), and Android emulator (Expo Go 58.0.7 Hermes) for 8-bit RGB/RGBA sRGB PNG within declared budgets (12 MP / 8192 px / 48 MiB / 192 MiB); JPEG and WebP input, ICC, HDR, wide gamut, GPU, physical phone and UI remain deferred. Phase 06 adds JPEG and WebP output on verified hosts. [03 evidence](verification/03.md). [04 verification](verification/04.md) covers offline posters, editable carousels and bounded Latin text on Node, Chrome and Android emulator. Physical hardware and broader typography remain unverified. Later implementation found on disk is partial evidence only. Reuse it after review. All creative work must function offline without AI or an account.

| Phase | Astra 6.3 | Scope and required evidence |
| --- | --- | --- |
| 00 Research | Medium | Reported. [Public sources only](research/evidence.md). No direct application testing established. |
| 01 Backend foundation | High | Reported Hono and Supabase, 32 endpoints, 12 RLS tables, 14 tests. [Earlier results](verification/01.md). Recheck the actual checkout, generated contracts, lint, types, build, unit tests, two ordinary accounts, rollback and isolation. [Current evidence](verification/02a.md). |
| 02A Scope cleanup and documentation | High | Audit, remove video-only paths, protect original bytes, migrations and unknown legacy fields. Clean dependency audit, static round trip, recorded checks, working links, documentation-only extensions and independent recovery. |
| 02B Offline storage and guest workspaces | High | [Offline guest projects](architecture/offline.md) on both platforms. Expo SQLite and file storage, Dexie and OPFS with fallback. Restart, populated migrations, asset references, claim and account isolation passed. [Test boundaries](verification/02b.md). Physical phone checks remain in 07–08. |
| 02C History, autosave and project recovery | High | Interrupt autosave, restore edits, undo/redo, snapshots, duplicate/trash and recover. Export and reimport portable .kroma archives, compare original hashes and reject unsafe archives. |
| 02D Optional cloud synchronisation | High | Edit offline on two devices. Reconnect with explicit consent, durable outbox, cursors, retry and idempotency. Recover both conflicting versions. No automatic original uploads. [Protocol](architecture/sync.md). |
| 03 Professional photo editing engine | High | Crop/rotation, exposure, contrast, white balance, HSL, RGB curves, blur, grading, grain and sharpening. Verify neutral settings, orientation, colour changes and preview/export agreement with charts and real reference images. |
| 04 Graphics and typography engine | High | **Local pass** · Static layers, alignment, type, masks, blends, SVG, textures, safe bounds and multi-page/carousel graphics. Round-trip poster and carousel, check font metrics, line wrapping and clipping across platforms. |
| 05 Presets, templates and local Auto Engine | High | **Local pass** · [05 checks](verification/05.md) cover two editable recommendations, four ratios and archive reloads on Node, Chrome and Android emulator. Editable declarative templates, adjustable presets/LUTs and custom JSON themes. Apply, customize, undo, save and reload offline. Reject executable or invalid templates. High for analysis or rendering. |
| 06 Image export engine | High | **Local pass** · [06A–I checks](verification/06.md) cover 12 MP PNG on Node, high-quality JPEG, lossy WebP, social sizes, metadata controls and source integrity. Independently decoded Chrome downloads and Android emulator Gallery files. Low storage tested by fault injection. Physical hardware and actual disk exhaustion remain open. |
| 07 Android studio frontend | High | **07J open** · [Collages and lettering · 0.1.3 preview preflight](verification/07-studio.md) · [Earlier visual refresh, poster speed still open](verification/07-visual.md) · [R1 recovery measured, interaction and graphics targets open](verification/07-r1.md) · [Local Android release evidence](verification/07-repair.md) · [OPPO 0.1.3 fresh install and signer verified](verification/07-oppo-install.md) · Physical upgrade and real Instagram still open · [Android repair R0–R6](prompts/07-android-repair.md) · [Android checks](verification/07.md) and [interaction matrix](verification/07-interactions.md) cover Expo guest onboarding, library, editor, templates, history and share. Require OPPO Find X9 Pro in airplane mode to import, compose, reopen and save PNG to Gallery. |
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

07J remains open for phone review of [collage framing, shapes and studio navigation](verification/07-interaction-refresh.md).

07J · [Collage and template checks](verification/07-collage-motion.md) passed locally. Handset responsiveness remains open.

07J Gallery save · [Gallery measurements](verification/07-gallery-speed.md) cover native scene routing, fallback fixtures and Android readback. Physical-device timing remains open.

07J-R1 Experience, design and performance rebuild · Local implementation, tests and launcher mask verification recorded in [07J-R1 evidence](verification/07j-r1.md). Android native Gradle build, emulator UI capture, and physical-device performance/thermal verification remain open (JDK/AVD external volumes unmounted). Stop at 07J-R1 boundary before 07J-R2 and Phase 08.

07J-R1 review · Local regression checks and isolated JVM draft checks passed. Full native build, shader rendering, account transitions and handset review remain open before sign-off.

07J-R1 Android preview · 0.1.7 (8) internal APK for handset testing using existing application ID and signing identity. Phase 2 waits for device feedback.

07J-R1 · Build 8 finished. [Installation failure reported](verification/07-oppo-install.md). Phone diagnosis and acceptance remain open before Phase 2.

07J-R1 USB follow-up · Android rejected the verified APK during installation verification. Manual installation and handset acceptance remain open.

07J-R2 Creative studio, canvas, typography, layers, image quality and performance · Local implementation and Node verification complete ([07J-R2 evidence](verification/07j-r2.md), 115 tests + typecheck + scoped Biome + visual reference QA). Android Gradle ARM64 build, live emulator QA and OPPO Find X9 Pro handset verification remain open for Codex / equipped host. Stopped at 07J-R2 boundary before Phase 08.

07J-R2 local review · 115 tests passed. Android Gradle build, live zoomed gestures, typography and actual enhanced exports remain open. See [review evidence](verification/07j-r2.md).

07J-R2 preview · Internal Android 0.1.8 (9) for an in-place update from verified 0.1.7 (8). Preserve the existing signer and projects. Phone visual and performance review remains open.

07J-R2 feedback · Local checks passed for transactional greeting save and updated guide. [Button feedback](verification/07j-r2.md) still needs Android interaction and timing checks.
