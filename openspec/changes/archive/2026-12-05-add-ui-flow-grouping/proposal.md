# Proposal

## Why

The Flow view draws one track per **target**. For the failure that started it (a provider's key rejected for a week), that is the wrong zoom: a dead Kilocode key showed as seventeen thin red tracks among the others, when what the operator needs to see is one provider, red. Keys, quotas, credits and the provider-wide alert (`HumpyardProviderUnavailable`) are all per provider, so the picture should be able to be too. Targets also hide a second level: a target can hold several endpoints, and the Models view already lets you group by endpoint.

## What Changes

- A **Group by** control on the Flow view with three choices: **Target** (today's view and the default), **Endpoint** (`provider/model`) and **Provider**. It is kept in the fragment as `by`, read against a fixed list like the other parameters.
- **Endpoint** and **Provider** read the administrative statistics grouped by endpoint (`group_by=endpoint`), which already exists. **Provider** sums those endpoint groups in the page by the part of each name before the first `/`. It sums only `answered`, `attempts` and `failures`; it never sums `requests`, which counts a request once per group it touched and would count a request that tried two endpoints of one provider twice.
- The same drawing, track cap (12 plus "N others"), failed-part treatment and perspectives apply to whichever grouping is chosen; words that said "target" say target, endpoint or provider to match.
- In **Provider** grouping the table also lists each provider's endpoints under it, so the detail a provider track merges is still there.
- Switching between Endpoint and Provider makes no new read: both are drawn from the same endpoint-grouped figures.

**No gateway, API or configuration change.** UI only.

Out of scope, with reasons:

- **Links from a failing provider to the one that answered next.** The statistics do not record which followed which (the same reason as in `add-ui-flow-view`).
- **Cost or latency perspectives.** The endpoint groups already carry them; a later change.
- **Making the loader refuse a `/` in a provider id.** See the design's risks: the page splits on the first `/`, which is exact for every provider id used in practice.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: the Flow view gains a grouping (target, endpoint, provider), its fragment parameter, and the table rows that go with it.

## Impact

- Code: `ui/src/flow-query.ts`, `flow-data.ts`, `flow-layout.ts`, `flow-view.tsx`, a new `flow-group.ts`, and their tests. Needs a release to ship (the page is embedded in the binary).
- Docs: `docs/admin-gui.md` (the Flow view section and its threat model check), `docs/architecture.md`, `docs/roadmap.md`.
- Gateway: none. It reads `GET /admin/v1/stats?group_by=endpoint`, which the Models view already offers, behind the same heavy-read gate.
