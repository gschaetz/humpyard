# Architecture invariants

Rules that must stay true as the code changes. Each names what enforces it, so a violation fails a
build instead of relying on review. When a rule changes, change it here, in the enforcing test and
in an ADR (`docs/adr/`) in the same change. Which checks guard performance, and when each runs, is in
[Fitness functions](fitness-functions.md).

## Structure

1. **Engine boundary.** Switchyard crates (`switchyard_libsy`, `_protocol`, `_translation`,
   `_llm_client`, `_runner`) are used only by the engine and edge modules (`error`, `pricing`,
   `pool`, `routing`, `metering`, `server`). Core modules (`clock`, `config`, `policy`, `auth`,
   `ledger`, `budget`) use gateway-owned types. Reason: Switchyard is pre-1.0; its churn must stay
   in a few files. *Enforced by* `tests/architecture.rs`.
2. **Layering.** Core modules may reference only the modules listed for them in the rules table
   (for example `budget` may use `clock`, `config`, `ledger`, `policy`); engine modules may not
   reference the HTTP edge (`server`). *Enforced by* `tests/architecture.rs`; a new module fails
   the test until it is given a layer.
3. **SQL stays in the ledger.** Only `src/ledger.rs` uses `sqlx`. *Enforced by* `tests/architecture.rs`.
4. **Only `main` prints.** Everything else logs through `tracing`. *Enforced by* `tests/architecture.rs`.
4b. **Quota never affects a request.** Provider usage is polled off the request path with a timeout;
    a slow, failing or malformed source only makes the snapshot stale, and stale or missing quota is
    reported as unknown, never guessed. The provider key goes only to that provider's own origin over
    https and is never logged or exposed (ADR 0015). *Enforced by* `tests/quota.rs`.
4a. **Serving never fetches prices.** Only `main` (the `humpyard prices` command) may use the
    `prices` module that reads price sources; prices reach the gateway through the config file only
    (ADR 0014). *Enforced by* `tests/architecture.rs`.

## Supply chain and builds

11. **Dependencies stay permissive, advisory-free and from crates.io.** Licences outside the
    allow-list in `deny.toml`, known vulnerabilities, yanked crates and non-crates.io sources fail
    the build. *Enforced by* the `deny` CI job (`cargo deny check`).
12. **The declared minimum Rust version builds** (`rust-version` in `Cargo.toml`), the docs build
    without warnings, and line coverage does not fall below the floor (currently 92%; baseline
    96.15% on 2026-10-07). The floor only ratchets up. *Enforced by* the `msrv`, `docs` and
    `coverage` CI jobs.

13. **Every commit is signed off (DCO).** Each non-merge commit in a pull request carries a
    `Signed-off-by` line, as `CONTRIBUTING.md` requires. *Enforced by* the `dco` CI job.

## Request path

5. **Order of checks.** A request is authenticated, checked against the key's route allowlist, checked
   against the key's rate and concurrency limits, and then against its budget *before* any upstream call is
   made. A limit is the authenticated key's, so a failed authentication changes no counter, and a request it
   refuses spends no budget. *Enforced by* `tests/auth.rs` (401/403 make no upstream call), `tests/budget.rs`
   (402 makes no upstream call), and `tests/key_rate_limit.rs` and `tests/key_concurrency.rs` (429 makes no
   upstream call, comes before the budget, and a permit comes back however the request ends).
6. **Routing never sees ineligible targets.** The policy narrows targets before any algorithm
   runs. *Enforced by* `tests/policy.rs`.
7. **Ledger writes never block a response, and are flushed before a graceful exit.** Entries go
   through a bounded queue with `try_send`; a full queue or failing database is counted, not
   surfaced. On SIGTERM/SIGINT `server::run` drains, cancels what outlives the grace period, and
   flushes the queue before returning; a request cancelled mid-flight still records the calls it
   paid for. *Enforced by* the ledger tests (`a_full_queue_drops_and_counts_instead_of_waiting`,
   `a_broken_database_never_blocks_or_fails_recording`, the `flush_*` tests), `tests/shutdown.rs`
   (including `run_waits_for_a_stalled_ledger_writer_before_returning`), `tests/shutdown_process.rs`
   (real signals against the binary) and `tests/usage.rs`
   (`a_request_cancelled_mid_flight_still_records_the_judge_call_it_paid_for`).
