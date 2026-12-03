# gateway-config Specification

## Purpose
Defines how operators configure and start the gateway, and how credentials are supplied.

## Requirements

### Requirement: TOML configuration
The gateway SHALL load a TOML file defining the listen address, any number of providers (name, base URL, API key env var name, timeout), targets with ordered endpoints, and routes with a built-in algorithm over named targets.

#### Scenario: Valid config
- **WHEN** `serve --config <path>` is run with a valid file
- **THEN** the server listens on the configured address

#### Scenario: Invalid config
- **WHEN** the file is missing a required field or has an unknown key
- **THEN** the process exits non-zero with a message naming the problem

#### Scenario: Dangling reference
- **WHEN** an endpoint names an unknown provider, or a route names an unknown target
- **THEN** the process exits non-zero naming the missing reference

#### Scenario: Duplicate names
- **WHEN** two providers, targets or routes share a name, or a route and a target share a name
- **THEN** the process exits non-zero naming the duplicate

### Requirement: API keys come from the environment
The configuration SHALL name an environment variable for each provider's API key and SHALL reject an inline key.

#### Scenario: Missing key variable
- **WHEN** a provider's named environment variable is unset at startup
- **THEN** startup fails with an error naming the provider and the variable

### Requirement: Config validation command
The CLI SHALL provide `check-config <path>` that validates a file without starting the server.

#### Scenario: Check a good file
- **WHEN** `check-config` runs on a valid file
- **THEN** it exits 0

### Requirement: Provider headers
The configuration SHALL allow each provider an optional `headers` table of additional HTTP headers, and SHALL reject header names or values that are not valid HTTP and names that would override authentication.

#### Scenario: Valid headers
- **WHEN** a provider declares `headers = { "x-app" = "conductor" }`
- **THEN** the configuration loads

#### Scenario: Authentication header rejected
- **WHEN** a provider declares a header named `authorization` or `x-api-key`
- **THEN** the process exits non-zero naming the provider and the header

#### Scenario: Invalid header name
- **WHEN** a provider declares a header whose name contains whitespace
- **THEN** the process exits non-zero naming the provider and the header

### Requirement: Keys, ledger and prices in configuration
The configuration SHALL allow `[keys.<id>]` entries (hash, optional route allowlist, budgets, `over_budget`), a `[ledger]` section naming the SQLite file, a `[budget]` section with the restricted fraction and price ceiling, and an optional `price` (input, output, optional cached input, USD per million tokens) on each endpoint.

#### Scenario: Valid budget config
- **WHEN** the file declares a key with `daily_usd`, a ledger path and priced endpoints
- **THEN** it loads

#### Scenario: Budget without ledger
- **WHEN** a key declares a budget but no ledger path is configured
- **THEN** startup fails explaining that budgets need a ledger

#### Scenario: Invalid limits
- **WHEN** a limit is negative or `restricted_at` is outside 0 to 1
- **THEN** startup fails naming the field

### Requirement: Shutdown grace period
The configuration SHALL accept an optional top-level `shutdown_grace_secs`, a whole number of seconds from 0 to 3600 with a default of 30, bounding how long the gateway waits for in-flight requests after a termination signal.

#### Scenario: Default
- **WHEN** the key is absent
- **THEN** the grace period is 30 seconds

#### Scenario: Out of range
- **WHEN** the value is above 3600
- **THEN** the process exits non-zero naming the key

### Requirement: Health configuration
The config MAY contain a `[health]` section with `failure_threshold` (default 3), `cooldown_secs` (default 30) and `max_cooldown_secs` (default 300). A threshold of 0 SHALL disable endpoint health tracking. Invalid values (cooldown 0 while enabled, max below cooldown, values above one day) SHALL be rejected naming the key.

#### Scenario: Defaults
- **WHEN** the section is absent
- **THEN** health tracking is on with 3, 30 and 300

#### Scenario: Disabled
- **WHEN** `failure_threshold = 0`
- **THEN** no endpoint is ever skipped

#### Scenario: Invalid
- **WHEN** `max_cooldown_secs` is below `cooldown_secs`
- **THEN** loading fails naming `max_cooldown_secs`

### Requirement: Target strengths
A target MAY declare `strengths`: a list of at most 8 labels, each 1 to 32 characters of lowercase letters, digits, `-` and `_`, with no duplicates. Strengths SHALL NOT affect any request except through the pool routes that name them, and SHALL NOT remove a target from a request.

