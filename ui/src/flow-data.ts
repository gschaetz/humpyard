/**
 * What the Flow view reads: two administrative statistics reads, one after the other so the page never holds two slots of the
 * heavy-read gate at once (ADR 0036). The first groups by route (the picker's choices and the trunk's request count), the
 * second is that route grouped by target. Nothing else is requested, and no new endpoint is involved.
 */
import type { Client, StatsGroup } from "./api/client";
import type { FlowQuery, FlowWindow, Grouping } from "./flow-query";

/**
 * The grouping the gateway is asked for. Endpoint and Provider are both drawn from the endpoint grouping (a provider is its
 * endpoints summed in the page), so changing between them needs no new read.
 */
export function readGrouping(by: Grouping): "target" | "endpoint" {
  return by === "target" ? "target" : "endpoint";
}

export interface FlowData {
  /** Every route with requests in the window, busiest first. */
  routes: StatsGroup[];
  /** The route drawn: the one asked for, or the busiest when it had no traffic. Empty when no route has any. */
  route: string;
  /** True when a route was asked for and had no traffic in the window, so another is drawn. */
  fellBack: boolean;
  /** The route's requests over the window: the Traffic trunk. */
  requests: number;
  /** The route's targets. */
  targets: StatsGroup[];
  /** True when either read covered only the newest decisions (the gateway cuts a very busy window). */
  truncated: boolean;
  /** The window and key these figures were read for, so the page can say so while a newer read is outstanding. */
  window: FlowWindow;
  key: string;
  /** What `targets` is grouped by: the route's targets, or its endpoints (`provider/model`). */
  grouping: "target" | "endpoint";
}

export async function loadFlow(client: Client, query: FlowQuery, signal: AbortSignal): Promise<FlowData> {
  const key = query.key === "" ? undefined : query.key;
  const grouping = readGrouping(query.by);
  const byRoute = await client.stats({ window: query.window, groupBy: "route", key }, { signal });
  const routes = byRoute.data;
  const asked = routes.find((r) => r.group === query.route);
  const chosen = asked ?? routes[0];
  if (chosen === undefined) {
    return { routes, route: "", fellBack: query.route !== "", requests: 0, targets: [], truncated: byRoute.truncated, window: query.window, key: query.key, grouping };
  }
  const byTarget = await client.stats({ window: query.window, groupBy: grouping, route: chosen.group, key }, { signal });
  return {
    routes,
    route: chosen.group,
    fellBack: query.route !== "" && asked === undefined,
    requests: chosen.requests,
    targets: byTarget.data,
    truncated: byRoute.truncated || byTarget.truncated,
    window: query.window,
    key: query.key,
    grouping,
  };
}
