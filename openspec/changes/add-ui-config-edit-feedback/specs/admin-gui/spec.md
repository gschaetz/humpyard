## ADDED Requirements

### Requirement: A choice in the Config view's editor is visible where it was made
When a choice is added to the draft, the control it was made with SHALL show it. A target in a route's list that the draft removes SHALL stay in the list marked as to be removed, and a target the draft adds SHALL appear in the list marked as to be added, each with a way to undo it. A target the draft changes SHALL show its pending strengths, quality or removal from the file in words, and each SHALL have a way to undo it. Making a choice SHALL also be announced beside the controls in a polite live region, with the number of lines now in the draft. Undoing SHALL take the line out of the draft and nothing else, and SHALL send nothing to the gateway.

#### Scenario: Removing a target from a route
- **WHEN** the reader presses Remove next to a target in a route's list
- **THEN** the target stays in the list marked as to be removed with an Undo, and the draft has one line

#### Scenario: Undoing
- **WHEN** the reader presses Undo on that target
- **THEN** it is shown as it was, with its Remove, and the draft no longer has the line

#### Scenario: Adding a target
- **WHEN** the reader adds a target to a route
- **THEN** the target appears in the route's list marked as to be added with an Undo

#### Scenario: A pending change to a target
- **WHEN** the reader sets a target's quality
- **THEN** the target's edit area says the quality will be that value, with an Undo, and the row is marked

#### Scenario: Announced where it happened
- **WHEN** a choice is added
- **THEN** a status line beside the controls says what was added and how many lines the draft holds
