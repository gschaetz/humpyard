# 0042. A direct configuration write is opt-in, conditional on the fingerprint and atomic

- Status: accepted
- Date: 2026-12-02
- Supersedes: none
- Change: `openspec/changes/archive/2026-12-02-add-config-direct-write`

## Context

ADR 0025 allows a UI to write the configuration file directly when the operator opts in, guarded by the
fingerprint, and ADR 0034 built the patch that a write would reuse and said a write is a separate, opt-in
operation. Neither says what the opt-in is, who may use it, what "atomic" and "conditional" mean in practice, or
what happens on a file the gateway cannot replace. Those choices decide whether the file stays the single store
of configuration or the gateway becomes a second writer that can lose another editor's work or leave a broken
file behind.

## Decision

The gateway may replace its configuration file only through `POST /admin/v1/config/write`, and only when all of
these hold:

- `[admin] allow_config_writes` is `true` in the configuration now serving (default `false`). The `admin` section is
  not editable by a patch, so a write cannot enable writing or add a credential.
- The caller holds the `config_write` scope, which is separate from `config` and implied by nothing.
- The request goes through the same pipeline as a patch (typed edits, allowlist, the reload's own check, a
  serving build), and its fingerprint equals the file's now and again immediately before the replacement.
- The replacement is a flushed temporary file in the target's directory renamed over the target, keeping the
  target's permissions and following a symbolic link; the temporary file never survives.
- The write is followed by a reload through the normal path, and the answer says whether it took effect.

A file that cannot be replaced is left alone and reported; the patch remains the way to change it. Only
`config/write.rs` writes the file (invariant 28).

Alternatives considered: a `write: true` flag on the patch endpoint, or the `config` scope for both (a credential
that could only read the file's structure would gain the power to change it); an in-place write (a crash or a reader
sees half a file); a lock file (an editor that does not take it is not stopped, and a stale lock blocks the
operator); keeping a backup copy (the history belongs in the operator's version control, and a copy holds the same
secrets); restart-only setting (an emergency off switch should not wait for a restart).

## Consequences

The admin GUI and scripts can apply a change in one call on a machine whose file is writable, and the file stays the
only store. The gateway holds one more power, bounded by an opt-in, a scope and the allowlist, and the
operator who manages the file with a pipeline leaves it off. A change that lands between the final check and the
rename is lost; that residual is documented, not hidden. Any later way to change the file (one-click apply,
database-managed keys writing profiles) must go through the same writer and the same checks, and invariant 28's
guard keeps that true.
