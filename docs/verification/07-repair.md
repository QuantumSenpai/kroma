# Android repair · 07J remains open

[Latest R1 native export and preview measurements](07-r1.md)

2026-12-25 · main 1eee34f plus local changes. [Brief](../prompts/07-android-repair.md) · [Original standalone run](07.md).

## Install candidate

Local ARM64 release-mode build **Kroma 0.1.1 (2)** in ignored `dist/android/Kroma-0.1.1-Android.apk`. SHA-256 `1b623caa3944e701107c261f721baf46db3bceb57b9cfdd91c5c13baf2ea5e5c`. The package remains studio.kroma.android on personal @kyzenn/kroma-android. Verify from dist/android with `shasum -a 256 -c Kroma-0.1.1-Android.apk.sha256`. Use `adb -s <test-serial> install -r Kroma-0.1.1-Android.apk` on a clean ARM64 test device or matching local test installation. Local release uses the generated test key. Its fingerprint differs from the personal 0.1.0 APK. **Stop on a signature mismatch. Do not uninstall or erase projects.** A matching personal signing key is required for that upgrade. No cloud build, upload, new hosted URL, hosted filename change or production signature.

| Gate | Status | Scope |
|---|---|---|
| R0 | VERIFIED | Existing 0.1.0 standalone report, second AVD probes and partial baseline trace recovered |
| R1 | PARTIALLY IMPLEMENTED | See [R1 recovery](07-r1.md) for the current native subset and remaining graphics cost. Older and unsupported recipes use the reference path |
| R2 | VERIFIED | Local 96-case composition suite, real galleries, type, commit and restart. No physical visual qualification |
| R3 | VERIFIED | Deterministic local ranking, focus, mirrored detail, contrast and user overrides on fixtures. Contrast uses the sampled text region and solid fields, not every full-resolution glyph |
| R4 | IMPLEMENTED BUT UNVERIFIED | Fallback verified. Actual Instagram movement and cancellation require a configured public ID and client |
| R5 | PARTIALLY IMPLEMENTED | Local release, artwork, naming and upgrade on test key verified. Personal upgrade and OEM masks open |
| R6 | PARTIALLY IMPLEMENTED | Emulator evidence only. Physical OPPO, authentication and real Instagram blocked |

## Release results

Android 14 Google APIs ARM64, kromaTest, 3 cores, 3072 MiB, 1080×2340, 420 dpi, SwiftShader, 60 Hz, thermal status 0, airplane mode, no Metro. Single exploratory runs. A is the 0.1.1 release with SHA prefix e3b5dd70 before the final import cache correction. B is the install candidate above, with only native.ts, import.ts and KromaModule.kt changed from A. B moves the upright sampled bitmap to a workspace/file/digest key after verified readback and guards eviction. No performance percentiles or OPPO pass inferred.

| Action | Standalone 0.1.0 | Local release |
|---|---|---|
| Cold activity via am start -W | 475 ms historical, 381 ms repeat | 310 ms A, 312 ms B. Activity only |
| 12 MP PNG picker tile → first gradient | Still absent at 16 s historically, sampled at 30.328–30.645 s in repeat | A first visible in capture 0.360–0.724 s, editor with image 0.819–1.172 s |
| Exposure → changed canvas | Historical first sampled change 22.43 s, settled 22.99 s. Repeat +1.65 by 32.098 s | A changed during sweep. First visible slider motion at 1.090 s in recording, canvas at 1.120 s. About 30 ms between visible changes, not hardware input latency |
| Design | 50.81 s to old poster | A three previews present at post-probe capture, first UI change by 804 ms. Margin selection changed canvas by 838 ms. B Afterglow Apply returned to saved composition by 863 ms. Different layouts and actions |
| Noisy 12 MP JPEG with EXIF 6 | No historical match | A first photo by 1.123 s, dark sample during transition, editor by 2.731 s. B first by 807 ms, editor with photo by 2.257 s. 3000×4000 orientation confirmed. The 2 s target is unproven |
| Full-size PNG | No historical match | A +2.54 restored, force-stopped, reopened, saved. About 31 s to MediaStore poll. Exact Node CPU bytes |

