/**
 * The Flow view's query, kept in the URL fragment next to `view=flow`. Like every fragment it is untrusted: the window and
 * the perspective are read against fixed lists, the route and key against the same conservative name pattern the Decisions
 * view uses, and a value that does not match is dropped, never repaired. The values are sent to the gateway as encoded query
 * parameters and shown as text, never as markup.
 */
import { NAME } from "./decisions-query";

/** How far back the flow looks. The statistics keep the newest decisions only, so a long window is the newest ones. */
export const FLOW_WINDOWS = ["1h", "24h", "7d"] as const;
export type FlowWindow = (typeof FLOW_WINDOWS)[number];

/** What a track's width means: requests the target answered, or attempts that reached it. */
export const PERSPECTIVES = ["traffic", "failures"] as const;
export type Perspective = (typeof PERSPECTIVES)[number];

export const PERSPECTIVE_LABELS: Record<Perspective, string> = { traffic: "Traffic", failures: "Failures" };

/** What a track is: a target, an endpoint (`provider/model`) or a provider (its endpoints summed). */
export const GROUPINGS = ["target", "endpoint", "provider"] as const;
export type Grouping = (typeof GROUPINGS)[number];

export const GROUPING_LABELS: Record<Grouping, string> = { target: "Target", endpoint: "Endpoint", provider: "Provider" };

/**
 * What a selected track may be called: name segments separated by `/`, since an endpoint is `provider/model` and a model id can
 * itself contain `/`. Each segment is the same conservative pattern a route name is; at most four segments.
 */
export const PICK = /^[A-Za-z0-9._:-]{1,64}(?:\/[A-Za-z0-9._:-]{1,64}){0,3}$/;

export interface FlowQuery {
  /** The route drawn; empty means the busiest route in the window. */
  route: string;
  /** Only this client key's requests; empty means every key. */
  key: string;
  window: FlowWindow;
  perspective: Perspective;
  /** What a track is. */
  by: Grouping;
  /** The track selected, by name; empty means none. */
  pick: string;
}

export const DEFAULT_FLOW: FlowQuery = { route: "", key: "", window: "24h", perspective: "traffic", by: "target", pick: "" };

function name(value: string | null): string {
  return value !== null && NAME.test(value) ? value : "";
}

/** Reads a fragment (with or without its leading `#`); anything not understood is the default. */
export function parseFlow(fragment: string): FlowQuery {
  const params = new URLSearchParams(fragment.startsWith("#") ? fragment.slice(1) : fragment);
  return {
    route: name(params.get("route")),
    key: name(params.get("key")),
    window: FLOW_WINDOWS.find((w) => w === params.get("window")) ?? DEFAULT_FLOW.window,
    perspective: PERSPECTIVES.find((p) => p === params.get("perspective")) ?? DEFAULT_FLOW.perspective,
    by: GROUPINGS.find((g) => g === params.get("by")) ?? DEFAULT_FLOW.by,
    pick: ((value) => (value !== null && PICK.test(value) ? value : ""))(params.get("pick")),
  };
}

/** The fragment for a query, without the leading `#`. Defaults are left out. */
export function serialiseFlow(query: FlowQuery): string {
  const params = new URLSearchParams({ view: "flow" });
  if (query.route !== "") params.set("route", query.route);
  if (query.key !== "") params.set("key", query.key);
  if (query.window !== DEFAULT_FLOW.window) params.set("window", query.window);
  if (query.perspective !== DEFAULT_FLOW.perspective) params.set("perspective", query.perspective);
  if (query.by !== DEFAULT_FLOW.by) params.set("by", query.by);
  if (query.pick !== "") params.set("pick", query.pick);
  return params.toString();
}
