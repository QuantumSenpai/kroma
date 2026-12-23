# Static graphics and photo specification

**PLANNED** unless explicitly identified as a contract. No renderer, image-analysis engine, editor, or AI integration is verified. The primary goal is a personal playground for photography, hackathons, launches, startup milestones, projects, events, educational posts, portfolios, hobbies and miscellaneous posts. [Daily workflow and identity](frontend.md) · [phase gates](../roadmap.md).

## Workflow parity matrix

Public references reviewed 2026-12-22 — L = [Lightroom editing](https://helpx.adobe.com/lightroom/desktop/edit-photos/edit-photos.html), M = [Lightroom masks](https://helpx.adobe.com/lightroom/desktop/edit-photos/masking.html), S = [Snapseed tools and filters](https://support.google.com/snapseed/answer/6183571), T = [Stacks](https://support.google.com/snapseed/answer/6155543/stacks). References indicate workflow families, without assuming every named operation exists in each app. [Method, license review and limitations](../research/evidence.md) follow [Craft Anything](https://github.com/storytold/craft-anything). Use independently written implementations, licensed assets and original fixtures. No copying of protected code, interfaces, artwork or brands.

A/W means Android and web targets. Phase 03 rows marked **CPU REF** are verified on Node, Chrome (dedicated ES module worker and main-thread CPU) and Android emulator (Expo Go 58.0.7 Hermes) for 8-bit RGB/RGBA sRGB PNG within declared budgets (12 MP, 8192 px edge, 48 MiB encoded, 192 MiB working estimate); see [03 evidence](../verification/03.md). JPEG/WebP decoding, ICC/wide-gamut/HDR, GPU acceleration, physical phone, editor UI and production export remain **PLANNED / UNVERIFIED**. iOS requires independent qualification. “Shape” means some [declarative fields](../../packages/contracts/media.ts) exist. Each evidence cell specifies the acceptance test.

| Workflow and reference | Phase | Status / platform | Required evidence | Gap |
| --- | --- | --- | --- | --- |
| Crop free/locked ratio, flip, rotate, straighten (S) | 03 | CPU REF A/W | Label corners, all 8 EXIF orientations (LE+BE), horizon and ratio checks | GPU, JPEG/WebP, interactive crop UI |
| Exposure in stops, brightness, contrast, highlights/shadows, whites/blacks (L, S Tune Image) | 03 | CPU REF A/W | Neutral ramp, 18% contrast pivot, black and white clipping counts | GPU, HDR/wide-gamut |
| White balance, temperature/tint, saturation, vibrance, monochrome (L, S) | 03 | CPU REF A/W | Gray card, casts, skin tones, gamut and neutral gray | Relative gains (not calibrated Kelvin), GPU |
| Master and individual RGB point curves, parametric ranges (L) | 03, advanced ranges | CPU REF A/W (point curves) | Known knots, endpoint clipping, channel isolation, identity | Parametric ranges, GPU |
| HSL mixer and targeted hue/saturation/luminance (L) | 03 | CPU REF A/W | Hue wrap, achromatic and adjacent swatches | Interactive target picker, GPU |
| Shadow, midtone, highlight colour wheels and grading (L) | 03 | CPU REF A/W | Isolate bands on step wedge, check neutral crossover | Interactive wheels UI, GPU |
| Sharpening, clarity, texture and blur (L, S Details/Lens Blur) | 03 | CPU REF A/W | Edge halos, uniform areas, tile seams, radius control | Independent band reads (blur does not re-filter sharpened delta), GPU |
| Grain, vignette (L, S Grainy Film) | 03 | CPU REF A/W | Seed replay, falloff, recrop and diff | Point-sampled preview grain scaling, GPU |
| Brush, selective adjustments, linear/radial, colour/luminance ranges (M, S) | advanced photo | PLANNED A/W | Unaffected outside pixels, feather, brush replay after rotation | Linear/radial shape only; masked edits rejected by renderLayer |
| Healing, lens, perspective, dehaze (L, S) | advanced photo | PLANNED A/W | Source anchors, calibrated grids, horizon and haze pairs | Optical models and local tools |
| RAW/debayer, noise reduction, detail recovery, low light, deblur, super-resolution | advanced photo | PLANNED A/W | Licensed RAW charts, degraded pairs, real crops, time and RAM | Decoder, model and device support |
| Double exposure, blend and masks (static composition target) | 04 | PLANNED A/W | Alpha edges and reversible two-image compositing | Blend model |
| Before/after, revisit, undo, copy/paste settings, batch (T, L) | 02C, 03, 05 | CPU REF (engine/history); UI PLANNED | Reorder, undo, gesture grouping, before view, archive & sync compatibility, original hashes | Visual comparison UI, batch UI |
| Presets, LUT domain and intensity (L, Kroma target) | 05 | PLANNED A/W | Neutral/maximum strength, import, undo and reload | Preset shape, no LUT engine |

### Phase 03 colour and verification plan

The current Phase 03 implementation plan and predeclared tolerances are in [the CPU reference decision](../decisions/0003-photo-reference.md). The following paragraph records the original proposal. The existing canvas colour tag is metadata. Actual working space and numerical tolerances remain undecided. Before release record the chosen primaries, transfer, ICC handling, precision, alpha convention, rounding, clipping stages and output transform on each device. Proposed first reference path uses tagged source conversion to linear sRGB in floating point, documented sRGB fallback for untagged sources, EXIF orientation once, geometry, white balance and tone, curves/HSL and grading, detail and effects, static compositing, then output conversion. State each operation's domain explicitly. Premultiply for resampling and handle transparent edges. Preserve source/profile bytes. Never silently interpret wide gamut or HDR as SDR.

Version processing order, source hashes and random seed. Measure identity on known reference pixels, charts and real photos with EXIF, transparency and clipping. Predeclare absolute/channel and perceptual tolerances per output and precision. Compare matched-scale preview to independently decoded export, retain diff images, max and percentile errors, platform, build and failures. Require evidence before any accuracy or losslessness claim. Use GPU, tiled halos and downsampled previews only after agreement tests. Budget peak memory, cancel under pressure and fall back safely. For optional enhancement verify model license, integrity, size, supported operators, weights plus activations, thermal limits and fallback. Label inferred detail and keep derivatives separate. External enhancement requires separate approval.

### Phase 04 composition

Layer images, text, vector shapes and sanitized SVG. Group, reorder, mask, blend and align on guides with safe bounds, spacing, clipping and multi-page/carousel layout. Test font shaping, baseline, wrapping, fallback and overflow. Only intentional artwork gradients. Use licensed bundled fonts and original/licensed assets. Project-aware LinkedIn and Instagram layouts include personal branding, photography, launch posts, carousels and static reel covers. Support pixel/editorial, Swiss/minimal, brutalist and monochrome packs. No personal data in reusable assets.

Film grain, paper, halftone, photocopy, distressed type, pixel shapes, stickers and cutouts are editable static layers. One tap inserts a seeded overlay with opacity, blend mode, density, scale, placement and palette. Check preview/export agreement, deterministic replay and undo.

### Phase 05 styles and local Auto Engine

Versioned, exportable, schema-validated JSON for themes, templates, reusable components, palettes and presets. Resolve references only to approved local assets. Reject scripts, external resources, malformed slots, cycles, oversize graphs and arbitrary HTML. Store fonts, LUTs and packs locally. Support editable slots and smart constraints for 1:1, 4:5, 9:16 and 16:9. Blend numeric strengths, define discrete switches and keep originals immutable.

Build shared deterministic rules from scratch. No trained model required. Combine aspect/orientation, luminance histogram, clipping extremes, contrast, colour distribution, dominant palette and supported lightweight statistics with selected purpose, layout, theme and local preferences. Propose multiple editable grades, crops, palettes, font pairs, templates, textures, spacing and compositions. Explain measured reasons and avoid semantic claims. Allow strength, before/after, reset, undo, manual override and rejection. Never auto-commit. Repeat bright, dark, mixed-light, high-contrast, portrait, landscape, aspect-ratio and typography fixtures. Verify clipping corrections, stable ordering, accessibility contrast, offline reload and output agreement.

### Phase 06 image export

Decode originals at full size. Apply size, colour profile, alpha and metadata policy including GPS stripping. Verify pixels after decoding PNG and supported lossless WebP. High-quality JPEG and lossy WebP remain compressed with possible sample changes. TIFF and HEIF enum values do not imply support. Probe encoder availability, profile preservation, OS constraints and redistribution rights per target before offering additional formats. Test Gallery save, low disk failure and original hashes independently.

## Independent AI Post Assistant · PLANNED · High

Evaluate vision-language candidates from the [NVIDIA catalog](https://build.nvidia.com/models) against real tasks. Check actual modality, acceptable use, availability, pricing and rate limits before use. Development access carries no permanent free production guarantee. Compare OpenAI or other vetted adapters. Local/self-hosted open models require licenses, quality, device latency, RAM, thermal and storage benchmarks. No foundation-model training for local suggestions.

A provider-neutral orchestrator validates input and structured Zod output. Explicitly select provider, purpose and minimized derivative/context with metadata redacted. No default originals, sensitive data or silent rerouting. Keep keys on a secure server or authorized protected companion storage. Set timeouts, bounded retries, cost/rate caps and redacted logging. Errors, invalid output, no quota or connection leave manual and deterministic offline flows available.

Opt-in vision/context, palette/layout/template ideas, platform captions, hashtags, SEO/discoverability and alt text are rejectable drafts. Honor local writing preferences. Confirm names, projects, events, awards, attribution and personal facts. Require user approval before publication. No promises of reach. Gate release on repeatable prompt/output benchmarks, fact checks, correction and rejection flows, consent, privacy, spend limits, failure and offline fallback, and device performance.
