# Proposal

## Why

The Flow view shows that a track is red (a provider's key rejected, a target failing 90% of the time) but not why. The evidence is in the decision log: each failed attempt carries the provider's own message. Today the operator has to leave the view, open Decisions and work out the filters by hand. Opening the decisions behind a track, one click from the picture, turns the Flow view from "something is wrong here" into "this is what went wrong". Finding the worst track among many is also easier in the table sorted by failure rate than by reading widths.

## What Changes

- A track in the Flow view can be **selected**: by clicking it in the drawing, or by a real button in its table row, which is the keyboard and screen-reader route (the drawing is an image to assistive technology). The selection is kept in the fragment as `pick` (the track's name) and can be cleared.
- With a track selected, the page shows that track's **most recent decisions** below the flow: the route and key the view is showing, the window it is showing, and only the decisions in which the picked target, endpoint or provider took part (served the request or was attempted). The list reuses the Decisions view's table and its row detail link.
- The decisions are read **only when a track is selected**, with one read of the existing `GET /admin/v1/decisions`, filtered by the route, the key and the window (`since_ms`); the track itself is matched in the page against each decision's served target and attempts (the endpoint has no target, endpoint or provider filter).
- The selection is cleared when the route, the grouping, the window or the key changes, and a `pick` that names no track on the page is dropped with a note.
- The "N others" track cannot be selected (it is not one name).
- The Flow view's table can be **sorted** by any of its columns (the Models table already can). The sort orders the table only: the drawing keeps its order, which is traffic, and its 12-track cap is chosen before any sort. In the Provider grouping the providers are sorted and each keeps its endpoints beneath it. The sort is a reading preference and is not kept in the address.

**No gateway, API or configuration change.** UI only.

Out of scope, with reasons:

- **A server-side target, endpoint or provider filter on decisions.** It would make the list exact for a quiet track on a busy route (see the design's risks) but is an API, OpenAPI and ADR 0035 change; a possible follow-up once this shows whether it is needed.
- **p90 or other latency figures on the tracks.** The statistics groups carry no latency; that needs a statistics API change and is its own proposal.
- **Links from a failing track to the one that answered next.** Not recorded in the statistics, as in `add-ui-flow-view`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: the Flow view gains a selectable track and the decisions behind it.

## Impact

- Code: `ui/src/flow-query.ts` (`pick`), a table sort for the Flow table (reusing the Models table's sort headers where they fit), `flow-view.tsx`, a new `flow-decisions.ts` (matching) and a small view for the list, shared rows from `decisions-view.tsx`, and their tests. Needs a release to ship (the page is embedded in the binary).
- Docs: `docs/admin-gui.md` (the Flow view section and its threat model check), `docs/architecture.md`, `docs/roadmap.md`, `docs/performance.md`.
- Gateway: none. It reads `GET /admin/v1/decisions`, which the Decisions view already reads, with the `read` scope.