Screen probes measure from ADB dispatch including picker animation. Each interval records start and end of a capture, not panel presentation. The gallery's first three thumbnails were inspected after the 1.7 s probe, so their 1 s target remains open. The 300 ms selection and 100 ms button targets cannot be established by this sampling. No separate exact picker callback, transaction completion, file encode, pause latency or physical panel timing. The 5-second sweep differs from the original 1.5-second swipe.

A sweep had 251 captured frames, **181 distinct changes over 5 seconds (36.2/s)** and 98.3 ms longest gap between qualifying changes. Count adjacent mean gray changes ≥0.2 code in a 220×180 interior patch, excluding chrome. Thresholds 0.1 and 0.3 gave 191 and 167. Compression can obscure or add small differences. Gfxinfo 57/285 janky frames, so this is not a 60 fps claim. 20 further alternating small edits and Looks/Adjust switches reached revision 23 from revision 3. Background trim and resume kept the canvas. Sampled PSS KiB before, every five cycles and after trim was 120293, 137230, 130846, 133432, 131416, 122170. Native heap 50000 → 47460 KiB. Export peaked at 260533 KiB sampled. PNG post-pick 99591 vs earlier 204940 KiB. Historical 282338 KiB was post-session, not a like-for-like peak. No ANR/crash entries observed in exit-info. No exhaustive allocator or leak proof.

Perfetto A recorded 202 Kroma.render sections averaging 3.26 ms, max 29.97 ms. Analysis 0.18 ms. JS scheduling 1113 ms and RenderThread 1546 ms over the 17 s trace. The earlier 48 MiB ring retained only part of baseline (JS 13421 ms), so totals aren't comparable. B JPEG had two decodes (169 and 314 ms), two source opens ≤0.05 ms, bounds ≤0.02 ms, normalization 981 ms, two hashes averaging 11.45 ms, write 32.88 ms and one verified readback 16.96 ms including hash. A JPEG used three decodes and two readbacks. B used a new noise seed to force a new asset. JPEG/WebP retain a managed full-resolution PNG working copy. External JPEG and PNG hashes matched after import. The unchanged sRGB CPU path remains authoritative for export and can still stall during synchronous decode.

## Visual and file evidence

- [Old launcher, new launcher, app info and recents](07-repair/identity.png). Static OS launch art, existing animated opening and login unchanged. Label Kroma, adaptive foreground and monochrome resources packaged. No themed launcher, squircle, rounded square, installer screen or live EAS page verification.
- [Import, grading, Balance and Quiet](07-repair/grading.png). Balance → Quiet → Balance raw canvas crop hashes A/B/A. Undo from +2.54 returned to zero. [Provisional JPEG, rotated size and invalid imports](07-repair/import.png). Cancel during pending save returned to unchanged library. Reimported WebP. Corrupt PNG and 8193 px width rejected. 160×120 alpha plane exact after PNG save.
- [Gallery, selection, editing and restart](07-repair/design.png) · [Afterglow output](07-repair/afterglow.png). Existing sheets [square](07-repair/layout-0.png), [feed](07-repair/layout-1.png), [Story](07-repair/layout-2.png), [wide](07-repair/layout-3.png) cover six families. Whole-photo fit now retains the original recipe on re-edit. Palette tone uses RGB luminance. No schema or sync change.
- [Card, full frame, save and chooser](07-repair/delivery.png) · [flat Story](07-repair/story.png). The controlled receiver read the chooser image after two seconds and was denied a sibling. No compatible Instagram activity or public EXPO_PUBLIC_FACEBOOK_APP_ID. Earlier checkpoint reports two concurrent receiver-only card grants and expiry using a 60 s test TTL. This was not rerun against B's 30 minute policy or the expanded after-return assertion. Production targets com.instagram.android only. Both files have temporary read grants. No posting.
- [Full 4000×3000 PNG](07-repair/ramp.png) SHA-256 55e2137ce8d06fa4bd62d41afa94deab361f4cd6765322c4018816e82c71a460. Independent FFmpeg area resize of the reference to 996×747 and 950×700 interior crop vs reopened canvas at (65,602) gave channel MAE 0.057, p95 1, maximum 2. Bounds measured from displayed pixels after correcting an initial wrong crop. Meets 5/20 tolerance on this gradient only. Not a general texture, antialiasing or color guarantee.

