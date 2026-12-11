## ADDED Requirements

### Requirement: The Flow table can be sorted on a phone
At a phone-width screen, where the Flow table's header row is hidden, the Flow view SHALL offer a Sort by control above the table that gives the same choices as the headers (each column, and the drawing's own order) and a way to reverse the direction, worded for the column. It SHALL set the same sort the header buttons set, so the two always agree; sorting SHALL change only the order of the table's rows, as for the headers, and SHALL NOT change the drawing, the address or the reads. The control SHALL NOT be shown at wider screens, where the headers are.

#### Scenario: Sorting by failure rate on a phone
- **WHEN** the reader chooses Failure rate in the Sort by control
- **THEN** the rows are in order of failure rate with the highest first, the drawing is unchanged, and the address has no sort in it

#### Scenario: Reversing the direction
- **WHEN** the reader presses the direction button after choosing Failure rate
- **THEN** the rows are in order with the lowest first, and the button says so

#### Scenario: Back to the drawing's order
- **WHEN** the reader chooses Drawing order
- **THEN** the table is in the drawing's order and no column is marked sorted

#### Scenario: The header and the control agree
- **WHEN** the table is sorted by a header press and then the Sort by control is read
- **THEN** it shows that same column, and the reverse also holds

#### Scenario: Not shown on a wide screen
- **WHEN** the screen is wider than a phone
- **THEN** the Sort by control is not shown and the headers are
