# 07J Android editing refresh

Local review on main at 992a3e5 plus working changes. Previous OPPO installation evidence refers to a different build. No cloud submission or phone installation.

- Crop on a collage now selects a slot and supports Fit whole, Fill, zoom, horizontal and vertical framing, and reset. The saved visible layer is derived from the hidden source. Reopening reads its crop. Fit whole can leave margins. Applying a layout rebuilds the scene, including framing and added shapes. Use Text for text-only edits.
- Shapes controls first-page rectangles, including backdrops. Select the shape, then drag the outline. Width, height, opacity, swatches and removal use the same draft as Apply and Cancel. No freeform vector editor.
- Six category palettes, six offline text faces, shared glyph masks, new font choices in OpenAPI. Existing face IDs remain. Older clients may reject documents using the new face IDs. Latin glyph coverage remains limited.
- Folded K launcher, guest opening, library, tool grid, button and panel changes. Reviewed seven private reference screenshots locally. No personal files included.

## Evidence

pnpm test:offline (22), test:graphics (15), test:export (8), test:styles (10), typecheck, lint (337 warnings and 365 informational diagnostics), docs:check. Fixed an array key lint failure and an incomplete JSX tag found during repackage. Tests include the framing round trip, two independent slots, unchanged source recipes, and layout checks.

Disposable Android 34 ARM64 emulator in airplane mode, isolated Expo prebuild, offline Gradle :app:packageRelease. Imported the bundled icon and landscape illustration, fitted photo two, applied and reopened the crop panel. Added a rectangle, changed its color, dragged it and applied. Switched signature to Geist Bold in preview. The first build needed scrolling to fully expose Apply. Revised panel height and guest opening for the last package.

No physical phone, account, full integration, performance, or exhaustive font by template visual checks. No data migrations or new dependencies. Keep 07J open.

Final package passed apksigner verification and updated the local candidate on the same emulator. Reopened the saved collage with fitted second photo and moved rectangle intact. Apply fully visible on the selected shape at 1080 × 2340. [Opening](interaction/opening.png), [library](interaction/library.png), [shapes](interaction/shapes.png). Earlier interaction checks before the last panel change show [tools](interaction/tools.png), [crop](interaction/fit.png), [font](interaction/text.png).

Release preflight 2026-12-26T06:36:20Z · Personal Free preview 0.1.4 (5), studio.kroma.android. Previous code 4. Inspected 91 archive files, runtime sources and assets matched. Remote signing retained. No physical update tested.
