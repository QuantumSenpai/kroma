# Investigation • 2026-12-22

Objective — identify workflows that constrain persistent state, export fidelity and optional integrations. Documentation evidence only. No installed sessions, licensed accounts, device traces, reference exports or proprietary internals inspected for any of the five apps. No claims of algorithmic or UI parity.

## Method and observations

Reviewed [Craft Anything at e40211013753b382c246f1df977801bdea48cd41](https://github.com/storytold/craft-anything/tree/e40211013753b382c246f1df977801bdea48cd41). README describes study/build/check/refine. docs/tools.md lists investigation operations. crates/engine/src/clean_room.rs positively lists outside observations. tools/investigation_tools.rs under that directory persists versioned state and readable handoff. tools/report_tools.rs connects findings with evidence and unknowns. Good fit for reproducible workflow notes, insufficient to infer hidden algorithms or permission to inspect. Adopt the record structure manually. No tool installation, deep inspection, private API, access control bypass or copying. Recheck against independently authored fixtures and observable outcomes only.

|Evidence and observed documented workflow|Hypothesis and design finding|Next falsification test|
|---|---|---|
|[Lightroom controls][light1] and [masking][light0] select a region then adjust tone|A global parameter map loses locality. Bind masks to operations|Gradient with one limited range, compare pixels outside it|
|[Snapseed Stacks][snap0] revisits prior tools|Order affects output. Preserve operations and revision snapshots|Reorder crop and vignette, undo and compare|
|[Canva Autofill][can0] binds data to brand templates|Typed slots can separate content and layout|Oversize text, missing asset and malformed slot|

Confidence high for the documented workflows only. Tests in the last column are planned. Capture build, platform, permissions, fixture hash, actions, output, uncertainty and counterexamples per future run.

The earlier [CapCut][cap20] and [Resolve][dav0] observations concerned timed properties and lower-resolution previews. They are historical public references only, superseded by [0002](../decisions/0002-static-scope.md). No video workflow carries forward. The research repository includes MIT and Apache-2.0 license texts. No code or artwork was reused. Check file-level licenses before future use.

See [feature targets, gaps and planned tests](../architecture/graphics-engine.md). Retain the same evidence discipline for each proposed capability.

## Integration evidence and limits

Proposed Kroma manual import in every row means a user-supplied aggregate CSV with source, interval, units and deduplication, independent of native export support. Unknown means unverified, never zero. Limits are discovery rules, honor 429 and reset hints. No live consent grants tested.

|Official surface|OAuth and minimum access to check|Rate boundary|Tokens / subscription / cost|Local / manual and limits|
|---|---|---|---|---|
|[Instagram Insights][met0]|Instagram login professional, instagram_business_basic and instagram_business_manage_insights, review|business use case and app headers|n/a / unknown / unknown|none assumed / CSV, metric eligibility varies|
|[LinkedIn share stats][m0]|member OAuth, approved Community Management, rw_organization_admin and org role|app and member daily portal quotas|n/a / unknown / unknown|none / CSV, org only, recheck version|
|[YouTube Analytics][yt0]|OAuth yt-analytics.readonly, monetary scope separately|project quotas|n/a / unknown / revenue distinct from cost|none / CSV, channel owner|
|[X metrics][social1]|user OAuth tweet.read users.read for own nonpublic data|endpoint and plan|n/a / unknown / unknown|none / CSV, time windows|
|[GitHub traffic][social0]|App or fine-grained token, administration read|[installation budget][gh0] and secondary limits|n/a / unknown / unknown|git lacks traffic / CSV, short history|
|[Personal site GA4][social2]|OAuth analytics.readonly and property viewer|property tokens and concurrency|quota units only / unknown / unknown|own server aggregates / CSV, consent and thresholds|

Authorization, metric definitions and historical availability require verification before any social integration. No scraping or posting. Developer tool evidence is maintained separately in the [usage proposal](../architecture/developer-usage.md).

[light0]: https://helpx.adobe.com/in_hi/lightroom/desktop/edit-photos/masking.html
[light1]: https://helpx.adobe.com/ua/lightroom/desktop/edit-photos/edit-photos.html
[snap0]: https://support.google.com/snapseed/answer/6155543/stacks
[cap20]: https://www.capcut.com/features/how-to-add-keyframes-in-capcut-capcut-workflow
[dav0]: https://documents.blackmagicdesign.com/UserManuals/DaVinciResolveReferenceManual.pdf#page=195
[can0]: https://www.canva.dev/docs/apps/rest-apis/reference/autofills/
[met0]: https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api?entity=request-23987686-ab559ffb-8e2c-4b0a-b43a-5737b6d2f672
[m0]: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/share-statistics?view=li-lms-2025-11
[yt0]: https://developers.google.com/youtube/analytics/channel_reports
[social0]: https://docs.github.com/en/rest/metrics/traffic
[social1]: https://docs.x.com/x-api/fundamentals/metrics
[social2]: https://developers.google.com/analytics/devguides/reporting/data/v1/quotas
[gh0]: https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/rate-limits-for-github-apps
