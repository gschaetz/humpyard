import type { components, paths } from "./schema";

export type Stats = paths["/admin/v1/stats"]["get"]["responses"][200]["content"]["application/json"];
export type StatsGroup = components["schemas"]["StatsGroup"];
export type Series = paths["/admin/v1/stats/series"]["get"]["responses"][200]["content"]["application/json"];
export type SeriesGroup = components["schemas"]["SeriesGroup"];
export type SeriesBucket = components["schemas"]["SeriesBucket"];
export type Health = components["schemas"]["Health"];
export type EndpointHealth = components["schemas"]["EndpointHealth"];
export type Principal = components["schemas"]["Principal"];
export type Baseline = components["schemas"]["Baseline"];
export type ReferencePrice = components["schemas"]["ReferencePrice"];
export type BaselineComparison = components["schemas"]["BaselineComparison"];
export type Quota = components["schemas"]["Quota"];
export type QuotaProvider = components["schemas"]["QuotaProvider"];
export type QuotaWindow = components["schemas"]["QuotaWindow"];
export type Decision = components["schemas"]["Decision"];
export type Override = components["schemas"]["Override"];
export type OverridePreview = components["schemas"]["OverridePreview"];
export type ConfigEdit = components["schemas"]["ConfigEdit"];
export type ConfigPatch = components["schemas"]["ConfigPatch"];
export type ConfigWrite = components["schemas"]["ConfigWrite"];
/** What the page sends to preview or make an override; the reason is required to make one and unused to preview. */
export interface NewOverride {
  kind: components["schemas"]["CreateOverride"]["kind"];
  subject: string;
  /** For `pin_route` only. */
  route?: string;
  reason?: string;
  expires_in_secs?: number;
}

/**
 * The parts of the effective configuration the page reads: each target's endpoints and their prices. The rest of the
 * configuration is not described by the admin API's contract and is not read.
 */
export interface Config {
  targets: Record<
    string,
    {
      endpoints: {
        provider: string;
        model: string;
        price?: { input: number; output: number; cached_input?: number | null; tiers?: unknown[] } | null;
      }[];
    }
  >;
  /** The built-in reference prices a baseline may name. Absent on a gateway that predates them. */
  references?: ReferencePrice[];
  /** The configured routes, by name; the decision list's route filter offers these. Absent on a gateway that predates it. */
  routes?: Record<string, unknown>;
}

/** What the decision list is asked for; every field is a filter the gateway applies before it limits. */
export interface DecisionsRequest {
  key?: string;
  route?: string;
  outcome?: string;
  requestId?: string;
  sinceMs?: number;
  limit?: number;
}

/** Why a call to the admin API did not produce data. `status` is 0 when the gateway could not be reached at all. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
    /** The `Retry-After` the gateway sent, in milliseconds; null when it sent none. */
    readonly retryAfterMs: number | null = null,
    /** On a stale fingerprint, the configuration file's fingerprint now; null otherwise. */
    readonly currentFingerprint: string | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface StatsQuery {
  /** How far back, for example `1h` or `7d`. */
  window?: string;
  groupBy?: "route" | "target" | "endpoint";
  /** Only this client key's requests (the administrative statistics cover every key without it). */
  key?: string;
  route?: string;
  target?: string;
  /** An endpoint of the configuration, as `provider/model`, to price the same calls at (`add-baseline-cost`). */
  baseline?: string;
}

/** Lets a caller drop a request it no longer wants (the query changed). */
export interface Options {
  signal?: AbortSignal;
}

export interface SeriesRequest {
  /** How far back, for example `24h`. */
  window: string;
  /** The bucket width, for example `15m`. */
  interval: string;
  groupBy: "route" | "target" | "endpoint";
  route?: string;
  target?: string;
  /** The most groups returned (the gateway's own default applies when unset). */
  limit?: number;
}

