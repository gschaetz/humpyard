# ADR Review

## Reviewed

- ADR-0025 The UI has no state of its own
- ADR-0032 The admin GUI runs as its own process from the same binary
- ADR-0039 A local key file is read only by `up` and never shown again
- ADR-0040 Built-in reference prices are read only by the baseline comparison
- (all earlier ADRs listed in `docs/adr/README.md` were read for supersession; none is superseded by this change)

## Outcome

A durable decision was introduced: how the GUI's views are chosen and how their parameters are read.

## New ADRs

- [ADR-0041 The GUI's views are chosen by the URL fragment and each reads only its own parameters](../../../docs/adr/0041-gui-views-are-chosen-by-the-url-fragment-and-each-reads-only-its-own-parameters.md)
