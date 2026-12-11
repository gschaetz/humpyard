# Design

## Context

`GET /admin/v1/config` (scope `read`) returns the effective configuration with secrets omitted. The shape the gateway builds (`src/server/config_view.rs`) is: `config` (`fingerprint`, `loaded_at_ms`); `settings` (`listen`, `reload_poll_secs`, `decision_retention_days`, `shutdown_grace_secs`, `ledger_configured`, and `discovery` with `enabled`, `state`, `generated_targets`); `providers` by name (`base_url`, `has_api_key`, `timeout_secs`, `max_retries`, `header_names`, `price_source`, `quota_source`, `discover`); `targets` by name (`source`, `class`, `strengths`, `quality`, `endpoints`); `routes` by name (`type`, `targets`, `pool`, `source`, `resolved` with `members` and `left_out` as `{target, reason}`, and the route's other settings); `selectors`; `keys` by id (`allowed_routes`, `over_budget`, the four limits, `max_requests_per_minute`, `max_concurrent`, `read_config`, `profile`, `actor`, `owner`, `source`); `profiles`; `actors`; and `admin` (`enabled`, `listen`, `allow_config_writes`, `credentials`). A target's `source` is `override` while an override is removing it. The OpenAPI schema describes the response loosely, and the page already reads a narrow subset of it for other views (`Config` in `api/client.ts`). The page is a client of the admin API that holds no state of its own (ADR 0025), and each view reads only its own fragment parameters (ADR 0041). See proposal.md.

## Goals / Non-Goals

**Goals:**
- Show what the running gateway loaded and where each target and route came from.
- Make a route's pool, and what it leaves out, readable.
- Show no secret, by showing only what the API returns.

**Non-Goals:** editing, patches or the direct write; comparison with the repository; per-request eligibility; any gateway or API change.

## Decisions

**A tolerant reading in one module.** `config-model.ts` turns the response into typed values the view uses, treating every field as optional and anything of the wrong type as absent, so a gateway that lacks a field (an older one) or sends something unexpected shows a dash and never breaks the page. It does not trust the OpenAPI schema, which is loose here, and it is the one place that knows the response's shape, so the view components take plain values. The client gets a method that returns the whole response untyped-then-read (`configuration()`), leaving the narrow `config()` the other views use as it is.

**One page of sections, not tabs inside a tab.** The sections (Loaded, Providers, Targets, Routes, Keys, Profiles and actors, Admin credentials) are stacked, each a native `details`/`summary` so it opens and closes without script, with Loaded open and Targets and Routes open by default, the rest closed. A phone gets the same, with each table reflowing like the others. A route opens as a nested `details` showing its resolved members and the `left_out` list.

**Targets are the long list, so they get a filter.** A target filter has a text box and a source select. The text is applied in the page against the name (substring, case-insensitive) and never sent anywhere; the source is `any`, `file`, `generated` or `override`. Both are in the address (`q`, `source`) so a filtered view can be linked. The counts per source are of all targets, not of the filter, so the reader sees the whole before narrowing it.

**Provenance in words.** `file` is "from the configuration file", `generated` "added by discovery", `override` "being removed by an override right now" with a link to the Overrides view (`#view=overrides`). The source of a route and a key is shown the same way.

**The reload notice.** The view keeps the first fingerprint it read in memory and, when a later read returns another, says "The gateway reloaded its configuration at {time}" and keeps saying so until the page is reloaded; nothing is stored.

**What is never shown.** The page renders only fields the API returns: provider keys are `has_api_key` (a yes or no), headers are names, keys are ids with limits. It does not offer to show more, and nothing in the page can ask the gateway for more than `GET /admin/v1/config`.

**Overrides wording.** The empty-state sentence becomes: "Overrides are kept in the ledger, so a gateway without one never has any." The page does not say which case it is, since the overrides list cannot tell; the Config view can (`ledger_configured`), but the Overrides view stays a reader of only its own list (the spec requires it).

## Threat model

No new trust boundary: one existing read with a scope the page holds, no write, and the response already has secrets removed. The risks are about what the page shows and what it accepts.

| Threat | Mitigation | Proof |
|---|---|---|
| A name or value from the gateway contains markup | every string is a text node; no raw HTML anywhere (the lint rule) | `config-view.test.tsx` (hostile provider, target, route, key and reason strings) |
| A secret is shown | only API fields are rendered, and a test feeds a response with a key value in an unexpected field and checks it is not on the page | `config-view.test.tsx` (`shows no value the API does not give as a field the page reads`) |
| A crafted link sets the filter to inject markup or a very long string | `q` is read against a conservative pattern of at most 64 characters, `source` against a fixed list, and neither is sent to the gateway | `config-query.test.ts`, `config-view.test.tsx` (the request sent) |
| The page reads or writes more than it should | one read; no write method is used; every other client method fails the test | `config-view.test.tsx` |
| A response of an unexpected shape breaks the page or shows a wrong value | every field is read as optional and typed; a wrong type is absent | `config-model.test.ts` |
| A page left open loads the gateway | the shared refresh rules: a hidden page reads nothing, no overlap, back off, stop on refusal | `config-view.test.tsx`, `refresh.test.ts` |
| A reload goes unnoticed and the reader acts on a stale picture | the fingerprint change is stated | `config-view.test.tsx` |

No threat is left without a mitigation.

## Risks / Trade-offs

- [A large configuration makes a long page] Targets are the long list (39 here, hundreds possible); they are filterable and the other sections start closed. A very large list is rendered in full; paging it is not built until a configuration is large enough to need it.
- [The response shape changes] Reading it in one tolerant module confines a change to that module and its test; a missing field shows a dash.
- [A route's `resolved` is absent for some route types] The route is listed without a pool and says so.

## Migration Plan

UI only; ships with the next release (the page is embedded in the binary), and an older gateway serves the same endpoint (fields it lacks show as a dash). Rollback is the previous release.

## Open Questions

None that change what is built. Whether the editing half is a patch builder in the page, a link to `humpyard ctl`, or neither is for its own change.
