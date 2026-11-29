# Spec Delta

## ADDED Requirements

### Requirement: The comparison offers the built-in references
`Compare with` SHALL offer, after the priced endpoints of the effective configuration, the built-in references the gateway lists, each shown with its label and date. Choosing one SHALL read the statistics again with that baseline, and the strip SHALL say the price is a built-in reference and when it was written. A gateway that lists no references (it predates them) SHALL offer none and SHALL not be an error.

#### Scenario: A free-tier configuration
- **WHEN** no endpoint of the configuration has a price
- **THEN** the references are still offered, and choosing one shows the savings strip

#### Scenario: Choosing a reference
- **WHEN** the person chooses a reference
- **THEN** the statistics are read again with it, and the strip names it as a built-in reference with its date

#### Scenario: An older gateway
- **WHEN** the gateway does not list references
- **THEN** only the configured endpoints are offered, as before

### Requirement: A reference in the fragment is read only when offered
A `baseline` in the URL fragment that names a reference SHALL be honoured only when it is exactly one the gateway listed, and otherwise treated as none.

#### Scenario: A hostile reference name
- **WHEN** a link carries `baseline=reference/<script>`
- **THEN** it is read as none and nothing from the link is rendered as markup
