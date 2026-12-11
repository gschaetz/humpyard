# Design

## Context

The Flow table's sort is component state (`sort: Sort | null`) with `pressed(current, key)` and `firstClick(key)` from `flow-sort.ts`; the header buttons call `onSort(key)`, and `Back to the drawing's order` calls `onResetSort`. At 40 rem and below the stylesheet hides `thead` and shows each row as labelled blocks (`data-label`), so the header buttons are not reachable. See proposal.md.

## Goals / Non-Goals

**Goals:** let a phone reader sort the table with the same choices the headers give, without a second sort.

**Non-Goals:** other views' tables, keeping the sort in the address, any API change.

## Decisions

**One sort, two controls.** The new control reads and writes the same `sort` state: its select shows `sort?.by` (or Drawing order), choosing a column calls `onSetSort(firstClick(key))` (names A to Z, figures largest first, as the headers), choosing Drawing order calls `onResetSort`, and the direction button calls `onSetSort({ by, descending: !descending })`. The table gains an `onSetSort` prop beside `onSort`. Nothing is stored twice, so the control and the headers cannot disagree.

**Where it sits and when it shows.** It is a small block of a label, a select and a button, rendered above the table and hidden by default. A media rule at the phone breakpoint (the one that already hides the header row) shows it. The control is in the page at every width but is `display: none` on wide screens, so assistive technology does not see two sort controls at once.

**Words.** The select's options are the table's column labels for the current grouping (`Provider`, `Target` or `Endpoint` for the name, then Answered, Share, Attempts, Failures, Failure rate, p90) with *Drawing order* first. The direction button reads `A to Z` or `Z to A` for the name and `Largest first` or `Smallest first` for a figure, and is not shown while the order is the drawing's.

## Threat model

No new trust boundary: no new input or request, and the labels are fixed strings.

| Threat | Mitigation | Proof |
|---|---|---|
| The control and the headers disagree, showing a sort that is not applied | one `sort` state read and written by both | `flow-sort-phone.test.tsx` (header then control, control then header) |
| Sorting changes more than the table's order | it calls the same setter as the headers; the drawing, the address and the reads are asserted unchanged | `flow-sort-phone.test.tsx` |
| Two sort controls are announced at once | the phone control is `display: none` above the phone breakpoint | `flow-sort-phone.test.tsx` (the stylesheet rule) |

No threat is left without a mitigation.

## Risks / Trade-offs

- [jsdom does not evaluate media queries] The visibility rule is checked against the stylesheet text and by rendering at phone width in a browser, as for the other phone rules.
- [A column label changes with the grouping] The options are built from the same labels the headers use, so they cannot drift.

## Migration Plan

UI only; ships with the next release (the page is embedded in the binary). Rollback is the previous release.

## Open Questions

None.
