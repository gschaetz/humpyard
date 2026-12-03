# Tasks

Each group stands alone and ships in its own change; this change records the decisions only.

- [x] 1.1 ADR 0025, `docs/architecture.md` and `docs/roadmap.md` updated (done in this change's PR)
- [x] 2.1 Effective-configuration endpoint with provenance, and the fingerprint as an endpoint and a metric (shipped as `add-effective-config`, archived 2026-10-20)
- [x] 3.1 Override store (ledger table, expiry, audit rows), planning input, `explain`/decision marks, `overrides_active` metric and alert example (shipped as `add-runtime-overrides`, archived 2026-10-23, release 0.13.0)
- [x] 4.1 Read-only status page on the same API (shipped as the admin GUI, a separate client of `/admin/v1`: `add-admin-gui-delivery` and `add-gui-query-view`, then the Decisions and Quota views in `add-ui-decisions-and-quota-views`, ADR 0041, and `humpyard up`)
- [x] 5.1 Patch generation with a format-preserving TOML editor, validated by the real loader (shipped as `add-config-patch`: `POST /admin/v1/config/patch`, scope `config`, ADR 0034)
- [x] 5.2 Optional direct write (`[admin] allow_config_writes`), fingerprint-conditional and atomic (shipped as `add-config-direct-write`: `POST /admin/v1/config/write`, scope `config_write`, ADR 0042)
- [x] 5.3 Key profiles in the configuration (`[profiles.*]`: routes, budget ceilings, `over_budget`, rate and concurrency limits) and `profile =` on config keys (shipped as `add-key-profiles`; classes, lifetime and `max_active_keys` move to 5.4 with database-managed keys)
- [ ] 5.4 (moved to `docs/roadmap.md`, "Later"; a later change, started when a second person or a fleet of agents needs keys without the operator; the owner of such a key is an actor, ADR 0037, shipped as `add-actors` with file-declared actors and client-key revoke) Database-managed keys: ledger table, admin-only create (secret shown once), narrowing to `min(key, profile)`, mandatory expiry and (for paid-capable profiles) budget, `max_active_keys`, immediate revoke with an audit row
- [x] 5.5 Gate before sharing keys with anyone but the operator: a per-profile rate limit or concurrency cap (shipped as `add-key-rate-limits` and `add-key-profiles`: per-key and per-profile rate and concurrency limits)
- [x] 6.1 Architecture test: only the file writer and the override store can change effective configuration (`tests/architecture.rs`, invariant 28; the file writer's place is `config/write.rs`, which 5.2 adds)
