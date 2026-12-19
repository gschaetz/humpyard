# Design

## Context

`ConfigView` (`ui/src/config-view.tsx`, about 400 lines) renders every section on one page and holds the draft (`Intent[]`) and the read of `GET /admin/v1/config` through `useRefreshed`. The editor (`config-edit.tsx`) turns the draft into typed edits (`toEdits`), reviews them with `POST /admin/v1/config/patch` and applies with `POST /admin/v1/config/write`. The gateway's patch handler already applies the edits to a copy of the file and loads the result; it returns only a masked diff and not the patched text (`src/server/config_patch.rs`). Views are chosen by the URL fragment and each reads only its own parameters (ADR 0041); the UI keeps no state of its own beyond the visit (ADR 0025). See proposal.md.

## Goals / Non-Goals

**Goals:** the views are chosen from a collapsible left-hand menu; a reader finds a route, a provider or a key without scrolling past the rest; a draft is checked and leaves as text the reader can put into their own configuration; the gateway is untouched.

**Non-Goals:** new views, new kinds of edit, a database or staged state, returning the patched file from the gateway (see Alternatives).

## Decisions

**A left-hand navigation replaces the tabs.** `app.tsx` renders a `Nav` component beside `main` instead of the row of `view-tab` buttons. It is a `nav` landmark with two groups, Observe (Models, Decisions, Quota, Flow) and Route (Overrides, Config), and Config has children, the four pages, so the Config pages are chosen here and there is no tab row inside the view. A button collapses the whole navigation so the content takes the width, and a group with children has its own disclosure button; each has `aria-expanded`, the current view or page has `aria-current="page"`, and every control is a real button or link, so the keyboard works without extra handling. Choosing an item sets the fragment through the same function the tabs use (ADR 0041); nothing about how views read their parameters changes. Below a width breakpoint the navigation is a drawer: a menu button opens it over the content, and choosing an item, the same button or Escape closes it, returning focus to the menu button. The collapsed and open state is `useState` in the shell and is not stored (ADR 0025); a reload shows the default (expanded on wide screens, closed on narrow).

**Four pages, one read.** `ConfigView` keeps the read, the draft and the rights, and renders one of four page components chosen by a `page` parameter (`overview`, `routing`, `providers`, `access`); the existing section components are moved into them without changing what they show. `route` (Routing only) names the selected route and is matched against the names the gateway listed; any other value is dropped. Both live in the fragment beside `view=config` and the existing `q`, `source` and `zone`, parsed in `config-query.ts` like the rest (ADR 0041). Switching pages re-renders from the same read, so it sends nothing and keeps the draft.

**Routing is a route list and one route's detail.** Routes are listed by name, type and pool size; the selected one shows its resolved pool or its own list, what it leaves out, and its targets with source, class, strengths, quality and endpoints, with the edit controls (and the pending marks from the last change) beside them. The all-targets table with its filter stays below as "All targets", because a target can be on no route and still be edited. At 360 px the list stacks above the detail.

**The draft is one bar on every page.** The bar shows the count, Check, Export (when the check is current) and Discard; the full list of lines is on Routing, where the controls are. The bar replaces the draft panel's position above the page content.

**Check is the existing patch call without the diff.** One `patchConfig` per press with the viewed fingerprint; the result is "this loads" or the gateway's refusal as text. The same discard rules apply: a changed draft or fingerprint discards the check, and a stale fingerprint re-reads and keeps the draft. The diff is not shown, so nothing the gateway masked needs explaining.

**Export is made in the page from the typed edits, and only for a current check.** `toEdits` already yields `set`, `remove` and `remove_table` over paths; a new pure function turns them into text:

| Edit | Text |
|---|---|
| `set ["routes", R, "targets"]` to a list | `[routes."R"]` then `targets = ["a", "b"]` |
| `set ["targets", T, "strengths"]` or `"quality"` | `[targets."T"]` then the key and value |
| `remove ["targets", T, K]` | under `[targets."T"]`, a comment: `# delete the key K` |
| `remove_table ["targets", T]` | `# delete the section [targets."T"]` |

Section headers use quoted keys always, and every string is written with TOML basic-string escaping (backslash, quote, control characters as `\uXXXX`), so a name cannot end a string, start a line or open a section. Numbers come from the draft's parsed values. The text starts with a comment naming what it is, the fingerprint it was made against and that the gateway's file is unchanged. The page shows the text, a Copy button (clipboard failure is said, not hidden) and a Download that builds a `text/plain` blob with a fixed file name. Because the check ran against the gateway's file, the export is only offered for a draft that loads.

**What was weighed and not chosen.**
- *Return the patched file from the gateway and offer it whole.* It needs a response field or endpoint that carries the unmasked file, which holds key and credential hashes the diff deliberately masks: a scope decision, an OpenAPI change and a threat-model entry for a result the reader would still have to merge into a Jinja or Ansible source. Revisit if pasting blocks proves tedious.
- *Keep Apply behind the same tick.* It is already built, but it keeps the diff and the review step the change exists to remove, and a deployment that renders its file elsewhere cannot use it. The write endpoint stays in the contract; it is a one-step addition if wanted back.
- *A database or staged layer on the gateway.* Discussed and set aside until there is feedback that people want the UI to own configuration; this change keeps the seam (the draft is intents, `toEdits` is the only place that knows about the file) so such a backend would replace only the last step.

## Threat model

| Threat | Mitigation | Proof |
|---|---|---|
| A name from the gateway breaks out of a TOML string or header in the export and, pasted, adds a key or section | quoted keys and escaped strings for every name and value; the text is shown as text | `config-export.test.ts` with quotes, newlines, brackets, `]` and unicode line separators |
| Export offers changes that do not load | offered only for a current check; any draft or fingerprint change discards the check | `config-edit.test.tsx` |
| The page writes the gateway's file | the page has no call to the write endpoint | a test that fails any `writeConfig` call across the whole flow |
| A page or route parameter in the fragment injects a name or reaches the gateway | both are matched against fixed names and the gateway's own listed routes, else dropped; neither is sent | `config-query.test.ts` |
| A download name or type is chosen by the data | fixed file name, `text/plain` | `config-edit.test.tsx` |
| The drawer traps or loses focus, or cannot be closed from the keyboard | a menu button with `aria-expanded`, Escape and choosing an item close it and focus returns to the button | `app.test.tsx` (`the navigation`) |
| The pages hide a warning that mattered before | the warnings are derived from the same read and tested | `config-pages.test.tsx` |

No threat is left without a mitigation.

## Risks / Trade-offs

- [A large UI move] done as pure moves first (task 1), then the Routing rebuild, so each step can be reviewed and reverted alone.
- [The export is a snippet, not the file] stated on the page; for the reader's source (a template, Ansible) that is the form they need.
- [Removing Apply from the page] a deployment that allowed writes loses a convenience; the endpoint remains and the change is reversible.
- [Drafts are lost on reload] as before (ADR 0025); the page says the draft is kept only for the visit.

## Migration Plan

UI only, shipped in the next release; no stored state, no configuration or API change. Rollback is the previous release.

## Open Questions

None that change what is built. The group names (Observe, Route) are a first choice and cheap to change.
