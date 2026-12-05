# Tasks

## 1. The parameter and the pure code

- [ ] 1.1 `ui/src/flow-query.ts`: the `by` parameter (target, endpoint, provider; default target; labels; left out of the fragment when default); verify with `flow-query.test.ts` (reads, defaults, a hostile or unknown value dropped, written only when not the default)
- [ ] 1.2 `ui/src/flow-group.ts`: endpoint groups to provider groups by the part before the first `/` (a name with no `/` is its own provider), summing answered, attempts and failures, keeping the members; verify with `flow-group.test.ts` (a provider's figures equal the sum of its endpoints', `requests` is never summed, a model id containing `/`, ordering, 17 dead endpoints become one provider)
- [ ] 1.3 `ui/src/flow-layout.ts`: take `FlowGroup`, carry each target track's members, and name the grouping's noun; verify the existing `flow-layout.test.ts` pass unchanged in behaviour and add cases for members and for an `others` track

## 2. Data

- [ ] 2.1 `ui/src/flow-data.ts` and the refresh key: Target reads `group_by=target`; Endpoint and Provider read `group_by=endpoint`; `FlowData` records the grouping read, and the key uses it so Endpoint and Provider share one read; verify with `flow-data.test.ts` (the `group_by` sent for each grouping, no second read when switching between Endpoint and Provider)

## 3. The view

- [ ] 3.1 `ui/src/flow-view.tsx`: the Group by control, the route pinned on a change of grouping, the words following the grouping (table heading, "N other …", the took-part-but-answered-nothing note, the accessible name); verify with `flow-view.test.tsx`
- [ ] 3.2 The table's member rows under each provider (indented, model part of the name, same columns), stacking on a phone; verify with a test (members add up to the provider's row) and by rendering the real component with live statistics at desktop and 360 px widths
- [ ] 3.3 Hostile and edge cases: a hostile provider or endpoint name is text; an endpoint name with no `/`; an empty route; verify with tests

## 4. Documentation, guards and checks

- [ ] 4.1 `docs/admin-gui.md`: the Group by control in the Flow view section, what Provider sums and what it does not, and the new row set in the "Flow view" threat model check
- [ ] 4.2 `docs/architecture.md` (the GUI row, "Last updated") and `docs/roadmap.md`
- [ ] 4.3 Check the design's threat model against what was built: each row still true and each named test exists
- [ ] 4.4 Performance (ADR 0036): time `group_by=endpoint` for a route at 1h, 24h and 7d on the live ledger and record it in `docs/performance.md`; run the checks `scripts/select-checks.py` names
- [ ] 4.5 Run the gates locally: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated` (no change), `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and `openspec validate add-ui-flow-grouping`

## 5. Finish

- [ ] 5.1 Archive with `openspec archive add-ui-flow-grouping --yes` in the PR that finishes the last task; the release that ships it is a separate release PR
