## ADDED Requirements

### Requirement: The Overrides view lists the runtime overrides in force
The admin page SHALL have an Overrides view, chosen by the address like the other views, that lists the runtime overrides in force from `GET /admin/v1/overrides`, needing only the `read` scope. Each override SHALL show what it does in words, its subject and, for a route pin, its route, its reason, who made it, when it was made, and when it expires as a time and as the time left. An override that names something a reload removed SHALL be marked stale and said to do nothing. Every string from the gateway SHALL be shown as text.

#### Scenario: A provider drained
- **WHEN** an override of kind `drain_provider` for `kilocode` made by `admin:gary` expires in three hours
- **THEN** the view shows that every endpoint of `kilocode` is not being tried, the reason, `admin:gary`, when it was made and that it ends in about three hours

#### Scenario: A route pinned
- **WHEN** an override of kind `pin_route` for target `deep` on route `fast` is in force
- **THEN** the view shows the route and the target and says the route is cut to that target

#### Scenario: A stale override
- **WHEN** an override is marked stale
- **THEN** the view says it names something no longer configured and does nothing

#### Scenario: A hostile reason
- **WHEN** an override's reason contains markup
- **THEN** it is shown as text

### Requirement: The Overrides view says what an override can cause
The Overrides view SHALL state that an override only removes, expires, and fails closed, so that an override which leaves a route with no target makes that route answer 503 until it expires or is removed. When no override is in force it SHALL say so, that every target is eligible apart from endpoint health, and that a gateway without a `[ledger]` cannot hold overrides and lists none (the endpoint answers an empty list either way, so the page cannot tell which it is).

#### Scenario: Nothing in force
- **WHEN** the list is empty
- **THEN** the view says no override is in force and that every target is eligible apart from health

#### Scenario: An empty list cannot tell why it is empty
- **WHEN** the list is empty
- **THEN** the view also says that a gateway without a `[ledger]` cannot hold overrides and lists none, because the endpoint answers an empty list in both cases

### Requirement: The Overrides view can show what ended
The Overrides view SHALL have a history switch, kept in the address, that adds the overrides that ended in the last 30 days, each with how it ended and when, apart from the ones in force. The switch off SHALL show only the ones in force.

#### Scenario: History on
- **WHEN** the history switch is turned on and an override ended yesterday
- **THEN** it is listed with its status and its end time, below or marked apart from the ones in force

#### Scenario: History off
- **WHEN** the switch is off
- **THEN** no ended override is listed and the read does not ask for history

### Requirement: The Overrides view's parameters are untrusted and its read is polite
The Overrides view's address parameters (the history switch and the time zone) SHALL be read against fixed lists and a value that does not match SHALL be dropped. It SHALL refresh under the same rules as the other views (visible page only, no overlapping reads, back off after a failure, stop on a refused credential) and SHALL NOT read any endpoint other than the overrides list.

#### Scenario: A hidden page
- **WHEN** the page is hidden
- **THEN** the view makes no request

#### Scenario: A refused credential
- **WHEN** the gateway refuses the credential
- **THEN** the view stops reading and the page returns to sign-in