export interface Client {
  whoami(): Promise<Principal>;
  /** `info.version` of the admin API's published contract. */
  contractVersion(): Promise<string>;
  stats(query?: StatsQuery, options?: Options): Promise<Stats>;
  /**
   * Statistics over time, or `null` when the gateway has no series endpoint (it is older than this page): the
   * caller shows the table without a chart rather than an error.
   */
  series(request: SeriesRequest, options?: Options): Promise<Series | null>;
  health(options?: Options): Promise<Health>;
  /** The effective configuration, of which the page reads the targets' endpoints and prices. */
  config(options?: Options): Promise<Config>;
  /**
   * The whole of `GET /admin/v1/config`, as the gateway sent it, for `readConfig` to read. The narrow `config()` above is what
   * the other views use; this is the Config view's, because the API's contract describes the response only loosely.
   */
  configuration(options?: Options): Promise<unknown>;
  /** Each provider's usage windows, or why they are unknown. */
  quota(options?: Options): Promise<Quota>;
  /**
   * The runtime overrides in force; with `history`, every override of the last 30 days, in force or ended, each with its
   * status. A gateway without a ledger answers an empty list, the same as one with nothing in force.
   */
  overrides(history?: boolean, options?: Options): Promise<Override[]>;
  /**
   * What an override would do to each route, without making it (`read` scope). The gateway answers with the routes it
   * changes and the ones it would leave with no target; nothing is stored.
   */
  previewOverride(body: NewOverride, options?: Options): Promise<OverridePreview>;
  /** Makes an override (`overrides` scope); the reason is required. */
  createOverride(body: NewOverride & { reason: string }, options?: Options): Promise<Override>;
  /** Ends an override in force (`overrides` scope). */
  endOverride(id: number, options?: Options): Promise<void>;
  /**
   * Turns edits into a validated patch against the configuration file and returns its diff; nothing is written (`config`
   * scope). `fingerprint` is the one the page last read.
   */
  patchConfig(fingerprint: string, edits: ConfigEdit[], options?: Options): Promise<ConfigPatch>;
  /**
   * Applies the edits to the file and reloads (`config_write` scope, and only on a gateway that allows writes). The page
   * calls it only after a review and only when both hold.
   */
  writeConfig(fingerprint: string, edits: ConfigEdit[], options?: Options): Promise<ConfigWrite>;
  /** The newest decisions of every key, filtered by the gateway. A 404 means the gateway keeps no decision log. */
  decisions(request?: DecisionsRequest, options?: Options): Promise<Decision[]>;
  /**
   * Exchanges the access token `humpyard ui --credential-env` printed at start for a session cookie (the only call
   * outside `/admin/v1`). The token goes in the body, never in a URL.
   */
  exchangeToken(token: string): Promise<void>;
}

const PREFIX = "/admin/v1/";
const SESSION_PATH = "/ui/session";

/**
 * A client of `/admin/v1` on the origin the page was loaded from, and of nothing else: every path is a constant
 * under the prefix, relative, so there is no way to aim a request at another host. `credential` is read on each
 * call, so signing in or out needs no new client; with none held no `Authorization` header is sent (a
 * `humpyard ui` started with `--credential-env` adds its own).
 */
