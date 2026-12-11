## ADDED Requirements

### Requirement: Overrides can be made and ended from the Overrides view with the overrides scope
When the signed-in credential holds the `overrides` scope, as `GET /admin/v1/whoami` reports, the Overrides view SHALL offer a way to add an override (a kind, a subject chosen from the loaded configuration, a required reason and a duration) and a way to end each override in force. When it does not hold that scope the view SHALL offer neither and SHALL say that a credential with the `overrides` scope is needed. The page SHALL send nothing the gateway would not accept from that credential, and every refusal SHALL be shown in the gateway's own words.

#### Scenario: A read-only credential
- **WHEN** the credential holds only `read`
- **THEN** the view has no add or end control and says a credential with the `overrides` scope is needed

#### Scenario: An ops credential
- **WHEN** the credential holds `read` and `overrides`
- **THEN** the view offers to add an override and to end each one in force

#### Scenario: A refusal
- **WHEN** the gateway refuses to create an override
- **THEN** the page shows its message and no override appears

### Requirement: The page previews an override before it is made and names the routes it would take down
After the reader has chosen an override the page SHALL show its preview from the gateway before it can be confirmed: for each route it changes, the targets the route has before and after. If the preview names routes that would be left with no target, the page SHALL list each in plain words as answering 503 until the override ends, and the create control SHALL stay disabled until the reader has ticked a box naming those routes. When no route would be left empty, creating SHALL need one press. A preview that cannot be had SHALL NOT be replaced by a guess: the create control stays disabled and the page says why.

#### Scenario: A route would be left empty
- **WHEN** the preview names `fast-thinker-public` as left with no target
- **THEN** the page says it would answer 503 until the override ends, and Create is disabled until the reader ticks that they understand

#### Scenario: Nothing would be left empty
- **WHEN** the preview names no route as left with no target
- **THEN** it lists the routes that lose targets and keeps some, and Create is enabled

#### Scenario: The preview cannot be had
- **WHEN** the preview request fails
- **THEN** the page shows the failure, does not offer to create, and does not estimate the effect itself

#### Scenario: The override is changed after the preview
- **WHEN** the reader changes the kind, subject or route after seeing a preview
- **THEN** the old preview is discarded and the new one is read before Create can be used

### Requirement: Ending an override asks for one confirming press
Each override in force SHALL have an End control that asks for one confirming press naming the override, and SHALL then end it through the gateway and refresh the list.

#### Scenario: Ending one
- **WHEN** the reader presses End on an override and confirms
- **THEN** the gateway is asked to remove that override, the list refreshes without it, and the history lists it as revoked

#### Scenario: Not confirming
- **WHEN** the reader presses End and then cancels
- **THEN** nothing is sent
