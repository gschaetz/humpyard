# ADR Review

## Reviewed

- ADR-0025 the UI has no state of its own
- ADR-0027 admin authority is granted by configuration to named scoped principals
- ADR-0034 a configuration patch is typed edits to the file's text, validated the way a reload validates
- ADR-0036 admin and UI work must not change the request path's performance
- ADR-0041 GUI views are chosen by the URL fragment and each reads only its own parameters
- ADR-0042 a direct configuration write is opt-in, conditional on the fingerprint and atomic

No ADR is superseded or edited.

## Outcome

No major durable architectural decision was introduced. The page is a client of two endpoints that already exist and calls them under the scopes ADR 0027 defines; the write is the one ADR 0042 allows, only when the gateway has opted in. ADR 0025 holds: the draft lives in the page's memory for one visit, the configuration file stays the only store, and nothing is kept between visits. ADR 0036 holds: the patch and write run only when the reader presses a button, never on a timer, and the page change adds nothing to the request path.

## New ADRs

None.
