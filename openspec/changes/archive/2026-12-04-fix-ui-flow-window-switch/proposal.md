# Proposal

## Why

Changing the Flow view's window from 24 hours to 7 days looked like data going missing. It was not: every target in the 24 hour figures is in the 7 day figures with at least the same counts. The view draws "the busiest route" by default, and the busiest route is not the same in every window (at 24 hours `deep-thinker-public`, at 7 days `fast-thinker-paid`), so choosing a window swapped the whole picture for a different route with different targets. Separately, while the new window's read was outstanding the page kept the old figures under a header that already named the new window.

## What Changes

- Choosing a window or a key keeps the route being shown. "Busiest" is only the first pick: once a route is on the page, it stays until the user chooses another.
- The figures are named for the window and key they were read for. While a newer read is outstanding the page says what it is waiting for and marks the figures as the earlier read, instead of labelling them with the new window.
- A route name is written into the address only when the address would read it back.

UI only: no gateway, API or configuration change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: the Flow view's route choice survives a change of window or key, and its figures are labelled for the read they came from.

## Impact

- Code: `ui/src/flow-view.tsx`, `ui/src/flow-data.ts` and their tests. Needs a release to ship (the page is embedded in the binary).
- Docs: `docs/admin-gui.md`.
