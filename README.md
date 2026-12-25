# Kroma

Offline-first personal photo editor and static graphics studio. Current code includes a local Hono/Supabase backend and verified headless guest storage on Android emulator and Chrome, history, archives, optional metadata sync and headless CPU photo and [graphics rendering](docs/verification/04.md), plus [offline styles and measured suggestions](docs/verification/05.md) and [image export](docs/verification/06.md). The [Phase 07 Android studio](docs/verification/07.md) runs in Expo Go. Physical OPPO verification remains open. No AI services. See the [documentation index](docs/index.md), [handoff](docs/handoff.md) and [phase gates](docs/roadmap.md). Follow [AGENTS](AGENTS.md) before work.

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


## Android studio

With an Android 14 test emulator running and Expo Go 58.0.7 installed, follow the [Android launch and interaction checks](docs/verification/07.md#reproduce). Guest editing uses the local library and requires no account or database server. Run `pnpm test:offline` for storage and Android studio regressions.

## Additional checks

Run `pnpm test:browser` with Chrome and FFmpeg (both `ffmpeg` and `ffprobe` on PATH) to decode actual downloads. Run `node scripts/export-evidence.ts` to check 12 MP PNG and the four social sizes. The Android export probe uses `pnpm probe:android --06` and the [disposable Gallery procedure](docs/verification/06.md#android-gallery). `pnpm benchmark` measures synthetic SQLite and static image workflows. `pnpm bench` uses a local test account. `pnpm openapi` and `pnpm db:types` regenerate contracts from the route registry and the running local schema respectively. Review generated diffs. See [API](docs/api/README.md), [offline boundaries](docs/architecture/offline.md) and [current evidence](docs/verification/02b.md).

For the headless Android fixture, `pnpm probe:android` prints the path of a new isolated host without installing anything. Follow the [Android reproduction procedure](docs/verification/02b.md#android-reproduction) in a disposable emulator. No studio screens or cloud credentials are required. `pnpm test:offline` and `pnpm test:browser` work independently of the server.
