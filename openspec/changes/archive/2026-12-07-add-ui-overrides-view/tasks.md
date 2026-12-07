# Tasks

## 1. The client and the fragment

- [x] 1.1 `ui/src/api/client.ts`: an `overrides(history, options)` read of `GET /admin/v1/overrides` (adding `history=true` only when asked), typed from the generated schema; verify with `client.test.ts` (the path and query sent with and without history, a 409 and a 404 as `ApiError`)
- [x] 1.2 `ui/src/overrides-query.ts`: the fragment (`history` as `1` or absent, `zone`), read against fixed lists, defaults left out when written; verify with `overrides-query.test.ts` (reads, defaults, hostile values dropped, another view's parameters ignored, round trip)
- [x] 1.3 `ui/src/views.ts` and `app.tsx`: the `overrides` view and its tab; verify with `views.test.ts` and `app.test.tsx` (the tab, the view chosen by the address, another view's parameters not read)

## 2. The view

- [x] 2.1 `ui/src/overrides-view.tsx`: the table of overrides in force (what it does in words and the kind as written, subject and a pin's route, reason, who, when made, when it ends as a time and time left, stale marked), the fails-closed line, the empty state with its no-ledger sentence; verify with `overrides-view.test.tsx` (each kind, a pin with its route, stale, time left computed from `expires_ms` and the read time, empty (and its no-ledger sentence), hostile strings are text)
- [x] 2.2 The history switch: adds `history=true`, lists ended overrides apart from the ones in force with status and end time, kept in the address; verify with tests (the request sent with and without, the two lists, the switch in the address)
- [x] 2.3 Refresh and failure: the shared refresh rules, a failed read keeps the last list marked out of date, a refusal returns to sign-in; verify with tests (hidden page reads nothing, no overlap, refusal) and by rendering the real component with live-like data at desktop and 360 px widths

## 3. Documentation, guards and checks

- [x] 3.1 `docs/admin-gui.md`: the Overrides view section, the view list at the top, and its rows in the threat model checks
- [x] 3.2 `docs/architecture.md` ("Last updated" and the GUI row) and `docs/performance.md` (no new load class: say so)
- [x] 3.3 Check the design's threat model against what was built: each row still true and each named test exists
- [x] 3.4 Run the gates locally: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated` (no change), `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and `openspec validate add-ui-overrides-view`

## 4. Finish

- [x] 4.1 Archive with `openspec archive add-ui-overrides-view --yes` in the PR that finishes the last task; the release that ships it is a separate release PR
