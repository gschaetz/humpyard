# Tasks

## 1. Reading the response and the fragment

- [x] 1.1 `ui/src/config-model.ts`: a tolerant reading of `GET /admin/v1/config` into typed values (loaded, settings, providers, targets with source, routes with resolved members and left-out reasons, keys, profiles, actors, admin credentials), every field optional and a wrong type absent; verify with `config-model.test.ts` (a full response, a sparse one, wrong types, extra fields ignored, a route with no `resolved`)
- [x] 1.2 `ui/src/api/client.ts`: a `configuration()` read of the whole `GET /admin/v1/config` response, leaving `config()` as it is; verify with `client.test.ts` (the path, no query, an `ApiError` for a refusal)
- [x] 1.3 `ui/src/config-query.ts`: the fragment (`q` against a 64-character pattern, `source` against a fixed list, `zone`), defaults left out when written; verify with `config-query.test.ts` (reads, defaults, hostile and over-long values dropped, another view's parameters ignored, round trip)
- [x] 1.4 `ui/src/views.ts` and `app.tsx`: the `config` view and its tab; verify with `views.test.ts` and `app.test.tsx` (the tab, the view chosen by the address, nothing read until opened)

## 2. The view

- [x] 2.1 `ui/src/config-view.tsx`: the Loaded section (fingerprint, load time, settings, config writes), the reload notice, and the Providers section (a key is "set", header names only); verify with `config-view.test.tsx`
- [x] 2.2 The Targets section: count per source, the text and source filters kept in the address and applied in the page, provenance in words with a link to Overrides for `override`; verify with tests (counts add up, each filter, both together, nothing sent to the gateway)
- [x] 2.3 The Routes section: each route's type and source, opening one shows its resolved members and the left-out targets with reasons, a route with no `resolved` says so; verify with tests
- [x] 2.4 Keys, profiles, actors and admin credentials: limits and routes beside each id, credentials by id, scopes and expiry; verify with tests including a response with a secret-looking value in a field the page does not read (it is not shown) and hostile strings as text
- [x] 2.5 Refresh and failure: the shared rules, a failed read keeps the last view marked out of date, a refusal returns to sign-in; `ui/src/overrides-view.tsx`: the shortened empty-state sentence; verify with tests (hidden page, no overlap, refusal; the new Overrides sentence and its old one gone) and by rendering the real component with live-like data at desktop and 360 px widths

## 3. Documentation, guards and checks

- [x] 3.1 `docs/admin-gui.md`: the Config view section, the view list at the top, the Overrides wording and the threat model rows
- [x] 3.2 `docs/architecture.md` ("Last updated" and the GUI row) and `docs/performance.md` (no new load class: say so)
- [x] 3.3 Check the design's threat model against what was built: each row still true and each named test exists
- [x] 3.4 Run `scripts/trim-target.sh`, then the gates locally: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated` (no change), `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and `openspec validate add-ui-config-view`

## 4. Finish

- [x] 4.1 Archive with `openspec archive add-ui-config-view --yes` in the PR that finishes the last task; the release that ships it is a separate release PR
