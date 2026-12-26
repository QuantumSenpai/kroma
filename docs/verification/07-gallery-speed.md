# Android Gallery save speed

On 26 December 2026 the Gallery path accepted only a single photo for native export. Templates and collages entered renderPage on Hermes. Each visible media layer loaded and inflated a full managed PNG before composition. The preflight synthetic Node benchmark measured 1.9–3.0 seconds for 3–4 layers from 12 MP sources and 0.10–0.16 seconds for final PNG encoding.

Supported Gallery scenes now decode verified originals one layer at a time, compose at canvas resolution, and use the native cover resize and file encoder. Unsupported scene nodes and recipes use the shared reference renderer. The share sheet still uses the reference pipeline. No schema, storage, signer or dependency changes.

## Local evidence

One before/after save of the same saved 540 × 675 synthetic Ridge poster under Android 34 ARM64. The earlier locally installed APK rendered the reference output. ADB polled for a complete PNG in DCIM, then queried MediaStore and read the published file. These wall times include ADB overhead.

| Elapsed from Save tap | Earlier APK | Native scene candidate |
| --- | ---: | ---: |
| Complete DCIM file read | 4.133 s | 0.237 s |
| MediaStore query completed | 5.125 s | 1.219 s |
| MediaStore readback completed | 6.056 s | 2.137 s |

All three candidate Gallery files decoded in Pillow as the selected PNG, JPEG or WebP at 540 × 675. Poster layout, text and color ramp matched visually. Mean absolute PNG differences per 8-bit channel were 0.098 red, 0.081 green and 0.063 blue. Alpha matched exactly. Maximum RGB difference was 74 codes. Android canvas filtering and glyph rasterization can differ from the reference.

Typecheck, focused mobile layout/collage/export/graphics tests, local offline ARM64 packaging and matching all 95 EAS archive files to tracked inputs passed. The isolated native test harness uses its existing local signer and generated manifest. EAS uses app.json for 0.1.6 (7). Physical OPPO timing, six large photos under memory pressure and a handset install remain open.

Final encoder consolidation passed 68 offline, graphics, export, styles and photo tests, typecheck, docs links and a second Android packageRelease. Reinstalling that package and repeating the poster produced a byte-identical PNG. Complete file read took 0.222 s, MediaStore query 1.163 s. The disposable AVD stopped.
