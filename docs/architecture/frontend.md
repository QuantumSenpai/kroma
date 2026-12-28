# Platform boundary · Pixel Editorial

[Android studio](../../apps/mobile/App.tsx) uses the [mobile bindings](../../apps/mobile/storage.ts) in Expo Go. The [web bindings](../../apps/web/storage.ts) remain headless. [Offline data](offline.md) and [security](../security.md) govern both. Keep the [separate verification host](../verification/02b.md#android-reproduction) independent of the studio UI and its sharing module. Phone, iOS and release-build checks remain open.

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

## Phase 07 Android studio design

Build in apps/mobile on the existing Expo 58 bindings. Use Carbon, Ivory and Lavender, local editorial type, an original pixel k, Lucide-only control icons and photography from the workspace. Reserve the longer entrance for opening. Provide reduced motion, restrained press feedback, 48 dp targets, accessible labels, native Android back and useful error text. Only expose working actions. The 21st search returned desktop Figma screens which did not match this brief. Use the project identity.

Keep guest projects in existing SQLite and managed files. Render the actual saved project, with bounded temporary previews. Apply edits through revision-checked Projects calls. Use the host photo picker, existing local template compiler and image export path. Only user action may publish to Gallery or open sharing. See the [checklist](07-checklist.md).

### 07 implementation and verification

Preserve a poster’s canvas choice on returning to Design. Keep the existing four sizes and default new designs to 4:5. Keep deleted revisions out of editable state, including when undoing a restore. Clear stale lists on trash transitions and show a loading state while the correct rows arrive. Use the same Android output staging helper for Gallery and the explicit share action, loading the chooser only in the studio. The standalone export probe has no chooser dependency.

07H observation · A square export still showed the portrait preview. Fit the Android preview to the selected aspect ratio and center crop it like exportImage. Preserve the full-size preview and existing encoder. Avoid rerendering the project for size changes.

07D · Android-generated PNG working copies can carry redundant 8-bit sBIT. Verify its shape, channel depths and CRC before omitting it in memory. Preserve direct PNG bytes. The shared decoder still validates the resulting image. Never overwrite selected media.

### 07J · Android install candidate

Prepare an internal APK for standalone guest testing on OPPO. Keep local credentials and private content out of the build archive. Verify the candidate independently from Expo Go. Require actual phone evidence before closing the open gate.

### 07J repair plan · R0–R6

Execute the [Android amendment](../prompts/07-android-repair.md) in order. Measure the existing APK first. Use Android sampled decoding and a bounded off-thread working raster for interactive feedback. Keep the full-resolution CPU renderer as the export authority. Compare opaque settled preview samples against the same geometry using a proposed mean absolute channel limit of 5/255, worst 20/255 away from edges. Check alpha separately and inspect text, antialiasing and border differences visually. Preserve earlier documents and avoid schema changes. Build the visual gallery, local scoring, explicit Story handoff and launcher only after the pixel path.

07J recovery · Verify the local Android module, stable preview, export cancellation and session teardown in the standalone build. Measure actual display changes separately from CPU timings. Use the existing CPU renderer for unsupported scenes and final output. Keep synthetic test receiver configuration outside the install candidate.

07J R1 performance plan · Full-size supported photo saves use verified managed bytes, a private worker bitmap, bounded color stripes and native file output. Keep CPU fallback for all unqualified cases. Require exact decoded reference PNG samples and unchanged lossy quality 95. Check cancellation before publication.

07J R1 recovery plan · Coalesce preview jobs and optimize verified imports and supported exports. Retain reference fallback for uncertain pixel parity.

R1 recovery result · Android Gallery uses verified native point adjustments and integer transforms before bounded linear resize. Android alone opts into exact scene texel selection in the offline renderer. See [measurements and fallbacks](../verification/07-r1.md).

07J visual refresh · Keep fast draft frames and refine the still image for physical display density. Test peak cache usage and typography on handset. Preserve existing saved scenes and IDs when updating new compositions.

07J visual recovery · Refine existing editable roles and inspect rendered photo sheets, idle preview, aspect and 1080 export cost. Preserve legacy scenes and single-slide editing.

07J studio editing · Reuse scene nodes and transactional revisions. Pair each of up to six originals with a visible crop. Use per-slot recipes and bounded native preview. Add a movable, removable handwritten Kyzenn layer and snapping guides. Pin export actions inside safe area.

07J interaction refresh · Preserve original slot recipes during independent framing. Draft shapes and typography use scene nodes with Apply and Cancel. Keep historic font offsets stable and native preview aligned with export.

07J follow-up · Keep existing layout identifiers and font offsets. Coalesce active crop previews, refine the final position and retain the original for export.

07J save design · Composite supported Gallery scenes at canvas size on Android. Read verified managed sources at sufficient resolution for the visible crop, and retain reference rendering when a scene or source exceeds the native path.

### 07J-R1 · Experience, monochrome design system and real-time preview rebuild

- **Monochrome design system (`apps/mobile/ui.tsx`)**: Unifies all mobile chrome on `#0A0A0A` app background, `#000000` canvas background, `#141414` surface, `#1C1C1C` elevated surface, `#272727` active surface, `#303030` subtle divider, `#F5F5F5` primary ink/action fill, `#101010` primary action ink, and `#A3A3A3` secondary ink, using a `4/8/12/16/20/24/32` spacing scale, restrained `8/12` corner radii, and ≥ 48 dp touch targets. Photographs and colour-dependent creative tools preserve full colour.
- **Launcher and splash identity**: Replaces the multi-colour faceted mark with an original geometric monochrome aperture-inspired white `K` on `#0A0A0A` (`apps/mobile/art/kroma-mark.svg`, `apps/mobile/mark.ts`, `scripts/mobile-mark.ts`, `kroma_mark.xml`, `kroma_launch.xml`), respecting Android 66 dp adaptive safe zones and matching `app.json` and `launch.cjs`.
- **Automatic local-gallery startup**: Opens the local guest workspace in parallel with font loading without a visible "Continue as guest" gate or long artificial wait (brief 350–450 ms mark fade that never blocks a ready session; respects reduced motion; never replays on background/foreground return). Optional account access moves unobtrusively into Settings while preserving `Workspaces.lock()` and strict local/account isolation.
- **Personalised gallery**: Local time-of-day greeting with custom display name, optional custom welcome line, and hide-greeting toggle persisted locally under workspace key `studio/greeting` (zero storage schema changes). Uses virtualized `FlatList` cards with retryable thumbnail error recovery, scroll preservation, and a prominent `+ New edit` action using the consent-based photo picker.
- **Canvas-first immersive editor**: Consolidates Back, Undo, Redo, press-and-hold / toggle Original comparison, Project/History overflow, and Export into a single top bar; dedicates maximum vertical space to a pure-black canvas with pinch-to-zoom, pan, double-tap zoom/fit, and tap-to-hide chrome; organises functional contextual tools into `Adjust`, `Looks`, `Crop`, `Effects`, `Layouts` (plus `Text` and `Shapes` when a scene/collage is active) without placeholder buttons.
- **Instant feedback & adaptive native rendering**: Eliminates per-press JS state round-trips in `Button`, adds optional lightweight native haptic acknowledgement, coalesces slider drafts per frame, deduplicates identical native `spec` payloads, uses AGSL `RuntimeShader` (Android API 33+) for single-pass GPU live grading during gestures with bounded CPU scratch reuse on API 28–32, separates bounded thumbnail and editor bitmap caches, refines idle previews to viewport/zoom-adapted resolution (with region decoding when zoomed in), and suspends/releases resources on background or detach while keeping full-resolution export untouched.

### 07J-R2 · Direct creative studio, vector typography, layers and high-resolution export

- **Backward-compatible scene & contract extensions**: Extends `SceneNode` with optional `name`, `locked`, shape variants (`rounded`, `line`, `arrow`), `fillOpacity`, `radius`, `strokeColor`, `strokeWidth`, and `shadow`; extends `Typography` with scalable font IDs, `customFont`/`customFontName`, `weight`, `italic`, `underline`, `transform`, `background`, `shadow`, and `stroke`; extends `PhotoRecipe.detail` with deterministic `denoise` and `ExportSettings` with optional lossy `quality`. All new fields are optional so every v1 project opens without migration.
- **Direct overlays & independent layers (`apps/mobile/sceneOps.ts`, `LayersSheet.tsx`)**: Automatically initializes a logical `≤ 4 MP` aspect-matched scene around the untouched full-resolution original photograph when adding the first text, shape, or imported image layer. Adds an always-accessible top-bar Layers control with reorder, rename, show/hide, lock/unlock, duplicate, delete (protecting the sole base photo), and opacity, all wired through transactional undo/redo.
- **Direct canvas manipulation & interactive fullscreen (`apps/mobile/CanvasOverlay.tsx`)**: High-contrast dual-tone selection outline, move/resize/rotate handles scaled inversely with zoom, strict gesture priority (handles → selected element → topmost unlocked element → canvas zoom/pan), snapping to canvas and sibling guides, double-tap deletion on unlocked text with immediate Undo (ignored when locked or moving), and interactive fullscreen mode with floating compact controls.
- **Curated OFL + private local fonts (`apps/mobile/fonts.ts`, `TypographyPanel.tsx`)**: Excludes all unlicensed/personal-use fonts found in the user's local pack audit (`0` open-licensed among `419` unique files); bundles verified OFL 1.1 `@expo-google-fonts/*` TTFs into Android assets and supports private on-device `.ttf`/`.otf` import via Android `ACTION_OPEN_DOCUMENT` with SFNT validation and missing-font disclosure. Contextual 11-tab typography bar covers Edit, Font, Style, Color, Background, Shadow, Stroke, Spacing, Alignment, Opacity, and Transform.
- **Authoritative draft-to-export lifecycle & high-resolution vector rendering**: Eliminates the blocking "Apply your preview first" export alert by flushing pending rAF drafts and atomically committing unambiguous valid edits as one undoable revision before entering `ExportScreen`. Android native `Raster.kt` / `Export.kt` renders vector `Typeface` / `StaticLayout` typography, shadows, strokes, shapes, and verified full-resolution source photos directly at target output dimensions (including original resolution and 4K up to 12 MP) with customizable lossy quality.
- **Deterministic Enhance, 12 editorial templates, 12 custom collages & animated startup**: Adds conservative non-generative `Enhance` (Auto, Sharpen, Texture, Clarity, Denoise, Local Contrast, Strength) operating strictly on photographic pixels; expands templates to 12 distinct editable compositions across 5 ratios (`1:1`, `4:5`, `9:16`, `16:9`, `3:2`) and collages to 12 customizable/freeform arrangements; animates the three geometric aperture-K mark polygons smoothly over ~520 ms during concurrent cold startup.

07J-R1 review · Keep active draft pixels through delayed refinement and prevent old work replacing a newer GPU draft. Avoid shader allocation on thumbnail views. Verify native ordering and CPU fallback separately.

07J-R1 fallback · Use the same transient grade as Apply for reference previews. Keep saved revisions unchanged during drag.

07J-R1 account recovery · Remount Studio on workspace change to isolate thumbnails, drafts and profile state. Reopen local storage after a failed account transition and allow retry after database initialization failure.

07J-R2 review · Preserve viewport during manipulation. Render only the moving element from the existing native frame spec with workspace-verified photo metadata. Keep user-hidden layers separate from internal slot backups. Prevent locked deletion across entry points.

07J-R2 fonts · Persist the workspace font index and recent selection together before applying an imported face. Preview private fonts using the same local native renderer as canvas text.

07J-R2 enhancement · Render detail in horizontal strips with overlapping source rows for denoise and blur. Preserve the full-image clarity radius. Use a mutable output for subsequent export grading and never write cached originals.

07J-R2 feedback · Save the local profile and greeting atomically. Only return to the gallery and announce success after commit. Retain edits on failure. Use native press feedback and keep keyboard-visible controls actionable without firing during scroll.