14. **Health never denies service.** A target whose endpoints are all cooling down is still tried
    unless another target remains (then it is left out of the plan, never the last one), a request is
    never refused because of health, and client errors never count against an endpoint. *Enforced by*
    `tests/health.rs` and `tests/health_eligibility.rs`
    (`health_never_denies_service_when_everything_is_cold`, `a_single_cold_target_is_still_tried`); see
    [ADR-0009](adr/0009-endpoint-health-lives-in-the-pool.md) and
    [ADR-0018](adr/0018-cold-targets-are-skipped-only-when-an-alternative-remains.md). The one deliberate
    exception is a [runtime override](routing.md#runtime-overrides): an operator who disables the last target of a
    route gets a 503 `override_no_target`, because that is what they asked for and removing the override restores
    service at once. Health itself still never refuses a request. *Enforced by* `tests/overrides_api.rs`
    (`disabling_the_last_target_refuses_and_removing_it_restores_service`).

15. **A reload is all or nothing.** A config that fails to load, validate or build, or that changes
    a setting a live process cannot change, leaves the running configuration untouched, and a
    request uses one configuration from start to finish. *Enforced by* `tests/reload.rs` and
    `tests/reload_process.rs`; see [ADR-0012](adr/0012-config-snapshot-reloaded-on-sighup.md).

16. **Decisions are metadata only, and recording them never hurts a request.** A decision holds
    routing facts, never a prompt or a response; client-supplied text is clipped; the write path
    is the ledger's bounded queue, so a failing database cannot fail or delay a request; a key
    reads only its own decisions. *Enforced by* `tests/decisions.rs` (including
    `prompts_and_responses_never_reach_the_database` and
    `a_broken_decision_table_never_affects_requests`); see
    [ADR-0013](adr/0013-decisions-recorded-per-request.md).

17. **Metric labels never carry client strings, and metrics are off the request's critical path.**
    Label values come only from the loaded configuration or fixed sets, so a client cannot grow
    the series or put content into them; key ids are opt-in, only on four counters and capped;
    `/metrics` has its own credential that opens nothing else; recording is non-blocking and never
    fails a request. *Enforced by* `tests/metrics_registry.rs`
    (`a_clients_strings_never_become_labels`, `distinct_key_labels_are_capped`) and `tests/metrics.rs`;
    see [ADR-0016](adr/0016-metrics-are-one-registry-with-bounded-labels.md).

18. **A strict route never calls a target outside its allowed classes.** Targets of other classes (and
    unclassed ones) are removed before the routing algorithm runs, so no failure, retry or tier
    substitution can reach them; the configuration fails to load if a strict route mentions an
    unclassed target or has no allowed target; health, budgets, selectors and headers can narrow a
    strict route but never add a target back. *Enforced by* `tests/strict_fallback.rs`
    (`a_strict_route_never_calls_a_disallowed_target`,
    `a_cooling_down_allowed_target_is_still_tried_and_nothing_is_added`,
    `strict_routes_are_validated_when_the_config_loads`); see
    [ADR-0017](adr/0017-strict-routes-exclude-disallowed-classes-before-routing.md).

19. **A target is removed for capability only on certainty, and only removed.** A target that cannot serve a
    request (a declared `tools = false` with tools, `vision = false` with images, or a prompt whose
    deliberately low estimate exceeds every declared window) is left out of the plan before the
    algorithm runs; undeclared means capable; a borderline prompt is never removed; capability never
    adds a target; a request no target can serve is refused with 400 `no_capable_target` before any
    upstream call. *Enforced by* `tests/capability_eligibility.rs`
    (`a_borderline_prompt_is_not_removed`, `an_endpoint_that_declares_nothing_is_capable`,
    `a_request_nothing_can_serve_is_refused_before_any_upstream_call`,
    `capability_never_adds_a_target_to_a_strict_route`); see
    [ADR-0019](adr/0019-declared-capabilities-remove-targets-that-cannot-serve-a-request.md).

20. **Ordering by speed ranks only what eligibility left.** A `fastest` route orders the targets that
    remain after class, policy, capability and health removal; it never adds a removed target back however
    fast its figure, and only answered attempts update a figure (a failure is never a speed sample).
    *Enforced by* `tests/latency_ordering.rs`
    (`ordering_never_brings_back_a_target_that_eligibility_removed`,
    `a_failed_attempt_is_not_a_speed_sample_and_the_request_falls_over`); see
    [ADR-0020](adr/0020-latency-ordered-routes-rank-only-what-eligibility-leaves.md).

21. **Strengths decide what a pool contains and nothing else.** A target's strengths are read only when a
    pool route's membership is resolved, at configuration load; they never remove a target from a request,
    and an undeclared context window never qualifies a target for a size-limited pool. *Enforced by*
    `tests/strengths_pools.rs` (`a_strict_route_narrows_a_pool_per_request_and_never_widens_it`,
    `a_minimum_window_counts_only_declared_windows_and_says_who_was_left_out`); see
    [ADR-0021](adr/0021-strengths-build-pools-at-load-time-and-never-remove-a-target.md).

22. **A dead endpoint cannot fail every request of a pool.** A 404, 401 or 403 (or a missing-model 400)
    counts against its endpoint, so it cools and is skipped; on `fastest` and pool routes it also moves the
    request to the next target. A 400 or 422 (`rejected`) moves a pool on without counting against its endpoint, and
    stops at the third different provider that rejects the request; other routes end the request unless they opt in.
    *Enforced by* `tests/unavailable_endpoints.rs` (`a_dead_first_target_no_longer_fails_a_fastest_route_or_a_pool`,
    `a_rejected_request_moves_a_pool_on_without_cooling_the_endpoint`,
    `three_different_providers_rejecting_a_request_stop_it`,
    `a_rejected_request_ends_the_request_on_routes_that_do_not_opt_in`,
    `other_routes_keep_their_behavior_unless_they_opt_in`); see
    [ADR-0023](adr/0023-answers-that-describe-the-endpoint-make-it-unavailable.md) and
    [ADR-0026](adr/0026-a-request-a-pool-member-rejects-moves-on-within-a-bound.md).

## Data and secrets

8. **No plaintext secrets.** Provider keys come from environment variables; client keys exist only
   as SHA-256 hashes in config; neither keys nor hashes appear in logs. *Enforced by* the config
   tests, `tests/auth.rs` (log checks) and `Debug` redaction tests.
9. **Money is integer micro-USD, and numeric conversions are checked.** Cost is computed and
   stored as whole micro-USD; floating point appears only at the config and display edges, and
   every integer/float conversion on money and token paths goes through `src/num.rs`. *Enforced
   by* the denied `clippy::cast_*` lints in `Cargo.toml` (run by CI), the `num` and `pricing`
   tests, and, for production code, denied `unwrap_used`, `expect_used` and `panic`. Property
   tests are planned (`harden-engineering` group 6).
10. **The ledger refers to key ids, never hashes.** Identity changes (for example database-managed
    keys) must not require a ledger migration. *Enforced by* review and the ledger schema; see
    [ADR-0003](adr/0003-config-first-virtual-keys-behind-keystore.md).

23. **A configuration patch writes nothing and is checked by the reload path.** `POST /admin/v1/config/patch`
    produces a diff and a fingerprint from typed edits and changes neither the file, the ledger, the reload
    status nor the running configuration, whatever the outcome; the edited text must pass the same function a
    reload uses (loader and restart-only checks) before a diff is offered; the `admin` table, key hashes and key
    existence cannot be edited through it; and no key hash, credential hash or provider header value appears in
    its answer. *Enforced by* `tests/config_patch.rs`
    (`no_outcome_writes_the_file_reloads_or_changes_the_running_configuration`,
    `edits_outside_the_editable_sections_are_refused_naming_the_edit`,
    `removing_a_provider_shows_its_header_without_the_value`,
    `a_hash_near_an_edit_is_masked_in_the_context`), `server::tests::every_setting_that_needs_a_restart_is_refused_by_the_shared_check`
    and the `config::patch` unit tests; see [ADR-0034](adr/0034-a-configuration-patch-is-typed-edits-checked-by-the-reload-path-and-written-by-no-one.md).

24. **Heavy ledger reads never run on the serving runtime, never take the writer's connections, and never queue.**
    Statistics, session views, the switches report and the route explain's recent numbers fold up to 50,000 ledger
    rows. Their per-row work is a private `fold` run on the blocking pool, reached only through
    `ledger::off_runtime`; they read through the ledger's read pool (connections that refuse writes and give up
    after one second for the lock and two for a connection), never the writer's; and each is rationed by
    `server::heavy`: one at a time per surface (the administrative API and the client API have a gate each), a
    second answered `503` with `Retry-After` and never queued (the route explain skips its recent numbers instead),
    and identical reads sharing one result for ten seconds. Reason: a fold on a worker stalls every request on a
    small runtime, a read that takes the writer's connection drops usage entries, and an unrationed loop of reads
    is a denial of service on the process that serves every request. *Enforced by* `tests/architecture.rs`
    (`heavy_ledger_reads_stay_off_the_runtime_and_behind_the_gate`, with a sample-source test for each way to break
    it: a read through the writer's pool, a fold that is public or run inline, a server module that calls a heavy
    read without the gate), `tests/ledger_read_pool.rs`, `tests/heavy_reads.rs`, and the isolation tests
    (`tests/isolation.rs`; the budgets and what a CPU limit does are in [Performance and scale](performance.md));
    see [ADR-0036](adr/0036-admin-and-ui-work-must-not-change-the-request-paths-performance.md).

