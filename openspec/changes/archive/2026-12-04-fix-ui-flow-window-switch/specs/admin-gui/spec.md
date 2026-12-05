## MODIFIED Requirements

### Requirement: The Flow view draws a route's targets as tracks from one switch
The Flow view SHALL draw one route at a time as a trunk, a switch and one track per target, taken from the administrative statistics (`route`, `key`, `window` and `group_by=target`) and needing only the `read` scope. It SHALL let the user choose the route, which until one is chosen is the route with the most requests in the window, a key to narrow to, and a window of 1 hour, 24 hours or 7 days. Changing the window or the key SHALL keep the route being shown, so a different window never swaps the picture for another route. It SHALL name the route, the window and the time the figures were read, and SHALL NOT call any endpoint the Models view does not already use.

#### Scenario: A route's flow
- **WHEN** the Flow view is opened and the route `fast-thinker-public` has traffic in the window
- **THEN** the trunk is labelled with that route and its request count, and each target that took part has a track labelled with its name

#### Scenario: A key narrows the flow
- **WHEN** a key is chosen
- **THEN** the figures count only that key's requests, and choosing no key counts all keys

#### Scenario: A longer window keeps the route
- **WHEN** the busiest route at 24 hours is `deep-thinker-public`, the busiest at 7 days is `fast-thinker-paid`, and the user changes the window from 24 hours to 7 days
- **THEN** the view still shows `deep-thinker-public`, now over 7 days, with every target it showed before

#### Scenario: A route name the address would not read back
- **WHEN** the route shown has a name that does not match the address's name pattern and the window is changed
- **THEN** the route is not written to the address

## ADDED Requirements

### Requirement: The Flow view names the read its figures came from
The Flow view SHALL label its figures with the window and key they were read for. While a read for a newer window or key is outstanding it SHALL keep showing the earlier figures under their own label, say which window it is reading, and mark the figures as the earlier ones; it SHALL NOT label them with the new window.

#### Scenario: A slow read for a longer window
- **WHEN** the window is changed to 7 days and that read has not returned
- **THEN** the figures on the page are still labelled as the 24 hour figures, the page says it is reading the last 7 days, and no figure is labelled 7 days until the read returns