B MediaStore readbacks decoded with FFmpeg and no format tags reported by ffprobe. Default names omitted titles. The explicit option produced Kroma-Untitled-7987536a.png in A.

| File | Dimensions | SHA-256 |
|---|---|---|
| Kroma-ee5e6915.png | 540×540 | 1a10d8c4c2d74806346d3267da2294fe7a01f430e254b87d76014b9a33a619ca |
| Kroma-e63067b0.jpg | 540×540 | 1b74aaa5def825d9ea97d053ced3af78f99c9abc94eea1cd6b1a05e6d9b5ab4e |
| Kroma-585d6d74.webp | 540×540 | 2c52c778b8fa22b7fb5d36f1b6ccf81806a6c8daa5b6fa218811e81c15ab718a |
| Kroma-5dc915fc.png | 1080×1920 | 56e9ed30933f8ff6a30379886095b343b52e433a94f3795e324309749a2ee9e7 |
| Kroma-dbc3891b.png | 540×675 | 4b3da34753e8df79f2d8dd25f975081449d502badc238855cf697c8395371b34 |

## Reproduction and checks

Local scratch /private/tmp/kroma-r contains probe.py, scene, sweep.sh, cycles.sh, jpegtest, compare.py, final.pftrace, next.pftrace, base.pftrace, sweep.mp4 and end*.tsv. Temporary files may expire. Use only a synthetic AVD. See the original report for the gradient recipe. SHA-256 Ramp12.png 14f05238d6970ee54db8b77cf431d37a6585c4b89490de37b2747c9a66efc763. Turn12.jpg e90c6d96af4d45acb61851be937439076c4d3d91f47aae5ff04e201bdcf44021 uses FFmpeg noise alls=25, all_seed=49, q:v 2 and EXIF orientation 6. A used seed 47.

From apps/mobile ran `eas build:inspect --platform android --stage archive --profile preview --output /private/tmp/kroma-r/final-archive` using installed CLI. 82 files, no probes, receiver, credentials or evidence. Staged in isolated native copy with frozen dependencies. Used local Expo template and `node node_modules/expo/bin/cli prebuild -p android --no-install --template "$PWD"/node_modules/expo/template.tgz` there only. Built with JDK 17 and `./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --max-workers=4`. B incrementally synced only three existing archive paths. Gradle deprecation warnings. Checked apksigner verify, aapt dump badging, resources and xmltree AndroidManifest.xml, installation with -r and actual native module behavior.

Use `adb shell perfetto -o /data/misc/perfetto-traces/final.pftrace -t 17s -b 64mb -a studio.kroma.android sched freq idle am wm gfx view input dalvik` while importing and editing. Capture `adb exec-out screencap` at (280,750), (540,960), (760,1030) before and after each gesture with monotonic timestamps. On the stated geometry run `adb shell screenrecord --size 540x1170 --bit-rate 9000000 --time-limit 7 /data/local/tmp/sweep.mp4`, then after 0.8 s `adb shell input swipe 267 2070 792 2070 5000`. Pull and run [sweep analysis](../../tests/android/sweep.py) with `python3 tests/android/sweep.py sweep.mp4`. Check dumpsys gfxinfo, meminfo and exit-info. Read Gallery by MediaStore ID using the [07 procedure](07.md#reproduce).

Fresh pnpm typecheck, lint (291 warnings, 355 info), build, test 4, test:offline 19, test:recovery 15, test:sync 16, test:photo 13, test:graphics 15, test:styles 10, test:export 8 passed. 100 tests across disjoint scripts. Focused 19, types and lint repeated after B, not added to the total. bench:photo completed (Node CPU 12 MP cold 3178 ms, five warm runs median 2203 ms, 24/48 MP refused). No new dependencies or migrations in recovery. No shared engine edits. Loopback Supabase and Docker unavailable, integration not run. No browser run, phone, real disk exhaustion, successful login, TalkBack or remote changes. Remain at 07J.
