# Spec Delta

## ADDED Requirements

### Requirement: A baseline may be a built-in reference price
`GET /admin/v1/stats` SHALL accept `baseline=reference/<name>`, where `<name>` is one of the built-in reference prices, and SHALL price the calls exactly as it prices a configured endpoint (input and cache-creation tokens at the input price, cache reads at the cached price or the input price, output at the output price). A name that is not in the table SHALL be refused with a 400 saying it is not a built-in reference, and nothing SHALL be read.

#### Scenario: Free traffic against a reference
- **WHEN** an admin asks for statistics with a reference priced at 3 US dollars per million input tokens and the window holds 1,000,000 input tokens answered by free targets
- **THEN** the group reports a baseline cost of 3 US dollars, an actual cost of 0 and a saving of 3 US dollars

#### Scenario: A configuration with no priced endpoint
- **WHEN** no endpoint of the configuration has a price and an admin asks for a reference baseline
- **THEN** the comparison is answered from the reference, with no change to the configuration

#### Scenario: An unknown reference
- **WHEN** an admin asks for `baseline=reference/nope`
- **THEN** the answer is a 400 saying that is not a built-in reference

### Requirement: Reference prices price nothing but the comparison
The built-in references SHALL be read only by the baseline comparison and the configuration listing. They SHALL NOT price a request, a budget, a quota or a ledger row.

#### Scenario: References do not price anything else
- **WHEN** requests are answered and budgets are checked with the reference table present
- **THEN** no cost, budget, quota or ledger figure depends on the table

### Requirement: A reference baseline states its source and date
When the baseline is a built-in reference, the answer SHALL say so (not that the price is from the configuration), SHALL name the reference's label and the date its price was written, SHALL state that list prices change, and SHALL otherwise carry the same statement, summary and left-out count as for a configured endpoint.

#### Scenario: The answer names its source
- **WHEN** an admin asks for statistics with a reference baseline
- **THEN** the answer names the reference, its three prices, its label and its date, says the price is built in and may be out of date, and carries the summary

#### Scenario: A configured endpoint
- **WHEN** the baseline is a configured endpoint
- **THEN** the answer is as it was, with the price said to come from the configuration

## MODIFIED Requirements

### Requirement: The baseline must be a priced endpoint without tiers
A baseline SHALL be either a built-in reference, or an endpoint of a target in the loaded configuration that has a price whose price has no tiers. A configured provider SHALL NOT be named `reference`, so that `reference/<name>` always means a built-in reference. Anything else SHALL be refused with a 400 that says whether the endpoint is unknown, has no price or has a tiered price, and nothing SHALL be read.

#### Scenario: An unknown endpoint
- **WHEN** an admin asks for a baseline that no target uses and that is not a built-in reference
- **THEN** the answer is a 400 naming the baseline as unknown

#### Scenario: An endpoint with no price
- **WHEN** the baseline is a configured endpoint with no price
- **THEN** the answer is a 400 saying it has no price

#### Scenario: A tiered price
- **WHEN** the baseline's price has tiers
- **THEN** the answer is a 400 saying tiered baselines are not supported, because the cost of a call then depends on its prompt size

#### Scenario: A provider named reference
- **WHEN** a configuration names a provider `reference`
- **THEN** it is refused at load with a message saying the name is reserved for built-in reference prices
