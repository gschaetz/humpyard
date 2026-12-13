# Tasks

## 1. The client and the draft

- [ ] 1.1 `ui/src/api/client.ts`: `patchConfig(fingerprint, edits)` and `writeConfig(fingerprint, edits)` (POST, JSON bodies), typed from the generated schema; verify with `client.test.ts` (paths, methods, bodies, errors as `ApiError` carrying the gateway's message and the current fingerprint on a 409)
- [ ] 1.2 `ui/src/config-edit-model.ts`: the intents (add or remove a route's target, set a target's strengths, set or clear its quality, remove a target), their words, and the folding of intents into typed edits (one whole-list edit per route, an empty strengths list as remove), refusing more than 64 edits and a strength outside the gateway's form; verify with `config-edit-model.test.ts` (each intent's edit, two intents on one route fold, dropping a line, the limits)

## 2. The Config view

- [ ] 2.1 `ui/src/config-edit.tsx` and `config-view.tsx`: the controls only for a principal with `config` and only for a file route with its own `targets` and a file target (the reasons shown otherwise, a pool route's note), the draft in words with drop and discard, nothing sent while drafting; verify with `config-edit.test.tsx` (read-only shows one line and no control, generated and pool cases, draft lines)
- [ ] 2.2 Review: one `patchConfig` per press with the viewed fingerprint, the diff and new fingerprint shown as text, a refusal shown with no diff, "changes nothing" said, a 409 or a changed fingerprint discarding the review and keeping the intents, any draft change discarding the review; verify with tests for each
- [ ] 2.3 Apply: shown only with `allow_config_writes` and `config_write` and a current review, the tick, one `writeConfig` per press, the outcome (`reloaded`, `reload`) and the re-read; the explanatory line otherwise and never a write call; verify with tests (off, scope missing, on and applied once, refused as read-only, stale)
- [ ] 2.4 Render the real view with live-like data at desktop and 360 px widths, with a draft, a review and a refusal, and check 0 overflowing elements

## 3. Documentation, guards and checks

- [ ] 3.1 `docs/admin-gui.md` (editing from the page, what applies where, the credentials involved, the threat rows), `docs/threat-model.md`, `docs/architecture.md` ("Last updated"), `docs/performance.md` (UI only, no gateway change: say so, with `scripts/select-checks.py`'s answer, and run the checks it names), and the row for the release in `docs/roadmap.md` when it ships
- [ ] 3.2 Check the design's threat model against what was built: each row still true and each named test exists
- [ ] 3.3 Run `scripts/trim-target.sh`, then the gates locally: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and `openspec validate add-ui-config-edit`

## 4. Finish

- [ ] 4.1 Archive with `openspec archive add-ui-config-edit --yes` in the PR that finishes the last task; the release that ships it is separate