#### Scenario: Declared strengths
- **WHEN** a target declares `strengths = ["coding", "general"]`
- **THEN** the configuration loads and the target is a candidate for pools named `coding` and `general`

#### Scenario: Invalid strengths
- **WHEN** a strength is empty, longer than 32 characters, contains an uppercase letter or a space, is repeated on a target, or a target lists more than 8
- **THEN** the configuration is rejected with a message naming the target and the strength

### Requirement: Pool routes
A `passthrough`, `fastest` or `random` route SHALL accept `pool = { strength = "...", min_context_window = N }` in place of `targets`, with `min_context_window` optional. The route's targets SHALL be every target that carries the strength and, when a window is given, has at least one endpoint declaring a `context_window` of at least that value, resolved when the configuration is loaded or reloaded and ordered by target name. `pool` and `targets` SHALL NOT be combined, and `weights` SHALL NOT be combined with `pool`.

#### Scenario: Resolved at load
- **WHEN** targets `a`, `b` and `c` carry `general` and `d` does not, and a route has `pool = { strength = "general" }`
- **THEN** the route's targets are `a`, `b`, `c` and a request to the route never considers `d`

#### Scenario: Minimum context window
- **WHEN** a pool sets `min_context_window = 32000` and target `a` declares a 64000 window, `b` declares 8000 and `c` declares none
- **THEN** only `a` is a member, and `b` and `c` are reported as left out with the reason

#### Scenario: Empty pool
- **WHEN** no target carries the pool's strength, or none qualifies
- **THEN** the configuration is rejected naming the strength and listing the strengths that exist

#### Scenario: Reload changes membership
- **WHEN** a reload adds the strength to another target
- **THEN** the route is rebuilt with the new membership and the reload log names the pool whose membership changed

#### Scenario: Strengths never refuse a request
- **WHEN** a request is served by a pool route
- **THEN** the only removals are the usual per-request ones (class, policy, capability, health); strengths remove nothing

### Requirement: Two switches
Discovery SHALL be off unless `[discovery] enabled` is true (which requires `file`) and the provider has `discover` with `enabled` true (the default). With the master switch off the generated file SHALL NOT be read and `models sync` SHALL refuse to write; a provider with `enabled = false` SHALL have its generated targets skipped by the loader at once and removed by the next sync.

#### Scenario: Master switch off
- **WHEN** `[discovery] file` is set and `enabled` is false or absent
- **THEN** the file is not merged, the state is reported as disabled, and `models sync` exits 2 naming the switch

#### Scenario: One provider opts out
- **WHEN** two providers have generated targets and one sets `discover.enabled = false`
- **THEN** the other provider's targets still load and the opted-out provider's are skipped

### Requirement: Discovery opt-in and settings
A provider MAY set `discover = { strengths = [...], confirm = true }` (requires `price_source`), and the configuration MAY have `[discovery]` with `file`, `class` (default `public`), `max_added_per_run` (default 10), `max_removed_fraction` (default 0.5) and `exclude` (a list of `provider/model` ids).

#### Scenario: Opting in without a source
- **WHEN** a provider sets `discover` but not `price_source`
- **THEN** the configuration is rejected naming the provider

### Requirement: The generated file is merged, strictly, and fails safe
When `[discovery] file` names a file, `serve` SHALL parse it at load and on every reload and merge its targets, accepting it only if it contains nothing but `[targets.auto-*]` on providers that exist and have `discover` set, no more than 500 targets, no (provider, model) pair that a hand-written target already uses, and every endpoint priced at zero. A file that does not meet this, or is missing or empty, SHALL be ignored with a log line and a gauge, and the gateway SHALL serve with the main configuration alone. `serve` SHALL NOT fetch any data to do this.

#### Scenario: A valid generated file
- **WHEN** the file holds `auto-groq-x` with the strength `general`
- **THEN** a pool of `general` includes it after the next reload

#### Scenario: An invalid generated file
- **WHEN** the file contains a table other than a target, or a priced endpoint
- **THEN** it is ignored in full and the gateway serves with the main configuration

#### Scenario: Reload sees the file
- **WHEN** only the generated file changes
- **THEN** the gateway reloads

### Requirement: Generated targets are visible
Generated targets SHALL be named `auto-*`, SHALL be marked as generated in `route/explain`, and the number loaded and the file's state SHALL be exposed as metrics.

