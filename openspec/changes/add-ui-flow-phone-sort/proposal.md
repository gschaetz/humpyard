# Proposal

## Why

The Flow table sorts by any column (`add-ui-flow-drilldown`), but only through its header buttons. On a phone the table reflows into one block per row with each value labelled, and the header row is hidden, so there are no header buttons and no way to sort. The reader on a phone, who is often the one checking whether a provider is failing, cannot put the worst failure rate or the slowest p90 first.

## What Changes

- On a phone-width screen the Flow table gets a **Sort by** control above it: a select with *Drawing order* and each column (the same columns the headers offer), and a button that reverses the direction, worded for the column (largest first or smallest first; A to Z or Z to A for the name).
- It is the **same sort** as the header buttons, not a second one: choosing here sets the table's sort, so a header press on a wider screen and this control agree, and the drawing, the address and the reads are untouched (as for the headers).
- On a wider screen the control is not shown (the headers do the job); at phone width the header row stays hidden as today.

**No gateway, API or configuration change.** UI only.

Out of scope, with reasons:

- **Sorting the other views' tables on a phone** (Models, Decisions, Overrides, Config). The Models table has its own sort control; the others are not sortable on any screen today.
- **Keeping the sort in the address.** As for the headers, it is a reading preference and stays out of the address.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: the Flow table can be sorted at phone width.

## Impact

- Code: `ui/src/flow-view.tsx` (the control and its wiring to the existing sort state), `ui/src/styles.css` (shown only at phone width), and tests. Needs a release to ship (the page is embedded in the binary).
- Docs: `docs/admin-gui.md` (the Flow table paragraph says there is nothing to sort on a phone), `docs/architecture.md`.
- Gateway: none.
