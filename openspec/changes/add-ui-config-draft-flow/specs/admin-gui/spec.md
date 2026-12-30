## ADDED Requirements

### Requirement: Edits are collected in a draft in words, and the page checks it by itself
Each choice SHALL add a line to a draft shown in plain words, naming the route or target and the change. The reader SHALL be able to drop any line or discard the draft. While the reader is choosing, the page SHALL send nothing; once the draft has not changed for a short while, the page SHALL send it to the gateway to be checked (the same request the Check button sent), and SHALL keep the draft only in memory for the visit. A draft of more than 64 edits, or one whose lines leave the file as it is, SHALL not be sent. The page SHALL send the draft only to the gateway the page is signed in to.

#### Scenario: Building a draft
- **WHEN** the reader adds `fast-b` to route `fast` and sets `fast-b` quality to 0.8 within a moment
- **THEN** the draft lists both in words and, after the reader stops, one check is sent for both

#### Scenario: Dropping a line
- **WHEN** the reader drops one line
- **THEN** it is gone from the draft and the draft is checked again

#### Scenario: Nothing to check
- **WHEN** the draft is empty or its lines leave the file as it is
- **THEN** no request is sent and the bar says so

### Requirement: The page says whether the draft loads, and shows no diff
The page SHALL send the draft's edits and the fingerprint the view read to `POST /admin/v1/config/patch` and SHALL say in the Changes bar whether the result loads, is being checked, or does not load, showing the gateway's refusal (an edit that does not fit the file, a file that would not load, a stale fingerprint) in its own words. It SHALL NOT show a diff. Changing the draft, or the gateway's fingerprint changing, SHALL make the previous result stale and start a new check, so that only a result for the current draft can be exported. A stale fingerprint SHALL say so, read the configuration again and keep the draft. After a refusal the page SHALL NOT check again until the draft changes, except when the reader asks to check again.

#### Scenario: A change that loads
- **WHEN** the reader's draft removes a target no route needs
- **THEN** the bar says it loads and offers Export

#### Scenario: A change that would not load
- **WHEN** the gateway answers that a route names an unknown target
- **THEN** the bar shows that message, offers no Export, and sends no further request until the draft changes or the reader asks to check again

#### Scenario: The draft changes while a check is running
- **WHEN** the reader adds a line while a check is in flight
- **THEN** the answer for the older draft is not shown as the result, and the current draft is checked next

### Requirement: A refusal is shown beside its cause
When the gateway's refusal names a target or a route that the draft touches, the page SHALL keep the gateway's message unchanged and add a line from the draft saying which line of the draft and which route or target are involved, and SHALL mark the line of the draft that caused it. Where one step mends it, a route that still lists a target the draft removes from the file, the page SHALL offer a button that adds that removal from the route to the draft. A name in the message that the draft does not touch SHALL add nothing. Names SHALL be matched against the draft's own names and shown as text.

#### Scenario: A removed target a route still lists
- **WHEN** the draft removes target `free-fast` from the file but not from route `cheap`, and the gateway answers that route `cheap` names unknown target `free-fast`
- **THEN** the bar shows the gateway's message and a line saying `free-fast` is still listed in route `cheap`, and the line that removes it is marked

#### Scenario: Mending it in one step
- **WHEN** the reader presses the button offered for route `cheap`
- **THEN** the draft gains the removal of `free-fast` from route `cheap`, the draft is checked again, and the explanation no longer names `cheap`

#### Scenario: A name the draft does not touch
- **WHEN** the gateway's message names a target the draft does not mention
- **THEN** the bar shows the message and no added line

### Requirement: Removing a target from the file takes it out of the routes that list it
Before the reader chooses to remove a target from the file, the page SHALL say which routes list it. Choosing it SHALL add the removal of the target from each route that lists its own targets, as lines of the draft that are undone together with the removal; a pool route, which follows strengths, SHALL only be named. The page SHALL announce what was added. Undoing the removal SHALL undo those lines and nothing else, and SHALL send nothing apart from the next automatic check.

