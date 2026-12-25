# Kroma Android · finish the visual refresh

Implement and visually verify the remaining work in ~/Projects/kroma. Follow AGENTS.md, use Context Mode and Ponytail full where available. Check current status and handoff, preserve unstaged work. No broad re-audit. Do not run the old R0–R6 plan. No commit, push, EAS upload, device uninstall or Phase 08.

## Start from the right checkpoint

Base 15dac3c. Read the latest handoff, apps/mobile/designs.ts, Gallery.tsx, recommend.ts, project.ts, Preview.tsx and tests/mobile-layout.test.ts. Review mark.ts and scripts/mobile-mark.ts, native KromaModule.kt and Raster.kt as needed. Preserve the updated icon and fast drag, idle refinement and native export paths. An earlier local ARM64 package compiled BEFORE the last layout edits. Recheck the current source. The six categories × Poster, Cover, Inside, Closing are separate editable posts. No automatic subject segmentation or batch carousel export exists. Do not promise those.

## Visual brief

The user rejected an empty grid with one synthetic mountain and Dusk/Evening repeated. A synthetic chart is a regression fixture only. First render actual 4:5 outputs with different rights-cleared photographic inputs and meaningful editable copy. Use original assets or licensed local test photos with provenance. Keep private images out of evidence. Use the existing renderer. Inspect images visually before editing and again after. No screenshot mockups as product evidence.

User references from Pinterest, for composition study only. If unavailable use these descriptions.

- https://in.pinterest.com/pin/1133007218788495508/ Primary. Cinematic blue and burnt orange portrait campaign. Contrast a full photo with a directional blur detail against light cream triptychs. Stagger short headline groups over sky and foreground. Offset aligned caption rails, fine rules and localized translucent contrast panels. Alternate image-led and type-led pages.
- https://in.pinterest.com/pin/925700898426342989/ Travel. Oversized tightly set type interacting with horizon, thin crop grid, restrained sampled palette and aligned credits. Do not claim subject cutout without a real mask.
- https://in.pinterest.com/pin/877427939919144563/ Random. Bright yellow statement over blue sky, small supporting line, narrow orbital accent. Preserve the photo's focal point.
- https://in.pinterest.com/pin/583568064258360772/ Speech and Seminar. Alternate moody full-bleed photos and pale typographic pages. Strong quote hierarchy, thin divider, optional speaker and event details.
- https://in.pinterest.com/pin/381539399694899133/ Hackathon and Team. Acid lime against graphite, asymmetric crop, contrasting headline weights, purposeful sequence and details. Keep faces clear.

First finish three representative compositions, then apply the strongest decisions across all six categories. Use existing offline primitives and licensed fonts. Improve optical spacing, line wrapping, per-line weight and alignment, photo cropping, contrast and reading order. Avoid breaking words mid-letter, huge empty panels, tiny captions, repeating one photo at identical scales, arbitrary decoration and palette-only variants. Support optional editable metadata where useful. Collapse missing fields and rebalance short copy. Never export invented names, dates, filler or sample text. Ensure recommendation reasons describe actual layouts. Preserve old scene IDs, source assets, edits, undo, reopening and all four aspect ratios. Test preview to export agreement and 1080 short-edge output. Check new higher-resolution scenes for export slowdowns.

## Evidence and budget

Run pnpm typecheck and pnpm exec vitest run tests/mobile-layout.test.ts tests/mobile.test.ts. KROMA_SHEETS set to a fresh temp directory produces synthetic tiles. Keep those for geometry checks. Show a separate six-category photo contact sheet and a coherent Cover/Inside/Closing sequence with distinct copy through real rendering. Check thumbnails, empty captions and long titles on Android. Confirm the native preview sharpens after idle and slider release, no stale frames or visible lag. Do one isolated local build when ready. Verify what you can without waiting for OPPO. Record concise results and exact limitations in docs/handoff.md and verification. Report real images, tests and skips. No invented success. Stop at 07J.
