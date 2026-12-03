# Proposal

## Why

`POST /admin/v1/config/patch` (ADR 0034) turns typed edits into a validated diff and stops there. An operator who
owns a writable configuration file (a single machine, a VM, a Compose host) still has to copy the diff into the
file and trigger a reload by hand, which is the step that makes a GUI useful or not. ADR 0025 already decided
how this is allowed: an explicit opt-in, conditional on the fingerprint the editor last read, atomic, with the
file remaining the only store. This change builds it (task 5.2 of `define-ui-config-model`), so the admin GUI and
scripts can apply a change without a second place where configuration lives.

## What Changes

- New setting `[admin] allow_config_writes` (default `false`). Without it the gateway cannot write its file.
- New endpoint `POST /admin/v1/config/write` with a new admin scope `config_write`. It takes the same body as the
  patch endpoint (a fingerprint and typed edits), runs the same pipeline (allowlist, loader, reload checks, serving
  build), and, only if everything passes and the fingerprint still matches the file on disk, replaces the file
  atomically, then reloads and reports the outcome.
- A file that cannot be replaced (a read-only mount such as a Kubernetes ConfigMap, a bind-mounted single file,
  no permission) is refused with its own error and is left untouched; the patch endpoint remains the way to get a
  diff for it.
- Every write is logged with the admin id and the two fingerprints, counted in
  `humpyard_config_writes_total{outcome}`, and never logs an edit's value or any of the file.
- `config/write.rs` is the one place a configuration file is written by the gateway while serving; the
  architecture guard added for invariant 28 already allows exactly that path.
- Documentation, the OpenAPI document and the threat model gain the endpoint, the scope and the setting.

Not changed: the patch endpoint (still writes nothing), the editable allowlist, `humpyard up` (it keeps its own
configuration), the GUI (applying from the page is a later change), database-managed keys (5.4).

## Capabilities

### New Capabilities
- `config-write`: an opt-in, fingerprint-conditional, atomic replacement of the configuration file by an admin
  credential, followed by a reload.

### Modified Capabilities
- `admin-api`: a fifth scope, `config_write`, implied by nothing and implying nothing, and the new route in the
  published contract.
- `gateway-config`: the `[admin] allow_config_writes` setting.

## Impact

- Code: `src/config/write.rs` (new), `src/config/mod.rs` (setting, scope), `src/server/config_write.rs` (new),
  `src/server/config_patch.rs` (the shared pipeline is split out), `src/server/admin.rs` (route, contract),
  `src/server.rs` (reload after a write), `src/metrics.rs` (one counter), `tests/architecture.rs` (the writer's
  allowlist is already in place).
- Docs: `docs/api.md`, `docs/configuration.md`, `docs/threat-model.md`, `docs/architecture.md`,
  `docs/roadmap.md`, `docs/invariants.md`, ADR 0042.
- No ledger schema change, no new dependency, no change for a gateway that does not set the option.
