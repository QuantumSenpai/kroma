<p align="center">
  <img src="apps/mobile/art/icon.png" width="96" height="96" alt="Kroma’s white geometric K on black" />
</p>
<h1 align="center">Kroma</h1>
<p align="center">
  <strong>An offline photo and poster studio for Android</strong><br>
  Edit a photograph, set type over it, or arrange up to six shots on one canvas.
</p>
<p align="center">
  <a href="#first-edit">First edit</a> ·
  <a href="#canvas-controls">Canvas controls</a> ·
  <a href="#export">Export</a> ·
  <a href="#development">Development</a> ·
  <a href="docs/index.md">Docs</a>
</p>

![Twelve Kroma poster layouts showing the same synthetic portrait with different crops, typography and spacing](docs/images/kroma-posters.png)

*One portrait, twelve layouts. These are reference renders from the [studio tests](docs/verification/07j-r2.md). Android uses its own text renderer, so type and line breaks can differ.*

## First edit

<img align="right" src="apps/mobile/art/ridge.png" width="28%" alt="A pale sun above violet ridges" />

1. Open Kroma directly into your local gallery. Tap **New edit** and pick a photo.
2. Use **Adjust** for light and colour, **Looks** for a preset, or **Enhance** for local noise reduction and sharpening.
3. Tap **Text → Add text**. Choose a font and try white lettering with a soft black shadow. You can start on a plain photo without applying a layout.
4. Drag the headline into place. Open **Layers** and lock it while you adjust the image underneath.
5. Tap **Export**, check the dimensions and choose **Save to Gallery**. Reopen the project in Kroma to keep editing.

<br clear="right">

**Personalise the gallery** · Open ⚙ **Settings → Gallery greeting**. Enter your name and an optional note, or hide the greeting. **Save** returns to the gallery and confirms the change after both values are stored.

## Canvas controls

| Control | What it does |
| --- | --- |
| ✥ Move | Tap an element to select it. Drag the body or move handle. Use a corner to resize and the rotation handle to turn it. |
| ⛶ Fullscreen | Hide the tool panels while keeping selection and transform controls available. Pinch to zoom, then drag the canvas to pan. |
| ◫ Layers | Rename, duplicate, reorder, hide or lock elements. A hidden layer stays in the project and disappears from the export. A locked layer stays visible and lets taps reach the layer underneath. |
| T Text | Edit the words, colour, spacing, alignment, background, stroke and shadow. Use **Font → Import** for a local TTF or OTF on Android. |
| ◯ Shapes | Add a line, arrow, rectangle, ellipse or triangle. Adjust fill, border, opacity and shadow. |
| ＋ Elements | Add another photo or transparent PNG as an independent layer. |
| ↶ Undo | Reverse an edit. **Double-tapping selected, unlocked text deletes it.** Use the pencil to change the words instead. |

**Posters** · Choose **Layouts**, preview a design such as Swiss Grid, Masthead or Field Notes, then apply it. Select individual elements to change the title, replace the subtitle or move a shape.

**Collages** · Pick two to six photos together. Try Spotlight for one lead image, Filmstrip for a sequence or Freeform for overlapping photos. Adjust the margins and gaps, then frame each shot independently. Use **Apply to all** for a shared grade.

## Export

| Choose | Best for |
| --- | --- |
| PNG | Lossless graphics, lettering and transparency |
| JPEG | Photographs with adjustable compression. Transparent areas become white. |
| WebP | Smaller files for destinations that accept WebP |

**Original**, **HD**, **2K** and **4K** follow the composition’s aspect ratio. The 4K preset targets a 3,840-pixel long edge. Square, portrait, story, landscape and 3∶2 presets can crop the composition. Check the preview before saving. Custom output is bounded to 12 megapixels and 8,192 pixels per edge.

Valid pending edits are saved before export. If a visible text layer is empty, enter text or remove it. The exported image is a single file. The editable layers stay in the local project.

## Privacy and storage

