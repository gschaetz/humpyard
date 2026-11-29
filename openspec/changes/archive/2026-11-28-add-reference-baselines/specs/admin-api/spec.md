# Spec Delta

## ADDED Requirements

### Requirement: The effective configuration lists the built-in reference prices
`GET /admin/v1/config` SHALL include the built-in reference prices as a list, each with its name (`reference/<name>`), label, input, cached-input and output prices per million tokens, and the date its price was written, so a client can offer them as baselines without holding a copy of the table. The list SHALL be the same whatever the configuration holds, and SHALL not appear on any client surface.

#### Scenario: The list is offered
- **WHEN** an admin reads the effective configuration
- **THEN** every built-in reference is listed with its name, label, three prices and date

#### Scenario: Not on the client surface
- **WHEN** a client key reads its own surfaces
- **THEN** no reference price is shown

#### Scenario: Independent of the configuration
- **WHEN** the configuration changes or reloads
- **THEN** the list is unchanged
