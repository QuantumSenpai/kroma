# Security model

* Verify access tokens through Supabase Auth for every protected request. Require a confirmed, non-anonymous identity. No authorization by email, editable metadata or user-supplied owner. Sign-out invalidates refresh credentials. Treat issued access tokens as usable until expiry. Device deletion blocks future sync with that ID, independent of session logout.
* Parameterize values, select table identifiers only from the internal registry. Switch the pooled connection to the non-login, non-bypass kroma_api role inside a transaction, set the verified subject locally, and enforce RLS. The local CLI connection itself has elevated privileges. Before hosting use a dedicated no-inherit login with SET ROLE rights only, TLS and secret rotation. No remote setup in this repository.
* All twelve tables have RLS. Anonymous roles have no table grants. Signed-in Data API clients can read their own rows except private replay receipts. Direct writes are revoked, preventing circumvention of validation and revision checks. The sole definer trigger bootstraps signup with empty search path, fully qualified objects and no public execute. Membership is provisioned out of band. A viewer can read active project metadata only. Owners control revisions and assets. Viewer writes fail. Do not embed private URLs in shared documents.
* The originals bucket is private with no ordinary user object policies. Only server code uses the service key to sign owner-derived paths or check metadata. Supabase signed uploads use [provider expiry](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl) and prohibit upsert. Downloads last 60 seconds. Existing links may outlive deletion. Bytes and declared MIME are checked at completion. MIME and dimensions remain untrusted, no decoding or malware scanning. Before preview generation add isolated decoding, pixel budgets and content verification. Soft deletion and unfinished uploads need an explicit retention and garbage collection policy before hosting.
* Log allowlist is request UUID, response status and duration only. No raw exceptions, headers, paths, bodies, media, tokens or signed URLs. Restrict infrastructure logs separately. Exact origin CORS, no-store, secure headers, bounded body, process-local fixed window 120 requests per peer per minute, capped map, six database connections and five-second statement timeout. Do not trust forwarding headers. Add edge limits and proxy configuration before scaling. Supabase's own endpoints have independent protections. Keep dev Docker ports private on a trusted machine.
* Validate strict input schemas and response envelopes. Opaque stored project and asset documents may appear on reads. Never execute, edit or render them without strict validation. Template text is inert plain text, never executed. No scripts, URLs as asset references, arbitrary properties or user SQL. Clients must escape text when displaying it. Security tests use ordinary JWTs for data and storage access. An elevated local fixture grants viewer membership only for the positive membership test.

## Regression checklist


| Boundary | Required behavior | How to check |
| --- | --- | --- |
| Identity | Verify the bearer with Auth and derive ownership from the verified user | Reject missing, invalid and expired tokens |
| Data | Restrict SQL transactions to the API role and retain RLS on every exposed table | Test ordinary owner, unrelated account and viewer reads and writes |
| Media | Keep originals private. Sign only authorized paths on explicit request | Check missing upload, cross-account denial and byte-for-byte download |
| Sync | Require active device and expected revision. Preserve pending conflicts | Race updates, replay IDs and roll back failed batches |
| Input and output | Validate versioned data, limit sizes and avoid executable template fields | Test nested invalid documents and oversized requests |
| Secrets | Keep privileged keys in server configuration. Log only request ID, status and elapsed time | Inspect logs and Git exclusions without printing secrets |


## Local boundaries

Require a trusted principal on each transaction, invalidate stale session handles and keep refresh credentials in platform secure storage or web host memory. Guest storage is verified on an Android emulator. Physical devices and the SecureStore credential helper remain unqualified. Workspace separation is logical. Browser origin storage, app files and SQLite are not encrypted by the engine. Device compromise, malicious same-origin scripts and OS eviction remain risks. Use opaque file IDs, bounded archives, strict validation and explicit metadata sync consent. Never automatically send originals. Legacy records are inert, including unknown fields. Treat imported text as untrusted.

## Future online features

No account enrollment, telemetry, publishing or AI calls in 02A. The [private dashboard](architecture/developer-usage.md) requires per-account authorization, isolated sessions, minimal aggregates, deletion, revocation, bounded retention and tenant isolation tests. Never transfer prompts, credentials or mailbox contents. [Assistant](architecture/graphics-engine.md) requests need explicit minimized inputs, provider approval and cost limits. No feature may gate offline work.

Headless checks exclude the Expo host toolchain. Earlier wildcard peer installation reported two minimatch advisories under Expo fingerprinting and a plist advisory under prebuild tooling. A future host must supply Expo, React and React Native explicitly and receive its own dependency audit.

### 02D application boundary

Optional metadata sync stays behind explicit per-workspace consent after claim. Queue jobs and cursors are bound to workspace, account and device; responses arriving after sign-out, account switch or consent-off are discarded without mutating local state. Revoked devices receive 404 from sync pushes/pulls and their queued local documents remain preserved. Only project/preset/template metadata and media descriptors travel over the sync endpoints; original bytes are never read for upload automatically and only explicit upload/download signing calls touch the private originals bucket. Requests use the existing bounded body/rate limits, RLS, owner advisory lock, transactional receipt replay and whole-batch rollback. Unsupported and legacy documents stay opaque and are never converted or overwritten by pull or push.

### 02B application boundary

Treat raw storage adapters as host-only capabilities. Recheck identity around asynchronous operations, revoke session handles on identity transitions and limit access to workspace-owned parts. Reject unknown shapes before replacement. Verify rollback and preserve staged data on ambiguous storage errors. Use synthetic media in a disposable emulator with no credentials or remote services. Call Workspaces.lock() at every auth transition including sign-out, before changing the trusted principal. Discard handles after switching. Reopen with a matching owner. No raw untrusted callbacks are permitted in Session.run, which is a trusted engine interface. The test uses synthetic owner UUIDs and exercises local isolation independently of cloud authentication.