- No account or server is required for local editing. Kroma reads photos you select and keeps original files untouched. Large imports can use resized working copies.
- Projects and imported fonts live on the device. Keep a separate copy of important work before clearing app data or uninstalling. A saved image cannot restore the layer stack.
- Imported fonts are local to the installation. Keep the original font files and check their licences before sharing designs or redistributing fonts.
- Kroma strips location and camera metadata on export. Sharing is a separate action. See the [security model](docs/security.md) and [offline storage design](docs/architecture/offline.md).

## Development

Use **Node 26.x** and **pnpm 12.10.0** from the repository root. Local editing and the tests below work without Docker.

```sh
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm test:offline
pnpm test:recovery
pnpm test:sync
pnpm test:photo
pnpm test:graphics
pnpm test:styles
pnpm test:export
pnpm docs:check
```

### Android studio

Use a native Android build for the Kotlin renderer, custom font import, multi-photo workflow and full-resolution export. The [Expo Go walkthrough](docs/verification/07.md#reproduce) covers the fallback with Expo Go 58.0.7 on Android 14. Its bitmap text renderer has more limited font and script coverage.

For an isolated test host, run `pnpm probe:android` and follow the [emulator procedure](docs/verification/02b.md#android-reproduction). The command prints a temporary host path without installing anything. Use `pnpm probe:android --06` for the [Gallery export checks](docs/verification/06.md#android-gallery). These probes test specific paths. Verify gestures, text rendering and exported files in the full app separately.

| Area | Source and evidence |
| --- | --- |
| Gallery and settings | [Studio](apps/mobile/Studio.tsx) · [Shared controls](apps/mobile/ui.tsx) |
| Editing | [Editor](apps/mobile/Editor.tsx) · [Canvas](apps/mobile/CanvasOverlay.tsx) · [Layers](apps/mobile/LayersSheet.tsx) |
| Rendering | [Native renderer](apps/mobile/modules/kroma/android/src/main/java/studio/kroma/engine/Raster.kt) · [Android export](apps/mobile/modules/kroma/android/src/main/java/studio/kroma/engine/Export.kt) |
| Verification | [Preview performance](docs/verification/07j-r1.md) · [Creative studio](docs/verification/07j-r2.md) · [Installation notes](docs/verification/07-oppo-install.md) |

### Optional local API on Apple Silicon

Start Docker Desktop with Linux ARM64 containers and wait for `docker info` to succeed. Keep ports 54320–54324 and 8787 free. The first start downloads Supabase images.

```sh
pnpm db:start
pnpm db:env
pnpm test:integration
pnpm build
pnpm dev
```

Skip `pnpm db:env` if the ignored `.env` already exists. The helper creates a mode 0600 file and refuses to overwrite it. For later sessions use `pnpm db:start` and `pnpm dev`. If Docker was still starting, wait for it to become healthy and retry the start command.

**Running `pnpm db:reset` deletes the local database.** Reserve it for disposable fixtures. Keep Supabase commands local, avoid concurrent resets and never share raw CLI status output.

Check [health](http://127.0.0.1:8787/health) and [database readiness](http://127.0.0.1:8787/ready). [Mailpit](http://127.0.0.1:54324) captures local verification and reset emails. The integration suite and API benchmark create disposable local users and records. Stop the API with Ctrl-C and the local stack with `pnpm exec supabase stop`.

See [.env.example](.env.example) for `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` and `CORS_ORIGIN`. The API defaults to loopback on port 8787. Only the public URL and anonymous key belong in client configuration.

Build the API container with `docker build -t kroma-api:local .`. Inject secrets at runtime. On Docker Desktop, use `host.docker.internal` for host services and check that signed URLs resolve for their consumer.

### Additional checks

| Command | Purpose |
| --- | --- |
| `pnpm test:browser` | Decode downloads with Chrome, FFmpeg and ffprobe on PATH. |
| `node scripts/export-evidence.ts` | Check a 12 MP PNG and four social sizes. |
| `pnpm benchmark` · `pnpm bench:photo` | Measure synthetic offline storage and photo workloads. |
| `pnpm bench` | Benchmark the API with a disposable local account. |
| `pnpm openapi` · `pnpm db:types` | Regenerate contracts from routes and the running local database. Review generated changes. |

[API guide](docs/api/README.md) · [Roadmap](docs/roadmap.md) · [Contributor instructions](AGENTS.md) · [Handoff](docs/handoff.md)
