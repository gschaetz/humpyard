/**
 * The Overrides view's query, kept in the URL fragment next to `view=overrides`. Like every fragment it is untrusted: the history
 * switch and the time zone are read against fixed lists and a value that does not match is dropped, never repaired. Neither is
 * sent to the gateway as typed: the page decides whether the read asks for history.
 */
import type { Zone } from "./decisions-query";

export interface OverridesQuery {
  /** Also list the overrides that ended in the last 30 days. */
  history: boolean;
  zone: Zone;
}

export const DEFAULT_OVERRIDES: OverridesQuery = { history: false, zone: "local" };

/** Reads a fragment (with or without its leading `#`); anything not understood is the default. */
export function parseOverrides(fragment: string): OverridesQuery {
  const params = new URLSearchParams(fragment.startsWith("#") ? fragment.slice(1) : fragment);
  return {
    history: params.get("history") === "1",
    zone: params.get("zone") === "utc" ? "utc" : "local",
  };
}

/** The fragment for a query, without the leading `#`. Defaults are left out. */
export function serialiseOverrides(query: OverridesQuery): string {
  const params = new URLSearchParams({ view: "overrides" });
  if (query.history) params.set("history", "1");
  if (query.zone !== DEFAULT_OVERRIDES.zone) params.set("zone", query.zone);
  return params.toString();
}
