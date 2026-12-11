/**
 * A tolerant reading of `GET /admin/v1/config`. The admin API's contract describes this response only loosely, so the page does
 * not trust its shape: every field is optional and a value of the wrong type is read as absent, which shows as a dash and never
 * breaks the page. This is the one place that knows the response's shape; the view takes the plain values it returns. Nothing
 * here can show a secret, because the API omits them and only the fields named below are ever read.
 */

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : null;
}
function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}
function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}
function strs(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}
/** The entries of an object whose values are objects, by name, in name order; anything else is empty. */
function table(value: unknown): [string, Obj][] {
  const o = obj(value);
  if (o === null) return [];
  return Object.entries(o)
    .map(([name, v]): [string, Obj | null] => [name, obj(v)])
    .filter((e): e is [string, Obj] => e[1] !== null)
    .sort((a, b) => a[0].localeCompare(b[0]));
}

export type Source = "file" | "generated" | "override";
export const SOURCES = ["file", "generated", "override"] as const;

function source(value: unknown): Source | "" {
  return SOURCES.find((s) => s === value) ?? "";
}

export interface Discovery { enabled: boolean | null; state: string; generated: number | null }
export interface Credential { id: string; scopes: string[]; expires: string; revoked: boolean | null }
export interface Loaded {
  fingerprint: string;
  loadedAtMs: number | null;
  listen: string;
  reloadPollSecs: number | null;
  retentionDays: number | null;
  shutdownGraceSecs: number | null;
  ledgerConfigured: boolean | null;
  discovery: Discovery;
  adminEnabled: boolean | null;
  adminListen: string;
  allowConfigWrites: boolean | null;
}
export interface Provider {
  name: string;
  baseUrl: string;
  hasKey: boolean | null;
  timeoutSecs: number | null;
  maxRetries: number | null;
  headerNames: string[];
  priceSource: string;
  quotaSource: string;
  discover: boolean | null;
}
export interface Endpoint { provider: string; model: string; contextWindow: number | null }
export interface Target { name: string; source: Source | ""; class: string; strengths: string[]; quality: number | null; endpoints: Endpoint[] }
export interface LeftOut { target: string; reason: string }
export interface Route {
  name: string;
  type: string;
  source: Source | "";
  /** The targets the route lists itself, for a route that has no resolved pool. */
  targets: string[];
  /** The resolved pool: null when the gateway gave none for this route. */
  members: string[] | null;
  leftOut: LeftOut[];
}
export interface Limits { dailyUsd: number | null; monthlyUsd: number | null; dailyTokens: number | null; monthlyTokens: number | null }
export interface Key extends Limits {
  id: string;
  allowedRoutes: string[];
  overBudget: string;
  requestsPerMinute: number | null;
  concurrent: number | null;
  readConfig: boolean | null;
  profile: string;
  actor: string;
  owner: string;
}
export interface Profile extends Limits {
  name: string;
  allowedRoutes: string[];
  overBudget: string;
  maxRequestUsd: number | null;
  requestsPerMinute: number | null;
  concurrent: number | null;
}
export interface Actor { id: string; kind: string; displayName: string; owner: string; keys: string[] }

export interface ConfigModel {
  loaded: Loaded;
  providers: Provider[];
  targets: Target[];
  routes: Route[];
  keys: Key[];
  profiles: Profile[];
  actors: Actor[];
  credentials: Credential[];
  selectors: number;
}

function limits(o: Obj): Limits {
  return { dailyUsd: num(o.daily_usd), monthlyUsd: num(o.monthly_usd), dailyTokens: num(o.daily_tokens), monthlyTokens: num(o.monthly_tokens) };
}

/** Reads a response of any shape into the model; what is missing or of the wrong type is empty, never an error. */
export function readConfig(raw: unknown): ConfigModel {
  const root = obj(raw) ?? {};
  const config = obj(root.config) ?? {};
  const settings = obj(root.settings) ?? {};
  const discovery = obj(settings.discovery) ?? {};
  const admin = obj(root.admin) ?? {};
  return {
    loaded: {
      fingerprint: str(config.fingerprint),
      loadedAtMs: num(config.loaded_at_ms),
      listen: str(settings.listen),
      reloadPollSecs: num(settings.reload_poll_secs),
      retentionDays: num(settings.decision_retention_days),
      shutdownGraceSecs: num(settings.shutdown_grace_secs),
      ledgerConfigured: bool(settings.ledger_configured),
      discovery: { enabled: bool(discovery.enabled), state: str(discovery.state), generated: num(discovery.generated_targets) },
      adminEnabled: bool(admin.enabled),
      adminListen: str(admin.listen),
      allowConfigWrites: bool(admin.allow_config_writes),
    },
    providers: table(root.providers).map(([name, p]) => ({
      name,
      baseUrl: str(p.base_url),
      hasKey: bool(p.has_api_key),
      timeoutSecs: num(p.timeout_secs),
      maxRetries: num(p.max_retries),
      headerNames: strs(p.header_names),
      priceSource: str(p.price_source),
      quotaSource: str(p.quota_source),
      discover: bool(p.discover),
    })),
    targets: table(root.targets).map(([name, t]) => ({
      name,
      source: source(t.source),
      class: str(t.class),
      strengths: strs(t.strengths),
      quality: num(t.quality),
      endpoints: (Array.isArray(t.endpoints) ? t.endpoints : [])
        .map(obj)
        .filter((e): e is Obj => e !== null)
        .map((e) => ({ provider: str(e.provider), model: str(e.model), contextWindow: num(e.context_window) })),
    })),
    routes: table(root.routes).map(([name, r]) => {
      const resolved = obj(r.resolved);
      return {
        name,
        type: str(r.type),
        source: source(r.source),
        targets: strs(r.targets),
        members: resolved === null ? null : strs(resolved.members),
        leftOut: resolved === null ? [] : (Array.isArray(resolved.left_out) ? resolved.left_out : []).map(obj).filter((l): l is Obj => l !== null).map((l) => ({ target: str(l.target), reason: str(l.reason) })),
      };
    }),
    keys: table(root.keys).map(([id, k]) => ({
      id,
      ...limits(k),
      allowedRoutes: strs(k.allowed_routes),
      overBudget: str(k.over_budget),
      requestsPerMinute: num(k.max_requests_per_minute),
      concurrent: num(k.max_concurrent),
      readConfig: bool(k.read_config),
      profile: str(k.profile),
      actor: str(k.actor),
      owner: str(k.owner),
    })),
    profiles: table(root.profiles).map(([name, p]) => ({
      name,
      ...limits(p),
      allowedRoutes: strs(p.allowed_routes),
      overBudget: str(p.over_budget),
      maxRequestUsd: num(p.max_request_usd),
      requestsPerMinute: num(p.max_requests_per_minute),
      concurrent: num(p.max_concurrent),
    })),
    actors: table(root.actors).map(([id, a]) => ({ id, kind: str(a.kind), displayName: str(a.display_name), owner: str(a.owner), keys: strs(a.keys) })),
    credentials: table(admin.credentials).map(([id, c]) => ({ id, scopes: strs(c.scopes), expires: str(c.expires), revoked: bool(c.revoked) })),
    selectors: Array.isArray(root.selectors) ? root.selectors.length : 0,
  };
}
