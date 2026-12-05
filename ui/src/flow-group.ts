/**
 * Groups the endpoint-grouped statistics for the Flow view. An endpoint group is named `provider/model` and a model id can
 * itself contain `/` (`kilocode/baidu/ernie-5.5-flash-preview:free`), so a name's provider is what comes before the first `/`; a
 * name with no `/` is its own provider. Providers are summed in the page, from numbers that add: the requests a group answered,
 * its attempts and its failures. A group's request count is deliberately left out: it counts a request once per group the
 * request touched, so summing it across a provider's endpoints would count a request that tried two of them twice.
 */
import type { StatsGroup } from "./api/client";
import type { Grouping } from "./flow-query";

/** What the drawing needs of a group. A statistics group satisfies it as it is. */
export interface FlowGroup {
  group: string;
  answered: number;
  attempts: number;
  failures: number;
  /** For a provider: the endpoints that were summed, widest first. */
  members?: readonly FlowGroup[];
}

/** The nouns the view uses for a track, by grouping. */
export const NOUNS: Record<Grouping, { one: string; many: string }> = {
  target: { one: "target", many: "targets" },
  endpoint: { one: "endpoint", many: "endpoints" },
  provider: { one: "provider", many: "providers" },
};

/** The provider of an endpoint name: what comes before the first `/`. */
export function providerOf(endpoint: string): string {
  const slash = endpoint.indexOf("/");
  return slash < 0 ? endpoint : endpoint.slice(0, slash);
}

/** The model part of an endpoint name, with its provider taken off the front. */
export function modelOf(endpoint: string): string {
  const slash = endpoint.indexOf("/");
  return slash < 0 ? endpoint : endpoint.slice(slash + 1);
}

function plain(g: StatsGroup): FlowGroup {
  return { group: g.group, answered: g.answered, attempts: g.attempts, failures: g.failures };
}

/** Each endpoint group summed into its provider, the endpoints kept as the provider's members. */
export function byProvider(groups: readonly StatsGroup[]): FlowGroup[] {
  const providers = new Map<string, FlowGroup[]>();
  for (const g of groups) {
    const name = providerOf(g.group);
    providers.set(name, [...(providers.get(name) ?? []), plain(g)]);
  }
  return [...providers].map(([group, members]) => ({
    group,
    answered: members.reduce((sum, m) => sum + m.answered, 0),
    attempts: members.reduce((sum, m) => sum + m.attempts, 0),
    failures: members.reduce((sum, m) => sum + m.failures, 0),
    members: [...members].sort((a, b) => b.attempts - a.attempts || a.group.localeCompare(b.group)),
  }));
}

/** The groups to draw for a grouping, from the statistics read for it (by target, or by endpoint). */
export function flowGroups(groups: readonly StatsGroup[], by: Grouping): FlowGroup[] {
  return by === "provider" ? byProvider(groups) : groups.map(plain);
}
