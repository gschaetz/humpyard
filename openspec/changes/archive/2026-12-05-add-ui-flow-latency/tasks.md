# Tasks

## 1. The figure

- [x] 1.1 `ui/src/flow-group.ts`: carry `p90` and `p90Bound` on `FlowGroup`; a provider's p90 is the highest non-null p90 of its endpoints, flagged as a bound, and none when all are null; verify with `flow-group.test.ts` (a target's p90, a provider's maximum and flag, all null, a null among numbers, never a sum or an average)
- [x] 1.2 `ui/src/flow-layout.ts`: carry both on a `Track`, and on the summed "N others" track as the same upper bound, none on the "answered by no target" track; verify with `flow-layout.test.ts`
- [x] 1.3 `ui/src/flow-sort.ts`: a `p90` key, largest first on the first press, rows without a figure last either way; verify with `flow-sort.test.ts`

## 2. The view

- [x] 2.1 `ui/src/flow-view.tsx`: the label's detail line and a sortable p90 column in the table (dash when none, "at most" for a bound, members' own p90 under a provider), phone cells labelled; verify with `flow-view.test.tsx` (target, endpoint and provider wording, a track with no answers shows no figure, sorting by p90 leaves the drawing alone, no new request)
- [x] 2.2 Render the real component with live statistics at desktop and 360 px widths and check the label fits and the table does not overflow

## 3. Documentation, guards and checks

- [x] 3.1 `docs/admin-gui.md`: the p90 on the Flow view, what it is over (the route's answer calls in the window), why a provider's is an upper bound, and the new rows in the "Flow view" threat model check
- [x] 3.2 `docs/architecture.md` ("Last updated") and `docs/performance.md` (no new read: say so, with the check selector's answer)
- [x] 3.3 Check the design's threat model against what was built: each row still true and each named test exists
- [x] 3.4 Run the gates locally: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated` (no change), `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and `openspec validate add-ui-flow-latency`

## 4. Finish

- [x] 4.1 Archive with `openspec archive add-ui-flow-latency --yes` in the PR that finishes the last task; the release that ships it is a separate release PR
