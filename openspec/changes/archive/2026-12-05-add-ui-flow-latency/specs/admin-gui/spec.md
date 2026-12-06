## ADDED Requirements

### Requirement: The Flow view shows how long a track takes to answer
The Flow view SHALL show each track's p90 time to answer, taken from the statistics group the track is drawn from, in its label and in a sortable column of its table, in both perspectives, written as the Models table writes a duration. A track with no answer calls SHALL show no figure and SHALL NOT show zero. The figure SHALL NOT change what a track's width means and SHALL NOT need any request the view does not already make.

#### Scenario: A target's p90
- **WHEN** a target's group has a p90 of 2,100 ms
- **THEN** its label and its table row show 2,100 ms

#### Scenario: A track that never answered
- **WHEN** a target took part but answered nothing, so its p90 is null
- **THEN** its row shows a dash and its label shows no p90

#### Scenario: Sorting by p90
- **WHEN** the table is sorted by the p90 column
- **THEN** the rows are in that order, a row without a figure is last in either direction, and the drawing is unchanged

### Requirement: A provider's p90 is stated as an upper bound
In the Provider grouping the view SHALL NOT present a figure for a provider as the gateway's p90 for it, because a percentile of several endpoints together cannot be computed from their own percentiles. It SHALL show the highest p90 among the provider's endpoints, worded as "at most", and the table SHALL list each endpoint's own p90 under the provider. The summed "N others" track SHALL be worded the same way.

#### Scenario: A provider with two endpoints
- **WHEN** a provider's endpoints have p90 of 900 ms and 3,000 ms
- **THEN** the provider shows "at most 3,000 ms" and its endpoint rows show 900 ms and 3,000 ms

#### Scenario: A provider whose endpoints never answered
- **WHEN** none of a provider's endpoints has a p90
- **THEN** the provider shows no figure
