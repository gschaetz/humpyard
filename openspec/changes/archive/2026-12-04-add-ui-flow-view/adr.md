# ADR Review

## Reviewed

- ADR-0032 the admin GUI runs as its own process from the same binary
- ADR-0035 the admin API's time series are read from the decision log at query time
- ADR-0036 admin and UI work must not change the request path's performance
- ADR-0041 GUI views are chosen by the URL fragment and each reads only its own parameters

No ADR is superseded by this change; none is edited.

## Outcome

No major durable architectural decision was introduced. The Flow view is a fourth view under ADR 0041, reads existing administrative statistics under ADR 0035, and stays inside ADR 0036's gate. Drawing choices (the SVG geometry, the 12-track cap, the hatch for the failed part) are tactical and live in design.md. If a later change adds an attempt-transition aggregation to draw failover links, that is a new API read and may warrant its own ADR then.

## New ADRs

None.
