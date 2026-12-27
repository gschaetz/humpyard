# Tasks

## 1. The removal carries its routes

- [x] 1.1 `ui/src/config-edit-model.ts`: `remove_target` gains an optional `with`; `addIntent` for a removal from the file adds a removal from each route that lists its own targets and lists the target (not twice, and a line the reader chose separately is kept and not adopted); `dropIntent` of that removal drops the lines it added; choosing the same route removal later clears `with`; a helper lists the routes (own lists and pool routes) that include a target; verify with `config-edit-model.test.ts` (cascade, no duplicate, undo takes only its lines, a separate line stays, a pool route is named and not edited, `toEdits` merges the route lists per route)
- [x] 1.2 `ui/src/config-edit.tsx` and `config-view.tsx`: the target's edit area says which routes list it before the removal is chosen, and the status line says what the removal added; verify with `config-edit.test.tsx` (the notice before, the lines after, undo)

## 2. The automatic check

- [x] 2.1 A hook (`ui/src/use-draft-check.ts`) with the states idle, waiting, checking, loads and refused, a pause before sending, one request in flight, a minimum interval, nothing while the page is hidden, nothing after a refusal until the key changes, a sequence number that drops an answer for an old key, the existing 401 and stale-fingerprint handling, and `checkAgain`; verify with `config-check.test.tsx` using fake timers (a burst sends one request, a late answer is dropped and the current draft is checked next, a refusal sends nothing more, a hidden page sends nothing and resumes, an empty or over-limit draft sends nothing, a 401 calls `onRefused`)
- [x] 2.2 `ui/src/config-edit-model.ts` and `config-edit.tsx`: `explainRefusal` from the gateway's message, the draft and the page's read (only names the draft touches, every route that still lists a removed target, the lines to mark), shown beside the gateway's message with the lines marked; verify with `config-edit-model.test.ts` and `config-edit.test.tsx` (the `free-fast` case with two routes, a name the draft does not touch adds nothing, hostile names shown as text)

## 3. The Changes bar

- [x] 3.1 `ui/src/config-edit.tsx`, `config-view.tsx`, `styles.css`: `DraftBar` on every Config page, sticky, with the count, a polite live state, Export (the TOML, Copy and Download in the bar, only for a current successful check with a change), Check again, and Discard; `DraftLines` on the Routing page; no bar for an empty draft and one line saying where to start; the Check button and its stale notice removed; verify with `config-edit.test.tsx` and `config-pages.test.tsx` (each spec scenario, the bar on another page, Export absent for a refused or stale result, no `writeConfig` call in any flow, text shown as text); the render at desktop and 360 px was not measured by the extension (its navigation is refused by the page's cross-site guard), so the reader checks it on the local stack

## 4. Measure, document, finish

- [ ] 4.1 Measure the cost of one patch against a running gateway and the effect on request p99 of a loop of patches at the page's worst rate (one every 2 s), by the method in `docs/fitness-functions.md`, and record it in `docs/performance.md`; if it moves p99, change the interval or the design before release
- [ ] 4.2 `docs/admin-gui.md` (the automatic check, the bar, the explanation, the cascade, what the page sends and when), `docs/threat-model.md` (the request-rate row and the draft-sent-without-a-button row), `docs/architecture.md` ("Last updated"); the roadmap row when it ships
- [ ] 4.3 Check the design's threat model against what was built: each row still true and each named test exists
- [ ] 4.4 Run `scripts/trim-target.sh`, then the gates: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated`, `npm run audit`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` (one run at a time, niced), and `openspec validate add-ui-config-draft-flow`
- [ ] 4.5 Archive with `openspec archive add-ui-config-draft-flow --yes` in the PR that finishes the last task; the release that ships it is separate
