# Design

## Context

The Flow view (`add-ui-flow-view`, `fix-ui-flow-window-switch`, `add-ui-flow-grouping`) draws one route from two reads of `GET /admin/v1/stats` and keeps its query in the fragment (ADR 0041). The Decisions view reads `GET /admin/v1/decisions`, whose filters are `key`, `route`, `rule`, `outcome`, `request_id`, `since_ms` and `limit` (default 50, at most 500). There is no target, endpoint or provider filter. Each decision carries `served` (`target`, `provider`) and `attempts`, each attempt with `target`, `provider`, `model`, `outcome`, `ms` and, for a failure, the provider's own `message`. See proposal.md for the motivation.

## Goals / Non-Goals

**Goals:**
- From a track, reach the decisions behind it in one step, with the failure messages one click further.
- Read nothing until a track is selected; never more than one extra read.

**Non-Goals:**
- A server-side filter, latency figures, failover links, any gateway or API change.

## Decisions

**Select with a real button in the table and a click on the track, kept in the fragment.** The drawing is `role="img"`, so to assistive technology everything inside it is presentational and a button there would be unreachable; the table row's button in the name cell is the keyboard and screen-reader route, and a click on the track in the drawing is the pointer shortcut (it highlights the track). `pick=<name>` joins the Flow fragment, read against a pattern and dropped when it does not match, like `route` and `key`. An endpoint is `provider/model` and a model id can contain `/`, which the name pattern excludes, so a pick is one to four segments, each the name pattern, joined by `/` (`PICK` in `flow-query.ts`). A track whose name does not fit cannot be selected and shows no button. This is stated as a limit, not worked around.

**One read, only when selected.** A `pick` makes the view read `GET /admin/v1/decisions` with the route, the key and `since_ms` for the window, at `limit` 500 (the API's ceiling), through `useRefreshed` with the same refresh rules as the other views (hidden page does not refresh, a refusal stops it). With no pick, no decisions are read. The read is a separate hook from the two statistics reads, so selecting does not re-read the statistics, and the statistics refresh does not re-read the decisions. The statistics read's refresh key leaves `pick` out (a test caught the first version re-reading the statistics on every selection).

**Matching is done in the page, over what was read.** The API cannot filter by track, so the page keeps the decisions in which the pick took part: a decision matches when its `served` or any of its attempts has the picked target (Target grouping), the picked `provider/model` (Endpoint) or the picked provider (Provider). Matching is a pure function (`flow-decisions.ts`) over decisions and the grouping, unit-tested without a page. The Decisions view's own rule, that filters are sent to the API and never applied to a list held here "because the API filters before it limits", does not hold for this one filter, so the page must not pretend it does: the list says how many matched out of how many read, and when the read returned its limit of 500 it says the list covers only the newest decisions of the route and links to the Decisions view for a wider search.

**Why not a server-side filter now.** It would make the list exact (and cheaper for a quiet track) but is an API, OpenAPI and ADR 0035 change, with the counting rules for attempts versus served that the statistics already keep in one place. The page-side match is correct for what it read and honest about what it did not. If the statement "covers only the newest 500" is seen too often on the tracks that matter (a failing provider on a busy route), that is the evidence for the server-side filter.

**Reuse the Decisions rows.** The row and the time formatting move from `decisions-view.tsx` into an exported component used by both views (a refactor with the Decisions view's tests as the proof), so the list is the same table, links to the same detail (`#view=decisions&request=<id>`), and renders a provider's message the same way, as text.

**Selection lifetime.** Changing the route, the grouping, the window or the key clears `pick` in the same fragment change (the controls' change handler already builds the next query). On load, a `pick` that matches no track of the figures shown is dropped and the page says "That track is not in these figures"; no decisions are read for it. A track that disappears at a refresh does the same.

**A sort for the Flow table, apart from the drawing.** The table gets sortable headers built like the Models table's (`sortRows`, a header button with `aria-sort`), over the figures already held, so a sort makes no request. The layout step still picks and orders the drawn tracks (busiest first, at most 12, the rest summed) before any sort; the table sorts those rows for reading, and a note beside the table says the drawing keeps its order. In the Provider grouping a sort orders the provider rows and each provider's members stay beneath it, ordered by the same column. The sort lives in component state, not the fragment: it is a reading preference, and a link should reproduce what is shown, not how the reader orders it. The default is the drawing's own order, so nothing changes until a header is pressed.

## Threat model

No new trust boundary: the decisions endpoint is read with the `read` scope the page already has, with parameters (`route`, `key`, `since_ms`, `limit`) built by the page from values already validated. The new untrusted input is `pick`.

| Threat | Mitigation | Proof |
|---|---|---|
| A crafted link sets `pick` to markup or a very long string | read against the name pattern, dropped otherwise; shown only as text | `flow-query.test.ts` (`pick`), `flow-view.test.tsx` (a hostile name) |
| A crafted link makes the page read the ledger on load | a `pick` that names no track on the page makes no read; a matching one reads once, at the API's own cap, behind the same refresh rules | `flow-view.test.tsx` (no pick means no read; unknown pick means no read) |
| A provider's failure message contains markup | rendered as text by the shared rows | `decisions-view.test.tsx`, `flow-view.test.tsx` |
| The list is read as complete when it is not | it states matched out of read, and that it covers only the newest decisions when the limit was hit | `flow-view.test.tsx` (limit reached, none matched) |
| A sort misleads by reordering a capped list | the table holds every drawn row (the cap is applied before it), the drawing is unchanged, a note says so | `flow-view.test.tsx` (sort leaves the drawing's order and tracks alone) |
| An open page refreshes the ledger read forever | the same refresh rules as the other views | `refresh.test.ts`, `flow-view.test.tsx` (hidden page) |

No threat is left without a mitigation.

## Risks / Trade-offs

- [A quiet track on a busy route is missing from the newest 500 decisions] → The list says it covers only the newest decisions and links to the Decisions view; a server-side filter is the follow-up if this matters in practice.
- [A name with a character outside the name pattern cannot be selected] → No such target or provider exists today; the limit is stated and the track simply has no button.
- [A refactor of the Decisions rows touches a working view] → The Decisions view's tests and rendered output must stay unchanged, and are the first task's proof.

## Migration Plan

UI only; ships with the next release (the page is embedded in the binary), and an older gateway serves the same decisions endpoint. Rollback is the previous release.

## Open Questions

- Should the decisions endpoint grow a `target`, `endpoint` or `provider` filter? It does not change what this change builds; it is the follow-up the page's "newest 500" note would point to.
