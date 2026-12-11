import { describe, expect, it } from "vitest";
import { readConfig } from "./config-model";

const full = {
  object: "config",
  config: { fingerprint: "7b60e6f3977d", loaded_at_ms: 1_796_892_529_463 },
  settings: { listen: "0.0.0.0:8080", reload_poll_secs: 30, decision_retention_days: 30, shutdown_grace_secs: 25, ledger_configured: true, discovery: { enabled: true, state: "ready", generated_targets: 31 } },
  providers: {
    kilocode: { base_url: "https://api.kilo.ai/api/gateway", has_api_key: true, timeout_secs: 45, max_retries: 1, header_names: ["x-title"], price_source: "models-dev:kilo", quota_source: null, discover: true },
    groq: { base_url: "https://api.groq.com/openai/v1", has_api_key: false },
  },
  targets: {
    "kilocode-kilo-auto-free": { source: "file", class: "public", strengths: ["general", "all"], quality: 0.55, endpoints: [{ provider: "kilocode", model: "kilo-auto/free", context_window: 256000, price: { input: 0, output: 0 } }] },
    "auto-kilocode-x": { source: "generated", class: "public", strengths: ["general"], quality: 0.5, endpoints: [{ provider: "kilocode", model: "x" }] },
    gone: { source: "override", endpoints: [] },
  },
  routes: {
    "fast-thinker-public": { type: "fastest", source: "file", pool: { strength: "general" }, resolved: { members: ["a", "b"], left_out: [{ target: "c", reason: "below the minimum context window" }] } },
    "coding-private": { type: "fallback", targets: ["x", "y"], source: "file" },
  },
  selectors: [{}, {}, {}],
  keys: { claude: { allowed_routes: ["fast-thinker-public"], over_budget: "reject", daily_usd: 5, monthly_usd: 50, daily_tokens: null, monthly_tokens: null, max_requests_per_minute: 60, max_concurrent: 4, read_config: false, profile: "agent", actor: "gary", owner: "gary" } },
  profiles: { agent: { allowed_routes: ["a"], over_budget: null, daily_usd: 5, max_request_usd: 0.5, max_requests_per_minute: 30, max_concurrent: 2 } },
  actors: { gary: { kind: "human", display_name: "Gary", owner: null, keys: ["claude"] } },
  admin: { enabled: true, listen: null, allow_config_writes: false, credentials: { gary: { scopes: ["read"], expires: null } } },
};

describe("reading the configuration response", () => {
  it("reads every section of a full response", () => {
    const m = readConfig(full);
    expect(m.loaded).toMatchObject({ fingerprint: "7b60e6f3977d", loadedAtMs: 1_796_892_529_463, listen: "0.0.0.0:8080", ledgerConfigured: true, allowConfigWrites: false, adminEnabled: true });
    expect(m.loaded.discovery).toEqual({ enabled: true, state: "ready", generated: 31 });
    expect(m.providers.map((p) => p.name)).toEqual(["groq", "kilocode"]);
    expect(m.providers[1]).toMatchObject({ baseUrl: "https://api.kilo.ai/api/gateway", hasKey: true, headerNames: ["x-title"], priceSource: "models-dev:kilo", quotaSource: "" });
    expect(m.targets.map((t) => [t.name, t.source])).toEqual([["auto-kilocode-x", "generated"], ["gone", "override"], ["kilocode-kilo-auto-free", "file"]]);
    expect(m.targets[2]?.endpoints[0]).toEqual({ provider: "kilocode", model: "kilo-auto/free", contextWindow: 256000 });
    expect(m.keys[0]).toMatchObject({ id: "claude", allowedRoutes: ["fast-thinker-public"], dailyUsd: 5, requestsPerMinute: 60, profile: "agent", readConfig: false });
    expect(m.profiles[0]).toMatchObject({ name: "agent", overBudget: "", maxRequestUsd: 0.5 });
    expect(m.actors[0]).toMatchObject({ id: "gary", kind: "human", displayName: "Gary", owner: "", keys: ["claude"] });
    expect(m.credentials).toEqual([{ id: "gary", scopes: ["read"], expires: "", revoked: null }]);
    expect(m.selectors).toBe(3);
  });

  it("reads a route's resolved pool and what it left out, and a route without one", () => {
    const routes = readConfig(full).routes;
    const pooled = routes.find((r) => r.name === "fast-thinker-public");
    expect(pooled?.members).toEqual(["a", "b"]);
    expect(pooled?.leftOut).toEqual([{ target: "c", reason: "below the minimum context window" }]);
    const fixed = routes.find((r) => r.name === "coding-private");
    expect(fixed?.members).toBeNull();
    expect(fixed?.targets).toEqual(["x", "y"]);
  });

  it("is empty, not broken, for a response that is missing or not an object", () => {
    for (const raw of [undefined, null, "text", 3, [], {}, { targets: [], routes: "x", providers: 1, keys: null }]) {
      const m = readConfig(raw);
      expect(m.providers).toEqual([]);
      expect(m.targets).toEqual([]);
      expect(m.routes).toEqual([]);
      expect(m.keys).toEqual([]);
      expect(m.loaded.fingerprint).toBe("");
      expect(m.loaded.ledgerConfigured).toBeNull();
    }
  });

  it("reads a value of the wrong type as absent", () => {
    const m = readConfig({
      config: { fingerprint: 12, loaded_at_ms: "soon" },
      settings: { ledger_configured: "yes", reload_poll_secs: "30", discovery: "on" },
      providers: { p: { base_url: 5, has_api_key: "true", header_names: "x" } },
      targets: { t: { source: "elsewhere", quality: "high", strengths: "all", endpoints: [null, 3, { provider: 1, model: 2 }] } },
      keys: { k: { allowed_routes: "all", daily_usd: "5", read_config: 1 } },
    });
    expect(m.loaded.fingerprint).toBe("");
    expect(m.loaded.loadedAtMs).toBeNull();
    expect(m.loaded.ledgerConfigured).toBeNull();
    expect(m.loaded.reloadPollSecs).toBeNull();
    expect(m.providers[0]).toMatchObject({ baseUrl: "", hasKey: null, headerNames: [] });
    expect(m.targets[0]).toMatchObject({ source: "", quality: null, strengths: [], endpoints: [{ provider: "", model: "", contextWindow: null }] });
    expect(m.keys[0]).toMatchObject({ allowedRoutes: [], dailyUsd: null, readConfig: null });
  });

  it("never carries a field it does not read, so a secret in an unexpected field cannot reach the page", () => {
    const m = readConfig({ providers: { p: { base_url: "https://x", has_api_key: true, api_key: "sk-secret-123", headers: { authorization: "Bearer sk-secret-123" } } }, keys: { k: { secret: "sk-live-1", key: "sk-live-1" } } });
    expect(JSON.stringify(m)).not.toContain("sk-secret-123");
    expect(JSON.stringify(m)).not.toContain("sk-live-1");
  });
});
