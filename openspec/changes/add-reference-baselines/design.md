# Design

## Context

`baseline=<provider>/<model>` (`add-baseline-cost`) resolves a name against the endpoints of the loaded configuration
(`resolve_baseline` in `server/stats.rs`, `baseline_price` in `pricing.rs`) and prices the group's token sums with
`linear_cost_micro_usd`. The page offers the same endpoints from `GET /admin/v1/config` (`offeredBaselines` in `ui/src/baseline.ts`)
and, under `humpyard up`, defaults to the dearest (`preferBaseline` in `query-view.tsx`). A first config written by `init` or `up`
has only free endpoints, so nothing is offered and the strip never appears. ADR 0004 and 0039 keep prices and keys out of places
a client can read; prices of configured endpoints are shown only on the admin surface. See proposal.md for the motivation.

## Goals / Non-Goals

**Goals:**
- A priced comparison exists with no configuration at all, using the arithmetic that already prices configured endpoints.
- The figure says plainly where the price came from and how old it is.
- The table cannot affect what a request costs, what a budget allows, or what the ledger records.

**Non-Goals:**
- Letting an operator add or override references (a configured endpoint with a price already does that).
- Keeping the table current automatically. It is reviewed by a person at release time; the date is shown so a stale one is visible.
- Quality comparison, tiered reference prices, or fetching prices from the network.

## Decisions

**1. The table is a `const` in `pricing.rs`, not a module or a file.** Each entry has a name, a label, three prices per million
tokens (input, cached input, output) and an `as_of` date. `pricing.rs` already owns price arithmetic, so no new module is
added (no layering rule, no register row). Alternatives: a TOML file read at start (a path to configure, a way to fail, and a
reason to ask who edits it); a table in the GUI (two copies, and the server could not price it).

**2. Names are `reference/<name>`, and a provider may not be named `reference`.** `baseline_price` matches `provider/model`
by prefix, so a configured provider called `reference` would be ambiguous. Refusing the provider name at load is a small,
loud, early failure; letting a configured endpoint win silently would make the answer depend on which was loaded. The
alternative of a different separator (`reference:sonnet`) avoids the break but leaves two syntaxes for one parameter; the
configuration check is cheaper. No known configuration uses that provider name.

**3. The answer keeps its shape and adds three fields to `baseline`.** `endpoint` stays and names whatever was asked
(`reference/<name>` or `provider/model`); new fields are `kind` (`endpoint` or `reference`), and, for a reference, `label`
and `as_of`. `basis` is chosen by kind: the reference text says the price is built in, was written on that date, and that
list prices change. An older client that ignores the new fields still gets correct numbers.

**4. `GET /admin/v1/config` carries `references`, a top-level array.** It lists every entry, independent of the
configuration, so the page holds no copy of the table. It is on the admin read only. The OpenAPI document and its contract
test gain the field.

**5. The page offers configured endpoints first, then references, and defaults to the first offered.** `offeredBaselines`
keeps its order and appends the references; under `up` the existing default (`offered[0]`) then lands on the dearest priced
endpoint if there is one and on the first reference if not, with no new rule. A reference in the fragment is honoured only
when it is exactly one the gateway listed (the same check as for endpoints), and an older gateway that lists none simply
offers none.

**6. The first reference is the default, so its choice matters.** It is the model a developer would otherwise have sent
everything to. The entries and prices are decided at implementation from the vendors' published list prices on that day, each
with its date and source in a comment (a price this change cannot know today is not guessed here). Two entries is enough: one
mid-priced and one top-priced model of a major vendor.

## Threat model

Assets: the integrity of the savings figure (a wrong reference makes the product look better or worse than it is), and the
admin surface's confidentiality of prices of configured endpoints. Actors: an admin credential (reads the figure), a client key
(must learn nothing new), a person following a link with a `baseline` in its fragment (untrusted input), and the maintainer who
writes the table. Boundaries crossed: the admin API's `baseline` query parameter and `references` field; the GUI's URL fragment.

| Threat | Mitigation | Proof |
|---|---|---|
| A client key reads the references or asks for a reference baseline | The parameter and the field exist only on `/admin/v1`; `GET /v1/stats` still refuses `baseline` | test: client key gets 400 for `baseline=reference/...`, and the config read is admin-only |
| A hostile `baseline` value (very long, odd characters) reaches the lookup | Exact string match against a small table; no parsing, no format string, refused with a fixed message that does not echo markup | test: an oversized and a `<script>` value are refused with a 400 |
| A hostile fragment `baseline` is rendered as markup | The page reads it only when exactly one of the offered names; otherwise none; names are rendered as text | GUI test with a hostile fragment |
| A configured provider named `reference` shadows or is shadowed | The name is refused at load | config test |
| The table prices a request, a budget or a ledger row, changing money decisions | Only the baseline comparison reads it; an architecture rule limits the modules that may name it | `tests/architecture.rs` rule and invariant |
| A stale or wrong price misleads | Every answer and the strip show the label and date and say prices change; the table is reviewed at each release | test that every entry has a date and a positive price; release checklist line |
| Gap: a price in the table is wrong on the day it is written | Not preventable by code. It is an estimate by its own statement, and the source is recorded beside each entry | named in docs/threat-model.md as an accepted gap |

## Risks / Trade-offs

- [The table goes out of date] → the date is on every figure, and a release-checklist line in AGENTS.md reviews it; a larger
  staleness check is not added because a clock-dependent test would fail unrelated pull requests.
- [A new user sees a savings figure against a model they would never have used] → the label says what it is, `Compare with`
  can be set to none, and the basis text says it is not a quality comparison.
- [Refusing the provider name `reference` breaks a config that uses it] → it fails at load with a message that names the
  fix; none is known.
- [Two prices for one call to a configured endpoint] → none: a reference is a baseline only, never a price of a call.

## Migration Plan

Additive. A gateway older than the page lists no references and the page offers none (it already tolerates unknown
parameters). Rollback is reverting the release; no data or configuration is written.