#### Scenario: Explain marks them
- **WHEN** a client explains a route whose pool includes a generated target
- **THEN** the target is reported with `generated = true`

### Requirement: Declared quality
A target MAY declare `quality`, a number from 0 to 1. A pool MAY set `min_quality`; its members SHALL be the targets that carry the strength, satisfy any `min_context_window`, and declare a `quality` of at least `min_quality`. A target with no declared quality SHALL NOT qualify, and SHALL be reported as left out with the reason `quality_undeclared` (or `quality_below`).

#### Scenario: A quality floor
- **WHEN** targets declare qualities 0.7, 0.5 and none, and a pool sets `min_quality = 0.6`
- **THEN** only the first is a member, and explain lists the others with `quality_below` and `quality_undeclared`

#### Scenario: Out of range
- **WHEN** a quality is below 0 or above 1, or `min_quality` is
- **THEN** the configuration is rejected naming the target or route

### Requirement: Override settings and the manage_overrides key setting
The configuration MAY set `[overrides] default_secs` (default 14400) and `max_secs` (default 86400, at most 604800), with the default not above the maximum, and a key MAY set `manage_overrides = true` (default false). Invalid values SHALL be rejected when the configuration loads.

#### Scenario: A default above the maximum
- **WHEN** `default_secs` is greater than `max_secs`
- **THEN** the configuration is refused

### Requirement: A provider may name fields to drop
A provider MAY set `drop_fields` to a list of non-empty strings. An empty name SHALL be refused when the configuration loads, and the absence of the setting SHALL mean no fields are removed.

#### Scenario: A valid list
- **WHEN** a provider sets `drop_fields = ["store", "prompt_cache_key"]`
- **THEN** the configuration loads

#### Scenario: An empty name
- **WHEN** a provider's `drop_fields` contains an empty string
- **THEN** the configuration is refused naming the provider

### Requirement: A provider may set extra content for tool calls
A provider MAY set `tool_call_extra_content` to a table. A value that is not a table SHALL be refused when the configuration loads, and its absence SHALL mean tool calls are sent unchanged.

#### Scenario: A valid table
- **WHEN** a provider sets `tool_call_extra_content = { google = { thought_signature = "skip_thought_signature_validator" } }`
- **THEN** the configuration loads

#### Scenario: Not a table
- **WHEN** a provider sets `tool_call_extra_content = "x"`
- **THEN** the configuration is refused naming the provider

### Requirement: The configuration may define an admin section
The configuration MAY contain `[admin]` with an optional `listen` address and any number of `[admin.credentials.<id>]` entries (hash, scopes, optional `expires`). An `[admin]` section with no credentials SHALL leave the admin API disabled, and `listen` without credentials SHALL be refused.

#### Scenario: Listen without credentials
- **WHEN** `[admin] listen` is set and no credential is defined
- **THEN** the configuration is refused

#### Scenario: No section
- **WHEN** the configuration has no `[admin]` section
- **THEN** it loads as before and the admin API is disabled

### Requirement: Admin credentials follow the configuration lifecycle
Admin credentials SHALL be part of the configuration snapshot: a reload SHALL apply additions, removals and changed scopes or expiry atomically, a rejected reload SHALL leave the previous credentials in force, and the configuration fingerprint SHALL change when they change.

#### Scenario: Scopes narrowed by reload
- **WHEN** a credential's scopes are reduced in the file and the gateway reloads
- **THEN** the next request is judged against the new scopes

#### Scenario: A bad reload
- **WHEN** a reload is rejected
- **THEN** the credentials from the previous configuration remain in force

### Requirement: Credentials are never echoed to client keys
`GET /v1/config`, which any key with `read_config` may call, SHALL report the admin section only as whether it is enabled, its listener and the number of credentials, never ids, scopes, expiry or hashes. `check-config` and `GET /admin/v1/config` SHALL show each credential by id, scopes and expiry, and none of them SHALL ever show a hash or a secret.

#### Scenario: A client key reads the configuration
- **WHEN** a key with `read_config` reads the effective configuration
- **THEN** it sees the number of admin credentials and nothing that identifies or describes them

#### Scenario: The operator checks a file
- **WHEN** `check-config` runs on a file with admin credentials
- **THEN** it prints each credential's id, scopes and expiry and no hash

