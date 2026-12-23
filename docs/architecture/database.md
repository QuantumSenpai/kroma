# Database · public schema

[Applied foundation migration](../../supabase/migrations/20261221191250_foundation.sql) · [generated types](../../packages/database/generated.ts) · [RLS model](../security.md)

## Relationships

```mermaid
erDiagram
 auth_users ||--|| profiles : initializes
 auth_users ||--|| user_preferences : initializes
 auth_users ||--o{ devices : owns
 auth_users ||--o{ projects : owns
 auth_users ||--o{ presets : owns
 auth_users ||--o{ templates : owns
 auth_users ||--o{ media_assets : owns
 auth_users ||--o{ project_members : views
 projects ||--o{ project_members : grants
 projects ||--|{ project_revisions : records
 projects ||--o{ project_assets : references
 media_assets ||--o{ project_assets : supplies
 auth_users ||--o{ sync_changes : receives
 auth_users ||--o{ idempotency_keys : deduplicates
```

Auth signup provisions the two singletons. IDs are UUIDs, dates timestamptz, revision starts at 1. Joining project and asset requires the same owner. Current links are replaced transactionally, historical references remain in snapshots. A missing asset blocks project save, so queue its metadata first. Soft deletion retains recovery data and stops new download grants. No automatic purge in this phase.


Only one migration, 20261221191250. No schema change in 02A. The historical MIME constraint and private bucket allowlist remain intact for compatibility. Active clients and the API enforce the narrower image rules. Never infer file validity from database metadata.

Future schema sketches only. Social accounts could bind tenant, provider subject, vault handle, scopes and expiry. Metric observations would carry account, external item, unit, interval, provenance and time. Keep assistant request accounting (provider, model, request ID, nullable billed counts, cost, currency and estimate flag) separate from the [private usage dashboard](developer-usage.md). No tables or collectors for these features. Local still export should pin the immutable revision, profile, output and recovery checkpoint. No publishing automation.
