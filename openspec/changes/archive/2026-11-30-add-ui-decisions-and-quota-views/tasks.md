# Tasks

## 1. The view switch

- [x] 1.1 In `ui/src`, add `parseView` (fixed list `models`, `decisions`, `quota`; anything else is `models`) and a tab strip in the ready shell that sets `view` in the fragment without disturbing the Models view's own parameters, under `humpyard ui` and `humpyard up`. Verify: unit tests for the parser (unknown, missing, hostile values) and a shell test that each tab shows its view and that switching makes no request for another view.
- [x] 1.2 Keep each view's parameters separate: the Models query parser ignores `view`, `request` and the new keys, and the new parsers ignore the query's keys. Verify: tests that a link made for one view does not change another.

## 2. The Quota view

- [x] 2.1 Type the quota response in `docs/openapi/admin-v1.json` (`providers` with `state`, `windows`, `age_secs`, `last_error`, `reason`) and regenerate `ui/src/api/schema.d.ts` with `npm run generate`; add `quota()` to the client. Verify: the generated file is stable on a second run and the existing OpenAPI contract test passes.
- [x] 2.2 Build the Quota view: a bar and number per window, status, reset time (in the chosen time zone), age of the data, the clamped mark, last error, the reason when unknown, and the empty state that says how to name a quota source. Verify: component tests for fresh, unknown, clamped, last-error and no-source cases, and a narrow-width (360 px) layout check in CSS.

## 3. The Decisions view

- [x] 3.1 Add the client method with the API's filters and the parser for `route`, `outcome`, `key`, `since` and `request` (fixed lists and patterns; hostile values dropped), and a constant for the known outcomes with a test that names where the gateway writes outcomes. Verify: parser unit tests with quotes, angle brackets, 65 characters and an unknown outcome.
- [x] 3.2 Build the list: time, route, key, outcome, status, serving target; filters sent to the API; show more at 50, 200 and 500 with a note at the limit; refresh with the Models view's rules; failures in words with a retry; a 404 shown as "no decision log"; empty states for no traffic (pointing to the connect panel under `up`) and for filters that match nothing, with a clear button. Verify: tests for each state, that filters are passed to the API and never applied to a held list, and that a hidden page makes no request.
- [x] 3.3 Build the opened decision: attempts in order with class, outcome, milliseconds and the failure message, the request facts and response signals, addressable by `request`, no auto-refresh while open, and "no decision found" for an unknown id. Verify: tests for a failover, an unknown id, markup in a message rendered as text, and that no undocumented field is rendered.

## 4. Docs and checks

- [x] 4.1 Update `docs/admin-gui.md` (the three views, what each shows and does not, the link format), `docs/single-machine.md` (what `up` shows), `docs/threat-model.md` (rows from the design) and `docs/invariants.md` only if a new invariant is mechanical. Verify: the strict docs build passes and each threat-model row names a test that exists.
- [x] 4.2 Run `cargo fmt`, clippy with `-D warnings`, the full Rust tests, the UI tests, type check and build, then open both views against a real `humpyard up` with some traffic, including one failover, at desktop and 360 px width. Verify: CI `check`, `ui`, `docs` pass on the PR and the run is noted in this file. Run 2026-11-29: `humpyard up` (debug build with `--features ui`) against a mock provider whose first endpoint answers 429 and whose second answers: Decisions listed four decisions, a failover opened with both attempts in order and the 429 message (its `<b>` markup shown as literal text), and Quota showed the no-quota-source message. At 360 px: NOT checked in a browser, because the page refuses to be framed and the tool cannot narrow the viewport; the narrow layout is CSS only (a `max-width: 40rem` rule that stacks rows and windows). Checked by the maintainer on a phone afterwards (2026-11-30): the layout looks good.
- [x] 4.3 Accept ADR 0041 (set its status to accepted) when the change is archived. Verify: the ADR index line and the status agree.

## Workflow follow-up

- Archive with `openspec archive add-ui-decisions-and-quota-views --yes` in the finishing PR, then a release PR if wanted; never push a release tag unless asked.
