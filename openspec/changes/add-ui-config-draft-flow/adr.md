# ADR Review

## Reviewed

- ADR-0025 the UI has no state of its own
- ADR-0034 a configuration patch is typed edits checked by the reload path and written by no one
- ADR-0036 admin and UI work must not change the request path's performance
- ADR-0041 GUI views are chosen by the URL fragment and each reads only its own parameters
- ADR-0042 a direct configuration write is opt-in, conditional and atomic

No ADR is superseded or edited.

## Outcome

No durable architectural decision was introduced. The draft stays in memory for the visit (ADR 0025) and is checked through the patch endpoint exactly as ADR 0034 describes, which says nothing about a check needing a button, and still writes nothing; the page still does not call the write endpoint that ADR 0042 keeps opt-in. Config pages and the draft bar read only their own fragment parameters (ADR 0041). The one new cost is more patch requests on the serving runtime, which ADR 0036 already governs: the design bounds the rate in the page and carries a measurement task, so the existing rule is applied, not changed. When to send a check, how often and the wording of a refusal are tactical choices of one page, not commitments that bind later changes. A database or staged layer was weighed and not chosen; if it is ever proposed it would need its own ADR against 0025 and 0034.

## New ADRs

None.
