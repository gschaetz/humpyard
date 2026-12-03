# Architecture Decision Records

Durable decisions that outlive any one change. They are created by the `adr` step of the
`spec-driven-adr` OpenSpec workflow (see `openspec/schemas/spec-driven-adr/schema.yaml`) when a
change makes a long-term architectural commitment: a pattern, technology, boundary or contract.
Tactical choices stay in the change's `design.md`.

**Accepted ADRs are immutable.** To change a decision, add a new ADR with
`Status: accepted, supersedes ADR-NNNN` and a `Supersedes:` line; never edit the old file. What is
in force is found by following `Supersedes:` links. Files are named `NNNN-kebab-title.md`,
numbers are monotonic and never reused. Start from [template.md](template.md).

## Index

| ADR | Decision |
|---|---|
| [0001](0001-embed-switchyard-in-process.md) | Embed Switchyard in-process |
| [0002](0002-dispatch-on-switchyards-client.md) | Dispatch on Switchyard's client; providers speak OpenAI Chat |
| [0003](0003-config-first-virtual-keys-behind-keystore.md) | Config-first virtual keys behind a `KeyStore` trait |
| [0004](0004-no-plaintext-secrets.md) | No plaintext secrets in config, logs or the ledger |
| [0005](0005-sqlite-ledger-with-async-writer.md) | SQLite usage ledger with an asynchronous writer |
| [0006](0006-money-as-integer-micro-usd.md) | Money is integer micro-USD |
| [0007](0007-one-shot-modelrelay-migration.md) | One-shot modelrelay migration, not a runtime importer |
| [0008](0008-routing-policy-seam.md) | A routing policy seam in front of Switchyard's algorithms |
| [0009](0009-endpoint-health-lives-in-the-pool.md) | Endpoint health lives in the pool and fails open |
| [0010](0010-tag-only-native-releases.md) | Releases are tag-only and built on native runners |
| [0011](0011-selectors-choose-the-route.md) | Selectors choose the route from request facts; clients narrow, never widen |
| [0012](0012-config-snapshot-reloaded-on-sighup.md) | The configuration is an atomically swapped snapshot, reloaded on SIGHUP |
| [0013](0013-decisions-recorded-per-request.md) | Routing decisions are recorded per request in the ledger database |
| [0014](0014-prices-are-proposed-never-fetched-at-runtime.md) | Prices are proposed by a CLI and never fetched at runtime (proposed) |
| [0015](0015-provider-quota-is-polled-advisory-and-fails-open.md) | Provider quota is polled at runtime, advisory, and fails open |
| [0016](0016-metrics-are-one-registry-with-bounded-labels.md) | Metrics are one registry with bounded labels |
| [0017](0017-strict-routes-exclude-disallowed-classes-before-routing.md) | Strict routes exclude disallowed classes before routing |
| [0018](0018-cold-targets-are-skipped-only-when-an-alternative-remains.md) | Cold targets are skipped only when an alternative remains |
| [0019](0019-declared-capabilities-remove-targets-that-cannot-serve-a-request.md) | Declared capabilities remove targets that cannot serve a request |
| [0020](0020-latency-ordered-routes-rank-only-what-eligibility-leaves.md) | Latency-ordered routes rank only what eligibility leaves |
| [0021](0021-strengths-build-pools-at-load-time-and-never-remove-a-target.md) | Strengths build pools at load time and never remove a target |
| [0022](0022-free-pool-membership-may-be-updated-on-a-schedule-without-review.md) | Free-pool membership may be updated on a schedule without review |
| [0023](0023-answers-that-describe-the-endpoint-make-it-unavailable.md) | Answers that describe the endpoint make it unavailable |
| [0024](0024-a-pool-route-can-end-in-a-guarded-tail.md) | A pool route can end in a guarded tail |
| [0025](0025-the-ui-has-no-state-of-its-own.md) | The UI has no state of its own |
| [0026](0026-a-request-a-pool-member-rejects-moves-on-within-a-bound.md) | A request a pool member rejects moves on, within a bound |
| [0027](0027-admin-authority-is-granted-by-configuration-to-named-scoped-principals.md) | Admin authority is granted by configuration to named, scoped principals, never to a client key or a database row |
| [0028](0028-a-decision-keeps-the-providers-scrubbed-error-text-for-each-failed-attempt.md) | A decision keeps the provider's scrubbed error text for each failed attempt |
| [0029](0029-the-gateway-repairs-invalid-tool-call-arguments-in-a-requests-history.md) | The gateway repairs invalid tool-call arguments in a request's history |
| [0030](0030-response-quality-is-recorded-as-content-free-flags-per-call.md) | Response quality is recorded as content-free flags per call |
| [0031](0031-a-providers-timeout-bounds-the-wait-to-start-and-a-streams-idle-time.md) | A provider's timeout bounds the wait to start and a stream's idle time, not an answer's length |
| [0032](0032-the-admin-gui-runs-as-its-own-process-from-the-same-binary.md) | The admin GUI runs as its own process from the same binary |
| [0033](0033-model-aliases-are-resolved-once-at-the-edge.md) | Model aliases are resolved once at the edge and never reach authorization (accepted) |
| [0034](0034-a-configuration-patch-is-typed-edits-checked-by-the-reload-path-and-written-by-no-one.md) | A configuration patch is typed edits, checked by the reload path, and written by no one |
| [0035](0035-the-admin-apis-time-series-are-read-from-the-decision-log-at-query-time.md) | The admin API's time series are read from the decision log at query time (accepted) |
| [0036](0036-admin-and-ui-work-must-not-change-the-request-paths-performance.md) | Admin and UI work must not change the request path's performance (accepted) |
| [0037](0037-an-actor-names-who-a-key-is-for-and-grants-nothing.md) | An actor names who a key is for and grants nothing (accepted) |
| [0038](0038-an-endpoint-default-fills-what-a-client-leaves-out-and-never-replaces-what-it-sent.md) | An endpoint default fills what a client leaves out and never replaces what it sent (accepted) |
| [0039](0039-a-local-key-file-is-read-only-by-up-and-never-shown-again.md) | A local key file is read only by `humpyard up` and never shown again (accepted) |
| [0040](0040-built-in-reference-prices-are-read-only-by-the-baseline-comparison.md) | Built-in reference prices are read only by the baseline comparison (accepted) |
| [0041](0041-gui-views-are-chosen-by-the-url-fragment-and-each-reads-only-its-own-parameters.md) | The GUI's views are chosen by the URL fragment and each reads only its own parameters (accepted) |
| [0042](0042-a-direct-configuration-write-is-opt-in-conditional-and-atomic.md) | A direct configuration write is opt-in, conditional on the fingerprint and atomic (accepted) |

How decisions relate to enforcement: invariants that must hold mechanically are listed in
[../invariants.md](../invariants.md) and checked by tests and CI.
