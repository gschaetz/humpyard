# Design

## Context

The page is one screen today: `App` (`ui/src/app.tsx`) decides between sign-in, token, setup and ready, and "ready" shows
either the query view or, under `humpyard up`, the first-run home that wraps it. The query lives in the URL fragment
(`ui/src/query.ts`), parsed against fixed lists because a link is untrusted input. The API client is typed from
`docs/openapi/admin-v1.json`. ADR 0025 says the page holds no state of its own; ADR 0032 makes the page a separate process
that forwards only `/admin/v1/*`.

The two reads exist and are tested server-side. `GET /admin/v1/decisions` returns the newest decisions of every key (filters
`key`, `route`, `outcome`, `since_ms`, `request_id`, `limit` up to 500; no offset). A decision has attempts with the provider's
scrubbed, 200-character message for a failed one. A gateway with no ledger answers 404 with "no ledger is configured, so
decisions are not recorded"; `humpyard up` always adds a ledger. `GET /admin/v1/quota` returns, per provider with a quota
source, either `state: "fresh"` with `windows` (name, percent, status, `resets_at`, `clamped`), `age_secs` and `last_error`, or
`state: "unknown"` with a `reason`. Its OpenAPI response is untyped today.

## Goals / Non-Goals

**Goals:**
- Answer "why did this request go there" and "how close am I to a limit" in the page, with no server change.
- A way to add views that later changes (overrides, config) reuse.

**Non-Goals:**
- Write actions of any kind, a request-body or content viewer, charts of decisions over time (the Models view has series),
  paging beyond the API's 500-row limit, a quota history chart (`/v1/quota/history` is a client endpoint and stays out), and
  a client-side router library.

## Decisions

**1. Views are chosen by a `view` parameter in the fragment; each view reads only its own parameters.** A tab strip sets it.
`parseView` accepts `models`, `decisions` or `quota` and returns `models` for anything else; each view has its own parser
(the query's for Models; new ones for Decisions and Quota) that ignores unknown keys, so a link made for one view cannot
affect another. Alternatives: path routes (the server serves one page and forwards only `/admin/v1/*`, so paths would need
server support and a fallback rule, and the fragment is already how the query travels); a router library (a dependency and
bundle size for three tabs); keeping state in memory only (a link to a decision is useful: "look at this one"). This is the
durable commitment, recorded as ADR 0041.

**2. The filters go to the API; the page never filters a list it holds.** The API filters before it limits, so a filter on a
fetched list would hide rows that the limit cut off. Route choices come from the configuration the page already reads
(`/admin/v1/config`); outcome from a fixed list of the outcomes the gateway writes (`ok`, `cancelled` and the error class names in
`src/error.rs`), kept in step by a test, with other values still shown in rows; key is a text box limited to a conservative pattern
(letters, digits, `. _ : -`, at most 64 characters, as the key ids the gateway accepts); time is the last hour, day or week,
turned into `since_ms` when the request is made.

**3. A decision opens in place, by request id.** Opening a row sets `request=<id>` in the fragment and loads that one decision
with `request_id=` (so a link works after a reload and for a decision older than the list). The id is read against
`[A-Za-z0-9_-]{1,64}`. No match is a message, not a fallback to another decision.

**4. Show more is a larger limit, not a page.** The API has no offset. The view asks for 50, then 200, then 500 and says when
it hit the limit. A list limited to 500 says older decisions need the filters (time, route) to reach.

**5. A 404 from decisions means "no decision log here".** The view maps the 404 to the words "this gateway keeps no decision
log; it needs a ledger" and does not depend on the message text. Under `up` there is always a ledger, so the empty list there
means no traffic yet, and the view points to the connect panel.

**6. Quota gets a typed schema first.** The OpenAPI response for quota becomes an object with `providers` typed as above so
`schema.d.ts` is generated, not hand-written (the page's other calls are generated). This is a documentation change to an
existing response; the server output does not change.

**7. Refresh reuses the Models view's rules.** Same interval, pause while hidden, no overlapping requests (`ui/src/refresh.ts`).
A decisions view that refreshes while the person reads an opened decision would move the page under them, so an opened
decision does not auto-refresh; the list does.

**8. Text only, no content.** Every string is rendered as text (the existing rule); the failure message is shown as the API
sends it, already scrubbed and clipped by the gateway. Nothing is copied to the clipboard or exported.

## Threat model

Assets: the admin credential (held in memory for the session), the decision log (routing facts: key ids, routes, targets, the
scrubbed provider failure text), the provider quota state. Actors: a person with a `read` credential; an attacker who can get
the person to open a crafted link; a provider whose error text ends up in a decision; another origin trying to reach the page.
Boundaries: the fragment into the page; the admin API into the DOM.

| Threat | Mitigation | Proof |
|---|---|---|
| A crafted link injects text or markup through a filter, a request id or the view name | Every fragment value is read against a fixed list or a conservative pattern and dropped otherwise; strings are rendered as text | unit tests for the parsers (hostile route, key, request id, view) and a render test with markup in a message |
| A provider's error text carries script or a lure | Rendered as text; the gateway already scrubs and clips it to 200 characters | render test; existing gateway tests |
| Content (a prompt or a response) is shown or leaves the page | The API returns none, the view shows only documented fields, and there is no copy or export | test that unknown fields are not rendered |
| A filter is applied to the wrong view, so a link changes what another view shows | Each view reads only its own parameters | tests: another view's parameters are ignored |
| The credential reaches the URL, a title or a log | It stays in memory as today; nothing in these views reads it | existing credential tests; a test that the fragment never holds it |
| A `read` credential does more than read | The views only `GET`; the scope check stays on the server | the existing admin scope tests; no `POST` in these modules |
| Many open tabs poll the decisions list, a heavier read | Same interval and visibility rules as the Models view; the list is capped at 500; the gateway's heavy-read gate bounds the rest | refresh tests; the existing gate. **Gap, accepted:** no per-credential limit on the admin API (gap 10 in the threat model) |
| An empty list is mistaken for "nothing happened" when the gateway has no ledger | A 404 is shown as "no decision log", not as an empty list | test for the 404 case |

## Risks / Trade-offs

- [The outcome list is fixed but the gateway may add outcomes] → a value outside the list still shows in rows, and cannot be
  chosen as a filter until the list is updated; the list is one constant with a test that names where outcomes are written.
- [A larger limit is a heavier read] → capped at 500 and shown only on request.
- [The fragment gets longer as views multiply] → each view's parameters are few and optional; defaults are omitted.

## Migration Plan

Additive and UI-only. A link without `view` opens the Models view as before. Rollback is a revert.

## Open Questions

None that change what is built. The names of the tabs ("Models", "Decisions", "Quota") are open to the user's wording at review.
