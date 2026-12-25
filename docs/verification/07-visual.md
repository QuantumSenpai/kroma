# 07J · Android visual refresh · 2026-12-25 UTC

**Local verification complete. Physical acceptance and personal Expo publication pending.** Reviewed the unstaged refresh on main at 15dac3c. Recovery changed documentation only. No new build, dependency, migration, upload or signing change.

## Candidate and checks

- Local ARM64 release `dist/android/visual/Kroma-0.1.1-Android.apk`, studio.kroma.android 0.1.1 (2). SHA-256 `796468d9064078ef3f302d04250bedb453fe01c5b14d6c50389077cf3689d1e5`. Offline Gradle `packageRelease` succeeded in 41 s. Compared all changed mobile inputs with the isolated native tree and the APK with its release output using `cmp`. All matched.
- Reused final `pnpm typecheck` and `pnpm exec vitest run tests/mobile-layout.test.ts tests/mobile.test.ts` with KROMA_SHEETS set to geometry-v4. Two files, 10/10 passed, including 384 layout combinations across roles, ratios, source orientations and copy lengths. Synthetic geometry and word checks supplement photo inspection. Earlier scoped lint had warnings, no clean lint claim.
- The personal Expo preview profile produces an internal APK. Before an authorized build, confirm version code against the installed personal release and increment for a distinct revision if needed. Verify the resulting certificate against the installed personal APK before upgrading. Preserve existing data and installation on mismatch. The local test APK is for isolated testing.

## Visual review

Inspected before24, all24, trip, launcher, category thumbnails, empty-caption, applied, enlarged and saved images. The review harness used composePage, renderPage and encodePng. Its log records 24 outputs at 1080×1350, one photo per category across Travel, Hackathon, Random, Speech, Seminar and Team. Columns are Poster, Cover, Inside and Closing. The Travel sequence changes from a triptych to a split page to full bleed with distinct copy. Sequence copy comes from render.ts. Gallery thumbnails can reuse category examples. Each role creates **one editable post**. No multi-page assembly, batch export or automatic subject cutout.

No blocking overlap or broken words apparent in these examples. The Hackathon Inside crop cuts through a face at the right edge and small captions need handset review. On the AVD, the three-line Travel title with an empty caption left no sample caption. The applied preview and saved poster with a user caption agree visually on crop, line breaks and palette. This is a spot check, not pixel equivalence or Android coverage of all 24. Launcher artwork inspected separately. Adaptive masks on OPPO remain untested.

## Android 14 ARM64 · kromaTest · SwiftShader

Queried each Perfetto capture with `trace_processor_shell -q order.sql <capture.pftrace>`, sorting Kroma.draw markers by timestamp. Times are relative to each trace's first marked draw.

| Capture | Observed draw sequence |
| --- | --- |
| visual | 54 drag draws at 480×320 ending at 3050.1 ms, then 800×533 at 3084.1 and 3116.2, then 1400×933 at 3232.9. Another 800×533 → 1400×933 took 116.6 ms. |
| poster | 640×800 at 31.3 ms → 1170×1463 at 147.5. Later 640×800 at 1598.5 → 691×864 at 1730.9. |
| limit | 1170×1463 → 1280×1600 at 145.7 ms and again at 3284.6. Screenshot dimensions rose from 1080×2340 to 1440×3120. |

These support idle refinement and the 1600 px cap. Draw calls cannot prove presentation timing, absence of stale frames or smoothness under repeated resizing. The native size handler skips expansion while a job is active. A resize during an in-flight refinement remains unverified.

No emulator-5584 entry in adb devices, running QEMU process or listener on 5584/5585 at recovery. Launch parameters show read-only, no snapshots. Base config still 1080×2340 at 420 dpi. No recorded wm reset or clean exit. Overrides should be transient, restoration unconfirmed. On next isolated boot check `adb -s emulator-5584 shell wm size` and `adb -s emulator-5584 shell wm density` before measuring.

After boot avd.log ends with missing ColorBuffer 49 and an invalid texture bind. These are host emulator renderer errors. No timestamps tie them to a draw or shutdown, and no app crash is identified in that log. Valid enlarged draws and matching saves show no corresponding corruption in the samples. Cause unresolved. If reproduced, capture synchronized emulator logs and app logcat around resizing.

## Poster cost

Two 1080×1350 RGBA PNG readbacks matched byte for byte (`cmp saved.png saved2.png`). SHA-256 `034fe49d7c474082ee3d539ae615017647b756fcc3375b3524498aba7e554053`. One recorded save took 6010 ms from tap through complete DCIM read and 6960 ms through MediaStore observation. The second save establishes repeatability of bytes only. The 950 ms difference includes sequential ADB polling and query overhead. It does not measure indexing alone.

Most elapsed time precedes the first complete read. Scene exports bypass native photo export. At matching dimensions cover returns immediately. The expensive work in the measured host pipeline is reference page rendering (layer processing, text and per-pixel blending), followed by JS PNG compression. Four interleaved samples per size from bench.ts and timing, in milliseconds, for a Travel fixture on Node follow.

| Size | Median renderPage | Median encodePng delta | Median combined |
| --- | ---: | ---: | ---: |
| 540×675 | 116 | 64 | 179 |
| 1080×1350 | 304.5 | 164.5 | 457 |

Medians computed independently. Rendering accounts for 1170 of 1836 ms across the four larger runs. The host comparison excludes Gallery staging and ADB. Android traces lack separate scene render, encode and staging spans. Native photo export markers cannot establish the slowest Android poster function. No demonstrated low-risk speedup warranted changing full resolution, transparency, type, composition or photo saves. If further speed work is authorized, time those three stages and Asset.create separately on the same poster before choosing a change.

## Local evidence and remaining gate

Ignored temporary QA cache `dist/qa/07-visual-local-only/` contains comparison sheets, selected AVD captures, both saves, harnesses, timings, draw CSVs, SQL, filtered log excerpts and checksums. Run `shasum -a 256 -c files.sha256` there. Raw traces and full logs remain in /private/tmp/kroma-visual/review while available. Photo provenance was not independently verified. Keep QA files local, outside source, Expo and distribution. No reference images or original photo library copied.

OPPO Find X9 Pro airplane-mode import, edit, reopen and Gallery save, handset legibility, memory and interaction performance, upgrade compatibility and real Instagram delivery remain open. Stop at 07J.

## Personal preview preflight · 2026-12-25 UTC

Separate from the local 0.1.1 binary above. Authorized one Free internal Android APK, no submission. EAS project:info matched @kyzenn/kroma-android. Android build:list showed finished previews 0.1.0 (1) and 0.1.1 (2). Free Android usage was 2/15. Set studio.kroma.android to 0.1.2 (3) with local version source and unchanged remote signing configuration.

From apps/mobile, `eas build:inspect --platform android --stage archive --profile preview --output /private/tmp/kroma-012-archive` produced 83 files. Every file matched its tracked workspace input byte for byte. All mobile files except the two probes were present, including templates, native module, four artwork PNGs and launcher resources. Shared offline, contracts and domain trees matched, including fonts and licenses. No symlinks, QA, local secrets or signing files. Repeated typecheck and 10 focused tests passed. Cloud result and actual signer comparison remain pending.