### Requirement: Key limits
A key MAY set `max_requests_per_minute` and `max_concurrent`, each a positive integer. `max_requests_per_minute` SHALL NOT exceed 100000. A zero, negative or non-integer value, or a value above the maximum, SHALL be rejected with a message naming the key and the setting. The effective configuration SHALL show a key's limits.

#### Scenario: A valid limit
- **WHEN** a key sets `max_requests_per_minute = 60` and `max_concurrent = 4`
- **THEN** the configuration loads and the effective configuration shows both

#### Scenario: A zero limit
- **WHEN** a key sets `max_concurrent = 0`
- **THEN** the configuration is rejected naming the key and `max_concurrent`

#### Scenario: Too large a window
- **WHEN** a key sets `max_requests_per_minute = 1000000`
- **THEN** the configuration is rejected naming the key and `max_requests_per_minute`

### Requirement: Model aliases
The configuration MAY define `[aliases.<id>]` tables, each with a required `model` naming an existing route or target, and optional `display_name` and `description` strings. A configuration with no `[aliases]` SHALL load and behave as before.

#### Scenario: Valid alias
- **WHEN** `[aliases.claude-deep]` has `model = "deep-thinker-public"` and that route exists
- **THEN** the configuration loads and `claude-deep` is a requestable model

#### Scenario: Dangling alias
- **WHEN** an alias's `model` names no route or target
- **THEN** the configuration is rejected with a message naming the alias and listing the names that exist

#### Scenario: A key cannot grant an alias
- **WHEN** a key's `allowed_routes` names an alias
- **THEN** the configuration is rejected with the existing unknown route or target message

#### Scenario: Reload applies aliases
- **WHEN** a reload adds, changes or removes an alias
- **THEN** new requests use the new alias set and requests already in flight are unaffected

### Requirement: Alias names and labels are validated
An alias id SHALL be 1 to 64 characters of lowercase letters, digits, `.`, `_` and `-`, and SHALL NOT equal any route, target or other alias name. A `display_name` SHALL be at most 64 characters and a `description` at most 256, with no control characters.

#### Scenario: Collision
- **WHEN** an alias id equals a route, target or another alias name
- **THEN** the configuration is rejected with a message naming the alias and the name it collides with

#### Scenario: Invalid fields
- **WHEN** an alias id has an uppercase letter or a space, or a label is over its limit or holds a control character
- **THEN** the configuration is rejected with a message naming the alias and the field

### Requirement: Aliases can be switched off
The configuration MAY set the top-level `model_aliases` to `true` or `false`; it SHALL default to `true`. When `false`, the gateway SHALL NOT resolve aliases or list them, while the `[aliases]` tables are still parsed and validated.

#### Scenario: Default on
- **WHEN** `model_aliases` is absent and aliases are configured
- **THEN** aliases are resolved and listed

#### Scenario: Switched off
- **WHEN** `model_aliases = false` and a client requests an alias
- **THEN** the gateway returns the model-not-found error and `/v1/models` lists no alias

#### Scenario: Invalid aliases still rejected when off
- **WHEN** `model_aliases = false` and an alias collides with a route name
- **THEN** the configuration is rejected, so turning the switch on later cannot fail a reload

### Requirement: An endpoint may declare a per-request cap
An endpoint MAY declare `max_request_tokens`, a whole number of at least 1: the most prompt tokens one request may carry to that provider. It is separate from `context_window` and SHALL NOT change a pool's `min_context_window` membership. An endpoint that declares no cap SHALL have none.

#### Scenario: A cap beside a large window
- **WHEN** an endpoint declares `context_window = 131072` and `max_request_tokens = 8000`
- **THEN** the configuration loads and a pool with `min_context_window = 32000` still includes the target

#### Scenario: No cap
- **WHEN** an endpoint declares no `max_request_tokens`
- **THEN** it has no cap and the endpoint behaves exactly as before

### Requirement: A per-request cap is validated
A `max_request_tokens` that is zero, negative, not a whole number or not a number SHALL be refused at load, naming the setting. One greater than the endpoint's declared `context_window` SHALL be refused at load, naming the target, the endpoint and the setting.

#### Scenario: Zero
- **WHEN** an endpoint declares `max_request_tokens = 0`
- **THEN** the configuration is rejected naming `max_request_tokens`

#### Scenario: Not a whole number
- **WHEN** an endpoint declares `max_request_tokens = 1.5` or `"8000"`
- **THEN** the configuration is rejected naming `max_request_tokens`

