# Tasks

## 1. The reference table and its pricing

- [x] 1.1 In `pricing.rs`, add the reference table (name, label, input, cached-input, output per million tokens, `as_of`) with two entries, each price checked against the vendor's published list price on the day it is written and the source URL in a comment, plus `reference_price(name)`. Verify: unit tests that the entries have a date in `YYYY-MM-DD` form and positive prices, that a known name resolves, an unknown or oddly shaped one (very long, markup) does not, and that a reference prices a token sum like a configured endpoint of the same price.
- [x] 1.2 Refuse a provider named `reference` when the configuration loads. Verify: a config test that the load fails with a message naming the reserved name, and that `check-config` shows it.
- [x] 1.3 Add an architecture rule, and a line in `docs/invariants.md`, that only the statistics and admin-config code may name the table. Verify: `tests/architecture.rs` fails when another module names it (checked by adding a use and removing it).

## 2. The statistics and the config read

- [x] 2.1 In `server/stats.rs`, resolve `reference/<name>` before the configured endpoints, price the groups with it, and add `kind`, `label`, `as_of` and the reference `basis` to the `baseline` object; leave a configured baseline's answer unchanged. Verify: tests in `tests/baseline_stats.rs` for a free-traffic saving against a reference, an unknown reference (400, nothing read), a hostile and an oversized value (400, not echoed as markup), a configured baseline's answer unchanged apart from the new `kind` field, a client key refused, and the groups adding up to the summary.
- [x] 2.2 Add `references` to `GET /admin/v1/config` and to the OpenAPI document. Verify: the contract test in `tests/admin_openapi_contract.rs` passes, the list is the same after a reload, and the client surfaces show none.

## 3. The page

- [x] 3.1 In `ui/src/baseline.ts` and the query bar, append the references to the offered list (label and date shown), read a fragment reference only when exactly one offered, tolerate a gateway that lists none, and say in the strip that the price is a built-in reference with its date. Verify: vitest cases for a free-tier configuration, choosing a reference, an older gateway, and a hostile fragment value rendered as text.
- [x] 3.2 Confirm that under `up` the default lands on the dearest configured priced endpoint if any and otherwise the first reference, and that choosing none sticks. Verify: a `home.test.tsx` or `query-view` test for each of the three cases.

## 4. Docs, threat model and check

- [x] 4.1 Update `docs/api.md`, `docs/budgets.md`, `docs/admin-gui.md`, `docs/single-machine.md` (the savings strip now shows for new users), `docs/architecture.md` if the status table changes, and add the stale-price gap to `docs/threat-model.md`; add a release-checklist line to AGENTS.md to review the reference table. Verify: the strict docs build passes and the invariant, the ADR index and the threat-model rows match what was built.
- [x] 4.2 Run `cargo fmt`, clippy with `-D warnings`, the full tests and the UI lint, typecheck and tests, then a real run: `humpyard up` with a free-tier key, send a request, and see the savings strip with a reference. Verify: CI `check`, `docs`, `msrv`, `deny` and `coverage` pass on the PR and the run is noted in this file.

Notes (2026-11-28): the two references are Claude Sonnet 5.5 ($2 in, $0.10 cached, $10 out) and Claude Opus 5.5 ($4, $0.20, $20), checked against Anthropic's pricing page that day. A reference default under `up` skips an endpoint whose price is zero, since a free endpoint compared with itself shows nothing saved (spec updated). A real run of `humpyard up` against a mock provider with no priced endpoint opened on the strip against Claude Sonnet 5.5 and its date; six calls of 1,200 in and 300 out priced at $0.032, as computed by hand. CI on the PR passed (`check`, `docs`, `msrv`, `deny`, `coverage`, `ui`); `isolation` failed once on a 1.5 ms rise in prune-contention p99 that this change cannot affect, and passed on a rerun.

## Workflow follow-up

- Archive with `openspec archive add-reference-baselines --yes` in the finishing PR, then a release PR (version bump, README and
  `docs/deployment.md` image tags); never push a release tag unless asked.
