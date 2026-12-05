# ADR Review

## Reviewed

- ADR-0035 the admin API's time series are read from the decision log at query time
- ADR-0036 admin and UI work must not change the request path's performance
- ADR-0041 GUI views are chosen by the URL fragment and each reads only its own parameters

No ADR is superseded or edited.

## Outcome

No major durable architectural decision was introduced. Summing endpoint groups into providers in the page is tactical and reversible, and if a `group_by=provider` is ever added to the API it would be a new read that may warrant its own ADR then.

## New ADRs

None.
