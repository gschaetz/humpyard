# Tasks

## 1. The control

- [ ] 1.1 `ui/src/flow-view.tsx`: the Sort by control (a select of Drawing order and each column, and a direction button worded for the column, hidden while the order is the drawing's), wired to the table's existing sort through a new `onSetSort`; verify with `flow-sort-phone.test.tsx` (each column sorts and starts largest or A to Z first, the direction button reverses and its wording follows the column, Drawing order resets, header and control agree both ways, the drawing, address and reads are unchanged)
- [ ] 1.2 `ui/src/styles.css`: hidden by default, shown at the phone breakpoint; verify with the stylesheet test and by rendering the real component at a 360 px viewport (the control shows and the header row does not)

## 2. Documentation and checks

- [ ] 2.1 `docs/admin-gui.md` (the Flow table paragraph no longer says there is nothing to sort on a phone; the threat model row) and `docs/architecture.md` ("Last updated")
- [ ] 2.2 Check the design's threat model against what was built: each row still true and each named test exists
- [ ] 2.3 Run `scripts/trim-target.sh`, then the gates locally: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated` (no change), `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and `openspec validate add-ui-flow-phone-sort`

## 3. Finish

- [ ] 3.1 Archive with `openspec archive add-ui-flow-phone-sort --yes` in the PR that finishes the last task; the release that ships it is a separate release PR
