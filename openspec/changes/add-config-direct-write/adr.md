# ADR Review

## Reviewed

- ADR-0012 config snapshot reloaded on SIGHUP
- ADR-0016 metrics are one registry with bounded labels
- ADR-0025 the UI has no state of its own
- ADR-0027 admin authority is granted by configuration to named scoped principals
- ADR-0034 a configuration patch is typed edits, checked by the reload path and written by no one
- ADR-0036 admin and UI work must not change the request path's performance

No ADR is superseded by this change; none is edited.

## Outcome

One durable decision qualifies: what the opt-in direct write of ADR 0025 is, who may use it, and the guarantees
it gives (conditional, atomic, reported). It binds later ways of changing the file.

## New ADRs

- [ADR-0042 A direct configuration write is opt-in, conditional on the fingerprint and atomic](../../../docs/adr/0042-a-direct-configuration-write-is-opt-in-conditional-and-atomic.md)
