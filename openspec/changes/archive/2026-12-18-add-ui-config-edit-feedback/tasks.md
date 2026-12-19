# Tasks

## 1. The draft's lines for a route or target

- [x] 1.1 `ui/src/config-edit-model.ts`: the draft's lines for a route's target (`pendingForRoute`) and for a target (`pendingForTarget`), and `dropIntent`; verify with `config-edit-model.test.ts` (lookups, drop removes only that line)

## 2. The controls

- [x] 2.1 `ui/src/config-edit.tsx`, `config-view.tsx`: a route's list marks targets to be removed and to be added with Undo; a target's Edit area lists its pending strengths, quality and removal in words with Undo, with a count in the summary and a mark on the row; a polite status line beside the controls naming the last choice and the draft's size; verify with `config-edit.test.tsx` (each scenario of the spec, Undo sends no request, hostile names are text, marks follow the draft after Drop in the panel)
- [x] 2.2 `ui/src/styles.css`: the strike and the marks, legible in light and dark (the render at desktop and 360 px widths was not measured here: the extension's navigation is refused by the page's cross-site guard, so the reader checks it on the local stack)

## 3. Documentation and checks

- [x] 3.1 `docs/admin-gui.md` (what a pending change looks like), `docs/architecture.md`, `docs/performance.md` (UI only, nothing measured); the roadmap row when it ships
- [x] 3.2 Check the design's threat model against what was built
- [x] 3.3 Run `scripts/trim-target.sh`, then the gates: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` (one run at a time), and `openspec validate add-ui-config-edit-feedback`

## 4. Finish

- [x] 4.1 Archive with `openspec archive add-ui-config-edit-feedback --yes` in the PR that finishes the last task
