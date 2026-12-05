# ADR Review

## Reviewed

- ADR-0035 the admin API's time series are read from the decision log at query time
- ADR-0036 admin and UI work must not change the request path's performance
- ADR-0041 GUI views are chosen by the URL fragment and each reads only its own parameters

No ADR is superseded or edited.

## Outcome

No major durable architectural decision was introduced. Showing a figure the statistics already return is tactical, and stating a provider's p90 as an upper bound is a presentation choice, reversible by a later `group_by=provider` (which would be its own change and ADR review against ADR 0035).

## New ADRs

None.
