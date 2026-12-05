# Design

## Context

The Flow view (`add-ui-flow-view`) keeps its query (route, key, window, perspective) in the URL fragment. A route of `""` means "the busiest in the window", which the loader resolves on every read. The view's header used the query's window, and the figures it held belonged to whatever read had last finished. See proposal.md.

## Decisions

**Pin the route at the moment the window or key changes.** When the query's route is empty and a route is on the page, a change of window or key also sets the route to the one shown, so the address names it and the next read asks for it. A route that is not in the new window falls back to the busiest with the existing note. The alternative, resolving "busiest" once on first load and never again, was rejected because a link without a route would then depend on when it was opened; leaving the query as it is keeps links meaning "busiest" until the user changes something.

**Carry the read's own window and key in the data.** `FlowData` records the window and key it was read for; the header and the "no requests in the last …" note use those, not the query's. The page compares them with the query to know a newer read is pending and says so, and dims the figures as it already does for a failed refresh.

**Only pin a name the address reads back.** The route comes from the gateway, not from the fragment, but what is written to the fragment must survive `parseFlow`, which drops anything outside the name pattern. A name that does not match is not pinned (the view keeps asking for the busiest).

## Threat model

No new trust boundary: the route name already came from the gateway and was rendered as text, and the address already carried a `route` value read against the name pattern. The one new write to the address is guarded by that same pattern.

| Threat | Mitigation | Proof |
|---|---|---|
| A route name from the gateway puts something unparseable or hostile in the address | pinned only when it matches the name pattern; sent URL-encoded; shown as text | `flow-view.test.tsx` (`does not write a route name into the address that the address would not read back`) |

## Risks / Trade-offs

- [A user who wanted the new window's busiest route has to choose it] → The route picker is on the page and lists the routes of the window.
- [The picker lists routes of the window read last, so a route that exists only in the new window is missing until the read lands] → It is shown as soon as the read returns.

## Migration Plan

UI only; ships with the next release. Rollback is the previous release.
