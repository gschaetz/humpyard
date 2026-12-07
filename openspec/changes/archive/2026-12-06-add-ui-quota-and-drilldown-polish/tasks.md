# Tasks

## 1. Quota view

- [x] 1.1 `ui/src/quota-view.tsx`: the line saying how often the gateway re-reads each provider (the API's `poll_secs`, seconds or whole minutes, nothing when absent) and that Refresh re-reads the gateway's snapshot, the page's own read time, and each provider's snapshot time from `fetched_at_ms` in the chosen zone; verify with `quota-view.test.tsx` (the wording with `poll_secs` 60 and 90 and absent, a refresh within the interval leaves the snapshot time and moves the read time, a new snapshot moves both, an unknown provider shows no snapshot time)

## 2. Flow decisions list

- [x] 2.1 `ui/src/flow-decisions.ts`: `pickKind(by, pick)`, the per-attempt rule `attemptOn` shared with `tookPart`, and `failuresOf(decision, kind, pick)` returning one line per failed attempt on the track; verify with `flow-decisions.test.ts` (the kind for each grouping and a `/`, a decision with failures on two tracks, a successful attempt is no failure, a missing message, odd shapes)
- [x] 2.2 `ui/src/decision-rows.tsx`: an optional `note` for `DecisionsTable`, written as text in a row under the decision; the Decisions view unchanged; verify with `decisions-view.test.tsx` passing untouched and a test for the note
- [x] 2.3 `ui/src/flow-view.tsx`: pass `failuresOf` as the note, mark the new rows for the phone layout; verify with `flow-drilldown.test.tsx` (a retired-model message under its decision, a served-without-failing decision shows none, a hostile message is text) and by rendering the real component with live-like data at desktop and 360 px

## 3. Flow `pick`

- [x] 3.1 `ui/src/flow-view.tsx`: a `pick` that names no track is cleared from the address once the figures are in and its name is kept to say so until dismissed, with no decisions read; verify with `flow-drilldown.test.tsx` (address cleared, note shown and dismissed, nothing read)
- [x] 3.2 `ui/src/flow-view.tsx` and `flow-decisions.ts`: a button on a member row under the Provider grouping, a `pick` with a `/` under that grouping being an endpoint, and a pick valid when it is a track or a member; verify with `flow-drilldown.test.tsx` (one endpoint's decisions exclude the provider's others, the provider still selects all, a member name not under the provider is dropped)

## 4. Documentation, guards and checks

- [x] 4.1 `docs/admin-gui.md`: the Quota wording, the inline failures, the dropped pick and the endpoint selection, the provider-id-with-`/` risk restated, and the new rows in the threat model checks
- [x] 4.2 `docs/architecture.md` ("Last updated") and `docs/performance.md` (no new read: say so)
- [x] 4.3 Check the design's threat model against what was built: each row still true and each named test exists
- [x] 4.4 Run the gates locally: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated` (no change), `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and `openspec validate add-ui-quota-and-drilldown-polish`

## 5. Finish

- [x] 5.1 Archive with `openspec archive add-ui-quota-and-drilldown-polish --yes` in the PR that finishes the last task; the release that ships it is a separate release PR
