# Design

## Context

`GET /admin/v1/overrides` (scope `read`) returns the runtime overrides in force: `id`, `kind` (`disable_target`, `drain_provider`, `pin_route`), `subject`, `route` (a pin's route), `reason`, `created_ms`, `expires_ms`, `expires_in_secs`, `created_by` (`admin:<id>` or a client key id) and `stale`; with `?history=true` it also returns those that ended in the last 30 days with `status` and `ended_ms`. The admin page chooses a view by the address fragment, each view reading only its own parameters (ADR 0041), and every view uses the shared refresh rules (`use-refreshed.ts`). The semantics of an override are in `docs/routing.md#runtime-overrides`. See proposal.md.

## Goals / Non-Goals

**Goals:**
- Show the overrides in force, with enough to know what each does, who set it and when it ends.
- Say plainly what an override can cause, since it fails closed.

**Non-Goals:** creating or ending overrides, credential or key revocation, any gateway or API change.

## Decisions

**A view like the others.** `views.ts` gains `overrides` (label "Overrides"); `app.tsx` renders `OverridesView` for it with the same `client`, `onRefused` and `up` props. Its query lives in `overrides-query.ts`, read against fixed lists (ADR 0041): `history` is `1` or absent, and `zone` is `local` or `utc` like the other views. Nothing here reads another view's parameters.

**One read, `history` decided by the switch.** The view reads `GET /admin/v1/overrides` and adds `history=true` only when the switch is on. The client method `overrides(history, options)` returns the list typed from the generated schema (`Override`). The list is small (one per decision the operator made), so there is no cap or gate to respect beyond the refresh rules.

**Words, not enum values.** A row states what the override does: `disable_target` "Takes the target out of every route", `drain_provider` "Stops every endpoint of the provider being tried", `pin_route` "Cuts the route to the target". The kind is also shown as written, so the row can be matched to the API and the docs. For a pin the row shows the route as well as the target.

**When it ends.** `expires_ms` is written as a time in the chosen zone and as time left from the page's clock (`in 3 h 20 min`, `in under a minute`, `ended` when past), computed from `expires_ms` and the time of the read; `expires_in_secs` is not used for this, so a stale read does not show a time left that has already gone. With `history=true` the endpoint returns every override of the last 30 days, in force or ended, each with a `status` (`active`, `revoked` or `expired`) and `ended_ms`; the page splits them by status, so the ones in force are listed first and the ended ones (with their status and end time) in a second table under its own heading, and a long history never pushes the live ones out of view.

**What it can cause, stated once.** A line above the table (and under the empty state) says an override only removes, expires, and fails closed: disabling a route's only target, or draining the only provider it has, makes the route answer 503 until the override ends. This is the one fact the operator needs when the Flow view is red and a row here explains it.

**Empty and unavailable states.** An empty list says no override is in force and that every target is eligible apart from health. The list endpoint has no "no store" answer: a gateway without a `[ledger]` returns `{"overrides": []}` exactly as one with nothing in force does (only creating is refused, 409 `overrides_need_ledger`). So the empty state also says a gateway without a `[ledger]` cannot hold overrides and lists none, instead of the page claiming a state it cannot see. Other failures use the shared failure line and keep the last list, marked out of date.

**Stale.** A `stale` override is marked and said to name something a reload removed and so do nothing; it is still listed, because it is stored and will expire.

## Threat model

No new trust boundary: the page reads an endpoint with a scope it already holds, adds no write, and shows an operator's free text.

| Threat | Mitigation | Proof |
|---|---|---|
| An override's reason, subject or `created_by` contains markup | every string is a text node | `overrides-view.test.tsx` (hostile strings) |
| A crafted link sets the history switch or zone to inject a parameter | read against fixed lists and dropped otherwise; the `history` parameter sent to the gateway is chosen by the page | `overrides-query.test.ts`, `overrides-view.test.tsx` (the request sent) |
| The view reads or writes more than it should | one read of the list, no write method exists in the client for it, and every other client method fails the test | `overrides-view.test.tsx` |
| A page left open loads the gateway | the shared refresh rules: hidden page reads nothing, no overlap, back off, stop on refusal | `overrides-view.test.tsx`, `refresh.test.ts` |
| A time left is shown for an override that has ended | computed from `expires_ms` and the time of the read | `overrides-view.test.tsx` |
| The page implies an override is harmless | the fails-closed line is shown with any list and with the empty state | `overrides-view.test.tsx` |

No threat is left without a mitigation.

## Risks / Trade-offs

- [The credential has no `overrides` scope today, so the page can never act] That is intended for this change: it is read-only, and the write half is a separate change with its own confirmation design.
- [A gateway older than the `overrides` list lacks the endpoint] The list endpoint has existed since the admin API; an unexpected 404 is shown by the shared failure line.
- [Overrides live on one instance] With several replicas each has its own; the view shows the instance it reached, as the endpoint does, and the docs say so.

## Migration Plan

UI only; ships with the next release (the page is embedded in the binary), and an older gateway serves the same endpoint. Rollback is the previous release.

## Open Questions

None that change what is built. Whether the write half gets its own credential in the page (a second sign-in) or asks for the scope at the time is for its own change.
