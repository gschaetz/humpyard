# Threat model

What humpyard protects, from whom, and where the protections live. It is meant to be short enough to read in
ten minutes and to be updated whenever a trust boundary moves; a change that touches authentication, a network
listener, secrets, or the parsing of untrusted data carries its own threat model in its `design.md` and updates this
page when it lands. The rules that must keep holding are in [Architecture invariants](invariants.md); this page says
which threats they answer and which threats nothing answers yet. Performance has the same kind of register in
[Fitness functions](fitness-functions.md).

## The system in one paragraph

Clients send LLM requests with a bearer key to the gateway. The gateway authenticates the key, applies the key's
route and budget limits, picks a target, calls the provider with the **gateway's own** provider key, and records a
usage row and a decision in a local ledger. Operators configure it through a file (and secrets through the
environment), read it through the admin API (`/admin/v1`, its own credentials), `humpyard ctl`, and `/metrics`.
Optional commands read public price and model lists (`prices`, `models`). Release artifacts are built in CI.

## Assets

| Asset | Why it matters |
|---|---|
| Provider API keys | They spend the operator's money and carry the operator's identity at each provider. Under `humpyard up` a user may also keep some in one private file ([B12](#b12-the-single-machine-command-and-its-key-file-humpyard-up)) |
| Client keys (stored as SHA-256 hashes) | They authorise spend through the gateway, within route and budget limits |
| Admin credentials (hashes in the file) | They can create overrides and revoke credentials; one with the `config` scope can ask for configuration patches, which write nothing; one with `config_write` can replace the file when the operator has allowed it |
| Prompts and responses | They may contain anything the user sent; the gateway does not store them |
| The ledger (SQLite) | Key ids, models, token counts, costs, decisions with scrubbed provider error text |
| The configuration and generated target file | They decide where prompts go; a poisoned one sends them elsewhere |
| Release artifacts and the container image | What operators run |

## Actors

The operator; a legitimate client; a malicious or compromised client key; a provider (trusted to answer, not
trusted for what it returns); a compromised provider or an attacker in the path to one; a public data source
(models.dev, a provider's model list); anyone who can reach a listener; a local user or process on the gateway's
host; a dependency or build-tool maintainer.

## Trust boundaries

```mermaid
flowchart LR
  C[Client] -->|B1 bearer key| G[Gateway]
  G -->|B2 provider key, https| P[Providers]
  O[Operator] -->|B3 admin credential| G
  F[Config file + env secrets] -->|B4| G
  G -->|B5| L[(Ledger)]
  S[models.dev, provider model lists] -->|B6 untrusted data, commands only| G
  B[CI and registry] -->|B7 release artifacts| G
  M[Prometheus] -->|B8 scrape credential| G
  U[Browser on this machine] -->|B12 /local, per-run session| UP[humpyard up]
  UP -->|B12 child process, environment| G
  K[(keys.env, 0600)] -->|B12 read only by up| UP
```

## Threats and what answers them

"Enforced by" names the invariant, test or ADR that keeps the mitigation true. **Gap** marks a threat with no
sufficient answer today; they are collected at the end.

### B1: client to gateway

| Threat | Mitigation | Enforced by |
|---|---|---|
| Spend or use without a valid key | Bearer keys, stored only as SHA-256 hashes; authentication, route allow-list and budget are checked before any upstream call | Invariants 5 and 8; `tests/auth.rs`, `tests/budget.rs` |
| A key leaks through logs or the ledger | Logs name the key id and never the key or its hash; the ledger holds key ids, never hashes | Invariants 8 and 10; `tests/auth.rs` (`logs_name_the_key_id_but_never_the_key_or_its_hash`) |
| Guessing a key | Keys are random 256-bit values from `keygen`; a lookup is by the hash of the presented key, so timing reveals nothing usable about the key | `tests/cli.rs` (`keygen`) |
| One key hammering the gateway, or holding many slow streams open | Optional per-key `max_requests_per_minute` and `max_concurrent`, checked after authentication and before the budget and any upstream call; the concurrency permit is released by `Drop` however the response ends | Invariant 5; `tests/key_rate_limit.rs`, `tests/key_concurrency.rs`, `tests/key_limits_reload.rs`. Residual: counters are per process (reset on restart, multiplied by replicas) and a holder of several keys has several allowances |
| A key is given more authority than intended, or a profile edit widens keys silently | A key inherits its profile's settings and can only narrow them: a wider value, an unknown profile, or a privilege in a profile is refused when the file loads, and a reload that would do so is refused as a whole | `src/config/tests.rs` (per setting), `tests/key_limits_reload.rs` (a refused reload keeps the old limits), [ADR 0025](adr/0025-the-ui-has-no-state-of-its-own.md). Residual: each key has its own counters, so many keys on one profile multiply its allowance (`max_active_keys` comes with database-managed keys) |
| Many failed authentication attempts | None | **Gap:** failed authentication is not throttled (a limit keyed by source address is inert behind a proxy and would lock out everyone); keys from `keygen` are 256 random bits, so guessing is not feasible, and a weak hand-chosen secret is the operator's error ([ADR 0025](adr/0025-the-ui-has-no-state-of-its-own.md) lists limits for database-managed keys) |
| An oversized request exhausts memory | A request body above 2 MB is refused with 413 | **Gap:** this is the web framework's default, not a setting or a tested invariant; it also refuses large multimodal requests, which may not be wanted |
| A client routes around a strict (private-only) route | The policy narrows targets by class before any algorithm runs | Invariant 6; `tests/policy.rs`; [ADR 0017](adr/0017-strict-routes-exclude-disallowed-classes-before-routing.md)
| A client reaches a route its key may not use by asking for it under an alias, or learns of one from `/v1/models` | An alias is resolved to its real name before authorization, so the allow-list is checked on the real name; the list shows an alias only when the key may use its target; aliases cannot collide with a real name or point at another alias | [ADR 0033](adr/0033-model-aliases-are-resolved-once-at-the-edge.md); `tests/model_aliases.rs` (`the_allowlist_is_checked_on_the_real_name`, `models_lists_the_aliases_a_key_may_use_with_their_labels`); `src/config/tests.rs` (alias validation) |
| A client key learns the prices of endpoints it may not use, by asking the statistics for a baseline | The `baseline` parameter exists only on the administrative statistics; the client statistics refuse it as an unknown parameter, and a baseline is matched exactly against the configured endpoint names, never reaching the query | `tests/baseline_stats.rs` (`the_client_statistics_do_not_accept_a_baseline`, `a_hostile_baseline_is_only_ever_text_in_a_refusal`); [the API guide](api.md#what-the-traffic-would-have-cost) |
| One key overspends | Per-key and per-request budgets, integer micro-USD accounting | Invariant 9; `tests/budget.rs` |
| Strings a client chooses (model name, session id) reach an operator's screen or a metric label | Metrics never use client strings as labels; the planned GUI renders every string as text | [ADR 0016](adr/0016-metrics-are-one-registry-with-bounded-labels.md); `tests/metrics_registry.rs` (`a_clients_strings_never_become_labels`) |
| Prompts or responses are disclosed from storage | Nothing of the content is stored; decisions keep one scrubbed, bounded line of provider error text | [ADR 0013](adr/0013-decisions-recorded-per-request.md), [ADR 0028](adr/0028-a-decision-keeps-the-providers-scrubbed-error-text-for-each-failed-attempt.md); **Gap:** no test asserts that no ledger column can hold content |

### B2: gateway to providers

| Threat | Mitigation | Enforced by |
|---|---|---|
| A provider key reaches the wrong host | A provider key is sent only to that provider's own origin; quota polling and the model-list fetches send it only over https and do not follow redirects | Invariant 4b; `tests/quota.rs`; `tests/models_retired.rs` (`the_key_goes_only_to_the_providers_own_host_and_redirects_are_not_followed`); **Gap:** for chat calls this relies on the HTTP client's defaults, with no test |
| A provider returns hostile or malformed data (tool-call arguments, error text, endless streams) | Tool-call arguments are repaired within bounds, error text is scrubbed and bounded, the response judge keeps bounded memory, a stream's idle time is bounded | [ADR 0029](adr/0029-the-gateway-repairs-invalid-tool-call-arguments-in-a-requests-history.md), [ADR 0028](adr/0028-a-decision-keeps-the-providers-scrubbed-error-text-for-each-failed-attempt.md), [ADR 0030](adr/0030-response-quality-is-recorded-as-content-free-flags-per-call.md), [ADR 0031](adr/0031-a-providers-timeout-bounds-the-wait-to-start-and-a-streams-idle-time.md); `src/signals.rs` limits |
| Prompts go to a third party the operator did not intend | `private` routes are strict: only targets of the allowed classes are eligible | [ADR 0017](adr/0017-strict-routes-exclude-disallowed-classes-before-routing.md); the operator's route configuration |
| A slow or failing provider denies service | Timeouts, failover and endpoint health; health never denies service | Invariant 14; `tests/health.rs` |

### B3: operator to gateway (admin API, `ctl`)

| Threat | Mitigation | Enforced by |
|---|---|---|
| A client key reaches the admin API | The admin and client authenticators never consult each other's credentials; admin authority lives only in the file | [ADR 0027](adr/0027-admin-authority-is-granted-by-configuration-to-named-scoped-principals.md); admin API tests |
| An admin credential leaks | Hashed, scoped, optionally expiring, and revocable as an expiring override without a deploy | [ADR 0027](adr/0027-admin-authority-is-granted-by-configuration-to-named-scoped-principals.md); **Gap:** no rate limit on failed admin authentication |
| The admin credential or API is exposed in cleartext | The admin API can have its own listener | **Gap:** the gateway speaks plain HTTP and expects TLS from a reverse proxy; the deployment guide does not say so plainly |
| An admin action is not attributable | Admin actions are audited as `admin:<id>` | [ADR 0027](adr/0027-admin-authority-is-granted-by-configuration-to-named-scoped-principals.md)
| A `config` credential is used to edit authority: a new admin credential, a changed key hash, a new key | Only named sections are editable; the `admin` table is not; under `keys` only `set` and `remove`, never `sha256`, never adding or removing a key; a rejected edit applies nothing | [ADR 0034](adr/0034-a-configuration-patch-is-typed-edits-checked-by-the-reload-path-and-written-by-no-one.md); invariant 23; `tests/config_patch.rs` (`edits_outside_the_editable_sections_are_refused_naming_the_edit`) and the `config::patch` unit tests |
| A patch answer shows a key hash, a credential hash or a provider header value | The diff is computed on texts masked by walking the parsed document; loader and parser messages have the file lines they quote removed | `config_patch.rs` (`removing_a_provider_shows_its_header_without_the_value`, `a_hash_near_an_edit_is_masked_in_the_context`, `a_loader_error_never_echoes_a_line_of_the_file`); the `config::patch` diff tests |
| A patch changes the file, reloads or alters the running gateway | The endpoint has no write path and no reload trigger; every outcome is checked to leave the file, fingerprint and reload status as they were | invariant 23; `config_patch.rs` (`no_outcome_writes_the_file_reloads_or_changes_the_running_configuration`) |
| A `config` credential reads the file's structure by probing diffs | **Gap, accepted:** a diff shows the lines around an edit (secrets masked); `config` is a separate scope, so `read` alone cannot, and the docs say to give it only to someone who may see the file | residual; [API reference](api.md#configuration-patches) |
| A `read` credential is used, stolen or shared, to read the statistics (now with a series, which adds time resolution) as fast as it likes | Bounded cost per call (interval, buckets, groups, the row cap), one heavy read at a time and a ten-second shared result | **Gap:** the admin API has no per-credential rate limit, for this or any read; the GUI's own refresh timer is client behaviour and does not change it |
| A client key reads the built-in reference prices, or asks for a reference baseline | The `baseline` parameter and the `references` list exist only on `/admin/v1`; `GET /v1/stats` still refuses `baseline` | `tests/baseline_stats.rs` (`the_client_statistics_refuse_a_reference_baseline_too`), `tests/admin_config.rs` |
| A hostile `baseline=reference/...` (oversized, markup) reaches the lookup or is echoed back | Exact match against a two-entry table; a fixed refusal message that does not repeat the value; the page honours only a listed name | `tests/baseline_stats.rs` (`an_unknown_or_hostile_reference_is_refused_and_never_echoed`), `ui/src/baseline.test.ts` |
| The reference table prices a request, a budget, a quota or a ledger row | Only the baseline comparison and the config listing may name it | [ADR 0040](adr/0040-built-in-reference-prices-are-read-only-by-the-baseline-comparison.md); invariant 27; `tests/architecture.rs` |
| A stale or wrong reference price misleads the savings figure | Every figure shows the label and date and says list prices change; reviewed at each release | **Gap, accepted** (gap 15): a price can be wrong on the day it is written |
| The admin GUI (`humpyard ui`) | Host, Origin and fetch-site rules, a per-run token when it holds the credential, a strict CSP, text-only rendering | [The admin GUI](admin-gui.md#threat-model-check) |

### B4: configuration and secrets

| Threat | Mitigation | Enforced by |
|---|---|---|
| Secrets in files or in the repository | Provider keys come from the environment; the loader rejects plaintext secrets; a maintainer-side pre-commit check blocks key-shaped strings and private names (local, not enforced in CI) | Invariant 8; [ADR 0004](adr/0004-no-plaintext-secrets.md); the config tests |
| A poisoned generated target file | A strict loader accepts it whole or ignores it whole, forces the class, requires zero prices and refuses duplicates | [ADR 0022](adr/0022-free-pool-membership-may-be-updated-on-a-schedule-without-review.md); `tests/discovery_loader.rs` |
| A stale or unvalidated change proposed for the file | A patch names the file's current fingerprint (a stale base is refused with the current one) and passes the check a reload makes before a diff is offered | [ADR 0034](adr/0034-a-configuration-patch-is-typed-edits-checked-by-the-reload-path-and-written-by-no-one.md); `config_patch.rs` (`a_stale_fingerprint_is_refused_with_the_current_one_even_before_a_reload`); `server::tests` (the shared check) |
| An unreviewed change to the running configuration | The configuration fingerprint is exposed, so drift is detectable | [ADR 0025](adr/0025-the-ui-has-no-state-of-its-own.md); `humpyard ctl config --fingerprint` |

### B5: the ledger

| Threat | Mitigation | Enforced by |
|---|---|---|
| SQL injection | All SQL is in one module and parameterised | Invariant 3; `tests/architecture.rs` |
| Tampering or disclosure of the file | It holds no secrets and no content; admin authority is never stored in it | [ADR 0027](adr/0027-admin-authority-is-granted-by-configuration-to-named-scoped-principals.md); **Gap:** not encrypted at rest, and access is the deployment's file permissions |

### B6: public data sources (commands only)

| Threat | Mitigation | Enforced by |
|---|---|---|
| A poisoned price or model list changes what is served | The serving process never fetches them; prices reach it only through the reviewed config; fetched data is untrusted, https-only, size- and time-bounded | Invariant 4a; [ADR 0014](adr/0014-prices-are-proposed-never-fetched-at-runtime.md), [ADR 0022](adr/0022-free-pool-membership-may-be-updated-on-a-schedule-without-review.md) |

### B7: build and release

| Threat | Mitigation | Enforced by |
|---|---|---|
| A vulnerable or malicious dependency | Advisories, licences and sources are checked on every build; every commit is signed off | Invariants 11 and 13; the `deny` and `dco` jobs; the image runs distroless as non-root |
| Tampered release artifacts or images | None | **Gap:** no signed artifacts, build provenance or SBOM; CI actions are pinned by tag, not by commit; no automated dependency updates |

### B8: metrics

| Threat | Mitigation | Enforced by |
|---|---|---|
| Metrics disclose or are abused | Own credential, optional own listener, bounded label vocabulary that never carries client strings | [ADR 0016](adr/0016-metrics-are-one-registry-with-bounded-labels.md); `tests/metrics.rs` |

### B9: heavy reads and performance regressions

Administrative and statistics reads share the process, the runtime, the ledger and the CPU allowance with the request
path ([ADR 0036](adr/0036-admin-and-ui-work-must-not-change-the-request-paths-performance.md)). The threats are to
availability and to the record, so they are checked by tests and measurements; the checks are in
[Fitness functions](fitness-functions.md).

| Threat | Mitigation | Enforced by |
|---|---|---|
| A heavy read holds a runtime worker and stalls every request | The row fold runs on the blocking pool | Invariant 24; the isolation test (`tests/isolation.rs`, one worker) |
| Reads take the writer's connections and usage entries are dropped | A read pool of its own; none dropped in the isolation test | `tests/ledger_read_pool.rs`; the isolation test |
| A flood of distinct heavy reads exhausts CPU and memory | One heavy read per surface, the rest answered 503 and never queued; the shared result is bounded in entries and size | `tests/heavy_reads.rs`; the cache bound tests in `server::heavy` |
| A client's statistics loop shuts the operator out, or one key reads another's cached result, or a caller without the scope takes the gate | Separate gates per surface; the key is part of the cache key; the scope is checked before the gate | `tests/heavy_reads.rs` (a client cannot hold the administrative gate; two keys get their own results; a refused credential does not take the gate) |
| A cached number is read as current | `computed_at_ms` in the answer; at most ten seconds old | `tests/heavy_reads.rs`; the OpenAPI contract |
| A long prune holds the write lock and an override write fails | Prunes delete in batches of 10,000 on a task of their own | `tests/ledger_prune.rs`; the contention isolation test (slowest override write under 500 ms) |
| A read waits for a connection and holds its gate | Read pool acquire timeout 2 s, busy timeout 1 s; the handlers answer such a timeout 503 with `Retry-After` | `tests/ledger_read_pool.rs` (the pool timeout is busy); the handlers map it by `LedgerError::is_busy` |
| A change that can move performance is not tested because the path map missed it | Every module is classed; every request or shared module is covered by a blocking check; the weekly and release runs catch the rest | `tests/architecture.rs`; `tests/select_checks.rs` |
| The gate is skipped or not required, or the thresholds are loosened to pass a change | The gate always runs and is a required status check; the thresholds are in `docs/performance.md` and the spec | The gate on every pull request; review |
| A failed weekly run goes unnoticed | An issue labelled `performance-regression` is opened or commented on, never closed automatically | Shown on the repository with the *rehearse failure* dispatch |
| A CPU limit of one core or less lets heavy reads raise request latency | None yet | **Gap:** measured in [Run 9](performance.md#run-9-the-fix-on-the-host-and-under-a-cpu-limit-2026-11-11) (0.5 CPU: 10.5 to 91 ms p99); the cluster gives the gateway 500m. Raising the limit or the separate-process escalation in the ADR closes it |
| `GET /admin/v1/decisions?request_id=` scans without using the index | Limit-bounded; not a fold | **Gap:** recorded as an open finding in [Performance and scale](performance.md) |

### B10: who a key is for (actors)

An actor says who a key is for: a person or an agent, with the person an agent acts for as its owner
([ADR 0037](adr/0037-an-actor-names-who-a-key-is-for-and-grants-nothing.md)). (These are not the threat actors listed
above.) An actor is a label, so the threats are to authority and to the record: a label that quietly becomes a
permission, a caller who chooses who they are, and a leaked key that cannot be retired quickly.

| Threat | Mitigation | Enforced by |
|---|---|---|
| A label becomes a permission: a policy, limiter or route rule starts reading an actor or owner | An actor grants and removes nothing; a key's authority comes only from the key and its profile; no module outside the attribution code may name one | Invariant 25; `tests/architecture.rs` (`no_module_reads_an_actor_or_an_owner_to_decide_anything`, with samples that break it); `tests/actors.rs` (`an_actor_changes_nothing_a_key_may_do`) |
| A caller chooses its own actor or owner, or has its usage attributed to someone else | The actor comes only from the key's entry in the file; no header, field or user tag in a request is read for it | The architecture rule above (no request-path code reads one); `tests/actors.rs` |
| A key names an actor that does not exist, or an owner that is not a person | Refused when the configuration loads, naming the table and field | `config::tests` (the actor tests) |
| A leaked client key stays usable until the next deploy | `POST /admin/v1/keys/{id}/revoke` in the `credentials` scope: an audited, expiring record that only removes access, effective on the next request; deleting the key from the file is the permanent step | `tests/key_revoke.rs` |
| A refusal tells a thief whether a key exists or was revoked | A revoked key is refused with the same 401 and body as an unknown one | `tests/key_revoke.rs` (`a_revoked_key_is_refused_byte_for_byte_like_a_key_the_gateway_never_knew`) |
| A client key, or a credential with only the `overrides` scope, revokes keys or ends a revocation | The scope is `credentials`; a client key never reaches the admin API; a revocation is not an override and the override endpoints cannot end it | `tests/key_revoke.rs`; `tests/architecture.rs` (`only_the_override_store_the_admin_api_and_the_scrape_touch_revocations`) |
| An owner change rewrites history, or a client key reads other keys' usage by actor | Decisions record the ids as they were when the request was made; the client statistics do not accept `group_by=actor` or `owner` | `tests/actors.rs`, `tests/actor_attribution.rs` |
| A key's secret or hash leaves in a view | The effective configuration, key info and decisions show ids only | `tests/actors.rs`, `tests/key_revoke.rs` |
| A key revoked for a long time is forgotten | An expiry no later than the overrides maximum, so it ends by itself | **Gap:** there is no alert for a key revoked for hours, as `HumpyardAdminRevoked` is for an admin credential |

### B11: settings the operator adds to a client's request (endpoint request defaults)

An endpoint can declare request fields the gateway adds to a request that lacks them
([ADR 0038](adr/0038-an-endpoint-default-fills-what-a-client-leaves-out-and-never-replaces-what-it-sent.md)). The
boundary is the operator's reviewed file writing into a request a client wrote.

| Threat | Mitigation | Enforced by |
|---|---|---|
| A default replaces what the client asked for | Defaults go through the HTTP client's non-replacing merge, so a field the request carries is never changed, including a value of 0 | `tests/request_defaults.rs` (`the_clients_own_value_wins_and_only_the_missing_fields_are_filled`, `a_client_value_equal_to_zero_is_still_the_clients`, and the same for the Anthropic format) |
| A client learns the operator's settings, or sets them | The client sees only its response; the defaults are in the effective configuration, which needs `read_config` or an admin credential | `tests/request_defaults.rs` (`defaults_are_not_shown_to_a_client`), `tests/effective_config.rs` |
| A typo or an unsupported field makes a provider reject every request | An allow-list per protocol, each field typed and ranged, refused at load and by `check-config`; a refused reload keeps the previous configuration | `config::tests` (the request-default tests), `tests/request_defaults.rs` (the reload test) |
| A default raises cost or changes routing | `max_tokens` is not allowed; defaults are merged into the outbound body after planning, budgeting and limits, so none of those sees them | `tests/request_defaults.rs` (`defaults_do_not_change_which_endpoint_is_chosen_or_how_the_request_is_judged`), the allow-list test |
| A default is applied to the wrong model after a failover | The setting belongs to the endpoint, and each attempt builds its own body | `tests/request_defaults.rs` (`a_failover_sends_each_endpoint_its_own_defaults`) |
| A default hides a thinking request a client made | **Gap:** Claude Code's `thinking` object is not translated to OpenAI-compatible endpoints, so a default `reasoning_effort = "none"` cannot be overridden by it; only an effort field (`reasoning_effort`, or `output_config.effort`) wins. Stated in the configuration guide; the fix belongs in the translation layer or the native Anthropic upstream | [Providers](providers.md#a-models-own-request-settings) |

### B12: the single-machine command and its key file (`humpyard up`)

`humpyard up` runs the gateway as a child, serves the admin GUI itself, and adds a few routes under `/local` so a
person on one machine can connect a tool and enter provider keys
([ADR 0039](adr/0039-a-local-key-file-is-read-only-by-up-and-never-shown-again.md)). It is the first place humpyard keeps
a secret. The boundaries are a browser talking to a local web service that can change a file, and a file in the
user's home directory.

| Threat | Mitigation | Enforced by |
|---|---|---|
| A web page the user visits posts a key to `/local/keys`, or reads the status | The run's session cookie (`HttpOnly`, `SameSite=Strict`) is required; a cross-site or cross-origin request is refused; a change must be `application/json`, which a plain form cannot send | `tests/up_local.rs` (`a_request_without_the_session_or_from_elsewhere_changes_nothing`) |
| DNS rebinding reaches the local service | The `Host` must be loopback or an allowed name, as for `humpyard ui` | the same test (the rebound-host case) |
| The key file is readable by another local user | The directory is `0700` and the file `0600`, created that way, replaced atomically, and `up` refuses a directory or file that is looser and says what to run | `tests/up_keystore.rs` (modes, `a_file_others_can_read_is_refused_and_says_how_to_fix_it`, `a_directory_others_can_use_is_refused`), `tests/up_run.rs` (`a_state_directory_others_can_use_is_refused_and_says_how_to_fix_it`) |
| A saved key is returned, logged or put on a command line | No route returns a key; `Secret` prints nothing; the key goes to the child only as an environment variable; a refused or failed key changes nothing | `tests/up_local.rs` (the key is absent from every response, the listing and the output in the session, rejected, saved and rollback cases), `tests/up_run.rs` (`the_gateway_child_gets_no_key_on_its_command_line`), `tests/up_keystore.rs` (`no_value_appears_in_debug_output`) |
| `serve` or another command reads the file, spreading the secret beyond those who chose it | Only the `keystore` module reads it and only `up` calls it; the gateway's loader still reads the environment alone | `tests/architecture.rs` (`only_the_up_command_uses_the_key_store`), `tests/up_keystore.rs` (`serve_does_not_read_the_file`) |
| A key is set for a variable the configuration does not name | A key is accepted only for a provider the configuration (or, before there is one, a built-in or `--custom` provider) names, and the form has no other field | `tests/up_local.rs` (`a_key_can_be_set_only_for_a_provider_the_configuration_names`) |
| A bad key is saved, or the gateway is left stopped by a key change | A key is checked with the provider before it is kept; if the restarted gateway does not come up, the file, the held keys and the old gateway are put back | `tests/up_local.rs` (`a_key_the_provider_rejects_is_not_saved_and_the_gateway_is_not_started`, `a_gateway_that_will_not_start_on_the_new_key_leaves_everything_as_it_was`) |
| The admin credential or its hash outlives the run | A new credential for each run, held in memory; only its hash is in a `0600` file in a `0700` run directory that is removed on exit and, after a crash, at the next start | `tests/up_run.rs` (`the_run_directory_holds_a_hash_in_a_private_file_and_is_gone_afterwards`, `each_run_makes_its_own_credential`) |
| The access token in the opened link leaks | It is in the fragment (never sent to a server), removed from the address before it is used, and exchanged once for a session | `ui/src/link-token.test.ts`, `ui/src/app.test.tsx` |
| Key entry is reachable from another machine | `/local/keys` answers `403 key_entry_disabled` unless the page is served on loopback | `tests/up_local.rs` (`key_entry_is_off_when_the_page_is_served_beyond_this_machine`) |
| Another user of a shared machine uses the loopback gateway or its page | Loopback is not a boundary between users: the page needs the per-run token and the admin API the per-run credential, but a single-machine gateway has no client keys, so any local user can send requests through it. **Gap, accepted:** use `serve` with keys on a shared machine; stated in [On one machine](single-machine.md#limits) | none |
| A request is in flight when a key change restarts the gateway, or `up` is killed outright | The restart uses the gateway's own graceful stop. **Gap, accepted:** a request in flight at that moment may fail, and a hard kill of `up` leaves its gateway running until it is stopped (the next `up` says the address is in use) | none |
| A hostile model list injects text into the written configuration, or into a printed line | Ids must match a conservative pattern (letters, digits and `. _ : / -`, at most 128 characters) before they are ranked; the rest are skipped, and written values are escaped as before | `src/init.rs` (`ranking_drops_non_chat_models_and_hostile_ids`) |
| A provider steers the live-list choice, or a burst of tries exhausts a free tier | A model is written only if it answers a real request; at most four are tried per slot, one after another; the output names the choice and each failure, never the key | `src/init.rs` (`only_an_answering_model_is_written`, `four_failures_leave_a_slot_empty_and_each_slot_makes_at_most_four_requests`, `a_listed_model_that_answers_is_chosen_when_the_preferences_are_gone`) |
| A crafted link or a provider's text injects markup into the Decisions, Quota or Flow view | Fragment values are read against fixed lists or patterns and dropped otherwise; every string is rendered as text | `ui/src/decisions-query.test.ts`, `ui/src/decisions-view.test.tsx`, `ui/src/quota-view.test.tsx`, `ui/src/flow-query.test.ts`, `ui/src/flow-view.test.tsx` |
| The Decisions view shows or exports content | The API holds routing facts only; the view renders only documented fields and has no copy or export | `ui/src/decisions-view.test.tsx` (`shows only documented fields`) |

### B13: the gateway writes its own configuration file (`POST /admin/v1/config/write`)

With `[admin] allow_config_writes = true`, a credential holding `config_write` can replace the configuration file
([ADR 0042](adr/0042-a-direct-configuration-write-is-opt-in-conditional-and-atomic.md)). It is the first time the gateway
writes its own configuration while serving, so the boundary is the admin API reaching the filesystem. Off by default.

| Threat | Mitigation | Enforced by |
|---|---|---|
| A leaked credential rewrites configuration | Off unless the operator sets `allow_config_writes`; its own scope, which `config` and `read` do not imply; only the patch allowlist can be edited; switching it off by a reload takes effect at once | `tests/config_write.rs` (`writing_is_off_by_default_and_a_refusal_changes_nothing`, `the_config_scope_alone_cannot_write`) |
| A write enables writing or adds a credential, escalating itself | `admin` is outside the edit allowlist | `tests/config_write.rs` (`a_result_the_loader_rejects_and_an_admin_edit_write_nothing`) |
| A crash or a reader sees half a file | A flushed temporary file in the same directory and one rename; the temporary file is removed on every path | `tests/config_write_file.rs`, `tests/config_write.rs` (no leftover file) |
| Two editors overwrite each other | The fingerprint is checked in the pipeline and again just before the rename; writes are serialised with the reload lock | `tests/config_write.rs` (`two_writers_naming_the_same_fingerprint_let_exactly_one_win`), `tests/config_write_file.rs` |
| An outside editor changes the file in the instant between the final check and the rename, and loses the change | **Gap, accepted:** a rename cannot be made conditional on content without a lock the other editor does not take; the window is the time between one read and one rename. The operator's version control is the record, and there is no backup copy | None; documented here and in [the API guide](api.md#writing-the-configuration-file) |
| A bad configuration takes the gateway down | The same checks as a reload, including a serving build, run before anything is written; a failed reload keeps the old configuration serving | `tests/config_write.rs` (rejected edits leave the file and the running configuration) |
| The replacement has wider permissions, or a link is clobbered | The new file takes the old file's mode; a symbolic link is followed and kept | `tests/config_write_file.rs` |
| A secret leaks through the answer, the log or the metric | The diff is masked as in ADR 0034; the log has ids and fingerprints; the metric label is a fixed set | `tests/config_write.rs` (`a_secret_set_by_an_edit_appears_nowhere_in_the_answer`, the metric test) |
| A read-only deployment is half-written | The write fails before anything replaces the file and says `config_file_read_only`; the patch still works | `tests/config_write.rs` (`a_directory_that_cannot_be_written_is_reported_and_the_patch_still_works`) |
| A write bypasses review and the repository drifts from the gateway | Off by default and documented as unsuited to a pipeline-managed file; the fingerprint is exposed so drift can be alerted on (ADR 0025) | `docs/configuration.md`; the fingerprint metric |

### B14: making and ending overrides from the admin page (`add-override-actions`)

The admin page can make and end runtime overrides when the signed-in credential holds the `overrides` scope, and the gateway can preview one
(`POST /admin/v1/overrides/preview`, `read`). An override only removes targets and always expires, but it **fails closed**: one that leaves a
route with no target makes that route answer 503 until it ends, so the page is the first place a browser session can take a route down.

| Threat | Mitigation | Enforced by |
|---|---|---|
| A stolen browser session with the everyday credential takes a route down | The everyday credential has `read` only; the page offers no action for it and the gateway refuses a write with 403. Acting needs a separate ops credential with an expiry, signed in on purpose | `tests/admin_overrides_preview.rs` (scope), `ui/src/overrides-actions.test.tsx` |
| A cross-site page makes the browser make an override | The page's proxy refuses cross-site requests, requires a matching `Origin` and a JSON body on a write, and the credential is a bearer header held in memory, not a cookie the browser sends | `tests/ui.rs` (existing proxy rules) |
| An override is made without seeing its effect | The preview is read from the gateway before Make is enabled; a route it would leave with no target is named and needs an explicit tick; a failed preview disables Make | `ui/src/overrides-actions.test.tsx` |
| The preview and the planner disagree, so the warning is wrong | The preview applies the planner's own removal rule over its route targets, counts the overrides already in force, and a test compares it with `explain` after the override is made | `tests/admin_overrides_preview.rs` |
| **Gap, stated:** the preview counts a route's pool and not an individual request | A request needing a capability the remaining targets lack can still fail on a route the preview says keeps targets; the preview says so in its `note` and the page shows it | the `note` field; `docs/routing.md` |
| A preview becomes a way to probe the configuration | It needs `read` and returns only what `GET /admin/v1/config` already gives that credential | `tests/admin_overrides_preview.rs` |
| An override made by mistake stays | It expires on its own (the gateway's default and maximum) and ending it is one confirming press | `tests/overrides_store.rs` (expiry), `ui/src/overrides-actions.test.tsx` |

### B15: editing the configuration from the admin page (`add-ui-config-edit`)

The Config view can draft edits (a route's targets, a target's strengths and quality, removing a target) for a credential with the `config` scope,
have the page check that they load (by itself, once the draft stops changing) and export them as TOML text; it no longer applies them (from `add-ui-config-pages-export`; the write endpoint and ADR 0042 are
unchanged for other callers). The page adds no authority: it is a client of `POST /admin/v1/config/patch`, which already enforces scope, allowlist,
fingerprint and the reload check.

| Threat | Mitigation | Enforced by |
|---|---|---|
| A read-only credential changes the configuration | The page offers no control without `config` and never writes; the gateway refuses the check regardless | `ui/src/config-edit.test.tsx`, the admin scope tests |
| An edit is checked or exported against a configuration the reader did not see | The check sends the fingerprint the page read; a result is shown and exported only for the draft and fingerprint it was made for, and a late answer for an older draft is dropped | `ui/src/config-check.test.tsx`, `ui/src/config-edit.test.tsx` |
| The page floods the gateway with checks (a fast-changing draft, a held key, a timer bug), now that the page sends a check without a button press (`add-ui-config-draft-flow`) | One check in flight, a 700 ms pause before sending, never two closer than two seconds, none while the tab is hidden, none after a refusal until the draft changes, none for an empty draft or one over 64 edits | `ui/src/config-check.test.tsx` (fake timers), and the isolation test's patch client at that rate |
| The extra checks move the request path, since the patch runs on the serving runtime | The rate above caps it; the isolation test now runs a patch client at one check every two seconds in its load, and `ISOLATION_PATCH=flood` shows the cost of one | `tests/isolation.rs`, `docs/performance.md` (Run 28) |
| A name in the gateway's refusal makes the page write something the reader did not touch, or injects markup | The explanation uses only names (in backticks in the message) that the draft itself touches, matched exactly, and everything is rendered as text | `ui/src/config-edit-model.test.ts`, `ui/src/config-edit.test.tsx` |
| Removing a target silently removes it from routes the reader did not mean | The removal says which routes list the target before it is chosen, announces what it added, shows each added line in the draft and undoes with the removal; a line the reader chose themselves is never removed with it | `ui/src/config-edit-model.test.ts`, `ui/src/config-edit.test.tsx` |
| An exported name breaks out of its string and adds a key or section when the text is pasted | Section names are quoted keys and every name and value is an escaped string or a number; the page shows the text as text | `ui/src/config-export.test.ts`, `ui/src/config-edit.test.tsx` |
| A secret appears in what is exported | The export has only values the reader drafted and names the gateway listed; the diff, which carried masked hashes, is no longer shown | `ui/src/config-export.test.ts` |
| A cross-site page makes the browser patch | The proxy's origin and JSON rules; the credential is a bearer header in memory | `tests/ui.rs` |
| **Gap, stated:** a pool route's resulting members are not shown | A pool that would resolve to nothing is refused by the reload check, and the page says a pool's members follow strengths | `ui/src/config-edit.test.tsx` |

## Gaps, in the order I would close them

1. **Report channel.** A security policy and private reporting ([SECURITY.md](https://github.com/gschaetz/humpyard/blob/main/SECURITY.md)). Done with this page.
2. **Failed-authentication limits**, for clients and for the admin API. (Per-key rate and concurrency limits are done.)
3. **An explicit, configurable request-body limit** with a test, replacing the framework default.
4. **Say plainly that the gateway speaks HTTP** and that TLS, in front of it, is required wherever a bearer key or an admin credential crosses a network.
5. **Release provenance and repository hygiene:** artifact attestations and an SBOM for the binaries and the image; pin CI actions by commit; automated dependency updates for cargo, npm and the actions; secret scanning with push protection on the repository (the pre-commit check is not in CI).
6. **A test that provider keys are not forwarded on a redirect** in chat calls, and a schema test that no ledger column can hold content.
7. ~~The admin GUI lands with its own threat model and re-checks it against what was built.~~ Done: [the admin GUI page](admin-gui.md#threat-model-check) records the check.
8. **Heavy reads under a CPU limit of one core or less.** Raise the gateway container's CPU limit to 2, or move heavy reads to a separate process working from a local snapshot of the ledger (ADR 0036). Until then the isolation test passes on the host and fails in a container limited to 1 CPU or less.
9. **The decisions lookup by request id** uses a filter pattern that stops SQLite using its index (308 ms at 1M rows); rewrite the optional filters.
10. **A per-credential rate limit on the admin API.** The heavy-read gate bounds how much work reads can do, but a `read` credential can still ask as fast as it likes, and the series (a heavier read) and the GUI's refreshing pages make repeated reads normal. Many visible GUI tabs add up on the gateway; there is no server-side limit.
11. **An alert for a client key that stays revoked.** `humpyard_admin_revocations_active` and the `HumpyardAdminRevoked` rule cover admin credentials only; a key revocation has neither, so a key revoked and forgotten is quiet. Add a gauge and a rule like the admin ones.
12. **A client's request for thinking cannot reach an OpenAI-compatible endpoint that has a `reasoning_effort` default.** The translation drops the Anthropic `thinking` object; map it to an effort in the translation layer, or serve those endpoints through a native Anthropic upstream (roadmap).
13. **A single-machine gateway has no client keys** (`humpyard up`, B12): any local user of a shared machine can send requests through it. Accepted for the one-machine case it is for; closing it means a per-run client key handed to the page, which is a second stored or shown secret.
14. **`humpyard up` killed outright leaves its gateway running** (B12): the child has no way to learn that its parent is gone. The next `up` refuses with the address in use. A watchdog in the child would need a change to `serve`.
15. **A built-in reference price can be out of date or wrong** (`add-reference-baselines`, B3): the table is a person's copy of a vendor's published list price. It only feeds an estimate that says so and shows its date; nothing that handles money reads it. A release-time review (AGENTS.md) is the control; an automatic check would make an unrelated pull request fail on the day a price ages.
16. **The live-list choice can pick a poor model that happens to answer** (`add-live-preset-discovery`, B3): ranking by name, context and size is a convenience, not a judgement of quality; the output says the choice came from the live list and the usual models still win when listed. Change it with `humpyard models check`.
