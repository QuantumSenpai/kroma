<p align="center">
  <img src="apps/mobile/art/icon.png" width="82" alt="Kroma pixel K" />
</p>
<h1 align="center">Kroma</h1>
<p align="center"><strong>A pocket photo studio for Android</strong><br/>
Grade a single shot or turn six photos into one editable composition.</p>

<p align="center">
  <a href="docs/verification/07-studio.md">Studio walkthrough</a> ·
  <a href="docs/index.md">Documentation</a> ·
  <a href="docs/roadmap.md">Roadmap</a>
</p>

---

<img align="right" src="apps/mobile/art/ridge.png" width="30%" alt="A pale sun setting behind layered violet ridges" />

## From camera roll to collage

Open as a guest, pick your photos and edit offline. Your originals stay untouched. No account or AI service required.

**One photo** opens the editor with six template categories and four layouts per category.

**Two to six photos** open a collage. Kroma compares Grid, Spotlight and Filmstrip and suggests the layout that keeps the most of your photos in frame.

<br clear="right" />

## Try a three-photo story

| Step | In the editor |
| --- | --- |
| 01 · Frame | Pick three photos. Try **Spotlight** for a lead image or **Filmstrip** for a sequence. |
| 02 · Grade | Adjust the first photo, tap **Apply to all**, then fine-tune each shot independently. |
| 03 · Letter | Apply the design and open **Text**. Drag the headline until it snaps to a guide. Rotate it or change the handwritten signature. |
| 04 · Export | Choose **PNG**, **JPEG** or **WebP** and tap **Save to Gallery**. Reopen the editable project whenever you like. |

Each collage exports as one image. Large photos use a resized working copy. See the [Android verification notes](docs/verification/07-studio.md) for limits and device coverage.

## Development

| Area | Start here |
| --- | --- |
| Android | [Expo app](apps/mobile/App.tsx) · [Editor](apps/mobile/Editor.tsx) · [Native renderer](apps/mobile/modules/kroma/android/src/main/java/studio/kroma/engine/Raster.kt) |
| Offline engine | [Graphics](docs/verification/04.md) · [Styles](docs/verification/05.md) · [Export](docs/verification/06.md) |
| Project | [Contributor instructions](AGENTS.md) · [Handoff](docs/handoff.md) · [Security](docs/security.md) |

## Android studio

Use the native Android build for multi-photo import and high-resolution live previews. For the Expo Go fallback, with an Android 14 test emulator running and Expo Go 58.0.7 installed, follow the [Android launch and interaction checks](docs/verification/07.md#reproduce). Guest editing uses the local library and requires no account or database server. Run `pnpm test:offline` for storage and Android studio regressions.

## First run on Apple Silicon

Use a current Node 26 LTS patch, pnpm 12.10.0 and running Docker Desktop with Linux ARM64 containers. Run from this directory. Leave ports 54320–54324 and 8787 available. The first start downloads Supabase images. Studio, analytics, edge runtime and other unnecessary services are excluded to reduce memory use.

After starting Docker Desktop, wait until `docker info` succeeds before starting Supabase. If startup races container recovery, retry `pnpm db:start` once the services are healthy. No database reset is needed to resume an existing session.

```sh
pnpm install
pnpm db:start
pnpm db:env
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
pnpm test:integration
pnpm docs:check
pnpm build
pnpm dev
```

**pnpm db:reset deletes Kroma's local database contents.** Use only for disposable fixtures. Supabase CLI 3 defaults to local. Never add remote flags. The setup helper creates a mode 0600 ignored .env and refuses to overwrite it. Skip `pnpm db:env` when it already exists. For subsequent sessions run only `pnpm db:start` and `pnpm dev`. Check [health](http://127.0.0.1:8787/health) and [database readiness](http://127.0.0.1:8787/ready). Stop dev with Ctrl-C and the local stack with `pnpm exec supabase stop`. Never share raw CLI status output.

The server requires SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL and CORS_ORIGIN. PORT defaults to 8787, HOST to loopback. Only the URL and public anon key may be supplied to future clients. See [.env.example](.env.example). Mailpit at http://127.0.0.1:54324 captures local verification and reset emails. The integration suite and API benchmark create disposable users and records, and refuse nonlocal URLs. Avoid concurrent resets. If local mail quotas are reached, wait for the window to reset.

`docker build -t kroma-api:local .` builds the API separately. Use runtime environment injection, never bake in .env. Container loopback differs from host loopback. For Docker Desktop use host.docker.internal for database and Supabase connections and ensure signed URLs resolve for their consumer. The normal dev path runs Node natively.

## Additional checks

Run `pnpm test:browser` with Chrome and FFmpeg (both `ffmpeg` and `ffprobe` on PATH) to decode actual downloads. Run `node scripts/export-evidence.ts` to check 12 MP PNG and the four social sizes. The Android export probe uses `pnpm probe:android --06` and the [disposable Gallery procedure](docs/verification/06.md#android-gallery). `pnpm benchmark` measures synthetic SQLite and static image workflows. `pnpm bench` uses a local test account. `pnpm openapi` and `pnpm db:types` regenerate contracts from the route registry and the running local schema respectively. Review generated diffs. See [API](docs/api/README.md), [offline boundaries](docs/architecture/offline.md) and [current evidence](docs/verification/02b.md).

For the headless Android fixture, `pnpm probe:android` prints the path of a new isolated host without installing anything. Follow the [Android reproduction procedure](docs/verification/02b.md#android-reproduction) in a disposable emulator. No studio screens or cloud credentials are required. `pnpm test:offline` and `pnpm test:browser` work independently of the server.