25. **An actor is a label: nothing reads one to authorize, limit, budget or route a request.** An actor (a human or an
    agent) and its owner say who a key is for. They are carried on the key's record, written onto each decision as
    ids, counted by the administrative statistics and shown by the configuration view and the key's own info; a key's
    routes, budgets, limits and privileges come only from the key and its profile. Outside the code that defines
    them (`config/`), carries them (`auth.rs`), stores and counts them (`ledger`) or displays and groups by them
    (`server/config_view.rs`, `server/decisions.rs`, `server/stats.rs`, `server/series.rs`), no source text names an
    actor or an owner, and `server.rs` names them on four exact lines: two that write them onto the decision and two
    that show them in the key's own info. Reason: a second place that decides what a key may do is a second source of
    truth for authority, and a label that quietly becomes a permission is how an owner field ends up widening what
    the file granted. *Enforced by* `tests/architecture.rs` (`no_module_reads_an_actor_or_an_owner_to_decide_anything`,
    with a sample-source test for each way to break it: a policy, a limiter, a budget or a selector that reads one, a
    request handler that branches on one, and a handler outside the display code that reads one) and
    `tests/actors.rs` (`an_actor_changes_nothing_a_key_may_do`); see
    [ADR-0037](adr/0037-an-actor-names-who-a-key-is-for-and-grants-nothing.md).

