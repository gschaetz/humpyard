# Design

## Context

ADR 0025 decided that structural configuration lives only in the file, that a UI produces a patch, and that an
opt-in direct write may exist for a writable file, "guarded by the config fingerprint". ADR 0034 built the patch:
`POST /admin/v1/config/patch` runs typed edits through the format-preserving editor and `validate_text` (the check
a reload makes) plus a throwaway `Snapshot::build`, and answers with a masked diff and the fingerprint the new text
would have. Its handler (`server/config_patch.rs::produce`) reads the file, compares the fingerprint, applies the
edits, validates and builds, and stops. The reload path (`reload_config`, ADR 0012) swaps a new snapshot in on
SIGHUP or when the poll sees a changed fingerprint, serialised by `AppState::reloading`. Invariant 28 (added with
task 6.1) already allows file writes only in `config/write.rs`. See proposal.md for why now.

## Goals / Non-Goals

**Goals:**
- One validation path for patch and write, so "the patch loads" still means "the write loads" and "the reload
  loads".
- A write that can fail in any way and leave the old file intact, and that two writers cannot both win.
- A clear, harmless answer on a read-only file, so the same client can fall back to the patch.

**Non-Goals:**
- Applying from the GUI (a later change), rollback or backups of previous versions (the operator's version control
  is the history), writing the generated discovery file, editing `[admin]`, or writing from `humpyard up`.
- Making the file writable: the gateway never changes a mode, a mount or an owner.

## Decisions

**A separate endpoint, `POST /admin/v1/config/write`, and a separate scope, `config_write`.** The request body is the
patch endpoint's, so a client that built a patch can send the same body to write it. A flag on the patch endpoint
was rejected: it would make a `config` credential, which ADR 0034 says may only learn the file's structure, able
to change it. Reusing `config` for both was rejected for the same reason. The scope implies nothing and is implied
by nothing; a caller that wants to see a diff first holds both.

**The shared pipeline is extracted, not copied.** `produce` is split into a function that returns the checked
result (current text, patched text, config, both fingerprints, diff) and the two handlers that use it. The write
handler adds only what is after "the patch is good". Copying was rejected because the two would drift, the exact
failure ADR 0034 names.

**The opt-in is `[admin] allow_config_writes`, read from the running snapshot, and `admin` stays outside the patch
allowlist.** A write cannot therefore enable writing or add a credential, and turning it off by editing the file
and reloading takes effect at once. It is a reloadable setting, not restart-only: restart-only would make a
leaked-credential emergency (turn writes off) wait for a restart. Requiring at least one credential avoids a
setting that can never be used.

**Atomic replacement by rename, in the same directory.** The writer (`config/write.rs`) resolves the path (a
symbolic link is followed to its target, so the link survives), creates a temporary file next to the target with
create-new semantics and the target's permissions, writes and `fsync`s it, re-reads the target and compares its
fingerprint with the checked one, renames over the target, and `fsync`s the directory. Any error removes the
temporary file. Writing in place was rejected (a crash or a concurrent reader sees half a file); writing the
temporary file elsewhere was rejected (rename across filesystems is not atomic).

**Two checks of the fingerprint, one lock.** The first check is the pipeline's. The second is immediately before the
rename, so the window in which an outside editor can lose a change shrinks to the gap between that read and the
rename, which no file API can close without a lock the other editor does not take; this is stated in the threat
model rather than hidden. Writes are serialised with the reload lock (`AppState::reloading`) so a write and a
poll-triggered reload cannot interleave, and so exactly one of two writers naming the same fingerprint succeeds.

**Reload by the normal path, synchronously, and report it.** After the rename the handler calls `reload_config`,
which records the outcome as it does for SIGHUP, and returns `reloaded` and the reload message. Waiting for the
poll was rejected (the answer would not say whether the change took effect). The reload cannot normally fail,
because the pipeline built the same snapshot; if it does (the environment changed, a generated file moved) the
response says so with `reloaded: false`, the file keeps the new text, and the old configuration keeps serving, as
for any bad reload.

**Read-only is detected by trying, not by guessing.** `EROFS`, `EACCES`, `EPERM`, `EBUSY` (a single file bind mount
cannot be renamed over) and `EXDEV` map to 409 `config_file_read_only`; other I/O errors map to 503
`config_file_unavailable`. Both carry the error kind and no text of the file. Probing at start was rejected: a mount
can change, and a probe that writes a file is itself a write.

