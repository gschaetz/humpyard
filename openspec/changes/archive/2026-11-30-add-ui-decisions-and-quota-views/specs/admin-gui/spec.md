# Spec Delta

## ADDED Requirements

### Requirement: The page has views chosen by the fragment
The page SHALL offer the Models view (the existing query view), a Decisions view and a Quota view, and SHALL keep the chosen view in a `view` parameter of the URL fragment. The parameter is read against a fixed list: an unknown or missing value SHALL open the Models view. Each view SHALL read only its own parameters and ignore the rest. Switching views SHALL NOT call the API for another view's data, and the credential SHALL never be written to the fragment.

#### Scenario: A link opens a view
- **WHEN** the page is opened with `#view=quota`
- **THEN** the Quota view is shown and no decisions are requested

#### Scenario: An unknown view is the default
- **WHEN** the fragment says `view=anything-else`
- **THEN** the Models view opens

#### Scenario: Another view's parameters are ignored
- **WHEN** the Quota view is opened with `route=fast&outcome=ok` in the fragment
- **THEN** it shows the same as without them

### Requirement: The Decisions view lists recent decisions and filters them
The Decisions view SHALL list the newest decisions of every key from the admin API, each row showing the time (in the viewer's chosen time zone), route, key, outcome, status and the serving target. It SHALL offer filters for route (from the routes the gateway lists), outcome (from a fixed list of known outcomes), key (a key id) and time (the last hour, day or week), and SHALL pass them to the API, never filter a longer list itself. It SHALL ask for 50 rows and offer to show more up to the API's limit of 500. The filters SHALL be kept in the fragment and read against fixed lists or a conservative pattern; a value that does not match SHALL be dropped. Failures to load SHALL be shown in words with a retry.

#### Scenario: A filter narrows the list
- **WHEN** the outcome filter is set to `rate_limited`
- **THEN** the request carries `outcome=rate_limited` and only those rows are shown

#### Scenario: A hostile fragment value is dropped
- **WHEN** the fragment carries a route or key containing quotes, angle brackets or more than 64 characters
- **THEN** that filter is ignored and the request does not carry it

#### Scenario: More rows on request
- **WHEN** the person asks to show more
- **THEN** the view asks for a larger limit (never above 500) and keeps the filters

### Requirement: A decision opens to show why each endpoint was tried
Opening a decision SHALL show its attempts in order (target, provider, model, class, outcome, milliseconds), the provider's scrubbed message for each failed attempt, the request facts the API gives (stream, estimated prompt tokens, tools, images) and any response signals. A decision SHALL be addressable by its request id in the fragment, read against a pattern of letters, digits, `-` and `_`, and a request id that matches no decision SHALL say so. Every string from the API SHALL be rendered as text.

#### Scenario: A failover is explained
- **WHEN** a decision has a failed first attempt and a served second attempt
- **THEN** both attempts are shown in order with the class and the provider's message for the first

#### Scenario: An unknown request id
- **WHEN** the fragment names a request id the gateway has no decision for
- **THEN** the view says no decision was found for it, and shows no other decision

#### Scenario: Provider text is not markup
- **WHEN** a failure message contains `<img onerror=...>`
- **THEN** it appears as the literal characters

### Requirement: No prompt or response content is shown
The Decisions view SHALL show only what the API returns and the API returns routing facts, never prompts or responses. The view SHALL NOT offer to fetch, copy or export content, and SHALL NOT put a request id, key or message in a place other than the page and the fragment (not a log, a title or a link to another site).

#### Scenario: Only routing facts appear
- **WHEN** a decision is opened
- **THEN** the page shows no field other than those the API documents for a decision

### Requirement: The Quota view shows each provider's windows and how old they are
The Quota view SHALL show, for each provider that names a quota source, each window's name, percent used (as a bar and a number), status text and reset time, and the age of the data; a provider whose data is unknown SHALL show the reason, not a number. A percent the gateway clamped SHALL be marked. When no provider names a quota source the view SHALL say so and how to add one. A last poll error SHALL be shown beside a fresh snapshot.

#### Scenario: A fresh snapshot
- **WHEN** a provider has windows at 40% and 85%
- **THEN** both are shown with their percent, status and reset time, and the age of the snapshot

#### Scenario: Unknown data is not a guess
- **WHEN** a provider's quota is unknown because it was never polled
- **THEN** the view shows the reason and no percent

#### Scenario: No quota source
- **WHEN** the gateway has no provider with a quota source
- **THEN** the view says quota is not configured and where to configure it

### Requirement: The views work with a read credential and refresh gently
Both views SHALL need only the `read` scope. They SHALL refresh on the same interval and visibility rules as the Models view (paused while the page is hidden, no overlapping requests). A refused credential SHALL return to the sign-in as elsewhere.

#### Scenario: A hidden page does not poll
- **WHEN** the page is hidden
- **THEN** neither view makes requests until it is visible again

### Requirement: The views say what to do when empty
When there are no decisions the view SHALL say whether the cause is no traffic yet or no ledger (a gateway with no ledger keeps no decision log) and what to do about it; under `humpyard up` it SHALL point to the connect panel. When a filter excludes everything it SHALL say so and offer to clear the filters.

#### Scenario: No traffic yet under up
- **WHEN** `humpyard up` is serving and no request has gone through
- **THEN** the Decisions view says nothing has gone through yet and points to the connect settings

#### Scenario: A filter that matches nothing
- **WHEN** the filters match no decision
- **THEN** the view says nothing matched and offers to clear the filters

### Requirement: The views fit a phone
Both views SHALL be usable at a width of 360 CSS pixels without horizontal scrolling of the page: the rows reflow, and the attempts of a decision stack.

#### Scenario: A narrow screen
- **WHEN** the page is 360 pixels wide
- **THEN** the decision list and the quota windows are readable and the page does not scroll sideways