export function createClient(
  credential: () => string | null,
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): Client {
  async function request<T>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    query: Record<string, string | undefined> | undefined,
    body: unknown,
    options: Options | undefined,
  ): Promise<T> {
    if (!path.startsWith(PREFIX)) {
      throw new Error(`refusing to request ${path}: not under ${PREFIX}`);
    }
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query ?? {})) {
      if (value !== undefined) params.set(name, value);
    }
    const search = params.size > 0 ? `?${params.toString()}` : "";
    const headers: Record<string, string> = { Accept: "application/json" };
    // A write sends JSON and nothing else, which is also what the page's proxy requires of one.
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const held = credential();
    if (held !== null) headers.Authorization = `Bearer ${held}`;

    let response: Response;
    try {
      response = await fetchImpl(`${path}${search}`, {
        ...(method === "GET" ? {} : { method }),
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: "no-store",
        signal: options?.signal,
      });
    } catch {
      throw new ApiError(0, null, "The admin API could not be reached.");
    }
    if (!response.ok) throw await refusal(response);
    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError(response.status, null, "The admin API answered with something that is not JSON.");
    }
  }

  function getJson<T>(path: string, query?: Record<string, string | undefined>, options?: Options): Promise<T> {
    return request<T>("GET", path, query, undefined, options);
  }

  return {
    whoami: () => getJson<Principal>("/admin/v1/whoami"),
    contractVersion: async () => {
      const document = await getJson<{ info?: { version?: unknown } }>("/admin/v1/openapi.json");
      const version = document.info?.version;
      if (typeof version !== "string") {
        throw new ApiError(200, null, "The admin API's contract has no version.");
      }
      return version;
    },
    stats: (query = {}, options) =>
      getJson<Stats>(
        "/admin/v1/stats",
        {
          window: query.window,
          group_by: query.groupBy,
          key: query.key,
          route: query.route,
          target: query.target,
          baseline: query.baseline,
        },
        options,
      ),
    series: async (request, options) => {
      try {
        return await getJson<Series>(
          "/admin/v1/stats/series",
          {
            window: request.window,
            interval: request.interval,
            group_by: request.groupBy,
            route: request.route,
            target: request.target,
            limit: request.limit?.toString(),
          },
          options,
        );
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 404) return null;
        throw failure;
      }
    },
    health: (options) => getJson<Health>("/admin/v1/health", undefined, options),
    config: (options) => getJson<Config>("/admin/v1/config", undefined, options),
    configuration: (options) => getJson<unknown>("/admin/v1/config", undefined, options),
    quota: (options) => getJson<Quota>("/admin/v1/quota", undefined, options),
    previewOverride: (body, options) => request<OverridePreview>("POST", "/admin/v1/overrides/preview", undefined, body, options),
    createOverride: (body, options) => request<Override>("POST", "/admin/v1/overrides", undefined, body, options),
    patchConfig: (fingerprint, edits, options) => request<ConfigPatch>("POST", "/admin/v1/config/patch", undefined, { fingerprint, edits }, options),
    writeConfig: (fingerprint, edits, options) => request<ConfigWrite>("POST", "/admin/v1/config/write", undefined, { fingerprint, edits }, options),
    endOverride: async (id, options) => {
      if (!Number.isInteger(id) || id < 0) throw new Error(`refusing to end override ${String(id)}: not an id`);
      await request<unknown>("DELETE", `/admin/v1/overrides/${id.toString()}`, undefined, undefined, options);
    },
    overrides: async (history = false, options) => {
      const list = await getJson<{ overrides?: Override[] }>("/admin/v1/overrides", { history: history ? "true" : undefined }, options);
      return list.overrides ?? [];
    },
    decisions: async (request = {}, options) => {
      const list = await getJson<{ data: Decision[] }>(
        "/admin/v1/decisions",
        {
          key: request.key,
          route: request.route,
          outcome: request.outcome,
          request_id: request.requestId,
          since_ms: request.sinceMs?.toString(),
          limit: request.limit?.toString(),
        },
        options,
      );
      return list.data;
    },
    exchangeToken: async (token) => {
      let response: Response;
      try {
        response = await fetchImpl(SESSION_PATH, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
          cache: "no-store",
        });
      } catch {
        throw new ApiError(0, null, "The service could not be reached.");
      }
      if (!response.ok) throw await refusal(response);
    },
  };
}

async function refusal(response: Response): Promise<ApiError> {
  let code: string | null = null;
  let current: string | null = null;
  let message = `The admin API answered ${response.status.toString()}.`;
  try {
    const body = (await response.json()) as { error?: { code?: unknown; message?: unknown; current_fingerprint?: unknown } };
    if (typeof body.error?.code === "string") code = body.error.code;
    if (typeof body.error?.current_fingerprint === "string") current = body.error.current_fingerprint;
    if (typeof body.error?.message === "string") message = body.error.message;
  } catch {
    // Not the admin API's error shape: the status line above is the message.
  }
  const seconds = Number(response.headers.get("Retry-After"));
  const retryAfterMs = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
  return new ApiError(response.status, code, message, retryAfterMs, current);
}