**A write that changes nothing writes nothing.** If the patched text equals the current text the handler returns
`changed: false` before touching the disk, so a retry or a no-op edit does not touch the modification time or
trigger a reload.

**Accounting.** One log line per attempt after authentication (admin id, outcome label, fingerprints), and
`humpyard_config_writes_total{outcome}` with outcomes from a fixed set (`ok`, `unchanged`, `disabled`, `stale`,
`invalid`, `rejected`, `read_only`, `unavailable`, `reload_failed`). Labels come from that set only, so the metric
adds no cardinality (ADR 0016).

## Threat model

Assets: the configuration file (who may call what, prices, routes, key hashes, provider header values), the admin
credentials, and the gateway's availability. Actors: an admin credential with `config_write`, a leaked such
credential, another process editing the file (an operator, a pipeline, `models sync`), a local user able to
read the config directory. Boundaries crossed: the admin API to the filesystem (the first time the gateway writes
its own configuration while serving), and the file to the running configuration.

| Threat | Mitigation | Proof |
|---|---|---|
| A leaked credential rewrites configuration | Off unless `allow_config_writes`; its own scope, not implied by `config` or `read`; the allowlist of ADR 0034 limits what an edit can touch; the operator switches writes off with a reload | Spec scenarios; `tests/config_write.rs` (disabled, scope) |
| A write enables writing or adds a credential, escalating itself | `admin` is not in the edit allowlist, so no edit reaches `allow_config_writes` or `[admin.credentials]` | `tests/config_write.rs`; existing allowlist tests in `tests/config_patch.rs` |
| A crash or a concurrent reader sees a half-written file | Temporary file in the same directory, flushed, then one rename; the temporary file is removed on every path | `tests/config_write.rs` (no leftover file, injected failures) |
| Two editors overwrite each other | Fingerprint checked twice, the second immediately before the rename; writes serialised with the reload lock | `tests/config_write.rs` (stale, two writers) |
| An outside editor changes the file in the instant between the second check and the rename and loses the change | **Gap, accepted:** a rename cannot be made conditional on content without a lock the other editor does not take; the window is microseconds and the loser's text is in the diff the operator can reread | Documented in `docs/threat-model.md` |
| A bad configuration takes the gateway down | The pipeline builds the same snapshot a reload does before anything is written; a failed reload keeps the old configuration serving (ADR 0012) | `tests/config_write.rs` (rejected edit leaves the file and the serving config) |
| The file is replaced by something with wider permissions, or a link is clobbered | The temporary file takes the target's mode; a symbolic link is followed and kept | `tests/config_write.rs` (mode, link) |
| A secret leaks through the answer, the log or the metric | The diff is masked as in ADR 0034; the log has ids and fingerprints only; the metric label is a fixed set | `tests/config_write.rs` (a header value appears nowhere) |
| A read-only deployment (a ConfigMap) is half-written or mistaken for an error that corrupts it | The write fails at the temporary file or the rename, the file is untouched, and the response says `config_file_read_only` | `tests/config_write.rs` (read-only directory) |
| The write bypasses review in a GitOps setup, so the repository and the gateway drift | The setting is off by default and the fingerprint is exposed as before, so drift is alertable (ADR 0025); an operator who runs a pipeline leaves the setting off | `docs/configuration.md` states this; fingerprint metric from `add-effective-config` |

## Risks / Trade-offs

- [A gateway that rewrites its own file surprises a reviewer who diffs the repository] → Off by default, logged,
  documented as unsuited to a GitOps-managed file, and the response's diff is what to commit back.
- [A write drops the comments or ordering of the file] → The editor preserves them and the spec pins that a
  line no edit touches is byte-identical; the same editor and tests as the patch.
- [A file edited by a tool that holds it open (some editors write in place) races with the rename] → The second
  fingerprint check catches the common case; the residual is the documented gap.
- [Windows or a filesystem without atomic rename] → Not supported; the gateway's other file code is already
  Unix-only (`keystore`).
- [One more admin scope to hand out] → It is opt-in per credential and `humpyard keygen` prints it only when asked.

## Migration Plan

No data migration. A deployment that does not set `allow_config_writes` behaves as before; the route exists but
answers 403 `config_writes_disabled`. Rollback is removing the setting (or the release): nothing else depends on it.
The OpenAPI document lists the new route and error codes in the same release.

## Open Questions

- Should `GET /admin/v1/config` report whether the file is currently replaceable (so the GUI can show or hide an
  Apply button)? It can be answered later without changing the endpoint; the GUI change can ask for it.
