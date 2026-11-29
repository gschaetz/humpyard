# Spec Delta

## ADDED Requirements

### Requirement: init chooses from the live list when no preferred model is listed
When none of a built-in provider's preferred models for a slot is in the provider's live model list, `humpyard init` SHALL rank the listed models, try at most four of them in order, and write only a model that answers a real request. A preferred model that is listed SHALL still win over any other.

#### Scenario: The preferred ids are gone
- **WHEN** none of a provider's preferred ids is listed and the list holds a usable chat model
- **THEN** a listed model that answers is written for the slot and the output says it was chosen from the live list

#### Scenario: A preferred id is listed
- **WHEN** a preferred id is listed and answers
- **THEN** it is chosen, as before

#### Scenario: No listed model answers
- **WHEN** four tried models for a slot all fail
- **THEN** the slot is left empty, the output says which were tried and why each failed, and nothing that did not answer is written

### Requirement: The ranking leaves out what cannot serve and prefers what fits the slot
The ranking SHALL leave out models that are not chat models, SHALL consider only `:free` models for OpenRouter, SHALL prefer a larger context window when the list states one, and SHALL prefer smaller models for `fast` and larger for `deep`.

#### Scenario: Only free models for OpenRouter
- **WHEN** the provider is OpenRouter
- **THEN** only models whose id ends in `:free` are considered, and the output says when the account lists none

#### Scenario: Models that are not chat models
- **WHEN** the list holds embedding, safety, speech or rerank models
- **THEN** they are never tried

#### Scenario: Fast and deep
- **WHEN** two usable models are listed with sizes in their ids
- **THEN** `fast` tries the smaller first and `deep` the larger first

### Requirement: A listed model id is written only when it is plainly an id
A model id taken from a provider's list SHALL be written to a configuration only if it consists of letters, digits and the characters `. _ - : / @ +` and is at most 128 characters; any other id SHALL be skipped.

#### Scenario: A hostile id
- **WHEN** a list holds an id with a quote, a newline or a control character
- **THEN** it is never written, and the rest of the list is still usable
