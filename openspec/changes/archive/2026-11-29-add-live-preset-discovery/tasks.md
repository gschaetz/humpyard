# Tasks

## 1. The catalogue and the ranking

- [x] 1.1 In `discover.rs`, add a read of the provider's list that keeps the context length where it is stated, ignoring unknown fields, and leave the id-only read as it is. Verify: unit tests with an OpenRouter-shaped list (with `context_length`), an ids-only list, and a list with oddly typed fields.
- [x] 1.2 In `init.rs`, add the id pattern check and the pure ranking function (non-chat markers dropped, `:free` only for OpenRouter, larger context first, smaller for `fast` and larger for `deep` by the size in the id, families as tie-break, then id). Verify: unit tests for each rule, determinism, and a hostile id (quote, newline, over 128 characters) never returned.

## 2. The choice in init and up

- [x] 2.1 In `check_provider`, when no preferred id is listed for a slot, try at most four ranked candidates in order with the existing confirmation request, keep the first that answers, and print which were tried and why each failed, and that the choice came from the live list. Verify: tests against a mock provider: preferred listed wins, preferred gone and a listed model answers, four failures leave the slot empty with the attempts printed, at most four requests, and the key never appears in the output.
- [x] 2.2 Refresh the OpenRouter hint so it fires only when no `:free` model is listed at all. Verify: a test for an account listing none and one listing some.
- [x] 2.3 Confirm `up`'s first configuration and the page's refusal message use the same path. Verified: `up`'s first configuration calls `init::run`, so it shares `check_provider`; the presets use fixed provider hosts, so the cases that cannot be mocked through `tests/up_local.rs` are covered by the `init` unit tests against a mock provider (chosen from the list, four failures, key absent from the output).

## 3. Docs and check

- [x] 3.1 Update `docs/deployment.md` (init), `docs/single-machine.md` and `docs/providers.md` (what is chosen when the usual models are gone, and the ranking's limit). Verify: the strict docs build passes and the threat-model rows match what was built.
- [x] 3.2 Run `cargo fmt`, clippy with `-D warnings`, the full tests and the UI checks, then a real run of `humpyard up` with a free-tier key whose preferred ids are absent. Verify: CI `check`, `docs`, `msrv`, `deny` and `coverage` pass on the PR and the run is noted in this file. Run: 2026-11-29 against real NVIDIA with the preferred ids removed locally: one candidate failed (404), the next two answered and were written, with the note and no key in the output. It chose a translation model for `fast`, so `translate` became a non-chat marker. OpenRouter with a ZDR account lists no free models: no tries and the existing hint.

## Workflow follow-up

- Archive with `openspec archive add-live-preset-discovery --yes` in the finishing PR, then a release PR if wanted; never push a
  release tag unless asked.
