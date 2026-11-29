import type { Baseline, BaselineComparison, Config } from "./api/client";
import { percent } from "./format";

/** Something the person may compare the traffic with: a priced endpoint of the configuration, or a built-in reference. */
export interface Offered {
  /** `provider/model` as the statistics name an endpoint, or `reference/<name>`. */
  name: string;
  input: number;
  output: number;
  /** A configured endpoint, or a built-in reference price (`add-reference-baselines`). */
  kind: "endpoint" | "reference";
  /** For a reference: what the model is, and the day its price was written. */
  label?: string;
  asOf?: string;
}

/**
 * What a baseline can be, from the effective configuration: every endpoint of every target that has a price with no
 * tiers, the first target that names an endpoint winning, the dearest output price first (a baseline is usually the
 * model you would otherwise have used for everything), then the gateway's built-in reference prices in the order it
 * lists them. The first offered is therefore the dearest priced endpoint when there is one and the first reference when
 * there is none.
 */
export function offeredBaselines(config: Config): Offered[] {
  const seen = new Map<string, Offered>();
  for (const target of Object.values(config.targets)) {
    for (const endpoint of target.endpoints) {
      const name = `${endpoint.provider}/${endpoint.model}`;
      const price = endpoint.price;
      if (seen.has(name) || price === null || price === undefined) continue;
      if ((price.tiers ?? []).length > 0) continue;
      seen.set(name, { name, input: price.input, output: price.output, kind: "endpoint" });
    }
  }
  const endpoints = [...seen.values()].sort((a, b) => b.output - a.output || a.name.localeCompare(b.name));
  const references: Offered[] = (config.references ?? []).map((r) => ({
    name: r.name,
    input: r.input_per_million_usd,
    output: r.output_per_million_usd,
    kind: "reference",
    label: r.label,
    asOf: r.as_of,
  }));
  return [...endpoints, ...references];
}

/** What an offered baseline is called in the list: a reference says so, with its label and date. */
export function offeredLabel(o: Offered): string {
  const prices = `${perMillion(o.input)} in, ${perMillion(o.output)} out`;
  if (o.kind === "reference") return `${o.label ?? o.name}, built-in reference of ${o.asOf ?? "unknown date"} (${prices})`;
  return `${o.name} (${prices})`;
}

/** The baseline the page uses: the one the fragment names when it is exactly an offered endpoint, otherwise none. */
export function effectiveBaseline(wanted: string, offered: Offered[]): string {
  return offered.find((o) => o.name === wanted)?.name ?? "";
}

/** Dollars for a sentence: two decimals from a dollar up, otherwise as few as tell the figure apart (`$0.07`, `$0.018`, `$0.006`). */
export function money(value: number): string {
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.01) return `$${Number(value.toFixed(3)).toString()}`;
  if (value === 0) return "$0";
  return `$${Number(value.toPrecision(2)).toString()}`;
}

/** A price per million tokens, as `$3` or `$0.15`. */
export function perMillion(value: number): string {
  return `$${Number(value.toFixed(4)).toString()}`;
}

/** Whether a refusal is the gateway saying it does not know `baseline` (it predates the parameter). */
export function isUnknownBaseline(failure: unknown): boolean {
  const f = failure as { status?: unknown; message?: unknown };
  return f.status === 400 && typeof f.message === "string" && f.message.includes("unknown parameter `baseline`");
}

/** What the strip says, as plain text for the person: the sentence, and what the figure is and leaves out. */
export function describeBaseline(summary: BaselineComparison, baseline: Baseline): { headline: string; notes: string[] } {
  const notes: string[] = [];
  if (summary.calls_left_out > 0) {
    const n = summary.calls_left_out;
    notes.push(`${n.toString()} answered ${n === 1 ? "call" : "calls"} reported no usage and ${n === 1 ? "is" : "are"} in neither figure.`);
  }
  notes.push(baseline.basis);
  if (summary.calls_priced === 0) {
    return { headline: `No answered calls with known usage in this window, so there is nothing to price at ${baseline.endpoint}.`, notes };
  }
  const prices = `${perMillion(baseline.input_per_million_usd)} in, ${perMillion(baseline.output_per_million_usd)} out per million`;
  const what =
    baseline.kind === "reference" && baseline.label !== undefined
      ? `${baseline.label} (a built-in reference price written ${baseline.as_of ?? "on an unknown date"}; ${prices})`
      : `${baseline.endpoint} (${prices})`;
  const start = `At ${what} this traffic would have cost ${money(summary.baseline_cost_usd)}. It cost ${money(summary.cost_usd)}`;
  const share = summary.saved_ratio === null ? "" : ` (${percent(Math.abs(summary.saved_ratio))})`;
  if (summary.saved_usd > 0) return { headline: `${start}: ${money(summary.saved_usd)} less${share}.`, notes };
  if (summary.saved_usd < 0) return { headline: `${start}: ${money(-summary.saved_usd)} more than that${share}.`, notes };
  return { headline: `${start}: the same.`, notes };
}
