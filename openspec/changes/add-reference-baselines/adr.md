# ADR Review

## Reviewed

- ADR-0004 No plaintext secrets
- ADR-0025 The GUI keeps no state of its own
- ADR-0032 The GUI is its own process
- ADR-0036 Performance budget
- ADR-0039 A local key file is read only by `humpyard up` and never shown again

All other ADRs in `docs/adr/` were read; none constrains where a price may come from beyond the above, and none is
superseded by this change.

## Outcome

One decision qualifies: shipping a compiled-in table of other vendors' list prices is a long-term commitment about a table
that goes out of date, and it must stay out of everything that handles money.

## New ADRs

- [ADR-0040 Built-in reference prices are read only by the baseline comparison](../../../docs/adr/0040-built-in-reference-prices-are-read-only-by-the-baseline-comparison.md)
