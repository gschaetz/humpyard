# Proposal

## Why

Trying the Config view's editor (`add-ui-config-edit`, 0.46.0) showed that a press looks like nothing happened. Choosing *Remove* next to a route's target, or *Set quality* on a target, only adds a line to the Draft changes panel, which sits above the Targets table and is out of sight. The control the reader pressed does not change, so they cannot tell whether it was pressed or whether it did anything, and pressing again toggles the change off (an add and a remove of the same target cancel). A control must show its own state where it was pressed.

## What Changes

- **A route's target list shows what the draft does to it.** A target the draft removes stays in the list, struck through and marked "will be removed", with an *Undo*. A target the draft adds appears in the list, marked "will be added", with an *Undo*. A target the draft leaves alone is as it is today, with its *Remove*.
- **A target shows what the draft does to it.** The target's *Edit* summary names its pending changes in words ("quality will be 0.9", "strengths will be big, free", "will be removed from the file"), the row is marked, and each pending change has an *Undo*. A target the draft removes from the file is struck through.
- **A status line at the point of action.** Making a choice says so in a polite live region beside the controls ("Added to the draft: remove alpha from route fast. 1 change in the draft."), so the result is announced and visible without scrolling to the panel.
- The Draft changes panel, Review and Apply are unchanged. UI only: no gateway, API, configuration or schema change.

Out of scope: moving the draft panel (sticky or floating) and keyboard shortcuts, which would be separate design choices.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: the Config view's edit controls show their pending state where they were used.

## Impact

- Code: `ui/src/config-edit.tsx`, `config-view.tsx`, `config-edit-model.ts` (a lookup of the draft's lines for a route or target, and a way to take one out), `styles.css`, and tests. Needs a release to ship, because the page is embedded in the binary.
- Docs: `docs/admin-gui.md` (what a pending change looks like), `docs/architecture.md` ("Last updated"), `docs/roadmap.md` when released.