26. **Only `humpyard up` reads the key file, nothing returns a key from it, and the gateway still reads keys from the environment alone.** `up` may keep provider keys in one file (`keys.env`, mode `0600`, in a directory of mode `0700`) and hands their values to the gateway it starts as the environment variables the configuration already names; the page can add, replace or remove a key and learns only whether a provider has one and where it comes from. `serve`, `ui`, `ctl` and every other command never read the file, and the configuration loader still refuses an inline key. Reason: a secret kept for convenience is a secret with a reader, and the guarantee is that the reader is one command, the reach is one user, and nothing can ask for the value back. *Enforced by* `tests/architecture.rs` (`only_the_up_command_uses_the_key_store`), `tests/up_keystore.rs`, `tests/up_local.rs` (no response, listing or log carries a key) and `tests/up_run.rs` (no key on a command line); see [ADR-0039](adr/0039-a-local-key-file-is-read-only-by-up-and-never-shown-again.md).

27. **The built-in reference prices are read only by the baseline comparison and the admin configuration listing.** The gateway carries a small table of other vendors' list prices (`reference/<name>`, each with a label and the day it was written) so the savings comparison works with no priced endpoint. It never prices a request, a budget, a quota or a ledger row: the only prices that do are the ones in the configuration. Every figure computed from it says it is built in, names its date and says list prices change; a provider may not be named `reference`. Reason: a table that goes out of date must not be able to move money. *Enforced by* `tests/architecture.rs` (`only_the_baseline_comparison_and_the_config_listing_read_the_reference_prices`), `tests/baseline_stats.rs` (`a_reference_does_not_change_what_anything_costs`) and `src/config/tests.rs` (`a_provider_may_not_be_named_reference`); see [ADR-0040](adr/0040-built-in-reference-prices-are-read-only-by-the-baseline-comparison.md).
28. **The running configuration changes only by a reload of the file or by an expiring override.** Only the reload path in `server.rs` replaces the configuration snapshot, only the override store (and the endpoints in front of it) holds the means to steer routing at runtime, and the modules that build a configuration patch never write a file; the one place a file write may live is `config/write.rs`, which replaces the file only through `POST /admin/v1/config/write` and only when `[admin] allow_config_writes` is on, the caller holds `config_write`, the checked fingerprint is still the file's, and the replacement is one rename of a flushed temporary file (ADR 0042). Reason: a UI or an API that could change configuration by a third route would give the operator two places where it lives, and they would drift. *Enforced by* `tests/architecture.rs` (`only_a_reload_swaps_the_configuration_snapshot`, `only_the_override_store_and_its_endpoints_hold_the_override_store`, `the_config_modules_do_not_write_files_except_the_config_writer`), `tests/config_write.rs` and `tests/config_write_file.rs`; see [ADR-0025](adr/0025-the-ui-has-no-state-of-its-own.md) and [ADR-0042](adr/0042-a-direct-configuration-write-is-opt-in-conditional-and-atomic.md).
