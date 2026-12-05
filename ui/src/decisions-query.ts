/**
 * The Decisions view's query, kept in the URL fragment next to `view=decisions`. Like every fragment it is untrusted: the
 * outcome and the time window are read against fixed lists, the route, key and request id against conservative patterns, and
 * a value that does not match is dropped, never repaired. These values are sent to the gateway as encoded query parameters
 * and shown as text.
 */

/**
 * The outcomes the gateway writes to the decision log: `ok`, `cancelled`, and the error class names of `fn outcome` in
 * `src/error.rs`. A test (`tests/ui_outcomes.rs`) fails when an outcome there is missing here. Others still appear in rows;
 * they cannot be chosen as a filter.
 */
export const OUTCOMES = [
  "ok",
  "cancelled",
  "bad_request",
  "unknown_model",
  "upstream_client_error",
  "upstream_error",
  "timeout",
  "unauthorized",
  "forbidden",
  "budget_exhausted",
  "request_cost_ceiling",
  "rate_limited",
  "no_eligible_target",
  "no_capable_target",
  "override_no_target",
  "internal_error",
] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** How far back to look, and what each choice means in milliseconds. */
export const SINCE_MS = { any: 0, "1h": 3_600_000, "24h": 86_400_000, "7d": 604_800_000 } as const;
export type Since = keyof typeof SINCE_MS;
export const SINCES = Object.keys(SINCE_MS) as Since[];

/** How times are written; the same two choices as the Models view. */
const ZONES = ["local", "utc"] as const;
export type Zone = (typeof ZONES)[number];

/** How many rows may be asked for, in the order "show more" goes; the API's own ceiling is the last. */
export const LIMITS = [50, 200, 500] as const;

/** Letters, digits and `. _ : -`, at most 64 characters: what a route name or a key id may be. */
export const NAME = /^[A-Za-z0-9._:-]{1,64}$/;
/** Letters, digits, `-` and `_`, at most 64 characters: what a request id looks like. */
const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface DecisionsQuery {
  /** Only this route; empty means every route. */
  route: string;
  /** Only this outcome; empty means every outcome. */
  outcome: Outcome | "";
  /** Only this client key id; empty means every key. */
  key: string;
  since: Since;
  /** The decision opened, by request id; empty means the list. */
  request: string;
  /** How many rows to ask for. */
  limit: (typeof LIMITS)[number];
  zone: Zone;
}

export const DEFAULT_DECISIONS: DecisionsQuery = { route: "", outcome: "", key: "", since: "any", request: "", limit: 50, zone: "local" };

function name(value: string | null): string {
  return value !== null && NAME.test(value) ? value : "";
}

/** Reads a fragment (with or without its leading `#`); anything not understood is the default. */
export function parseDecisions(fragment: string): DecisionsQuery {
  const params = new URLSearchParams(fragment.startsWith("#") ? fragment.slice(1) : fragment);
  const request = params.get("request");
  const limit = Number(params.get("limit"));
  return {
    route: name(params.get("route")),
    outcome: OUTCOMES.find((o) => o === params.get("outcome")) ?? "",
    key: name(params.get("key")),
    since: SINCES.find((s) => s === params.get("since")) ?? "any",
    request: request !== null && REQUEST_ID.test(request) ? request : "",
    limit: LIMITS.find((l) => l === limit) ?? DEFAULT_DECISIONS.limit,
    zone: ZONES.find((z) => z === params.get("zone")) ?? "local",
  };
}

/** The fragment for a query, without the leading `#`. Defaults are left out; only the fields of a query are written. */
export function serialiseDecisions(query: DecisionsQuery): string {
  const params = new URLSearchParams({ view: "decisions" });
  for (const field of ["route", "outcome", "key", "request"] as const) {
    if (query[field] !== "") params.set(field, query[field]);
  }
  if (query.since !== DEFAULT_DECISIONS.since) params.set("since", query.since);
  if (query.limit !== DEFAULT_DECISIONS.limit) params.set("limit", String(query.limit));
  if (query.zone !== DEFAULT_DECISIONS.zone) params.set("zone", query.zone);
  return params.toString();
}

/** The Quota view's only parameter: how times are written. */
export function parseQuotaZone(fragment: string): Zone {
  const params = new URLSearchParams(fragment.startsWith("#") ? fragment.slice(1) : fragment);
  return ZONES.find((z) => z === params.get("zone")) ?? "local";
}

export function serialiseQuotaZone(zone: Zone): string {
  return zone === "local" ? "view=quota" : "view=quota&zone=utc";
}
