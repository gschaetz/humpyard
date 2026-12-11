# Tasks

## 1. The gateway preview

- [x] 1.1 `src/server/overrides.rs`: `preview_core`, sharing `check_subject` and the kind parsing with create, applying the proposed override together with those in force through the planner's removal rule over each route's class-allowed targets, answering the routes it changes (before, after, removed, empty), `leaves_empty` and the note; refused as create is (400 codes, 409 without a ledger); stores and audits nothing; verify with `tests/admin_overrides_preview.rs` (a drain that empties a route, one that leaves a target, overrides in force counted, an unchanged route unlisted, a route already empty not named, each create refusal reproduced, nothing stored and the active-overrides gauge unchanged)
- [x] 1.2 `src/server/admin.rs`: `POST /admin/v1/overrides/preview` with the `read` scope, `docs/openapi/admin-v1.json` (the path and an `OverridePreview` schema), and the contract checks; verify with the scope test (a credential without `read` is refused), the OpenAPI contract test, and a test that a preview agrees with `explain` after the override is actually created (the targets it said it would remove are the ones `explain` reports as overridden)

## 2. The client and the form

- [x] 2.1 `ui/src/api/client.ts`: `previewOverride`, `createOverride` and `endOverride` (POST preview, POST create, DELETE), typed from the generated schema, JSON bodies only; verify with `client.test.ts` (paths, methods, bodies, errors as `ApiError` carrying the gateway's message)
- [x] 2.2 `ui/src/override-form.tsx`: the add form (kind, subject from the configuration, a pin's route then target, a required reason, a duration), the preview read on every complete change and discarded on any change, the plain-words list of routes that would be left empty, the tick that enables Create, Create refusing without a current preview, a gateway refusal shown; verify with `overrides-actions.test.tsx` (each rule above, a stale preview never confirmable, a failed preview disables Create and says why, hostile strings are text)
- [x] 2.3 `ui/src/overrides-view.tsx`: the controls shown only when the credential holds `overrides` (from the principal the app holds), the line saying a credential with the `overrides` scope is needed otherwise, End with one confirming press and Cancel that sends nothing, the list and history refreshed after either; verify with tests (read-only shows no control and no write is ever sent, ops credential shows both, End then Cancel sends nothing, End then Confirm sends one DELETE for that id)
- [x] 2.4 Render the real component with live-like data at desktop and 360 px widths, including a preview that leaves a route empty, and check 0 overflowing elements

## 3. Documentation, guards and checks

- [x] 3.1 `docs/api.md` and `docs/routing.md` (the preview), `docs/admin-gui.md` (acting from the page, the ops credential, the confirm step, the threat model rows), `docs/threat-model.md` (an override from the page), `docs/architecture.md`, and `docs/performance.md` (the preview reads in-memory configuration: say so, with `scripts/select-checks.py`'s answer, and run the checks it names)
- [x] 3.2 Check the design's threat model against what was built: each row still true and each named test exists
- [x] 3.3 Run `scripts/trim-target.sh`, then the gates locally: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated` (regenerated for the new path), `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and `openspec validate add-override-actions`

## 4. Finish

- [x] 4.1 Archive with `openspec archive add-override-actions --yes` in the PR that finishes the last task; the release that ships it, and the cluster change that adds the ops credential, are separate
