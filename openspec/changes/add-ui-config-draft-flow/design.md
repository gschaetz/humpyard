# Design

## Context

`DraftPanel` (`ui/src/config-edit.tsx`) holds the draft's list, a *Check* button that calls `client.patchConfig(fingerprint, edits)`, the stale-check rules and the Export block; on every page but Routing it is a one-line bar. `config-edit-model.ts` holds the intents (`add_target`, `remove_target`, `strengths`, `quality`, `remove_definition`), `addIntent`, `dropIntent` and `toEdits`. The gateway's patch handler applies the edits to a copy of the file and runs the loader's checks, so a draft that removes a target a route lists comes back as `route <r> names unknown target <t>`, for the first route that fails only (`src/server/config_patch.rs`; unchanged here). Views are chosen by the URL fragment (ADR 0041); the UI keeps no state of its own beyond the visit (ADR 0025); a patch is typed edits checked by the reload path and written by no one (ADR 0034); admin and UI work must not change the request path's performance (ADR 0036). See proposal.md.

## Goals / Non-Goals

**Goals:** a reader changes something and sees at once whether it loads, why not, and what to do; the check, Export and Discard are in one place on every page; removing a target does not leave routes pointing at it; the gateway is protected from the extra requests.

**Non-Goals:** a database or staged state, new kinds of edit, a diff, any gateway or API change, and making the draft survive a reload (ADR 0025).

## Decisions

**The check is a small state machine in one hook.** `useDraftCheck(client, fingerprint, edits)` owns the states `idle` (nothing to check), `waiting` (the draft changed; the timer is running), `checking`, `loads` (with the patch result) and `refused` (with the message and whether it is about the draft), and returns them with `checkAgain()`. It is keyed on the edits' JSON and the fingerprint, as the stale rule is today, so a result is only ever shown for the key it was made for. A sequence number is taken when a request is sent and an answer whose number is not the latest is dropped; the next check is then sent for the current key. The existing failure handling moves in unchanged: a `401` calls `onRefused`; a `stale_fingerprint` says so, asks the page to read again and keeps the draft.

**The extra requests are bounded in the page, and measured.** The timer waits 700 ms after the last change; at most one request is in flight; after one is sent the next waits until 2 s have passed since it; a `refused` state sends nothing until the key changes or the reader presses *Check again*; nothing is sent while `document.visibilityState` is `hidden` (a `visibilitychange` listener resumes it); an empty draft, one whose edits are empty, or one over `MAX_EDITS` is never sent. So a reader making ten choices in a few seconds costs one request, and the worst case is one request every 2 s while the page is visible and the draft keeps changing. The patch runs on the serving runtime and clones and loads the file, so ADR 0036's rule that a change using a shared resource carries a measurement applies: a task records the cost of one patch against the running gateway and the effect of a loop of them at the worst rate on request p99 (docs/performance.md).

**A refusal is explained from the draft, not by parsing the gateway.** The gateway's message is shown as it is. `explainRefusal(message, draft, model)` takes the names between backticks in the message and keeps only those that match a name the draft touches (a target it removes from the file or from a route, a route it changes). For a removed target that a route still lists it builds "`free-fast` is still listed in route `cheap`" for every such route in the page's own read of the file, not only the one the gateway named first, and returns the draft lines involved so the page can mark them. Where the explanation is "still listed in route `R`", it carries a one-step fix (the removal from `R`, marked `with` the target) that the page offers as a button; choosing it adds the line to the draft like any other choice, and the draft is checked again. A name that is not the draft's own adds nothing, so the message cannot make the page write about something the reader did not touch, and every name is rendered as text.

**Removing a target from the file carries its route removals.** `remove_target` gains an optional `with` (the target whose removal from the file added it). `addIntent` for `remove_definition` adds, for each route that lists its own targets and lists the target, a `remove_target` with `with` set (skipping one already in the draft), and `dropIntent` of the `remove_definition` drops the lines with that `with`; a `remove_target` the reader chose separately has no `with` and stays. If the reader later chooses the same route removal themselves, the existing line's `with` is cleared so it is theirs. A pool route (`members` is not null) follows strengths and is only named in the notice. The target's edit area shows "Listed in routes `cheap` and `auto`" before the removal is chosen, from the same read. `toEdits` is unchanged: the extra lines are ordinary route-list edits, merged per route as before.

