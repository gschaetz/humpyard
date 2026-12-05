# Proposal

## Why

The admin page answers "how did each model do" (Models), "what happened to this request" (Decisions) and "how much quota is left" (Quota), but not the question the gateway exists to answer: where does a route's traffic go, and where does it fail. The logo already draws it: one track in, a switch, and tracks fanning out to targets. A week of Kilocode 401s hid behind failover because nothing on the page showed a pool member answering every attempt with an error while its neighbours served the traffic. A flow drawn from the gateway's own statistics makes that visible at a glance, and it needs no new data: the statistics already filter by route and group by target.

## What Changes

- A fourth view, **Flow**, chosen by `#view=flow` like the other three (ADR 0041). It draws one route as a trunk (the requests that came in), a switch, and one track per target, each track's width set by a measure.
- A **perspective** control with two choices: **Traffic** (track width is the requests the target answered; colour is neutral) and **Failures** (track width is the attempts that reached the target, split into the part that succeeded and the part that failed, with the failure rate written on it). The Traffic view also shows the requests nothing answered as their own grey track.
- A **route** picker (the busiest route in the window by default), a **key** filter, and a **window** (1h, 24h, 7d). All four are kept in the fragment, read against fixed lists or conservative patterns, and ignored by every other view.
- A table with the same numbers under the drawing, so nothing is carried by colour or width alone and a screen reader gets the data.
- The same refresh rules as the other views (visible only, no overlap, back-off). Widths glide between snapshots (off under `prefers-reduced-motion`); there is no per-request animation and no streaming.
- Long pools are shortened: the widest 12 targets are drawn and the rest are summed into one "N others" track, with a control to show all.
- **No backend or API change.** The view uses the administrative statistics as they are: `GET /admin/v1/stats` with `route`, `key`, `window` and `group_by`. It needs only the `read` scope.

Not in this change, and why:

- **A fork from a failing target to the target that answered next.** The statistics count attempts per target and do not record which target followed which, so a failed share can only end at a mark, not connect onward. Drawing the successor would need a new aggregation of attempt transitions from the decision log (a later change, and an API addition).
- **"Why isn't X getting traffic".** Eligibility (excluded, cold, incapable) is per decision and changes over time; showing it needs a new aggregation.
- **A key as the left node**, a **cost** or **latency** perspective, and **live per-request animation**. The same fetch already carries cost, tokens and latency percentiles, so the first two are small later changes; live animation needs a streaming endpoint and a look at the performance budget (ADR 0036).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: the page gains a Flow view (a fourth value of the `view` parameter) with its perspectives, controls, table and refresh behaviour.

## Impact

- Code: `ui/` only: `ui/src/views.ts` (the view list), new `flow-query.ts`, `flow-layout.ts` and `flow-view.tsx` with their tests, the styles, and the app's view switch. The page is embedded in the binary by `build.rs`, so a release is needed to ship it.
- Docs: `docs/admin-gui.md` (the view and its threat model check), `docs/threat-model.md`, `docs/architecture.md`, `docs/roadmap.md`.
- Gateway: none. No endpoint, parameter, schema or OpenAPI change; no new load class: the view makes two reads of an existing heavy read, behind its existing gate.
