# Design

## Context

The admin page is a Preact app under `ui/`, embedded in the binary (`build.rs`) and served by `humpyard ui` or `humpyard up`. It is a separate client of `/admin/v1` (ADR 0032) with views chosen by the URL fragment, each reading only its own parameters (ADR 0041: `views.ts`, `query.ts`, `decisions-query.ts`). Its data views refresh through `use-refreshed.ts` (visible only, no overlap, back-off, stop on refusal).

The administrative statistics (`GET /admin/v1/stats`, ADR 0035) are a heavy read behind a per-surface gate, summarized from at most 50,000 of the newest decisions in the window on a blocking thread (ADR 0036). They already accept `route`, `key`, `window` and `group_by=route|target|endpoint`. For `route=R&group_by=target` I checked the live gateway: each group carries `requests` (counted once per target a request touched), `attempts`, `outcomes` (so the `ok` and not-`ok` split), `failures`, `fallbacks`, `answered` (from the usage rows), cost, tokens and latency percentiles, and the response says `truncated`. The route-to-target breakdown the flow needs therefore exists. See proposal.md for the motivation.

## Goals / Non-Goals

**Goals:**
- Draw one route's traffic as the logo draws it, from data the gateway already serves, with no new endpoint.
- Make a target that answers every attempt with an error obvious next to its healthy neighbours.
- Say in text everything the drawing says in width and colour.

**Non-Goals:**
- Showing which target a failed attempt went on to (not in the statistics), why a target got no traffic, a key as the left node, cost or latency perspectives, streaming. Each is a later change; the first two need a new aggregation and API.

## Decisions

