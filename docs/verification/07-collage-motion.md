# 07J · Collage drag preview and template type

Local changes on a5b328e. No cloud submission, release version change or phone installation.

The existing 800px preview discarded finished frames when a newer crop arrived. During a drag only the preview component needs each value. It now requests an interactive 720px frame. Native code permits an intermediate result in the same drag and draws simple crops into clipped cells from cached decodes. Filters and rotations retain the existing transform path. Release updates the draft and restores idle refinement. Apply still controls saving.

Grid, Spotlight and Filmstrip keep their IDs. Sidebar, Rows, Columns and Mosaic have separate page IDs. Tested 2–6 slots in each of seven arrangements across square, 4:5, 9:16 and 16:9. The test checks valid project documents, in-bounds cells, no overlap and the expected visible count. [Mosaic on the first local build](collage/mosaic.png).

[Six template covers](collage/covers.jpg) use the same synthetic test illustration for type comparison. Four additional Latin faces use the existing offline mask renderer. Previous offsets retained. Older builds may reject the new typeface IDs. To regenerate, add these inputs to the original six and run scripts/font-atlas.py against the directory. The generator pins each SHA-256. OFL notices are next to the atlas.

- [DM Serif Display](https://github.com/google/fonts/tree/main/ofl/dmserifdisplay) regular as dmserifdisplay.ttf
- [Bebas Neue](https://github.com/google/fonts/tree/main/ofl/bebasneue) regular as bebasneue.ttf
- [Space Grotesk](https://github.com/google/fonts/tree/main/ofl/spacegrotesk) variable as spacegrotesk.ttf, weight 650
- [Manrope](https://github.com/google/fonts/tree/main/ofl/manrope) variable as manrope.ttf, weight 750

## Local verification

Offline Android 34 ARM64 emulator, 1080 × 2340, Gradle :app:packageRelease and apksigner verify. No phone install. Old local 0.1.3 and new local 0.1.4 used the same two small bundled test images in Spotlight. Recorded at 540 × 1170. One 2500ms zoom swipe per build from (316,1684) to (952,1684). Compared a 300 × 220 area at (120,160) inside the first photo, downsampled to 90 × 66 grayscale. Counted consecutive decoded frames differing by over 0.1 mean absolute luma. Old 106 versus new 114 changes, median interval 17 ms both, maximum gap 52 versus 67 ms. The intermediate candidate also showed 114 changes. Compression, subpixel resampling and timing affect these counts. This does not establish touch latency, 60 FPS or an OPPO speedup. Horizontal position and zoom persisted after Apply and reopening Crop.

Passed typecheck, test:offline (22), test:graphics (15), test:styles (10), test:export (8), docs:check and lint with 337 warnings. Extra template render run produced 24 synthetic samples. No integration, physical-device or six large image performance test. Legacy unsupported effects still use reference rendering.

2026-12-26T07:09:44Z · Personal preview 0.1.5 (6) preflight passed. 95 matching archive files, typecheck, 11 mobile tests, documentation and staged whitespace checks. Next push main and submit one free internal APK using the existing signer.
