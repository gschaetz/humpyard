# Tasks

## 1. Shared rows and the parameter

- [ ] 1.1 Move the Decisions view's row and time formatting into an exported component used by both views, with no change to the Decisions view; verify with the existing `decisions-view.test.tsx` unchanged and passing
- [ ] 1.2 `ui/src/flow-query.ts`: the `pick` parameter (name pattern, `/` encoded for endpoint names, dropped when it does not match, left out when empty); verify with `flow-query.test.ts` (reads, round trip for a `provider/model` name, a hostile or over-long value dropped)
- [ ] 1.3 `ui/src/flow-decisions.ts`: a pure match of decisions to a pick by grouping (served or any attempt; target, `provider/model`, provider) with matched and read counts; verify with `flow-decisions.test.ts` (served only, attempted only, both, none, a provider whose name is a prefix of another, a model id containing `/`)

## 2. The view

- [ ] 2.1 `ui/src/flow-view.tsx`: buttons on selectable tracks and table rows (none on "N others" or a name outside the pattern), keyboard operable, a clear control, `pick` cleared on a change of route, grouping, window or key, a pick naming no track dropped with a note; verify with `flow-view.test.tsx`
- [ ] 2.2 The decisions read, only when a track is selected: route, key and window from the view, limit 500, its own `useRefreshed` with the same refresh rules; verify with tests (no read without a pick, none for an unknown pick, one read on selecting, hidden page and refusal behave as for the statistics)
- [ ] 2.3 The list below the flow: matched out of read, the "newest decisions only" note when the limit was hit with a link to the Decisions view, the "none of the newest decisions" empty state, a failure message shown as text, phone layout; verify with tests and by rendering the real component with live data at desktop and 360 px widths
- [ ] 2.4 Hostile and edge cases: a hostile track name and failure message are text; a read that fails shows the error and leaves the flow; a decision with no attempts and no `served`; verify with tests

- [ ] 2.5 The Flow table's sort: sortable headers (buttons with `aria-sort`, keyboard operable), the drawing untouched, providers sorted with their endpoints beneath them, the note about the drawing's order, state kept out of the address; verify with `flow-view.test.tsx` (each column both ways, the drawing unchanged, members stay under their provider, no request made, no fragment change) and a pure sort test

## 3. Documentation, guards and checks

- [ ] 3.1 `docs/admin-gui.md`: the selectable track, what the list covers and does not, and the new rows in the "Flow view" threat model check
- [ ] 3.2 `docs/architecture.md` (the GUI row, "Last updated") and `docs/roadmap.md`
- [ ] 3.3 Check the design's threat model against what was built: each row still true and each named test exists
- [ ] 3.4 Performance (ADR 0036): time `GET /admin/v1/decisions` at limit 500 for a busy route over 7 days on the live ledger and record it in `docs/performance.md`; run the checks `scripts/select-checks.py` names
- [ ] 3.5 Run the gates locally: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated` (no change), `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and `openspec validate add-ui-flow-drilldown`

## 4. Finish

- [ ] 4.1 Archive with `openspec archive add-ui-flow-drilldown --yes` in the PR that finishes the last task; the release that ships it is a separate release PR