#### Scenario: Which routes list it
- **WHEN** the reader opens a target's edit area and routes `cheap` and `auto` list it
- **THEN** the area says the target is listed in `cheap` and `auto` before the removal is chosen

#### Scenario: Removing it
- **WHEN** the reader removes the target from the file
- **THEN** the draft holds the removal and one removal from each of `cheap` and `auto`, and a status line says so

#### Scenario: Undoing it
- **WHEN** the reader undoes the removal
- **THEN** the routes' removals go with it, and a removal of the same target from a route that the reader chose separately stays

### Requirement: The draft's check, export and discard are one bar on every page
While the draft holds a line, one bar SHALL be shown on every Config page. Its first row, holding the number of changes, the state of the check, Export when the check is current, and Discard, SHALL stay in view while the page scrolls. A refusal with its explanation, and the exported TOML with Copy and Download, SHALL be shown below that row and scroll with the page, so that a long refusal does not cover the page. With an empty draft there SHALL be no bar, and the Routing page SHALL say where to start.

#### Scenario: The bar on another page
- **WHEN** the reader drafts a change on Routing and opens Access
- **THEN** the bar shows the same count and state there, and Export works there

#### Scenario: An empty draft
- **WHEN** nothing is drafted
- **THEN** no bar is shown

### Requirement: Automatic checks are bounded
The page SHALL have at most one check in flight, SHALL wait for the draft to be unchanged for a short while before sending, SHALL NOT send more than one check in any fixed interval however fast the draft changes, SHALL stop checking when the credential is refused, and SHALL send nothing while the page is hidden.

#### Scenario: A burst of choices
- **WHEN** the reader makes ten choices in a few seconds
- **THEN** the gateway receives one check for the last draft, not ten

#### Scenario: A hidden page
- **WHEN** the browser tab is hidden with an unchecked draft
- **THEN** no request is sent until it is shown again

## MODIFIED Requirements

### Requirement: Export gives the change as TOML for the reader's own configuration
For a current successful check, the page SHALL offer *Export* in the draft's bar: the draft's changes as TOML text, one block per route or target changed, each naming the section and showing the values to set (a route's whole `targets` list, a target's `strengths` and `quality`) and, for what the draft removes, saying in a comment which key or section to delete. Every name and value in it SHALL be written as a TOML string or number that cannot change the meaning of the text, so a name from the gateway cannot add a key, a section or a line. The page SHALL offer to copy it and to download it as a text file with a name the page chooses, and SHALL say that it is a change to make in the reader's configuration source and that the gateway's file has not been changed. The page SHALL NOT call the configuration write endpoint.

#### Scenario: A route's targets changed
- **WHEN** the draft adds `gamma` to route `fast` and the check is current
- **THEN** the export has a `[routes."fast"]` block with the whole `targets` list including `gamma`

#### Scenario: A removal
- **WHEN** the draft removes target `alpha` from the file
- **THEN** the export says in a comment to delete the `[targets."alpha"]` section

#### Scenario: A hostile name
- **WHEN** a route or target name contains quotes, newlines or brackets
- **THEN** the exported text quotes and escapes it, and shows it as text on the page

#### Scenario: Nothing is applied
- **WHEN** the reader exports
- **THEN** no write request is sent and the gateway's file is unchanged

#### Scenario: No export for a stale or refused check
- **WHEN** the draft changed since the last result, or the last result was a refusal
- **THEN** Export is not offered

## REMOVED Requirements

### Requirement: Edits are collected in a draft in words and nothing is sent until the reader asks to review
**Reason**: the page now checks the draft by itself once the reader stops changing it; asking for the check was the step readers found hard.
**Migration**: *Edits are collected in a draft in words, and the page checks it by itself* keeps the draft, its words, the 64-edit limit and the in-memory rule, and replaces the button with a bounded automatic check.

### Requirement: Check says whether a draft loads and shows no diff
**Reason**: the check is made by the page and its result is in the draft's bar; there is no Check button.
**Migration**: *The page says whether the draft loads, and shows no diff* sends the same request, shows the same refusals in the gateway's words, still shows no diff, and discards a result the same way.
