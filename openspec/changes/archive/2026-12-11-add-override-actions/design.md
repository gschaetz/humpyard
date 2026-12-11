# Design

## Context

Overrides (`src/overrides.rs`, `src/server/overrides.rs`) take targets out of a route's plan: `removed_by(active, route, target, providers)` decides whether the overrides in force remove a target, and the planner applies it to each target of the route (`target_refs()`) that its class allows (`overridden_targets` in `src/server.rs`), after capabilities and before health. Creating (`create_core`) validates the kind and subject (`check_subject`: the target, provider or route is in the loaded configuration; a pin's target is one the route lists and its class allows), then stores. `GET /admin/v1/overrides` lists with `read`; `POST` and `DELETE` need `overrides`. The admin page's proxy (`humpyard ui`) forwards GET, HEAD, POST and DELETE under `/admin/v1`, refuses cross-site requests, requires the `Origin` to match for anything that is not a read, and requires JSON on a write. `whoami` returns the principal's scopes. The page holds its credential in memory. See proposal.md.

## Goals / Non-Goals

**Goals:**
- Make and end overrides from the page, with the consequence shown first and authoritatively.
- Keep the page's default authority at read.

**Non-Goals:** credentials, config edits, extending an override, per-request preview.

## Decisions

**The preview is the gateway's, not the page's.** A preview computed in the browser would copy the removal rules into JavaScript, where they drift. The gateway already has the rule and the pools, so `POST /admin/v1/overrides/preview` runs the same `removed_by` over the same route targets the planner uses. Its code path shares `check_subject` and `check_shape` (a pin names a route and no other kind does; the duration is within bounds) with create, so a body creating would refuse is refused identically. The reason is optional in the preview body, because the page reads the preview before the reason is written; creating still requires it. It needs only `read`: it stores and audits nothing, and the same facts are in the config the credential can already read.

**What the preview computes.** For each route in the loaded configuration: `before` is the number of its targets its class allows with the overrides already in force removed; `after` is the same with the proposed override added to those in force. A route is listed when `after < before`; `empty` is true when `before > 0` and `after == 0`. The answer is `{ "routes": [{ "route", "before", "after", "removed": [targets], "empty" }], "leaves_empty": [route names], "note": "..." }`, sorted by route name. A route that is already empty (before is 0) is not newly emptied and is not named. The `note` says the preview counts a route's pool and not the capabilities, key ceilings or policy of an individual request, so a request needing tools may find none on a route that has members.

**No ledger.** Creating is refused without a ledger (409 `overrides_need_ledger`) because nothing would survive a restart. The preview refuses the same way, so the page learns that before the reader has filled the form in.

**The page acts only with the scope it was given.** The Overrides view reads the principal's scopes (the app already holds them from `whoami`) and shows the controls only when `overrides` is among them. That is a convenience and not the control: the gateway checks the scope on every call, and a refusal (403) is shown as the gateway words it.

**A separate ops credential.** `humpyard keygen gary-ops --admin --scopes read,overrides --expires <time>` mints a credential that can read and make overrides but cannot touch credentials or config. The everyday credential stays `read`. Acting means signing in with the ops credential, a deliberate step. Overrides are recorded as `admin:gary-ops`, so the log says which credential acted. No step-up flow is built.

**The confirm step.** Choosing a kind and subject (and a route for a pin) triggers the preview at once; changing any of them discards it and reads another, so a stale preview can never be confirmed. If `leaves_empty` is not empty, the page lists those routes in words ("`x` would answer 503 until this ends") and disables Create until the reader ticks "I understand these routes will answer 503"; otherwise Create is one press. If the preview fails, Create stays disabled with the reason; the page never estimates. The reason is required (the API treats it as optional; the page asks for one so an override is explainable later), the duration is chosen from 30 minutes, 1, 4, 12 and 24 hours, and the gateway's own bounds win (a refusal is shown).

**Ending.** End on a row asks "End override N: <what it does>?" with Confirm and Cancel; ending only restores service, so it is one confirming press and no preview.

**Subjects come from the configuration the page already reads.** The kind chooses what the subject list holds: targets, providers or, for a pin, a route and then its targets. They come from `GET /admin/v1/config` (the `readConfig` model), so a typo cannot reach the gateway; the gateway still validates.

## Threat model

| Threat | Mitigation | Proof |
|---|---|---|
| A stolen browser session with the everyday credential changes the gateway | that credential has only `read`; the page shows no action for it and the gateway refuses a write with 403 | `overrides-actions.test.tsx` (read-only shows no control), `tests/admin_overrides_preview.rs` and the existing scope tests |
| A cross-site page makes the browser create an override | the proxy refuses cross-site requests, requires a matching `Origin` and JSON on a write, and the credential is a bearer header held in memory, not a cookie the browser sends | `tests/ui.rs` (existing), `overrides-actions.test.tsx` (the request's headers and body) |
| The page shows no warning and a route goes down | the preview is the gateway's; a route left empty is named and Create needs an explicit tick; a failed preview disables Create | `overrides-actions.test.tsx`, `tests/admin_overrides_preview.rs` |
| The preview disagrees with what the planner does | it runs the planner's removal rule over the planner's route targets, and a test compares them | `tests/admin_overrides_preview.rs` (a preview against `explain` after creating) |
| A stale preview is confirmed after the form changed | any change discards it; Create is enabled only for a preview of the current form | `overrides-actions.test.tsx` |
| A preview becomes a way to probe the configuration | it needs `read`, and returns only what `GET /admin/v1/config` already gives that credential | `tests/admin_overrides_preview.rs` (scope) |
| An override's reason or subject is rendered as markup | every string is a text node | `overrides-actions.test.tsx` |
| Two previews in a row load the gateway | one preview per change of the form, none on a timer; it computes over the in-memory configuration only | `overrides-actions.test.tsx`, `tests/admin_overrides_preview.rs` |
| An override is made by mistake and stays | it expires on its own (the gateway's default and maximum), and End is one press | the existing expiry tests; `overrides-actions.test.tsx` |

No threat is left without a mitigation.

## Risks / Trade-offs

- [The preview counts pools, not requests] A route with members can still fail a request needing a capability they lack; the note says so. It is the same limit `explain` has without a request.
- [The page now writes] The ops credential and the explicit tick are the controls; the audit trail already records `admin:<id>`. A reason is required by the page so each override explains itself.
- [Signing in with the ops credential is a step] Deliberate, during an incident it is a few seconds; step-up was rejected as a second auth flow to build and secure.
- [The preview endpoint is new API surface] It is additive, read-scoped, stores nothing, and is in the OpenAPI contract with tests; a client that does not know it is unaffected.

## Migration Plan

The gateway change is additive; the page change ships in the same release (the page is embedded in the binary). The ops credential is created with `humpyard keygen`, stored in 1Password and added to the cluster configuration by a separate change to the cluster repository; until it exists the page behaves as today. Rollback is the previous release; overrides already made expire on their own.

## Open Questions

None that change what is built. The cluster change that adds the ops credential, and its expiry, are decided with the operator when it is made.
