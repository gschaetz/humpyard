# Proposal

## Why

The Flow view says where traffic goes and where it fails, but not which track is slow. A target that answers every request in six seconds looks as healthy as one that answers in six hundred milliseconds. The administrative statistics already carry the answer: every group has `latency_ms` (p50, p90, p99 of the time to answer over its answer calls), and the Models table already shows and sorts by p90. The Flow view reads the same groups and drops the figure.

## What Changes

- Each track's label and table row show its **p90** time to answer, written the way the Models table writes it (`840 ms`, `2,100 ms`), in both perspectives. A track with no answer calls shows no figure rather than zero.
- The Flow table gets a **p90** column that sorts like the others, with a track that has no figure last either way.
- For **Target** and **Endpoint** the figure is the gateway's own p90 for that group. For **Provider** it cannot be: a percentile of a union is not computable from the percentiles of its parts. The page shows the **highest p90 among the provider's endpoints** and says it is an upper bound ("p90 at most 2,100 ms"), which is true for the union; each endpoint's own p90 is listed under the provider in the table. The summed "N others" track shows the same upper bound.
- No change to what a track's width means, to the reads, or to the address.

**No gateway, API or configuration change.** UI only: the figure is read from statistics groups the view already reads.

Out of scope, with reasons:

- **An exact p90 for a provider.** It needs the gateway to group by provider (an API change that would also repeat the counting rules ADR 0035 keeps in one place); the upper bound is honest and the endpoints are listed.
- **A latency perspective** (width by time) and p50 or p99. A figure beside the width is enough to answer "which is slow"; a perspective is a larger design.
- **`current_latency_ms`** (what `fastest` routes see now, from memory): a different number, present only for the target grouping, and it would need another read.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: the Flow view shows and sorts by the p90 time to answer.

## Impact

- Code: `ui/src/flow-group.ts` (carry the p90; the provider's upper bound), `flow-layout.ts` (carry it on a track), `flow-sort.ts` (a p90 column), `flow-view.tsx` (label and column), and their tests. Needs a release to ship (the page is embedded in the binary).
- Docs: `docs/admin-gui.md` (the Flow section and its threat model check), `docs/architecture.md`, `docs/performance.md` (no new read, noted).
- Gateway: none. The statistics already return `latency_ms` for every group.
