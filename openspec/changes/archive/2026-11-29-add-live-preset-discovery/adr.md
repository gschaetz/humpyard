# ADR Review

## Reviewed

- ADR-0004 No plaintext secrets
- ADR-0039 A local key file is read only by `humpyard up` and never shown again

The rest of `docs/adr/` was read; none concerns how a first configuration picks models.

## Outcome

No major durable architectural decision was introduced. Choosing a model from a live list is a tactical rule inside one command,
kept in `design.md`, and it changes no contract.
