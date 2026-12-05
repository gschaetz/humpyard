## MODIFIED Requirements

### Requirement: The page has views chosen by the fragment
The page SHALL offer the Models view (the existing query view), a Decisions view, a Quota view and a Flow view, and SHALL keep the chosen view in a `view` parameter of the URL fragment. The parameter is read against a fixed list: an unknown or missing value SHALL open the Models view. Each view SHALL read only its own parameters and ignore the rest. Switching views SHALL NOT call the API for another view's data, and the credential SHALL never be written to the fragment.

#### Scenario: A link opens a view
- **WHEN** the page is opened with `#view=quota`
- **THEN** the Quota view is shown and no decisions are requested

#### Scenario: An unknown view is the default
- **WHEN** the fragment says `view=anything-else`
- **THEN** the Models view opens

#### Scenario: Another view's parameters are ignored
- **WHEN** the Quota view is opened with `route=fast&outcome=ok` in the fragment
- **THEN** it shows the same as without them

#### Scenario: The Flow view is a view like the others
- **WHEN** the page is opened with `#view=flow`
- **THEN** the Flow view is shown, and no decisions and no quota are requested

## ADDED Requirements

### Requirement: The Flow view draws a route's targets as tracks from one switch
The Flow view SHALL draw one route at a time as a trunk, a switch and one track per target, taken from the administrative statistics (`route`, `key`, `window` and `group_by=target`) and needing only the `read` scope. It SHALL let the user choose the route, which defaults to the route with the most requests in the window, a key to narrow to, and a window of 1 hour, 24 hours or 7 days. It SHALL name the route, the window and the time the figures were read, and SHALL NOT call any endpoint the Models view does not already use.

#### Scenario: A route's flow
- **WHEN** the Flow view is opened and the route `fast-thinker-public` has traffic in the window
- **THEN** the trunk is labelled with that route and its request count, and each target that took part has a track labelled with its name

#### Scenario: A key narrows the flow
- **WHEN** a key is chosen
- **THEN** the figures count only that key's requests, and choosing no key counts all keys

### Requirement: A perspective chooses what a track's width and colour mean
The Flow view SHALL offer two perspectives. In **Traffic** a track's width SHALL be the requests that target answered, in one neutral colour, and the requests the route received that no target answered SHALL be drawn as a separate track marked as unanswered. In **Failures** a track's width SHALL be the attempts that reached the target, divided into the attempts that succeeded and the attempts that did not, and the failed part SHALL be distinguished by a pattern as well as a colour and SHALL carry its failure rate as text. A failing target's failed part SHALL end at a mark; the view SHALL NOT draw a link from it to the target that answered next, because the statistics do not say which target followed which.

#### Scenario: A target that answers nothing
- **WHEN** a target received 5 attempts in the window and all 5 failed
- **THEN** in Failures its track is entirely the failed part, labelled 100%, and in Traffic it has no width

#### Scenario: Requests nothing answered
- **WHEN** the route received 100 requests and its targets answered 90 of them
- **THEN** Traffic shows a track of 10 requests marked unanswered

#### Scenario: No link to a successor
- **WHEN** a target's attempts failed over to another target
- **THEN** its failed part ends at a mark and no line joins it to the target that answered

### Requirement: A long pool is shortened and can be shown in full
The Flow view SHALL draw at most the 12 widest targets of the chosen perspective and SHALL sum the rest into one track named with how many targets it holds, with a control that shows every target. A target with a non-zero measure SHALL always have a visible width, however small its share.

#### Scenario: A pool of twenty-two
- **WHEN** the route has 22 targets with traffic
- **THEN** 12 tracks and one "10 others" track are drawn, and the control shows all 22

### Requirement: Every track is also written as text
The Flow view SHALL show a table with one row per drawn track giving the target, requests answered, share, attempts, failures and failure rate, and SHALL give the drawing an accessible name that states the route, the window and the perspective. No fact SHALL be carried only by colour or width, and nothing SHALL appear only on hover.

#### Scenario: The table matches the drawing
- **WHEN** the Flow view shows a route
- **THEN** each track has a row in the table with the same figures, and the failed part of a track is stated as a number in its row

### Requirement: The Flow view refreshes gently and moves smoothly
The Flow view SHALL refresh on the same interval and visibility rules as the other views (paused while the page is hidden, no overlapping requests, back-off on failure, a refused credential returning to the sign-in) and SHALL make its two reads one after the other. When a refresh changes the figures, track widths SHALL change smoothly, except when the user's setting asks for reduced motion, and the first drawing SHALL NOT animate. Nothing SHALL stream or animate individual requests.

#### Scenario: A hidden page does not poll
- **WHEN** the page is hidden
- **THEN** the Flow view makes no requests until it is visible again

#### Scenario: Reduced motion
- **WHEN** the user's system asks for reduced motion
- **THEN** widths change without a transition

### Requirement: The Flow view's parameters are untrusted
The Flow view's `route`, `key`, `window` and `perspective` parameters SHALL be read against a conservative name pattern (letters, digits and `. _ : -`, at most 64 characters) or a fixed list, and a value that does not match SHALL be dropped, not repaired. A route that is not among the route choices SHALL fall back to the default route and the view SHALL say so. Names from the fragment and from the gateway SHALL be shown as text, never as markup.

#### Scenario: A hostile route name
- **WHEN** the fragment says `route=<img src=x onerror=alert(1)>`
- **THEN** the value is dropped, no request carries it, and nothing in the page is markup built from it

#### Scenario: A route that does not exist
- **WHEN** the fragment names a route the gateway has no traffic for in the window
- **THEN** the view shows the default route and says the named one had no traffic

### Requirement: The Flow view says when there is nothing to draw or the figures are partial
When the chosen route has no traffic in the window the view SHALL say so and offer a longer window. When the statistics were summarized from only the newest decisions (the gateway reports `truncated`) the view SHALL say that the figures cover the newest decisions only. It SHALL point to the connect settings under `humpyard up` when nothing has gone through, as the other views do.

#### Scenario: A quiet route
- **WHEN** the route has no requests in the last hour
- **THEN** the view says so and offers 24 hours and 7 days

#### Scenario: Truncated statistics
- **WHEN** the statistics report `truncated`
- **THEN** the view states that the figures cover the newest decisions only

### Requirement: The Flow view fits a phone
The Flow view SHALL be usable at a width of 360 CSS pixels without the page scrolling sideways: the drawing scales to the width and the table below it reflows.

#### Scenario: A narrow screen
- **WHEN** the page is 360 pixels wide
- **THEN** the controls, the drawing and the table are readable and the page does not scroll sideways