**Use the statistics as they are; no backend change.** One refresh makes two reads, one after the other: `group_by=route` over the window and key (the route list for the picker, and the trunk's request count), then `route=R&group_by=target` (the tracks). I considered a combined `group_by=route,target`: it duplicates the counting rules that ADR 0035 keeps in one place (`accumulate`), and the page only ever needs one route at a time, which the existing filter already gives. I considered deriving the flow from `GET /admin/v1/decisions`: that is capped at 500 rows, so shares would be wrong on a busy route.

**What a width means.** The trunk is the route's `requests`. In Traffic a track's width is the target's `answered`. A request counts once per target it touched, so the tracks' `requests` can add up to more than the trunk when requests fail over; `answered` does not, and `trunk - sum(answered)` is exactly the requests nothing answered, which is drawn as a grey "unanswered" track. In Failures a track's width is `attempts`, split into `outcomes.ok` and the rest; the trunk is then shown as attempts, not requests, and is labelled that way. Mixing the two measures under one trunk would mislead, so each perspective states its unit.

**No fork to a successor.** Stats count attempts per target; they do not say which target a failed attempt went to next. The failed part therefore ends at a mark (a cross), and the spec forbids drawing a link. Showing successors needs per-pair transition counts from the decision log: a new read and an API change, proposed separately if wanted.

**Drawing.** Hand-written SVG in Preact, no charting library: the geometry follows the mark (a trunk, a switch circle, cubic curves to evenly spaced slots on the right ending in a ring). The geometry is a pure function, `flow-layout.ts`, from the statistics and a perspective to tracks (slot, width in pixels, failed part, label), so it is unit-tested without a DOM. Widths are scaled so the trunk fits a fixed height; any non-zero measure gets at least 2 px; the widest 12 targets are drawn and the rest are summed into "N others" (a control shows all). The order is by width, so a rank change redraws the slot; only widths animate (CSS transition on `stroke-width`), which works in every browser the page supports, and the transition is off under `prefers-reduced-motion` and on the first draw.

**Colour and text.** The neutral track uses the page's existing track colour; the failed part uses the page's existing "bad" colour plus a diagonal hatch, and always carries its percentage as text, so it survives greyscale and colour-blindness. The table below the drawing (target, answered, share, attempts, failures, failure rate) is the accessible form and is always shown; the SVG has a name and no hover-only content.

**The fragment.** `view=flow&route=<name>&key=<id>&window=1h|24h|7d&perspective=traffic|failures`, parsed by a new `flow-query.ts` in the pattern of `decisions-query.ts`: a fixed list or a name pattern, a value that does not match is dropped, and every value is sent as an encoded query parameter and rendered as a text node. An unknown route falls back to the default and the view says so.

**Refresh.** The same `use-refreshed` rules and period as the other views; the two reads are sequential so the page never holds two slots of the statistics gate at once. A 429 or 503 from the gate is handled by the existing back-off.

## Threat model

Assets: the admin `read` credential held by the page, the gateway's decision statistics (names of routes, targets and keys; counts), and the page's integrity. Actors: a person who sends the operator a link (the fragment is untrusted input), the operator's own configuration (names of routes and targets are shown but are not trusted to be markup-free), and a viewer using assistive technology. Trust boundaries: the URL fragment into the page; the gateway's JSON into the DOM. The view adds no endpoint, no write path and no new data; it adds two reads of an existing endpoint per refresh.

| Threat | Mitigation | Proof |
|---|---|---|
| A crafted link sets `route` or `key` to inject a query parameter or markup | Values are matched against the name pattern or a fixed list and dropped otherwise; sent URL-encoded; shown as text nodes, never as HTML | `flow-query.test.ts` (hostile values dropped), `flow-view.test.tsx` (no markup from a hostile name) |
| A link makes the page call another view's API or read another view's parameters | The view reads only its own parameters; switching views makes no request for the other's data (ADR 0041) | `views.test.ts`, `flow-view.test.tsx` (no decisions or quota request) |
| A route, target or key name from the gateway contains markup | Rendered through Preact text nodes and SVG `<text>`; no `dangerouslySetInnerHTML` anywhere in the view | `flow-view.test.tsx` (a name of `<img onerror=...>` is text) |
| The credential leaks through the URL or the table | Unchanged: it is held by the page only and never written to the fragment; the view shows no credential | `views.test.ts` (existing rule), no new storage |
| A page left open loads the ledger | Visible-only refresh, no overlap, two sequential reads, back-off on the gate's refusal; the stats read is already gated and capped at 50,000 decisions (ADR 0036) | `use-refreshed` tests; the performance task below |
| The drawing implies something the data does not say (a link to the target that answered, a complete picture from a truncated read) | No link is drawn from a failed part; `truncated` is stated; the unit (requests or attempts) is named per perspective | `flow-layout.test.ts`, `flow-view.test.tsx` (truncated and unanswered cases) |
| A reader who cannot see colour or width misses a failing target | The failed part carries a hatch and its percentage; every track is a row of text in the table | `flow-view.test.tsx` (table rows match tracks) |
| A very large pool makes the drawing unreadable or slow | At most 12 tracks plus one summed track; "show all" is the user's choice | `flow-layout.test.ts` (22 targets) |

No threat is left without a mitigation. One residual: the statistics are an aggregate of the newest 50,000 decisions, so on a very busy gateway a 7-day window is really "the newest 50,000"; the view says so when `truncated`.

## Risks / Trade-offs

- [Two heavy reads per refresh instead of one] → The route-list read is the same one the Models view makes; both are sequential and gated; the performance task measures them on the live ledger before release.
- [A route with many targets and thin tracks is hard to read] → Twelve tracks plus "others", a 2 px floor, and the table; widths are honest, not stretched.
- [The Failures trunk (attempts) differs from the Traffic trunk (requests)] → Each perspective labels its unit, and the table shows both.
- [Aggregate-only data cannot show failover paths] → Stated in the proposal and the spec; a later change can add the transition aggregation.

## Migration Plan

UI only. It ships in the next release (the page is embedded in the binary); the gateway needs no configuration, and an older gateway serves the same statistics, so a new page against an old gateway works (version skew is shown by the existing banner). Rollback is the previous release.

## Open Questions

- Should the picker also offer the route list of a key that has traffic on only some routes (it already shows only routes with traffic in the window)? The default is fine; revisit if the list feels long.
