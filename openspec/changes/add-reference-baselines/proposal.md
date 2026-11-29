# Proposal

## Why

The savings comparison (`add-baseline-cost`, the GUI strip) is the clearest answer to "is this worth running", and it only
works when the configuration holds a priced endpoint to compare against. A config written by `humpyard init` or `up` for a
free-tier developer has none: every endpoint is free, so the strip never shows for exactly the people `up` is for. They
cannot fix this by editing the config, because pricing a free endpoint makes the ledger record a cost it never had.

## What Changes

- The admin statistics `baseline` parameter also accepts `reference/<name>`, the name of a **built-in reference price**: a
  small table compiled into the binary of well-known paid models, each with input, cached-input and output prices per
  million tokens, a label and the date the price was written. The calls are priced at that entry exactly as they are priced
  at a configured endpoint.
- The answer says the baseline is a built-in reference, names its label and date, and warns that prices change. The
  estimate's basis text stays, adjusted to say where the price came from.
- `GET /admin/v1/config` lists the available references so the GUI can offer them after the configured priced endpoints.
- `Compare with` offers the references; under `humpyard up` the page defaults to the first configured priced endpoint if
  there is one, otherwise to the first reference, so a new user's query view opens with the savings strip.
- A provider may not be named `reference` (it would make `reference/<name>` ambiguous). **BREAKING** only for a config that
  already uses that name; it is refused at load with a message that says so.
- The table is read by the baseline comparison and nothing else: it never prices a request, a budget, a quota or a ledger
  row. That is recorded as a decision (ADR) because it is a long-term commitment about a table that will go out of date.
- **Out of this change:** a way for an operator to add or override references in the configuration, tiered reference
  prices, fetching prices from the network, a baseline on the client statistics, and any claim about answer quality.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `routing-statistics`: a baseline may be a built-in reference, and the answer says so, with its date.
- `admin-api`: the effective configuration lists the built-in references.
- `admin-gui`: the comparison offers the references and, under `up`, defaults to one when no priced endpoint exists.
- `single-machine-up`: the first screen opens with the savings comparison for a free-tier configuration.

## Impact

- **Code:** a reference table and its lookup in `pricing.rs` (no new module); `resolve_baseline` and the response in
  `server/stats.rs`; the config read in `server/admin.rs`; config validation refuses the provider name `reference`; the
  GUI's `baseline.ts`, `query-bar` and `query-view`.
- **API:** additive fields on two admin reads and a new accepted value; no field is removed or renamed. The OpenAPI
  document and its contract test change with them.
- **Docs:** `docs/api.md`, `docs/budgets.md`, `docs/admin-gui.md`, `docs/single-machine.md`, `docs/invariants.md`.
- **Dependencies:** none. No network call: the table is compiled in.
