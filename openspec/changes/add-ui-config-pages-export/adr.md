# ADR Review

## Reviewed

- ADR-0025 the UI has no state of its own
- ADR-0034 a configuration patch is typed edits checked by the reload path and written by no one
- ADR-0036 admin and UI work must not change the request path's performance
- ADR-0041 GUI views are chosen by the URL fragment and each reads only its own parameters
- ADR-0042 a direct configuration write is opt-in, conditional and atomic

No ADR is superseded or edited.

## Outcome

No durable architectural decision was introduced. The `page` and `route` parameters follow ADR 0041 and are read only by the Config view; the navigation chooses views through the same fragment. The draft and the navigation's collapsed state stay in memory for the visit (ADR 0025). The page keeps using the patch endpoint as ADR 0034 describes, and stops calling the write endpoint, which ADR 0042 leaves opt-in; nothing in either ADR requires the page to use it. No gateway code or request path is touched (ADR 0036).

## New ADRs

None.
