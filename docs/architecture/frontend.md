# Platform boundary · Pixel Editorial

[Mobile](../../apps/mobile/storage.ts) and [web](../../apps/web/storage.ts) contain headless bindings. There are no studio screens or installed PWA. [Offline data](offline.md) and [security](../security.md) govern both. A [separate verification host](../verification/02b.md#android-reproduction) runs with Expo Go on the Android emulator. There is no production native host. Phone, iOS and release-build checks remain open.

## PLANNED creative flow

Open as a guest, import one or more photos, grade, compose a branded post or carousel, apply an editable look or texture, preview, save to Gallery or download. Keep the library, templates, history and export available in airplane mode. Surface missing files, pending edits, quota pressure and recoverable conflicts. Require separate account linking, metadata sync and file transfer decisions. Use plain inert text for template slots.

Android first on OPPO Find X9 Pro. Verify touch targets, screen reader labels, contrast, large type, memory pressure and permission denial. React web/PWA adds keyboard shortcuts, responsive canvas, offline fonts/assets, file handling and project exchange. iOS requires independent release evidence. The [private usage dashboard](developer-usage.md) is a separate future read-only online view. AI and social metrics remain optional.

## Identity

Original pixel lowercase **k**, typography first, maximum canvas, minimal chrome. Lavender selected controls, thin stroke icons and controlled 4–8 px radii. No interface gradients, glow or decorative grain. Reserve subtle paper grain and intentionally designed gradients for artwork.

| Carbon | Graphite | Ivory | Lavender | Coral | Butter | Teal |
| --- | --- | --- | --- | --- | --- | --- |
| #090909 | #171717 | #F6F5F0 | #B9AEFF | #E57561 | #F5E889 | #55A69A |

Geist Pixel, Geist Sans, IBM Plex Mono and Instrument Serif. Verify distribution rights and fallback metrics before bundling. [Graphics specifications](graphics-engine.md).

04 verified in the [platform probes](../verification/04.md) — share a headless CPU compositor and local font masks between the Node reference, offline browser and isolated Expo host. No screens.

05 verified in [shared platform probes](../verification/05.md) — use shared headless analysis, ephemeral proposals and explicit caller-driven saves. No editor screens or production export.

Use suggest on a caller-chosen input. A host may edit the returned JSON, rebind slots or override the preview recipe. Compare the baseline and preview at the same dimensions and crop. Dropping the returned value rejects a proposal. Recomputing with zero strength resets the grade. Use existing project history for undo and redo after an explicit save. The headless API provides no studio screens.

### Phase 06 headless delivery

Call exportImage with the current session, snapshot, settings and optional pageId, signal and host compressor. Use [compressWeb and downloadImage](../../apps/web/export.ts) for browser download or [compressAndroid and saveGallery](../../apps/mobile/export.ts) to create a new MediaStore asset. Publish the result only on explicit user action in that same session. The browser starts a download and cannot guarantee the OS write. Android returns the new asset ID. The [readback checks](../verification/06.md) cover a disposable emulator and Chrome. UI, physical-device and release-build qualification remain in later phases.
