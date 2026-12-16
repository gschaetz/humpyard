import { describe, expect, it, vi } from "vitest";
import { ApiError, createClient } from "./client";

function respond(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("the admin API client", () => {
  it("asks only /admin/v1 on its own origin, with the credential as a bearer header", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond(200, { id: "gary", scopes: ["read"] }));
    await createClient(() => "secret", fetchImpl).whoami();
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("/admin/v1/whoami");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer secret");
    expect(init?.cache).toBe("no-store");
  });

  it("sends no Authorization header when it holds no credential", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond(200, {}));
    await createClient(() => null, fetchImpl).whoami();
    expect(fetchImpl.mock.calls[0]?.[1]?.headers).not.toHaveProperty("Authorization");
  });

  it("passes the window and grouping as query parameters and leaves out what is not set", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(respond(200, { data: [] })));
    const client = createClient(() => "k", fetchImpl);
    await client.stats({ window: "7d", groupBy: "target" });
    await client.stats();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("/admin/v1/stats?window=7d&group_by=target");
    expect(fetchImpl.mock.calls[1]?.[0]).toBe("/admin/v1/stats");
  });

  it("passes a client key as `key`, encoded, and a route with it", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(respond(200, { data: [] })));
    const client = createClient(() => "k", fetchImpl);
    await client.stats({ window: "24h", groupBy: "target", route: "fast-thinker-public", key: "a b&c" });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("/admin/v1/stats?window=24h&group_by=target&key=a+b%26c&route=fast-thinker-public");
  });

  it("sends the baseline encoded, only when set, and reads the configuration under /admin/v1", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(respond(200, { targets: {} })));
    const client = createClient(() => "k", fetchImpl);
    await client.stats({ window: "24h", baseline: "p/big model&x=1#" });
    await client.stats({ window: "24h" });
    await client.config();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("/admin/v1/stats?window=24h&baseline=p%2Fbig+model%26x%3D1%23");
    expect(fetchImpl.mock.calls[1]?.[0]).toBe("/admin/v1/stats?window=24h");
    expect(fetchImpl.mock.calls[2]?.[0]).toBe("/admin/v1/config");
  });

  describe("the series call", () => {
    const request = { window: "24h", interval: "15m", groupBy: "target" as const };

    it("asks /admin/v1/stats/series with the credential as before, and leaves out what is not set", async () => {
      const body = { object: "stats_series", data: [] };
      const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(respond(200, body)));
      const client = createClient(() => "secret", fetchImpl);
      await expect(client.series({ ...request, target: "a b&c", limit: 8 })).resolves.toEqual(body);
      await client.series(request);
      const [url, init] = fetchImpl.mock.calls[0] ?? [];
      expect(url).toBe("/admin/v1/stats/series?window=24h&interval=15m&group_by=target&target=a+b%26c&limit=8");
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer secret");
      expect(fetchImpl.mock.calls[1]?.[0]).toBe("/admin/v1/stats/series?window=24h&interval=15m&group_by=target");
    });

    it("maps a 404 to null, meaning the gateway cannot draw a series, not to an error", async () => {
      const gone = { error: { code: "not_found", message: "no such route" } };
      const client = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(respond(404, gone)));
      await expect(client.series(request)).resolves.toBeNull();
    });

    it("still reports a refused credential, a busy gateway and an unreachable one as errors", async () => {
      const refused = { error: { code: "admin_scope_required", message: "needs read" } };
      const forbidden = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(respond(403, refused)));
      await expect(forbidden.series(request)).rejects.toMatchObject({ status: 403, code: "admin_scope_required" });
      const busy = { error: { code: "admin_busy", message: "busy" } };
      const loaded = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(respond(503, busy)));
      await expect(loaded.series(request)).rejects.toMatchObject({ status: 503, code: "admin_busy" });
      const offline = createClient(() => "k", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline")));
      await expect(offline.series(request)).rejects.toMatchObject({ status: 0 });
    });
  });

  it("reports a refusal in the API's own words, with its status and code", async () => {
    const error = { error: { code: "admin_credential_invalid", message: "Invalid admin credential." } };
    const client = createClient(() => "bad", vi.fn<typeof fetch>().mockResolvedValue(respond(401, error)));
    await expect(client.health()).rejects.toMatchObject({
      status: 401,
      code: "admin_credential_invalid",
      message: "Invalid admin credential.",
    });
  });

  it("reports a refusal that is not the API's error shape by its status", async () => {
    const html = new Response("<html>bad gateway</html>", { status: 502 });
    const client = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(html));
    const failure = await client.health().catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 502, code: null, message: "The admin API answered 502." });
  });

  it("reports an unreachable gateway with status 0", async () => {
    const client = createClient(() => "k", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline")));
    await expect(client.stats()).rejects.toMatchObject({ status: 0 });
  });

  it("reads the contract version from the published document", async () => {
    const document = { openapi: "3.0.3", info: { title: "humpyard admin API", version: "1" } };
    const client = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(respond(200, document)));
    await expect(client.contractVersion()).resolves.toBe("1");
  });

  it("refuses a contract document that has no version", async () => {
    const client = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(respond(200, { info: {} })));
    await expect(client.contractVersion()).rejects.toBeInstanceOf(ApiError);
  });

  it("sends the access token in a request body to /ui/session and never in a URL", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    await createClient(() => null, fetchImpl).exchangeToken("tok");
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("/ui/session");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe('{"token":"tok"}');
  });

  it("reports a refused token with the service's code", async () => {
    const error = { error: { code: "ui_token_invalid", message: "That is not the access token." } };
    const client = createClient(() => null, vi.fn<typeof fetch>().mockResolvedValue(respond(401, error)));
    await expect(client.exchangeToken("x")).rejects.toMatchObject({ status: 401, code: "ui_token_invalid" });
  });

  describe("the overrides call", () => {
    const rows = [{ id: 1, kind: "drain_provider", subject: "kilocode", reason: "dead key", created_by: "admin:gary", created_ms: 1, expires_ms: 2 }];

    it("reads the list from /admin/v1/overrides, adding history only when asked for", async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(respond(200, { overrides: rows })));
      const client = createClient(() => "k", fetchImpl);
      expect(await client.overrides()).toEqual(rows);
      await client.overrides(false);
      await client.overrides(true);
      expect(fetchImpl.mock.calls[0]?.[0]).toBe("/admin/v1/overrides");
      expect(fetchImpl.mock.calls[1]?.[0]).toBe("/admin/v1/overrides");
      expect(fetchImpl.mock.calls[2]?.[0]).toBe("/admin/v1/overrides?history=true");
      expect(fetchImpl.mock.calls[0]?.[1]?.method ?? "GET").toBe("GET");
    });

    it("is an empty list when the answer has none, and an ApiError for a refusal", async () => {
      const empty = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(respond(200, {})));
      expect(await empty.overrides()).toEqual([]);
      const refused = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(respond(403, { error: { message: "no scope" } })));
      await expect(refused.overrides()).rejects.toMatchObject({ status: 403 });
      const unauthorised = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(respond(401, { error: { message: "no" } })));
      await expect(unauthorised.overrides()).rejects.toMatchObject({ status: 401 });
    });
  });

  describe("the configuration call", () => {
    it("reads the whole response of /admin/v1/config as it came, with no query", async () => {
      const body = { config: { fingerprint: "abc" }, targets: {} };
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond(200, body));
      expect(await createClient(() => "k", fetchImpl).configuration()).toEqual(body);
      expect(fetchImpl.mock.calls[0]?.[0]).toBe("/admin/v1/config");
      expect(fetchImpl.mock.calls[0]?.[1]?.method ?? "GET").toBe("GET");
    });

    it("fails with an ApiError for a refusal", async () => {
      const refused = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(respond(403, { error: { message: "no scope" } })));
      await expect(refused.configuration()).rejects.toMatchObject({ status: 403 });
    });
  });

  describe("the configuration edits", () => {
    const edits = [{ op: "set" as const, path: ["routes", "fast", "targets"], value: ["a", "b"] }];

    it("reviews with a JSON POST to the patch path carrying the fingerprint and the edits", async () => {
      const patch = { object: "config_patch", changed: true, base_fingerprint: "f1", fingerprint: "f2", edits: 1, diff: "-a\n+b" };
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond(200, patch));
      expect(await createClient(() => "k", fetchImpl).patchConfig("f1", edits)).toEqual(patch);
      const [url, init] = fetchImpl.mock.calls[0] ?? [];
      expect(url).toBe("/admin/v1/config/patch");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(init?.body as string)).toEqual({ fingerprint: "f1", edits });
      const headers = init?.headers as Record<string, string>;
      expect(headers["Content-Type"]).toBe("application/json");
      expect(headers.Authorization).toBe("Bearer k");
    });

    it("applies with a JSON POST to the write path", async () => {
      const done = { object: "config_write", changed: true, base_fingerprint: "f1", fingerprint: "f2", edits: 1, diff: "d", reloaded: true, reload: "ok" };
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond(200, done));
      expect(await createClient(() => "k", fetchImpl).writeConfig("f1", edits)).toEqual(done);
      const [url, init] = fetchImpl.mock.calls[0] ?? [];
      expect(url).toBe("/admin/v1/config/write");
      expect(JSON.parse(init?.body as string)).toEqual({ fingerprint: "f1", edits });
    });

    it("carries the gateway's message and, on a stale fingerprint, the current one", async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
        respond(409, { error: { code: "stale_fingerprint", message: "the file changed", current_fingerprint: "f9" } }),
      );
      const failure = await createClient(() => "k", fetchImpl).patchConfig("f1", edits).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(ApiError);
      expect(failure).toMatchObject({ status: 409, code: "stale_fingerprint", message: "the file changed", currentFingerprint: "f9" });
    });
  });

  describe("the override writes", () => {
    const preview = { routes: [{ route: "fast", before: 2, after: 0, removed: ["a", "b"], empty: true }], leaves_empty: ["fast"], note: "n" };

    it("previews with a JSON POST to the preview path, the credential as a bearer, and nothing else", async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond(200, preview));
      const body = { kind: "drain_provider" as const, subject: "kilocode", expires_in_secs: 3600 };
      expect(await createClient(() => "k", fetchImpl).previewOverride(body)).toEqual(preview);
      const [url, init] = fetchImpl.mock.calls[0] ?? [];
      expect(url).toBe("/admin/v1/overrides/preview");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(init?.body as string)).toEqual(body);
      const headers = init?.headers as Record<string, string>;
      expect(headers["Content-Type"]).toBe("application/json");
      expect(headers.Authorization).toBe("Bearer k");
      expect(init?.cache).toBe("no-store");
    });

    it("creates with a JSON POST to /admin/v1/overrides carrying the reason", async () => {
      const made = { id: 15, kind: "drain_provider", subject: "groq" };
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond(201, made));
      const body = { kind: "drain_provider" as const, subject: "groq", reason: "out of credit", expires_in_secs: 14400 };
      expect(await createClient(() => "k", fetchImpl).createOverride(body)).toEqual(made);
      const [url, init] = fetchImpl.mock.calls[0] ?? [];
      expect(url).toBe("/admin/v1/overrides");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(init?.body as string)).toEqual(body);
    });

    it("ends with a DELETE of that id and no body, and refuses anything that is not an id", async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond(200, { id: 14, removed: true }));
      const client = createClient(() => "k", fetchImpl);
      await client.endOverride(14);
      const [url, init] = fetchImpl.mock.calls[0] ?? [];
      expect(url).toBe("/admin/v1/overrides/14");
      expect(init?.method).toBe("DELETE");
      expect(init?.body).toBeUndefined();
      expect((init?.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
      for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        await expect(client.endOverride(bad)).rejects.toThrow(/not an id/);
      }
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it("carries the gateway's own words and status for a refusal, and for an unreachable gateway", async () => {
      const refused = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(respond(400, { error: { code: "invalid_override", message: "target `x` is not in the loaded configuration" } })));
      await expect(refused.createOverride({ kind: "disable_target", subject: "x", reason: "r" })).rejects.toMatchObject({ status: 400, code: "invalid_override", message: "target `x` is not in the loaded configuration" });
      const forbidden = createClient(() => "k", vi.fn<typeof fetch>().mockResolvedValue(respond(403, { error: { code: "admin_scope_required", message: "needs overrides" } })));
      await expect(forbidden.endOverride(1)).rejects.toMatchObject({ status: 403 });
      const down = createClient(() => "k", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("network")));
      await expect(down.previewOverride({ kind: "disable_target", subject: "x" })).rejects.toMatchObject({ status: 0 });
    });

    it("leaves every read as it was: no method and no body", async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(respond(200, { overrides: [] }));
      await createClient(() => "k", fetchImpl).overrides(true);
      const init = fetchImpl.mock.calls[0]?.[1];
      expect(init?.method).toBeUndefined();
      expect(init?.body).toBeUndefined();
      expect((init?.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
    });
  });
});