#### Scenario: Larger than the window
- **WHEN** an endpoint declares `context_window = 8000` and `max_request_tokens = 131072`
- **THEN** the configuration is rejected naming the target, the endpoint and `max_request_tokens`

### Requirement: An endpoint may declare request defaults
An endpoint MAY declare `request_defaults`, a table of request fields to add to a request sent to that endpoint when the request does not carry the field. An empty table SHALL be the same as none.

#### Scenario: A declared default
- **WHEN** an endpoint declares `request_defaults = { reasoning_effort = "none", temperature = 0.7 }`
- **THEN** the configuration loads and the effective configuration shows both fields on that endpoint

#### Scenario: Nothing declared
- **WHEN** an endpoint declares no `request_defaults`, or an empty table
- **THEN** requests to it are sent exactly as before

### Requirement: Only a short list of fields may be defaulted, each checked
For an endpoint of an OpenAI-compatible provider, `request_defaults` SHALL accept only `reasoning_effort`, `temperature`, `top_p`, `top_k`, `min_p`, `presence_penalty` and `frequency_penalty`, each with a value of its own type and range. Anything else SHALL be refused when the configuration loads and by `check-config`, naming the endpoint and the field.

#### Scenario: The ranges
- **WHEN** an endpoint declares `reasoning_effort` as a non-empty string, `temperature` from 0 to 2, `top_p` and `min_p` from 0 to 1, `top_k` as a whole number of at least 1, and `presence_penalty` and `frequency_penalty` from -2 to 2
- **THEN** the configuration loads

#### Scenario: An unknown field is refused
- **WHEN** an endpoint declares `request_defaults = { max_tokens = 100 }`
- **THEN** the configuration is refused, the message names the endpoint and `max_tokens`, and says which names are allowed

#### Scenario: A value out of range is refused
- **WHEN** an endpoint declares `request_defaults = { temperature = 5 }` or `{ top_k = 0 }` or `{ top_p = "high" }`
- **THEN** the configuration is refused and the message names the endpoint, the field and the allowed range or type

### Requirement: The list of defaultable fields belongs to the endpoint's protocol
The names allowed in `request_defaults` SHALL depend on the protocol the endpoint speaks. OpenAI chat is the only protocol an endpoint speaks today. An endpoint of another protocol added later SHALL declare its own names, and no name SHALL be assumed to carry over from another protocol's list.

#### Scenario: One protocol today
- **WHEN** any endpoint declares `request_defaults` in the current release
- **THEN** it is checked against the OpenAI chat list

### Requirement: The effective configuration shows request defaults
`GET /v1/config` and the admin configuration view SHALL report each endpoint's `request_defaults` when it has any, and SHALL omit the field when it has none. A reload SHALL apply an added, changed or removed `request_defaults` to the requests that start after it.

#### Scenario: Shown for the endpoint that has them
- **WHEN** one endpoint of a target declares defaults and another does not
- **THEN** the view shows the defaults on the first and no `request_defaults` field on the second

#### Scenario: Changed by a reload
- **WHEN** the file's `temperature` default changes from 0.7 to 0.5 and the gateway reloads
- **THEN** a request that starts after the reload is sent with 0.5

### Requirement: The admin section may allow the gateway to write its own configuration file
The `[admin]` section MAY contain `allow_config_writes`, a boolean that defaults to `false`. When it is `true` the gateway SHALL accept `POST /admin/v1/config/write` from a credential with the `config_write` scope; when it is `false` or absent it SHALL NOT write its configuration file for any request. The setting SHALL be read from the configuration now serving, so a reload that sets it to `false` ends writes at once, and the configuration endpoints SHALL show it. `allow_config_writes = true` without any admin credential SHALL be refused, and no edit through the patch or write endpoints SHALL be able to change it.

#### Scenario: The default
- **WHEN** the configuration has an `[admin]` section without `allow_config_writes`
- **THEN** it loads, the setting is reported as `false`, and a write request is refused with 403 `config_writes_disabled`

#### Scenario: Writes enabled without credentials
- **WHEN** `allow_config_writes = true` and no admin credential is defined
- **THEN** the configuration is refused with a message naming the setting

#### Scenario: Switched off by a reload
- **WHEN** the file is changed to `allow_config_writes = false` and reloaded
- **THEN** the next write request is refused with 403 `config_writes_disabled`
