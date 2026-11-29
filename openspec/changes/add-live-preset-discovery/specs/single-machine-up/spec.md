# Spec Delta

## ADDED Requirements

### Requirement: The first configuration chooses from the live list too
When `up` writes a first configuration and none of a provider's preferred models is listed, it SHALL choose from the live list as `humpyard init` does, and the page SHALL show, when a key is refused, what was tried and why, with the key redacted.

#### Scenario: A free-tier key whose preferred ids are retired
- **WHEN** a pasted key's provider lists models but none of the preferred ones
- **THEN** the first configuration is written with a listed model that answered, and the page says which model and why

#### Scenario: Nothing usable
- **WHEN** no provider has a model that answers
- **THEN** nothing is written, and the page shows each provider's attempts without the key
