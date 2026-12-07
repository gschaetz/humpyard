## ADDED Requirements

### Requirement: The Quota view says how and when its numbers were read
The Quota view SHALL state how often the gateway re-reads each provider's usage, from the `poll_secs` the API returns, and that Refresh re-reads the gateway's latest snapshot and not the provider. It SHALL show the time of its own read and, for each provider, the time its snapshot was taken from the provider, so that a snapshot not yet replaced is not mistaken for a refresh that did nothing.

#### Scenario: Refresh within the poll interval
- **WHEN** the reader presses Refresh before the gateway has polled again
- **THEN** the numbers and the snapshot time are unchanged, the page's own read time and the snapshot's age have advanced, and the page says the gateway re-reads the provider every `poll_secs` seconds

#### Scenario: A new snapshot
- **WHEN** the gateway has polled since the last read
- **THEN** the snapshot time is the new poll's time and the age restarts

### Requirement: The decisions behind a Flow track show why each attempt failed
Under each decision listed for a selected Flow track, the view SHALL write out the track's failed attempts in that decision: each attempt's outcome and the provider's message when it has one, as text. A decision in which the track did not fail SHALL show none. A message from the gateway SHALL NOT be rendered as markup.

#### Scenario: A retired model
- **WHEN** a decision lists an attempt on the selected endpoint that failed with the message "404: the requested model does not exist"
- **THEN** the list shows that outcome and message under the decision without opening it

#### Scenario: A track that served without failing
- **WHEN** the selected track served a decision and no attempt on it failed
- **THEN** no failure is written under that decision

#### Scenario: A hostile message
- **WHEN** a failed attempt's message contains markup
- **THEN** it is shown as text

### Requirement: A selection that names nothing leaves the address
When the figures are in and a `pick` in the address names no track of them, the Flow view SHALL remove it from the address, SHALL read no decisions for it, and SHALL say which name was dropped until the reader dismisses the note.

#### Scenario: A stale link
- **WHEN** the address holds `pick=ghost` and no track is named `ghost`
- **THEN** the address no longer holds `pick`, no decisions are read, and the page says `ghost` is not one of these figures

### Requirement: An endpoint can be selected under its provider
In the Provider grouping the Flow view SHALL let the reader select an endpoint listed under its provider, by a button in its table row. The decisions shown are those in which that endpoint, as `provider/model`, was attempted. In this grouping a `pick` containing a `/` SHALL be an endpoint and one without a provider.

#### Scenario: One endpoint of a provider
- **WHEN** the Provider grouping lists `kilocode/scaledown/toolcall` under `kilocode` and the reader selects it
- **THEN** the decisions listed are those in which `kilocode/scaledown/toolcall` was attempted, and the provider's other endpoints are not included

#### Scenario: Selecting the provider still selects all its endpoints
- **WHEN** the reader selects `kilocode`
- **THEN** the decisions listed are those in which any `kilocode` endpoint was attempted
