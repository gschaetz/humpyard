# Tasks

## 1. Pages (moves first)

- [x] 1.1 `ui/src/config-query.ts`: a `page` (`overview`, `routing`, `providers`, `access`) and a `route` parameter, read against fixed names, serialised only when not the default; verify with `config-query.test.ts` (each page, unknown values dropped, round trip, no effect on the other views' parameters)
- [x] 1.2 `ui/src/config-view.tsx` and new page modules: four pages (selected by `page` in the fragment, by a temporary row of buttons until the navigation group replaces it) that hold today's sections without changing what they show (Overview: the load details and settings; Providers; Access: keys, profiles, actors, admin credentials; Routing: the current targets and routes for now), one read, the draft kept across pages; verify with `config-view.test.tsx` and `config-edit.test.tsx` (every existing assertion still holds, switching pages sends nothing and keeps the draft)
- [x] 1.3 Overview warnings (a provider with no key that targets use, a route with an empty pool) and Providers listing the targets that use each provider, from the same read; verify with `config-pages.test.tsx`

## 2. Navigation

- [x] 2.1 `ui/src/nav.tsx` and `app.tsx`: the left-hand navigation (Observe and Route groups, Config's four pages as children, current marked, collapse and group disclosure with `aria-expanded`, a drawer with a menu button below the breakpoint closed by choosing, the button or Escape and returning focus), replacing the row of tabs and keeping the fragment as it is; verify with `app.test.tsx` (every existing view test still reaches its view, current marking, collapse and expand, drawer open and close, keyboard operation, state not kept across a remount)
- [x] 2.2 `ui/src/styles.css`: the sidebar, its collapsed state and the drawer, legible in light and dark; the render at desktop and 360 px widths with the navigation open, collapsed and as a drawer was not measured here (the extension's navigation is refused by the page's cross-site guard); the reader checks it on the local stack

## 3. Routing

- [x] 3.1 Routing as a route list and the selected route's detail (pool or own list, left out, targets with source, class, strengths, quality, endpoints and the edit controls with their pending marks), the all-targets table and its filter below; the `route` parameter selects and an unlisted route is ignored; verify with `config-pages.test.tsx` (selecting, linking, unknown route, a pool route's note, a non-editable target's reason)
- [x] 3.2 `ui/src/styles.css`: the route list and detail, stacked at 360 px; the render at desktop and 360 px widths was not measured here (the extension's navigation is refused by the page's cross-site guard); the reader checks it on the local stack

## 4. Check and Export

- [x] 4.1 `ui/src/config-export.ts`: the typed edits as TOML text (quoted keys, escaped strings, deletions as comments, a header comment with the fingerprint); verify with `config-export.test.ts` (each edit kind, a route's whole list, hostile names with quotes, newlines, brackets and unicode line separators, checked line by line against a strict grammar in the test, since no TOML parser is a dependency)
- [x] 4.2 `ui/src/config-edit.tsx`: the draft bar on every page with Check and Discard, Check replacing Review (no diff, "this loads" or the gateway's words, stale fingerprint re-read, a changed draft or fingerprint discards the check), Export offered only for a current check with Copy (failure said) and Download (fixed name, `text/plain`), Apply and the write call removed; verify with `config-edit.test.tsx` (each spec scenario, no `writeConfig` call in any flow, Export absent without a current check)

## 5. Documentation and checks

- [x] 5.1 `docs/admin-gui.md` (the navigation, the pages, Check and Export, how to use the export, that Apply is no longer in the page and the write endpoint remains), `docs/threat-model.md` (the export row), `docs/architecture.md` ("Last updated"), `docs/performance.md` (UI only, nothing measured); the roadmap row when it ships
- [x] 5.2 Check the design's threat model against what was built: each row still true and each named test exists
- [x] 5.3 Run `scripts/trim-target.sh`, then the gates: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` (one run at a time), and `openspec validate add-ui-config-pages-export` (the code was last gated in full locally in the Check and Export PR; this final PR changes only documentation and the OpenSpec files, so its gates are CI's)

## 6. Finish

- [x] 6.1 Archive with `openspec archive add-ui-config-pages-export --yes` in the PR that finishes the last task; the release that ships it is separate
