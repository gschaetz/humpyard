## MODIFIED Requirements

### Requirement: The Flow view draws a route's targets as tracks from one switch
The Flow view SHALL draw one route at a time as a trunk, a switch and one track per target, endpoint or provider (by its grouping, default target), taken from the administrative statistics (`route`, `key`, `window` and `group_by=target` or `group_by=endpoint`) and needing only the `read` scope. It SHALL let the user choose the route, which until one is chosen is the route with the most requests in the window, a key to narrow to, and a window of 1 hour, 24 hours or 7 days. Changing the window, the key or the grouping SHALL keep the route being shown, so a different window never swaps the picture for another route. It SHALL name the route, the window and the time the figures were read, and SHALL NOT call any endpoint the Models view does not already use.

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

#### Scenario: A grouping keeps the route
- **WHEN** the busiest route is shown and the user changes the grouping
- **THEN** the same route stays on the page

### Requirement: Every track is also written as text
The Flow view SHALL show a table with one row per drawn track giving the target, endpoint or provider (by its grouping), requests answered, share, attempts, failures and failure rate, and SHALL give the drawing an accessible name that states the route, the window, the grouping and the perspective. In the Provider grouping the table SHALL also list the endpoints of each drawn provider under its row. No fact SHALL be carried only by colour or width, and nothing SHALL appear only on hover.

#### Scenario: The table matches the drawing
- **WHEN** the Flow view shows a route
- **THEN** each track has a row in the table with the same figures, and the failed part of a track is stated as a number in its row

#### Scenario: A provider's endpoints are listed
- **WHEN** the Provider grouping shows `kilocode` with three endpoints
- **THEN** the table has a row for `kilocode` and, under it, a row for each of the three endpoints with its own figures

### Requirement: The Flow view's parameters are untrusted
The Flow view's `route`, `key`, `window`, `perspective` and `by` parameters SHALL be read against a conservative name pattern (letters, digits and `. _ : -`, at most 64 characters) or a fixed list, and a value that does not match SHALL be dropped, not repaired. A route that is not among the route choices SHALL fall back to the default route and the view SHALL say so. Names from the fragment and from the gateway SHALL be shown as text, never as markup.

#### Scenario: A hostile route name
- **WHEN** the fragment says `route=<img src=x onerror=alert(1)>`
- **THEN** the value is dropped, no request carries it, and nothing in the page is markup built from it

#### Scenario: A route that does not exist
- **WHEN** the fragment names a route the gateway has no traffic for in the window
- **THEN** the view shows the default route and says the named one had no traffic

#### Scenario: An unknown grouping
- **WHEN** the fragment says `by=anything-else`
- **THEN** the value is dropped and the Target grouping is used

## ADDED Requirements

### Requirement: The Flow view can group its tracks by target, endpoint or provider
The Flow view SHALL offer a grouping of Target (the default), Endpoint (`provider/model`) and Provider, kept in the `by` parameter of the fragment. Target SHALL read the statistics grouped by target; Endpoint and Provider SHALL read them grouped by endpoint. Provider SHALL sum the endpoint groups by the part of the name before the first `/`, summing the requests answered, the attempts and the failures, and SHALL NOT sum the groups' request counts. The drawing, the track cap, the perspectives and the failed part SHALL work the same for every grouping, and the words the view uses for a track SHALL follow the grouping. Switching between Endpoint and Provider SHALL NOT make a new read.

#### Scenario: A dead provider is one track
- **WHEN** every attempt on 17 `kilocode/...` endpoints failed and the Provider grouping is chosen in Failures
- **THEN** one `kilocode` track is drawn, entirely the failed part, with those attempts summed, and the Target grouping still draws 17 tracks

#### Scenario: Requests are not summed
- **WHEN** one request tried two endpoints of the same provider
- **THEN** the provider's attempts count both, and no figure in the view counts that request twice

#### Scenario: Switching between endpoint and provider
- **WHEN** the user changes the grouping from Endpoint to Provider
- **THEN** the view redraws from the figures it already holds and makes no request

#### Scenario: Words follow the grouping
- **WHEN** the Provider grouping is chosen and two providers took part but answered nothing
- **THEN** the note says two providers did, not two targets