### 02B dependency decision

Entry audit flagged the repository's pnpm 12.9.1 pin under [GHSA-jg5c-8mvg-5wph](https://github.com/advisories/GHSA-jg5c-8mvg-5wph). Moved the repository, Docker and CI pins to [12.10.0](https://github.com/pnpm/pnpm/releases/tag/v12.10.0), keeping the application graph fixed. The temporary Expo Go host also reported inherited [plist](https://github.com/advisories/GHSA-rwwr-mcmf-whxp) and [minimatch](https://github.com/advisories/GHSA-c859-jr93-m5j4) advisories. Pinned patched transitive versions in the isolated test host only. Both audits and the [locked probe](verification/02b.md) passed. Keep native build dependencies out of the application graph.

Pause followed by immediate opt-in must invalidate outstanding work from the previous consent period.

### 04 verified input boundary

Bound flat graphs before traversal. Accept only a small anchored SVG grammar for filled geometry and never pass markup to a DOM, network or native SVG engine. Fonts ship as trusted local masks. No user font parsing. Include hidden and clipped placements in asset checks. Retain opaque UUID guards on discard. Page deletion must never delete an original. No changes to consent or storage schemas.

Unknown scene shapes remain read-only in heads, journals and recovery candidates. A scene archive must supply a descriptor including digest for each referenced original even when omitting bytes. Consent to sync includes editable text and inert SVG geometry. Never put secrets in either. [04 evidence](verification/04.md).

### 05 style and Auto boundary

Only local whitelisted fonts, strict palette colours and versioned inert JSON. Bound input bytes, component count, expansion, depth, slot lengths, cube dimensions and domains. Reject scripts, URLs, HTML, unknown properties, cycles and missing or unowned originals. No network or model calls from Auto. Keep analysis temporary. Never include source bytes in library records.

readStylePack caps JSON at 64 KiB. Use strict numeric controls, 2–9 cube edges, normalized domains, 32 named definitions, 48 expanded visits and six path levels. Reject duplicate IDs, cycles, dangling or unreachable components, missing slot types and malformed token values. Input names and runtime text slots reject markup, control characters, schemes and URL forms. No HTML, script, external font or network interpreter exists. Legacy free text remains inert. Require a managed original with successful local digest verification before composing. Archive and rendering retain their independent size checks. [05 evidence](verification/05.md).

### 06 export boundary

Re-encode rendered pixels only. Never forward original file data, raw EXIF, GPS, comments, paths or project identifiers. Strip source metadata by default. Allow preservation only of validated physical density for PNG photos. Reject unsupported preservation requests. Stage Android output under fresh cache names, check available space, clean up failures and publish only on explicit request. Browser downloads use local object URLs. No network, upload, project mutation, storage migration or automatic original deletion. Check cancellation and session validity before publication. OS publication can outlive the initiating process.

06 verification used synthetic media in a disposable Gallery. Android writes a new asset after checking scratch space for two copies and verifying the staged size. A failed write, cancellation or publication error triggers staged-file cleanup. This check cannot reserve capacity or guarantee cleanup after process death. Android and browser destinations have independent visibility and retention policies. Location pointers are ignored without following them. Density preservation is limited to equal integer values of 1–1,000,000 pixels per metre. Unsupported source metadata may cause decode rejection. [Results and limits](verification/06.md).

### 07 Android studio plan

Use local guests without an account. Keep account data separate, lock existing handles on identity transitions and never transfer guest projects automatically. No automatic sync or original upload. Use only explicit photo picks. Keep previews private and disposable. Sharing requires a separate user action. Do not log credentials, file names, request bodies, tokens or sensitive errors. Verification must use synthetic or public fixtures only. Test on a disposable emulator before the physical gate.

07 test boundary · The Android emulator uses an isolated guest, synthetic landscape and an optional loopback-only login fixture. No valid credentials are needed for motion checks. Capture no account input or chooser recipients. Do not send a share. Retain only synthetic screenshots and rendered output. Keep deleted projects recoverable and prevent edits to deleted heads.

### Android preview distribution

Limit cloud build inputs to reviewed mobile and shared sources, public artwork and dependency configuration. Exclude local environment files and credentials. Treat download links as private. Verify the release guest flow without development server configuration.

07J repair plan · Isolate native builds and synthetic test media. Validate URI access, dimensions, bounds and content before decode. Limit transient previews to the active session. Never replace durable sources with previews. Restrict sharing to app-generated output with expiring read access. No signing identity changes, external posting, or personal data in measurements.

07J recovery · Audit the isolated archive for test receiver overrides, probes and private files. Preserve the installed personal build on signature mismatch. Limit release measurements to the synthetic test AVD.

07J R1 · Only encode from verified media in the active workspace. Restrict native writes to fresh private output paths, never original or preview files. Revalidate the session before Gallery publication.

R1 recovery · Keep scratch copies isolated and preserve digest verification and session eviction during optimization.

07J visual · Reference images and unverified photography stay in isolated temporary QA storage only. Exclude from source and distribution.

07J studio editing · Only decode bounded local picker inputs. Downsample oversized photos into working copies. Never overwrite originals. Publish staged assets and revisions together, clean failed batches. Keep watermark content visible and removable before export.

07J-R1 · Clear the outgoing library UI when its handle is locked. Do not reuse account gallery rows, settings or pending edits across workspace changes. Verify with disposable identities.
