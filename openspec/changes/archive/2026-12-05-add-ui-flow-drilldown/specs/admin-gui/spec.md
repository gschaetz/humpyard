## ADDED Requirements

### Requirement: A Flow track can be selected to show the decisions behind it
The Flow view SHALL let the user select one drawn track, by clicking it in the drawing and by a button in its table row (the drawing is an image to assistive technology, so the button is the way for a keyboard or a screen reader), and SHALL keep the selection in the address as `pick`. While a track is selected the view SHALL show below the flow the most recent decisions of the route, key and window being shown in which the picked target, endpoint or provider took part, meaning it served the request or was attempted. Each decision SHALL link to the same detail the Decisions view opens, and the selection SHALL be clearable.

#### Scenario: Selecting a failing provider
- **WHEN** the Provider grouping shows `kilocode` as a mostly failed track and the user selects it
- **THEN** the decisions in which a `kilocode` endpoint was attempted are listed under the flow, newest first, each with its outcome, and a failed attempt's provider message can be reached from its detail

#### Scenario: Nothing is read until a track is selected
- **WHEN** the Flow view is opened or refreshed with no track selected
- **THEN** no decisions are read

#### Scenario: Selecting by keyboard
- **WHEN** the user tabs to a track's button in the table and presses Enter or Space
- **THEN** the track is selected exactly as by a click on it in the drawing

#### Scenario: Clearing the selection
- **WHEN** the user clears the selection
- **THEN** the decisions are no longer shown and `pick` leaves the address

#### Scenario: The summed "N others" track
- **WHEN** a track stands for several names that did not fit
- **THEN** it has no button to select it

### Requirement: Selecting a track reads only what the Decisions view reads
Selecting a track SHALL need only the `read` scope and SHALL make no request other than the decisions read the Decisions view already makes, and only while a track is selected.

#### Scenario: One read, and only the decisions
- **WHEN** a track is selected
- **THEN** the view makes one decisions read and no other new request, and the statistics reads are not repeated because of it

### Requirement: A selection does not outlive what it was made in
The Flow view SHALL clear the selected track when the route, the grouping, the window or the key changes, and SHALL drop a `pick` that names no track of the figures shown, saying so.

#### Scenario: A change clears the selection
- **WHEN** a track is selected and the user changes the window
- **THEN** no track is selected and the decisions are not shown

#### Scenario: A pick that names nothing
- **WHEN** the address holds a `pick` that matches no track in the figures
- **THEN** it is dropped, no decisions are read, and the page says the track was not found

### Requirement: The decisions behind a track say how much they cover
The list SHALL state how many decisions it shows, and when the read returned its row limit it SHALL say the list covers only the newest decisions of the route, so that a track with older decisions beyond the limit is not presented as complete. The page SHALL NOT filter a list it did not fully read and present the result as every matching decision.

#### Scenario: The read hit its limit
- **WHEN** the read returned its row limit and fewer rows match the track
- **THEN** the list says it covers only the newest decisions of the route and offers the Decisions view with the route, key and window set for a wider search

#### Scenario: Nothing matched
- **WHEN** no decision read involves the track
- **THEN** the page says none of the newest decisions of the route did, and does not say none exist

### Requirement: The Flow table can be sorted without changing the drawing
The Flow view's table SHALL let the user sort its rows by any column, by a header that is a button operable by keyboard and that states its sort direction to assistive technology. Sorting SHALL change only the order of the table's rows: the drawing's tracks, their order and the choice of which tracks are drawn SHALL NOT change. In the Provider grouping the providers SHALL be sorted and each provider's endpoints SHALL stay directly beneath it. The sort SHALL NOT be kept in the address.

#### Scenario: Sorting by failure rate
- **WHEN** the user sorts the table by the failure rate, highest first
- **THEN** the rows are in that order and the drawing is unchanged

#### Scenario: Sorting providers keeps their endpoints with them
- **WHEN** the Provider grouping is shown and the table is sorted by attempts
- **THEN** the providers are in that order and each one's endpoint rows follow it

#### Scenario: The sort is not a link
- **WHEN** the table is sorted and the address is read
- **THEN** it holds no sort parameter
