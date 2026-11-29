# 0040. Built-in reference prices are read only by the baseline comparison

- Status: accepted
- Date: 2026-11-28
- Supersedes: none (extends the baseline comparison of `add-baseline-cost`; it does not change ADR 0004 or 0039)
- Change: `openspec/changes/add-reference-baselines`

## Context

The savings comparison prices the traffic at a baseline endpoint taken from the configuration. A configuration for a
free-tier developer holds no priced endpoint, and pricing a free endpoint would make the ledger record a cost the developer
never paid. So the comparison needs a price that is not in the configuration. That means humpyard ships a table of other
vendors' list prices, which go out of date, and which could be misused as a source of truth for money.

## Decision

The gateway carries a small compiled-in table of reference prices, named `reference/<name>`, each with a label and the date
it was written. **Only the baseline comparison reads it.** It never prices a request, a budget, a quota or a ledger row; the
only prices that do are those in the configuration. Every figure computed from it says it is built in, names its date, and
says list prices change. An operator cannot edit it from the configuration (a priced endpoint already serves that need), and
nothing fetches it from the network. A provider may not be named `reference`. The table is reviewed by a person at each
release.

Alternatives that lost: reading a prices file at start (a path to manage, a failure mode, and an invitation to treat it as
configuration); fetching list prices online (a network call and a trust boundary for a number that is only an estimate);
pricing free endpoints in the configuration (corrupts the ledger's cost).

## Consequences

A new user gets a savings figure with no setup. The table is a maintenance chore with a visible date, and a wrong entry
makes an estimate wrong, never a bill or a limit. An architecture rule names the modules allowed to use the table, so a later
change that wants prices for anything else has to change the rule, and this ADR, on purpose.
