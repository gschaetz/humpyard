# Design

## Context

Every statistics group carries `latency_ms: { p50, p90, p99 }`, the time to answer over the group's answer calls in milliseconds, each null when there were none (`docs/openapi/admin-v1.json`, `ledger/stats.rs`, nearest rank). The Models table reads and sorts by `latency_ms.p90`. The Flow view reduces each group to four figures (`FlowGroup`: group, answered, attempts, failures) and never carries latency. See proposal.md.

## Goals / Non-Goals

**Goals:**
- Show and sort by p90 per track without a new read.
- Not state a number for a provider that is not true.

**Non-Goals:**
- An exact provider p90, a latency perspective, p50/p99, `current_latency_ms`, any gateway or API change.

## Decisions

**Carry p90 on `FlowGroup` and `Track`.** `FlowGroup` gains `p90: number | null` and `p90Bound: boolean` (true when the figure is an upper bound); `plain()` copies `latency_ms.p90` with `p90Bound` false. `Track` carries both. The layout adds nothing else: it already passes a group's figures through to its track.

**A provider's figure is an upper bound.** A percentile of a union is not a function of the parts' percentiles, so the page does not sum or average them (an answer-weighted mean of p90s is a number with no meaning). What is true is that the union's p90 is at most the largest of the parts' p90s: in each part at most 10% of calls exceed its own p90, so at most 10% of all calls exceed the largest of them. So a provider shows `max` of its endpoints' non-null p90 with `p90Bound` true, wording "at most"; with no non-null p90 it shows none. The summed "N others" track does the same over the tracks it sums. A lower bound is not available by the same reasoning, so none is shown. This is stated in the page ("p90 at most 3,000 ms") and in the docs, not left to be inferred.

**Where it is shown.** The label's detail line gains ` · p90 2,100 ms` (or ` · p90 at most 2,100 ms`) after the existing figures, in both perspectives; the line fits the label's room (the longest existing line is about 45 characters of roughly 60). The table gains a `p90` column after Failure rate, written with the shared `ms()` helper, a dash when there is none, "at most " before it for a bound. The phone layout labels it like the other cells. The `ms()` helper is the Models table's, so the two views write a duration alike.

**Sorting.** `flow-sort.ts` gains the `p90` key (largest first on the first press, like the other figures); a row without a figure is last in either direction, as for the other columns. Provider members sort by their own p90. A bound sorts by its value.

**The numbers are the window's and the route's.** The read is `route=R&group_by=target|endpoint` for the window and key on the page, so the p90 is over that route's answer calls in that window, not the target's all-time figure: a target shared by two routes shows each route its own. The docs say so.

## Threat model

No new trust boundary: no new request, no new input, and a number from the gateway shown as text.

| Threat | Mitigation | Proof |
|---|---|---|
| A provider's figure is read as the gateway's p90 for it | worded "at most"; each endpoint's own p90 is listed under it; no sum or average of percentiles | `flow-group.test.ts` (max of members, bound flag, none when all null), `flow-view.test.tsx` (wording) |
| A track with no answers shows `0 ms` and looks fast | a null p90 shows a dash and no label figure | `flow-view.test.tsx` |
| A null or unexpected value breaks the page | the figure is read as `number | null` and formatted by the shared helper; anything else is no figure | `flow-group.test.ts` |
| The new column makes the page read more | no new request: the figure comes from groups already read | `flow-view.test.tsx` (every other read fails the test; the statistics calls are counted) |

No threat is left without a mitigation.

## Risks / Trade-offs

- [The upper bound can be far above the true provider p90, for example one slow rarely used endpoint] → The endpoints are listed under it with their own figures, and the wording says "at most". If it misleads in practice, the follow-up is `group_by=provider` in the API.
- [p90 of a target on a route is over few calls] → The figure is as the gateway computes it (nearest rank); a group with a handful of answers shows a p90 of those. The table already shows the answered count beside it.

## Migration Plan

UI only; ships with the next release (the page is embedded in the binary), and an older gateway returns the same field. Rollback is the previous release.

## Open Questions

None that change what is built. Whether to add `group_by=provider` to the API (exact provider percentiles, and a provider row without an upper bound) is a possible follow-up if the bound proves too loose.
