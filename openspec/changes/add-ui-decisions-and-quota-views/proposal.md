# Proposal

## Why

The admin page answers "how are my targets doing" but not "what happened to this request" or "how close am I to a
provider's limit". Both are in the admin API already (`GET /admin/v1/decisions`, `GET /admin/v1/quota`) and today need
`curl` or `humpyard ctl`. When a request fails over or a free tier stops answering, the person looking at the page has to
leave it to find out why. These two reads are the cheapest next step toward a fuller GUI: no new server work and no write
actions.

## What Changes

- A **view switch** in the page: Models (what exists today), Decisions and Quota, chosen by a `view` parameter in the URL
  fragment so a view can be bookmarked, as the query already is.
- A **Decisions view**: the newest decisions of every key, each row showing when, route, key, outcome, status and the serving
  target; a row opens to show every attempt in order (target, provider, model, class, outcome, milliseconds) and the provider's
  scrubbed failure message for a failed attempt. Filters for route, outcome, key and time, and a lookup by request id.
- A **Quota view**: for each provider that names a quota source, each window's percent used, status, reset time and the age of
  the data, or why it is unknown.
- Both views work with a `read` credential, hold no state beyond the fragment, show no prompt or response content (the API has
  none), and say what to do when there is nothing to show (no ledger, no quota source, no traffic yet).
- No server or API change. A short ADR records how views are chosen, since every later view (overrides, config) follows it.

## Capabilities

### New Capabilities
<!-- None: both views extend the admin GUI. -->

### Modified Capabilities
- `admin-gui`: adds the view switch, the Decisions view and the Quota view, and the rules for what they show and how their
  parameters are read.

## Impact

- `ui/src` only: a view switch in `app.tsx`, new `decisions` and `quota` modules and their parameter parsing, API client methods
  and fixtures, styles, tests. `ui/src/api/schema.d.ts` is regenerated if the OpenAPI document gains types for the quota
  response.
- `docs/openapi/admin-v1.json`: a typed schema for the quota response (it is described as "As `GET /v1/quota`" today).
- `docs/admin-gui.md`, `docs/single-machine.md` (what `up` shows), `docs/threat-model.md` (rows for the new views).
- A new ADR (0041). No change to the gateway, the ledger or the admin API contract.
