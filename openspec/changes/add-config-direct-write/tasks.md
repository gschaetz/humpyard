# Tasks

## 1. The setting and the scope

- [ ] 1.1 `[admin] allow_config_writes` in the loader (default false, refused without a credential) and shown by `GET /admin/v1/config`, `GET /v1/config` and `check-config`; verify with `config::tests` for the three `gateway-config` scenarios
- [ ] 1.2 Scope `config_write` in `AdminScope` (loader, `humpyard keygen --scopes`, `GET /admin/v1/whoami`); verify with the loader tests and `tests/admin_api.rs` (an unknown scope is still refused, `config` does not imply it)

## 2. The writer

- [ ] 2.1 `src/config/write.rs`: resolve a link, temporary file in the target's directory with the target's mode, flush, second fingerprint check, rename, flush the directory, remove the temporary file on every path, map read-only errors; verify with unit tests for success, mode, link, a file changed after the check, a read-only directory and an injected failure leaving nothing behind
- [ ] 2.2 Confirm `the_config_modules_do_not_write_files_except_the_config_writer` passes with the new file and that no other file gained a write; verify with `cargo test --test architecture`

## 3. The endpoint

- [ ] 3.1 Split `server/config_patch.rs::produce` into the shared checked result and the two handlers; verify the existing `tests/config_patch.rs` pass unchanged
- [ ] 3.2 `server/config_write.rs` and the route in `server/admin.rs` (scope `config_write`, codes `config_writes_disabled`, `stale_fingerprint`, `config_rejected`, `config_file_read_only`, `config_file_unavailable`, `invalid_edit`, `invalid_request`, `request_too_large`): authorize first, check the setting, serialise with the reload lock, write, reload through `reload_config`, answer with the fingerprint, `reloaded` and the reload message; `changed: false` writes and reloads nothing
- [ ] 3.3 `humpyard_config_writes_total{outcome}` with the fixed outcome set and one log line per attempt; verify the label set is bounded in `tests/metrics.rs` and that no value or file text reaches the log or the metric
- [ ] 3.4 `tests/config_write.rs` for every scenario in `specs/config-write` (disabled by default, scope, stale, rejected, an `admin` edit, success with the reload visible in `GET /admin/v1/config`, nothing to change, two writers, a read-only directory with the patch still working, a symbolic link, a secret appearing nowhere)

## 4. Contract, documentation and guards

- [ ] 4.1 `docs/openapi/admin-v1.json` lists the route, scope and error codes; verify with `tests/admin_openapi_contract.rs`
- [ ] 4.2 `docs/api.md`, `docs/configuration.md` (the setting, and that a GitOps-managed file should leave it off), `docs/threat-model.md` (the rows above and the accepted gap, each checked against what was built), `docs/invariants.md` (extend item 28 with the write's conditions), `docs/architecture.md` (module table, status row, operator-surface diagram, Last updated), `docs/roadmap.md`
- [ ] 4.3 `fitness/register.toml` and `docs/fitness-functions.md` need no new entry (the new files belong to `config` and `server`); verify `tests/architecture.rs` passes, and record the admin-path check that applies (ADR 0036) if `scripts/select-checks.py` selects one for `server/`
- [ ] 4.4 Run the full gates locally: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, `mkdocs` strict build, and `openspec validate add-config-direct-write`

## 5. Finish

- [ ] 5.1 Tick 5.2 in `define-ui-config-model`; move 5.4 and 5.5 to `docs/roadmap.md` (5.5 shipped as `add-key-rate-limits` and `add-key-profiles`) and archive that change; accept ADR 0042; `openspec archive add-config-direct-write --yes`
