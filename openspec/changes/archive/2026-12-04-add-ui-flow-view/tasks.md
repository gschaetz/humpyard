# Tasks

## 1. The fragment and the layout (pure code)

- [x] 1.1 `ui/src/flow-query.ts`: parse `route`, `key`, `window` and `perspective` from the fragment against the name pattern and fixed lists, defaults (24h, Traffic), drop what does not match; verify with `flow-query.test.ts` (valid values, hostile and oversized values dropped, defaults, another view's parameters ignored)
- [x] 1.2 `ui/src/flow-layout.ts`: statistics and a perspective to tracks (rank, pixel width scaled to the trunk, the 2 px floor, the failed part, the unanswered track, the 12-track cap and the "N others" sum, per-perspective units); verify with `flow-layout.test.ts` (widths proportional, `trunk - sum(answered)` is the unanswered track, a target with 5 failed attempts of 5 is all failed part, 22 targets give 12 plus "10 others", a tiny share is still visible)

## 2. Data

- [x] 2.1 Add `flow` to `VIEWS` and its label in `ui/src/views.ts`; verify with `views.test.ts` (`#view=flow` opens it, unknown values still open Models, other views' parameters ignored)
- [x] 2.2 The loader: two sequential reads of `/admin/v1/stats` (`group_by=route`, then `route=R&group_by=target`) with the typed client, through `use-refreshed`; verify with a test using `fixtures.ts` (a hidden page makes no request, no overlap, a refused credential returns to sign-in, switching to another view requests nothing for this one)

## 3. The view

- [x] 3.1 `ui/src/flow-view.tsx`: the controls (route, key, window, perspective), the SVG drawn like the mark (trunk, switch, curves, rings), the hatch and percentage on the failed part, the "show all" control; verify with `flow-view.test.tsx` (the trunk and track labels, perspective switch changes widths, the failed part is hatched and labelled)
- [x] 3.2 The table and accessible name: one row per drawn track with answered, share, attempts, failures, failure rate; verify that the rows match the tracks and that nothing is hover-only
- [x] 3.3 Smooth width changes (`stroke-width` transition) off for `prefers-reduced-motion` and on the first draw; verify in `flow-view.test.tsx` (the class or style is absent under reduced motion)
- [x] 3.4 Empty and partial states: no traffic (offer a longer window), `truncated` note, an unknown route falls back and says so, the `humpyard up` hint; verify with tests for each and a hostile route name rendered as text
- [x] 3.5 Phone layout at 360 px (drawing scales, table reflows, no sideways scroll); verify with the existing narrow-screen test pattern and by looking at it in a browser

## 4. Documentation, guards and checks

- [x] 4.1 `docs/admin-gui.md`: a Flow view section (what the tracks mean, the two perspectives, the controls, what it does not show) and its entry under "Threat model check"; `docs/threat-model.md` gets a row if the GUI's boundaries changed
- [x] 4.2 `docs/architecture.md` (the GUI row, the operator-surface diagram if it lists views, "Last updated") and `docs/roadmap.md`; verify the diagrams still match the code
- [x] 4.3 Check the design's threat model against what was built: each row still true and each named test exists
- [x] 4.4 Performance (ADR 0036): time the two reads on the live ledger at 1h, 24h and 7d and record the figures in `docs/performance.md`; run the checks `scripts/select-checks.py` names for the changed files
- [x] 4.5 Run the gates locally: `npm run lint`, `npm test`, `npm run build` (and `npm run check:generated`, which must show no change), `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and `openspec validate add-ui-flow-view`

## 5. Finish

- [x] 5.1 Archive with `openspec archive add-ui-flow-view --yes` in the PR that finishes the last task; the release that ships the page is a separate release PR
