## ADDED Requirements

### Requirement: The Config view shows what the running gateway loaded
The admin page SHALL have a Config view, chosen by the address like the other views, that reads `GET /admin/v1/config` with only the `read` scope. It SHALL show the configuration's fingerprint and when it was loaded, the listen address, whether a ledger is configured, the decision retention, the reload poll, whether discovery is on with its state and how many targets it generated, and whether the admin API may write the configuration file. When the fingerprint changes while the page is open it SHALL say that the gateway reloaded its configuration and when.

#### Scenario: What is running
- **WHEN** the Config view is opened
- **THEN** it shows the fingerprint and the load time, and whether a ledger is configured and config writes are allowed

#### Scenario: A reload while the page is open
- **WHEN** a refresh returns a different fingerprint than the page first read
- **THEN** the view says the gateway reloaded its configuration and shows the new load time

### Requirement: The Config view shows providers, targets and where each came from
The Config view SHALL list each provider with its base URL, whether an API key is set, its timeout and retries, the names (never the values) of its extra headers, and its price and quota sources, and SHALL list each target with its class, strengths, quality, endpoints and where it came from: `file`, `generated` or `override` (an override is currently removing it). It SHALL count the targets by source and let the reader filter by source and by a text filter on the name. It SHALL NOT show, and SHALL NOT ask for, any secret.

#### Scenario: Where a target came from
- **WHEN** discovery generated a target and an override is removing another
- **THEN** the first is shown as generated and the second as override, and the counts per source add up to the number of targets

#### Scenario: A provider's key
- **WHEN** a provider has an API key configured
- **THEN** the view says a key is set and never shows it

#### Scenario: Filtering targets
- **WHEN** the reader filters by source `generated` and the text `kilocode`
- **THEN** only generated targets whose name contains `kilocode` are listed, and the filter is in the address

### Requirement: The Config view shows each route's pool and what it leaves out
The Config view SHALL list each route with its type and source and let the reader open it to see its resolved pool members and the targets left out of the pool, each with the reason the gateway gives.

#### Scenario: A target left out
- **WHEN** a route's pool leaves out a target with the reason "below the route's minimum context window"
- **THEN** opening the route shows that target and that reason

### Requirement: The Config view shows keys, profiles, actors and admin credentials without secrets
The Config view SHALL list each client key by id with the routes it may use, its budget behaviour and limits, its rate and concurrency limits, its profile, actor and owner and whether it may read the configuration; each profile and actor as the API gives them; and each admin credential by id, scopes and expiry. It SHALL show only what the API returns, which omits every secret, and every string from the gateway SHALL be shown as text.

#### Scenario: A key's limits
- **WHEN** a key has a daily budget and a rate limit
- **THEN** the view shows them beside its id and the routes it may use, and shows no key value

#### Scenario: A hostile name
- **WHEN** a provider, target, route or key name contains markup
- **THEN** it is shown as text

### Requirement: The Config view's parameters are untrusted and its read is polite
The Config view's address parameters (the source filter, the text filter and the time zone) SHALL be read against fixed lists and a conservative pattern, and a value that does not match SHALL be dropped. The text filter SHALL be applied in the page and never sent to the gateway. The view SHALL refresh under the same rules as the other views, SHALL read no endpoint other than the configuration, and SHALL never change it.

#### Scenario: A hostile filter
- **WHEN** the address holds a text filter with markup or more than 64 characters
- **THEN** it is dropped and the full lists are shown

#### Scenario: Nothing is written
- **WHEN** the Config view is used
- **THEN** no request other than the configuration read is made

## MODIFIED Requirements

### Requirement: The Overrides view says what an override can cause
The Overrides view SHALL state that an override only removes, expires, and fails closed, so that an override which leaves a route with no target makes that route answer 503 until it expires or is removed. When no override is in force it SHALL say so and that every target is eligible apart from endpoint health, and SHALL say briefly that overrides are kept in the ledger, so a gateway without one never has any. It SHALL NOT claim to know whether a ledger is configured, which the overrides list does not say.

#### Scenario: Nothing in force
- **WHEN** the list is empty
- **THEN** the view says no override is in force and that every target is eligible apart from health

#### Scenario: An empty list cannot tell why it is empty
- **WHEN** the list is empty
- **THEN** the view also says overrides are kept in the ledger, so a gateway without one never has any, and does not say which case this is
