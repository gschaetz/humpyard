# humpyard — agent context

Rust single-binary LLM gateway combining budget/cost tracking, NVIDIA NeMo Switchyard routing
(in-process via `switchyard-libsy`), and an original provider pool (modelrelay-style concepts, no shared code).
See [README.md](README.md) and [docs/background.md](docs/background.md) for design intent.

Naming: formerly `switchyard-conductor`, renamed to humpyard on 2026-10-07 (a hump yard is the railroad
yard that classifies cars onto the right track). Archived OpenSpec changes and ADR 0008 (immutable)
keep the old `x-conductor-*` header names as history; living specs and code use `x-humpyard-*`.

## Workflow
- Spec-driven with **OpenSpec** (`openspec/`): propose changes with `/opsx:propose`, specs in
  `openspec/specs/`, active changes in `openspec/changes/`. Write specs before code.
- Project constraints for OpenSpec artifacts live in `openspec/config.yaml`.
- **Archive a change when it is done.** The PR that finishes a change's last task also runs
  `openspec archive <name> --yes`, which moves it to `openspec/changes/archive/<date>-<name>/` and merges
  its spec deltas into the living specs in `openspec/specs/`. A change that is spec-only, or has tasks
  deliberately deferred, stays in `openspec/changes/` only while work remains; move deferred items to
  [docs/roadmap.md](docs/roadmap.md) first. An ADR's `Change:` line names the change's original path, so look
  for it under `archive/`. ADRs stay immutable in what they decide; only a link to a moved change is repaired
  (done for ADR 0014 and 0015), and the other lines are plain text left as written.
- Workflow schema: `spec-driven-adr` (project-local, `openspec/schemas/`): proposal → specs → design →
  adr → tasks. The `adr` step records long-term architectural commitments as **immutable**,
  supersedable ADRs in `docs/adr/` (never edit an accepted ADR; add a new one that supersedes it).
  Tactical choices stay in `design.md`. Changes started before the schema keep their own schema.

- Keep [docs/architecture.md](docs/architecture.md) current: any PR that changes structure, request
  flow or component status updates its diagrams and status table, and its "Last updated" line. Also update [docs/roadmap.md](docs/roadmap.md) (shipped,
  building now, next) when an item moves.

## Guardrails (read before changing structure)
- [docs/invariants.md](docs/invariants.md) lists the rules that must stay true and what enforces
  each. `tests/architecture.rs` fails the build on layering/import violations (Switchyard types
  only in engine and edge modules, `sqlx` only in the ledger, no prints outside `main`, every new
  module needs a layer); add new modules to `rules()` there.
- Durable decisions are in [docs/adr/](docs/adr/) (immutable; supersede, never edit).
- Lints (see `Cargo.toml`): no `unwrap`/`expect`/`panic` in production code, and no numeric `as`
  casts on money or token paths: use `src/num.rs`. Tests live in `tests/`; shared helpers are in
  `tests/common/`.
- CI gates (all required on `main`): `check` (fmt, clippy `-D warnings`, tests), `deny` (licences,
  advisories), `docs` (warning-free), `msrv` (Rust 1.96.1), `coverage` (floor 92% lines, only ever
  raised). `main` is PR-only.
- Commits need a DCO `Signed-off-by` line (`git commit -s`, see CONTRIBUTING.md); the `dco` job
  fails a PR with an unsigned commit. Fix with `git rebase --signoff origin/main`.

## Documentation site
- https://humpyard.dev is built from `docs/` (MkDocs Material): `site/prepare.py` assembles the input (the landing page is `docs/index.md`)
  (links that leave `docs/` become GitHub links), `mkdocs.yml` holds the nav, and
  `.github/workflows/docs-site.yml` builds on PRs (strict: broken links fail) and deploys on `main`.
  A new page under `docs/` must be added to the `nav` in `mkdocs.yml`.

## Releases
- A release PR also reviews the built-in reference prices (`REFERENCE_PRICES` in `src/pricing.rs`, ADR 0040): check each against the vendor's pricing page and update the price and its `as_of`, or say in the PR that they were checked and unchanged.
- A release PR bumps `Cargo.toml` and the version in `docs/deployment.md` **and the image tag in the README quick start** (`latest` is not published before 1.0).
- Releases are tag-only (`vX.Y.Z` matching `Cargo.toml`, commit on `main`; ADR 0010,
  [docs/deployment.md](docs/deployment.md)). Pushing a tag publishes binaries and an image publicly,
  so never create or push a release tag unless the user explicitly asks for that release.

## Gotchas
- Sibling repo `../modelrelay` is a separate Node.js project (a fork, not a code source for this
  repo; keep it that way for licensing). Migration is a one-shot `migrate-modelrelay` command, not a runtime reader of
  `~/.modelrelay.json` (see docs/background.md, "modelrelay migration").
- The request path order is fixed (decode → authorize → budget check → policy → Switchyard run →
  encode; [docs/invariants.md](docs/invariants.md) item 5). Nothing reaches an upstream before the
  first four succeed; don't reorder the stages in `server::handle`.
- Switchyard crates (`switchyard-libsy`, `-protocol`, `-translation`, ...) are on crates.io, Apache-2.0.
  Findings on their real API are in docs/background.md; the original chat's code sketches were
  illustrative and wrong in places (e.g. no budget/telemetry input, targets are model ids not tags).
- Run one `cargo test` at a time. The `up_*` tests pick ports in a window chosen by the process id, and two test runs at
  once collide: three at once failed about 8% of the time with "address already in use" on a port the harness had handed
  out. A single run never failed in more than a hundred tries, with every CPU busy. Wider windows and claim files per
  port did not help (2026-12-16), so the cause is not fully understood; do not start a second run while one is going.
- Disk use: every integration test file is its own debug executable (about 57 MB), and a new feature set or a
  dependency or compiler change leaves a new hashed copy of each beside the old ones, which Cargo never removes.
  `target/` grows by tens of gigabytes in a day of work (it reached 239 GB once and filled the disk). So run
  `scripts/trim-target.sh` as a routine step, not when the disk is already full: before the full local gate
  (`cargo clippy` then `cargo test`) and after merging a PR. It does nothing under 30 GB; above that it removes
  `target/debug/incremental`, then all of `target/debug` (never `target/release`), and the next build regenerates it.
  The dev profile builds with line tables only (`Cargo.toml`), which keeps backtraces readable and the executables small.
  Tests put their files under `tests/common`'s `scratch()`, not the system temp directory, so they do not leave
  scattered paths there.
