# Spec Delta

## ADDED Requirements

### Requirement: The first view compares the traffic with a reference when nothing else is priced
Under `humpyard up`, once traffic has been answered, the page SHALL open its query view with the savings comparison chosen: the first endpoint of the configuration whose price is above zero when there is one (a free endpoint is not a comparison), otherwise the first built-in reference. A choice of none made by the person SHALL stay.

#### Scenario: A free-tier first run
- **WHEN** a new user's configuration has no priced endpoint and the first request has been answered
- **THEN** the query view shows the savings comparison against a built-in reference

#### Scenario: Only free endpoints are priced
- **WHEN** every priced endpoint of the configuration has a price of zero
- **THEN** the page defaults to the first built-in reference

#### Scenario: A configuration with a priced endpoint
- **WHEN** the configuration has a priced endpoint
- **THEN** the page defaults to the dearest of them, as before

#### Scenario: The person chooses none
- **WHEN** the person sets `Compare with` to none
- **THEN** it stays none