**One bar, the same everywhere.** `DraftBar` replaces `DraftPanel`'s compact form. It is shown while the draft has a line. Its first row is sticky at the top of the Config content and holds the count, the state (*Checking…*, a short *loads* or *would not load*, or *These lines leave the file as it is*), *Export* when the state is `loads` with a change, *Check again* after a refusal that was not about the draft, and *Discard*. The refusal with its explanation and the TOML block with Copy and Download are a second region below that row that scrolls with the page, because a pinned refusal of several lines covered a third of a phone screen (seen on the local stack). *Export* toggles the TOML block, Copy and Download inside the bar, produced by the existing `toToml`, so a refused or stale result never has one. The lines of the draft with their Drop buttons move to a `DraftLines` list on the Routing page under the bar; an empty draft shows no bar and the Routing page's one line saying where to start. The bar's state is a polite live region, so a result is announced without moving focus. The write endpoint is still not called.

**What was weighed and not chosen.**
- *Check on every keystroke or choice.* The per-choice gateway call is the load the bounds exist to avoid, and a result for a half-made draft is noise; waiting for a pause gives the same feeling with a fraction of the requests.
- *Validate in the page.* A copy of the loader's rules in TypeScript would drift from the gateway; the gateway stays the one judge (ADR 0034), and the page only explains using what it already read.
- *Return every failing route from the gateway.* Gives all routes without the page's help, but changes the API and the loader's error type for a case the page can derive; revisit if the page's derivation proves incomplete.
- *Keep the Check button beside the automatic check.* Two ways to do one thing; *Check again* exists only for a refusal that is not the draft's fault.
- *A database or staged layer.* Discussed and set aside; the problem here is the flow, and the seam (intents, `toEdits`) stays.

## Threat model

| Threat | Mitigation | Proof |
|---|---|---|
| The page floods the gateway with checks (a held key, a fast-changing draft, a bug in the timer) | one in flight, a pause before sending, a minimum interval, none while hidden, none after a refusal until the draft changes, none over the edit limit | `config-check.test.tsx` with fake timers: a burst sends one, an in-flight answer for an old key is dropped, a refusal sends nothing more, a hidden page sends nothing |
| The measured cost of the extra checks reaches the request path | the interval caps the rate; the cost of one patch and of a loop at that rate is measured against request p99 | the run recorded in `docs/performance.md` (ADR 0036) |
| A name in the gateway's message makes the page write something the reader did not touch, or injects markup | only names the draft itself touches are used, matched exactly; everything is rendered as text | `config-edit-model.test.ts` and `config-edit.test.tsx` with names containing backticks, markup and newlines |
| A result for an older draft is exported | a result is shown and exported only for the key it was made for; a late answer is dropped by its sequence number | `config-check.test.tsx` and `config-edit.test.tsx` |
| Removing a target silently removes it from routes the reader did not mean | the removal says which routes before it is chosen, announces what it added, shows each line in the draft, and undoes together with the removal | `config-edit.test.tsx` |
| The page now sends a draft the reader did not ask to send | the request is the one Check sent, to the gateway the page is signed in to, carrying only the draft's typed edits, and writes nothing (ADR 0034); the page says that it checks the draft | `config-edit.test.tsx` (the request body, no `writeConfig` call) |

No threat is left without a mitigation.

## Risks / Trade-offs

- [More patch requests reach the gateway] bounded and measured; if the measurement shows an effect, the interval grows or the check goes back behind a button.
- [A reader cannot tell the page is checking] the bar says *Checking…* and the result, and announces it politely.
- [The cascade removes more than the reader expected] it is said before and after, each line is visible and undoable, and a separately chosen line is never removed with it.
- [The page's explanation misses a case] the gateway's message always shows; the explanation only adds.

## Migration Plan

UI only, shipped in the next release; no stored state, configuration or API change. Rollback is the previous release.

## Open Questions

- The pause (700 ms) and the interval (2 s) are first choices; the performance run decides whether they stay.
- Whether the gateway should list every failing route is left for after this ships and the page's derivation has been used.
