# Design

## Context

`ConfigView` holds the draft (`Intent[]`) and passes `add` to `RouteRow`, `AddTarget` and `TargetEditor` (`ui/src/config-edit.tsx`, `config-view.tsx`). Intents are folded into typed edits only when reviewing (`config-edit-model.ts`). The draft panel is one block above the Targets and Routes sections. See proposal.md.

## Decisions

**The controls read the draft, they do not keep their own copy.** `Editing` gains `draft` and `drop(intent)` beside `add`. Marks are derived from the draft on every render, so they cannot disagree with it, and Undo is `drop` of the same intent that made the mark. A removal in a route's list is undone by the opposite intent (`addIntent` already cancels an add with the same target's remove), so no new rule is needed there; strengths, quality and remove-from-file are undone by taking that line out.

**A removed target stays visible.** It is struck through and labelled "will be removed" (the label, not only the strike, so it reads without styling and to a screen reader). An added target is listed after the current ones, labelled "will be added".

**Status line.** One `role="status"` paragraph per editor section, set by the same `add` call: it names the intent with the existing `describe` words and the draft's size. It is text only and is replaced by the next choice; it keeps no history.

**Target rows.** The Edit summary shows a count ("Edit alpha, 2 pending"), and pending lines are listed inside in words with Undo. A target removed from the file gets the strike and label on its name cell as well.

## Threat model

| Threat | Mitigation | Proof |
|---|---|---|
| A name from the gateway is rendered as markup in a mark or the status line | every string is a text node, as in the rest of the view | `config-edit.test.tsx` |
| Undo sends something to the gateway | Undo only changes the in-memory draft; the test fails any client call | `config-edit.test.tsx` |
| A mark disagrees with the draft | marks are derived from the draft on each render | `config-edit.test.tsx` |

No threat is left without a mitigation.

## Risks / Trade-offs

- [More text in the target list] kept to a short label and a button per pending line.
- [The draft panel is still far from the controls] accepted here; a sticky or floating panel is a separate design choice and is out of scope.

## Migration Plan

UI only, additive, shipped in the next release. Rollback is the previous release.

## Open Questions

None that change what is built.
