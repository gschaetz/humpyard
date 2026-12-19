## ADDED Requirements

### Requirement: The views are chosen from a left-hand navigation that can be collapsed
The page SHALL choose its views from a navigation on the left, grouped by task: Observe (Models, Decisions, Quota, Flow) and Route (Overrides, and Config with its pages listed under it). The current view and page SHALL be marked as current. The reader SHALL be able to collapse and expand the navigation and each group that has children, and the controls SHALL say whether they are expanded. On a narrow screen the navigation SHALL be a drawer opened by a menu button and closed again by choosing a view, by the reader, or by Escape. The collapsed state SHALL be kept only in memory for the visit. Every control SHALL be reachable and operable with the keyboard. Choosing a view SHALL change the address fragment as it does today, so every view and page can be linked.

#### Scenario: Choosing a view
- **WHEN** the reader chooses Flow
- **THEN** the Flow view opens, it is marked as current, and the address names it

#### Scenario: Config's pages
- **WHEN** the reader expands Config
- **THEN** its four pages are listed beneath it and choosing one opens it

#### Scenario: Collapsing
- **WHEN** the reader collapses the navigation
- **THEN** the content takes the width and the control says the navigation is collapsed, and a reload shows it expanded again

#### Scenario: A narrow screen
- **WHEN** the screen is narrow
- **THEN** the navigation is closed behind a menu button, opens as a drawer, and closes when a view is chosen or Escape is pressed

### Requirement: The Config view is four pages chosen by the address
The Config view SHALL present its content as four pages: Overview (the fingerprint and load time, the settings that matter, and warnings), Routing (each route with its resolved pool, what it leaves out, and its targets with their source, class, strengths, quality and endpoints, with the edit controls), Providers (each provider with whether a key is set and the targets that use it) and Access (keys, profiles, actors and admin credentials). The navigation SHALL list them under Config. The page, and on Routing the selected route, SHALL be kept in the address fragment so a page can be linked; a value that is not one of the pages, or a route the gateway did not list, SHALL be ignored and the default shown. Every string from the gateway SHALL be shown as text. Moving between pages SHALL NOT discard the draft, and SHALL NOT read the configuration again.

#### Scenario: Linking to a page
- **WHEN** the address names the Routing page and a route the gateway lists
- **THEN** that page opens with that route selected

#### Scenario: An unknown page or route
- **WHEN** the address names a page that does not exist, or a route the gateway did not list
- **THEN** the Overview opens, or no route is selected, and nothing is repaired or sent

#### Scenario: The draft survives a page change
- **WHEN** the reader drafts a change on Routing and opens Providers
- **THEN** the draft is unchanged and one bar on every page says how many changes it holds

### Requirement: Overview warns about what would not work
The Overview SHALL list, from what the gateway reported, each provider that has no key set and a target uses, and each route whose resolved pool is empty, naming each. When there is none it SHALL say so.

#### Scenario: A provider without a key
- **WHEN** a provider that targets use has no key set
- **THEN** the Overview names the provider and the targets

### Requirement: Check says whether a draft loads and shows no diff
*Check* SHALL send the draft's edits and the fingerprint the view read to `POST /admin/v1/config/patch` and SHALL say whether the result loads, or show the gateway's refusal (an edit that does not fit the file, a file that would not load, a stale fingerprint) in its own words. It SHALL NOT show a diff. A draft that changes nothing SHALL say so. Changing the draft, or the gateway's fingerprint changing, SHALL discard the check so that only a check of the current draft can be exported. A stale fingerprint SHALL say so, read the configuration again and keep the draft.

#### Scenario: A change that loads
- **WHEN** the reader checks a draft that removes a target no route needs
- **THEN** the page says it loads and offers Export

#### Scenario: A change that would not load
- **WHEN** the gateway answers that removing a target leaves a route with no target
- **THEN** the page shows that message and offers no Export

#### Scenario: The draft changes after a check
- **WHEN** a line is added or dropped after a check
- **THEN** the check is discarded and Export is not offered until the draft is checked again

### Requirement: Export gives the change as TOML for the reader's own configuration
For a current check, the page SHALL offer *Export*: the draft's changes as TOML text, one block per route or target changed, each naming the section and showing the values to set (a route's whole `targets` list, a target's `strengths` and `quality`) and, for what the draft removes, saying in a comment which key or section to delete. Every name and value in it SHALL be written as a TOML string or number that cannot change the meaning of the text, so a name from the gateway cannot add a key, a section or a line. The page SHALL offer to copy it and to download it as a text file with a name the page chooses, and SHALL say that it is a change to make in the reader's configuration source and that the gateway's file has not been changed. The page SHALL NOT call the configuration write endpoint.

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

## MODIFIED Requirements

### Requirement: Edits are collected in a draft in words and nothing is sent until the reader asks to review
Each choice SHALL add a line to a draft shown in plain words, naming the route or target and the change. The reader SHALL be able to drop any line or discard the draft. The page SHALL send nothing to the gateway while the draft is being made, and SHALL keep the draft only in memory for the visit. A draft of more than 64 edits SHALL be refused by the page before it is sent. Nothing SHALL be sent until the reader presses Check.

#### Scenario: Building a draft
- **WHEN** the reader adds `fast-b` to route `fast` and sets `fast-b` quality to 0.8
- **THEN** the draft lists both in words and no request has been sent

#### Scenario: Dropping a line
- **WHEN** the reader drops one line
- **THEN** it is gone from the draft and the check, if any, is discarded

## REMOVED Requirements

### Requirement: Review shows the gateway's validated diff and nothing the page computed
**Reason**: the editor now checks that a draft loads and exports it as TOML; a unified diff of the rendered file is not the form in which a reader keeps configuration.
**Migration**: *Check* sends the same request and shows the same refusals in the gateway's words, without the diff.

### Requirement: Apply is offered only where the gateway allows writes and the credential may write
**Reason**: the page no longer applies a change to the gateway's file; the reader makes it in their own configuration source and deploys as usual. The write endpoint, its scope and `allow_config_writes` are unchanged for other callers.
**Migration**: use Export, or call `POST /admin/v1/config/write` directly.
