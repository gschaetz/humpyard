# Design

## Context

The Quota view (`ui/src/quota-view.tsx`) reads `GET /admin/v1/quota` once a minute and on Refresh. The response carries `poll_secs` (how often the gateway re-reads each provider) and `stale_secs`, and per provider `fetched_at_ms` and `age_secs` for a fresh snapshot. The page shows only the age. The Flow view's selected-track list (`add-ui-flow-drilldown`) matches decisions to a track in `flow-decisions.ts` and renders them with the shared `DecisionsTable`; a failed attempt carries a scrubbed one-line `message` (ADR 0028). In the Provider grouping the table already lists a provider's endpoints (members) but only a provider's own row has a button. See proposal.md.

## Goals / Non-Goals

**Goals:**
- Make a refresh that worked look different from one that did not, on the Quota view.
- Put the failure behind a track in the list, without a click.
- Remove two small friction points in `pick`.

**Non-Goals:** the items out of scope in proposal.md; any gateway or API change.

## Decisions

**Quota: say what Refresh does, with the API's own numbers.** A line under the controls reads "The gateway re-reads each provider every {poll_secs} s; Refresh re-reads the gateway's snapshot, not the provider. Read here at {clock}." The interval is the API's `poll_secs`, not a constant in the page, and is formatted as seconds, or minutes when it is a whole number of them. Each provider shows "polled at {time of fetched_at_ms}" beside its age, in the zone the reader chose (the page already has that control). The page's own read time is `data.at`, as the Flow view shows. A provider whose snapshot is unknown shows neither.

**Flow list: a note under a decision.** `DecisionsTable` gains an optional `note(decision): readonly string[]`; when it returns lines, they are written in a row under the decision's row (a `td` spanning the columns, one line each, as text). The Flow view passes a function from `flow-decisions.ts`, `failuresOf(decision, by, pick)`, which returns one line per failed attempt of the picked track: `{outcome}: {message}` or just the outcome when there is no message. An attempt belongs to the track by the same rule `tookPart` already applies per attempt, factored out as `attemptOn(attempt, by, pick)` so the two cannot drift. A successful attempt (`outcome` of `ok`) is not a failure. On a phone the note row stacks under the decision like the other rows. The Decisions view passes no note, so it is unchanged.

**A stale `pick` is dropped, and remembered.** Once the figures are in (not pending) and a `pick` names no track, an effect clears it from the address (`change({ pick: "" })`) and the view keeps the dropped name in state to show "ghost is not one of these figures" with a dismiss button. The note is not tied to the address any more, so a reload shows nothing, which is right: the link no longer says it. No decisions are read for it (the selected-track list is mounted only for a valid pick).

**An endpoint under a provider.** In the Provider grouping a member row gets the same `pick` button as a provider row. `pick` keeps one meaning per grouping: the kind of thing picked is the grouping's, except that in the Provider grouping a `/` makes it an endpoint. A function `pickKind(by, pick)` returns `endpoint` for `provider` with a `/` and `by` otherwise; `tookPart`, `decisionsFor` and `failuresOf` take the kind, not the grouping, so the matching code has one rule. A pick is valid when it names a track or, for an endpoint under a provider, a member of one. This relies on a provider id not containing a `/`, already recorded as a risk of `add-ui-flow-grouping`; a provider id with one would be read as an endpoint here, and that risk is restated in the docs.

## Threat model

No new trust boundary: no new request or input, and the added text (a provider's message) is the same field the Decisions view already renders.

| Threat | Mitigation | Proof |
|---|---|---|
| A provider's message contains markup | rendered as a text node in the note row, as in the Decisions detail | `flow-drilldown.test.tsx` (hostile message) |
| The note shows another track's failure | an attempt is listed only when it is on the picked track by the shared rule; a test covers a decision with failures on two tracks | `flow-decisions.test.ts` (`failuresOf`) |
| The Quota page claims the provider was re-read | the wording says Refresh re-reads the gateway's snapshot; the interval is the API's `poll_secs`; the snapshot's own time is shown apart from the page's read time | `quota-view.test.tsx` |
| A crafted link names an endpoint that is not under the provider | a `pick` that is not a track or a member is dropped and reads nothing | `flow-drilldown.test.tsx` |
| An endpoint pick is read as a provider (or the reverse) | one function decides the kind from the grouping and the `/`; the cases are tested | `flow-decisions.test.ts` (`pickKind`) |

No threat is left without a mitigation.

## Risks / Trade-offs

- [A provider id containing `/`] Would be read as an endpoint in the Provider grouping. → No provider id has one; the risk is recorded and a loader rule would close it.
- [A long message makes the list tall] A message is one scrubbed line of at most a fixed length (ADR 0028); the note wraps and is the reason the list exists.
- [`poll_secs` is 0 or missing from an older gateway] The line says only that Refresh re-reads the gateway's snapshot, without an interval.

## Migration Plan

UI only; ships with the next release (the page is embedded in the binary), and an older gateway returns the same fields (an absent `poll_secs` is handled). Rollback is the previous release.

## Open Questions

None that change what is built.
