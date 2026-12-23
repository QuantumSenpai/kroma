# Phase 01 regression matrix

Baseline on 2026-12-22 passed four unit and ten local integration tests. tests/unit.test.ts checks missing authentication for every protected route. tests/local.test.ts exercises these groups with verified ordinary users. Prefix /v1 except probes.

| Routes | Baseline assertions |
| --- | --- |
| GET /health and /ready | public liveness, database query |
| GET and PATCH /me and /preferences | invalid and expired sessions, owner profile and theme updates |
| POST and GET /devices, DELETE /devices/:id | registration, list, soft deletion |
| POST and GET /projects, GET PATCH DELETE /projects/:id | ownership, viewer read only, keysets, simultaneous CAS, tombstone |
| POST and GET /projects/:id/revisions | snapshots, previous heads retained |
| POST /assets, GET DELETE /assets/:id | metadata constraints, owner read and removal |
| POST /assets/:id/upload-url and /complete, GET /assets/:id/download-url | missing object, foreign denial, byte round trip, deleted resource |
| POST and GET /presets and /templates, PATCH DELETE each /:id | library lifecycle, invalid template |
| POST /sync/push, GET /sync/pull | owner device, cursor order, conflict rollback, duplicate replay, deletion |

Audit observations — transaction-local role and subject, explicit owner predicate on writes, same-owner composite foreign keys, viewer-only grants, private bucket and trigger-backed snapshots. Owner advisory lock precedes cursor allocation. Replay key is scoped to the owner. Auth confirmation and password recovery use Mailpit. 02A tests cover invalid project UUIDs, blocked deletion of linked assets, strict writes, unknown fields in pull and storage of historical rows under rollback. [Latest verification](../verification/02a.md) separates the two-device suite from the original baseline. No claim of exhaustive coverage.
