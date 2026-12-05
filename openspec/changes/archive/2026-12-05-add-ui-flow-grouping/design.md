# Design

## Context

The Flow view (`add-ui-flow-view`, `fix-ui-flow-window-switch`) draws one route from two reads of `GET /admin/v1/stats`: the routes, then `route=R&group_by=target`. A track is a target. The statistics also group by endpoint (`provider/model`): each endpoint group carries `answered`, `attempts`, `failures`, `outcomes` and the other figures, and `requests`, which counts a request once per group it touched (`ledger/stats.rs`, `accumulate`). The page keeps its query in the fragment, each value read against a fixed list or the name pattern (`flow-query.ts`, ADR 0041). See proposal.md for the motivation.

## Goals / Non-Goals

**Goals:**
- View one route by target, endpoint or provider, with the same drawing, cap, perspectives and table.
- Make a provider-wide failure one obvious track, without hiding the endpoints behind it.

**Non-Goals:**
- Failover links, cost or latency perspectives, any gateway or API change, a loader rule about provider ids.

## Decisions

**Group in the page, from endpoint groups.** There is no `group_by=provider`. Rather than add one (an API and OpenAPI change for a sum), the page reads `group_by=endpoint` and sums by provider itself. Only `answered`, `attempts` and `failures` are summed: they count attempts and answers, which add. `requests` counts a request once per group it touched, so summing it across a provider's endpoints would count a request that tried two of them twice; the drawing never uses it (the trunk is the route's own request count from the first read). Adding `group_by=provider` to the API was rejected for now: it would duplicate the counting rules ADR 0035 keeps in one place, and the page can do the sum from numbers that already add.

**A pure grouping function.** `flow-group.ts` turns a list of statistics groups and a grouping into `FlowGroup`s (`group`, `answered`, `attempts`, `failures`, and for Provider the `members`: the endpoint groups it summed). `flow-layout.ts` takes `FlowGroup` instead of the whole statistics group (it only ever read those four figures), and each target track carries its `members` for the table. Both are unit-tested without a page.

**The read follows the grouping, and Endpoint and Provider share one.** Target reads `group_by=target`; Endpoint and Provider read `group_by=endpoint`. `FlowData` records which grouping was read, and the refresh key uses that, not `by`, so changing between Endpoint and Provider redraws from the figures already held and makes no request. Changing to or from Target reads again.

**The provider of an endpoint is the part of its name before the first `/`.** Endpoint groups are `provider/model` and a model id can contain `/` (`kilocode/baidu/ernie-5.5-flash-preview:free`), so the provider is what comes first. A name with no `/` is its own provider.

**The table keeps the detail.** In Provider grouping each drawn provider's row is followed by one row per endpoint it summed (indented, with the model part of the name), with the same columns. The summed "N others" track lists no members; its row says how many providers it holds. On a phone the rows stack like the others.

**Words follow the grouping.** "Target", "endpoint" and "provider" are chosen from the grouping in the table's heading, the "N other …" track, the note about members that took part but answered nothing, and the drawing's accessible name.

**The fragment.** `by=target|endpoint|provider`, default target, parsed in `flow-query.ts` against the fixed list, and left out of the fragment when it is the default. A change of grouping does not pin the route (a change of window or key does): the route totals come from a read that does not depend on the grouping, so the busiest route cannot change, and pinning would change the read's key and read again for nothing.

## Threat model

No new trust boundary: the page reads an endpoint it already reads, with a parameter value (`group_by=endpoint`) fixed by the page, not taken from the fragment. The only new untrusted input is `by`, read against a fixed list; the names it shows (providers, endpoints) come from the gateway and are rendered as text like every other name.

| Threat | Mitigation | Proof |
|---|---|---|
| A crafted link sets `by` to something else | read against the fixed list, dropped otherwise; the value sent to the gateway is chosen by the page, not copied from the fragment | `flow-query.test.ts` (`by`), `flow-data.test.ts` (the `group_by` sent) |
| A provider or endpoint name from the gateway contains markup | text nodes only, as for targets | `flow-view.test.tsx` (a hostile provider name in the Provider grouping) |
| The sum misleads (a request counted twice, an endpoint lost) | only answers, attempts and failures are summed; the members are listed in the table and add up to the provider's row | `flow-group.test.ts` (totals equal the endpoints' totals, `requests` is never summed) |
| A page makes more reads because of the new control | Endpoint and Provider share one read; Target is the read the view already made | `flow-view.test.tsx` (no request when switching between them) |

No threat is left without a mitigation.

## Risks / Trade-offs

- [A provider id containing `/`] The loader does not forbid one, and the page would group `a/b/model` under `a`. → Every provider id in use has none; a loader rule would make the split exact and is left as a possible follow-up, recorded here rather than hidden.
- [A provider's track merges models that behave differently, one failing and one not] → The table lists the endpoints under it, and the Endpoint grouping is one click away.
- [A request that fails over between two providers is counted once in each provider's attempts] → Attempts are attempts: each provider did receive one. The trunk in Failures is the sum of attempts, as before.

## Migration Plan

UI only; ships with the next release (the page is embedded in the binary), and an older gateway serves the same statistics. Rollback is the previous release.

## Open Questions

- Should the loader refuse a `/` in a provider id, so "the part before the first `/`" is exact by construction? It would be a separate, small change to the configuration loader.
