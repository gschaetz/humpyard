# Proposal

## Why

Four small gaps, found by using the admin page against the live gateway:

- On the Quota view the age ("18 s old") keeps counting and Refresh seems to do nothing. Refresh re-reads the gateway's latest snapshot; the gateway re-polls each provider every `poll_secs`, so within that interval the numbers are the same. The page never says so, and shows no time of its own read, so a refresh that worked looks identical to one that did not.
- In the Flow view's decisions list the reason a track failed is one click further away. A failed attempt carries the provider's own scrubbed message ("404: the requested model does not exist"); the list shows only each decision's outcome and the target that served it, so the answer to "what went wrong" needs a click into every decision.
- A link whose `pick` names a track that is not in the figures leaves that `pick` in the address until the reader presses Clear.
- In the Provider grouping the endpoints are listed under their provider but cannot be selected, so to see why one endpoint of a provider fails the reader must change the grouping.

## What Changes

- **Quota view:** the page states how often the gateway re-reads a provider (the `poll_secs` the API returns) and that Refresh re-reads the gateway's snapshot, not the provider; it shows the time of the page's own read ("read at 12:02:44", as the Flow view does) and the time the snapshot was taken from the provider (`fetched_at_ms`), so the two can be told apart.
- **Flow decisions list:** under each decision, the failed attempts of the selected track are written out (the attempt's outcome and the provider's message), as text. A decision the track served without failing shows none.
- **Flow `pick` in the address:** a `pick` that names no track of the figures is dropped from the address as soon as the figures are in, and the page still says which name was dropped, until it is dismissed.
- **Flow endpoints in the Provider grouping:** an endpoint under a provider can be selected; its decisions are those in which that endpoint (`provider/model`) was attempted. In the Provider grouping a `pick` with a `/` is an endpoint and one without is a provider (a provider id never contains a `/`; recorded in `add-ui-flow-grouping`).

**No gateway, API or configuration change.** UI only: `poll_secs`, `fetched_at_ms` and each attempt's `message` are fields the page already receives.

Out of scope, with reasons:

- **A sort on a phone.** The table has no header row there; a sort control for it is a layout decision of its own.
- **The "why isn't X getting traffic" perspective.** It needs design before a proposal.
- **A server-side track filter on decisions, an exact provider p90, a config editor, an overrides view, OIDC.** Separate changes, each recorded elsewhere.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: the Quota view says how and when its numbers were read; the Flow decisions list shows the failure behind each decision; a stale `pick` leaves the address; an endpoint can be selected under its provider.

## Impact

- Code: `ui/src/quota-view.tsx`, `flow-view.tsx`, `flow-decisions.ts`, `decision-rows.tsx` (an optional note under a row), `flow-query.ts` (what a pick means under the Provider grouping), and their tests. Needs a release to ship (the page is embedded in the binary).
- Docs: `docs/admin-gui.md` (the Quota and Flow sections and the Flow threat model check), `docs/architecture.md`.
- Gateway: none.
