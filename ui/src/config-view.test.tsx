import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client } from "./api/client";
import { ConfigView } from "./config-view";

function body(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    object: "config",
    config: { fingerprint: "7b60e6f3977d", loaded_at_ms: Date.UTC(2026, 11, 7, 12, 0, 0) },
    settings: { listen: "0.0.0.0:8080", reload_poll_secs: 30, decision_retention_days: 30, shutdown_grace_secs: 25, ledger_configured: true, discovery: { enabled: true, state: "ready", generated_targets: 2 } },
    providers: {
      kilocode: { base_url: "https://api.kilo.ai/api/gateway", has_api_key: true, timeout_secs: 45, max_retries: 1, header_names: ["x-title"], price_source: "models-dev:kilo", quota_source: null, discover: true },
      groq: { base_url: "https://api.groq.com/openai/v1", has_api_key: false, timeout_secs: 30, max_retries: 0, header_names: [] },
    },
    targets: {
      "kilocode-kilo-auto-free": { source: "file", class: "public", strengths: ["general"], quality: 0.55, endpoints: [{ provider: "kilocode", model: "kilo-auto/free", context_window: 256000 }] },
      "auto-kilocode-scaledown": { source: "generated", class: "public", strengths: ["general"], quality: 0.5, endpoints: [{ provider: "kilocode", model: "scaledown/toolcall" }] },
      "auto-groq-llama": { source: "generated", class: "public", strengths: ["general"], quality: 0.5, endpoints: [{ provider: "groq", model: "llama" }] },
      "oc-glm": { source: "override", class: "public", strengths: ["coding"], quality: 0.6, endpoints: [{ provider: "opencode", model: "glm" }] },
    },
    routes: {
      "fast-thinker-public": { type: "fastest", source: "file", resolved: { members: ["kilocode-kilo-auto-free", "auto-groq-llama"], left_out: [{ target: "oc-glm", reason: "below the route's minimum context window" }] } },
      "coding-private": { type: "fallback", source: "file", targets: ["oc-glm"] },
    },
    selectors: [{}, {}],
    keys: { claude: { allowed_routes: ["fast-thinker-public"], over_budget: "reject", daily_usd: 5, monthly_usd: 50, max_requests_per_minute: 60, max_concurrent: 4, read_config: false, profile: "agent", actor: "gary", owner: "gary" } },
    profiles: { agent: { allowed_routes: ["fast-thinker-public"], daily_usd: 5, max_request_usd: 0.5, max_requests_per_minute: 30, max_concurrent: 2 } },
    actors: { gary: { kind: "human", display_name: "Gary", keys: ["claude"] } },
    admin: { enabled: true, listen: null, allow_config_writes: false, credentials: { gary: { scopes: ["read"], expires: null } } },
    ...over,
  };
}

/** A client whose `configuration` answers, and whose every other read fails the test. */
function client(configuration: Client["configuration"]): Client {
  const forbidden = () => Promise.reject(new Error("the Config view must read only the configuration"));
  return { whoami: forbidden, contractVersion: forbidden, stats: forbidden, series: forbidden, health: forbidden, config: forbidden, decisions: forbidden, quota: forbidden, exchangeToken: forbidden, overrides: forbidden, previewOverride: forbidden, createOverride: forbidden, endOverride: forbidden, patchConfig: forbidden, writeConfig: forbidden, configuration };
}
const answer = (b: unknown = body()) => () => Promise.resolve(b);
const show = (c: Client, onRefused = () => undefined) => render(<ConfigView client={c} onRefused={onRefused} />);
const section = (name: RegExp) => screen.getByText(name).closest("details") as HTMLElement;

const at = (page: string) => { window.history.replaceState(null, "", `#view=config&page=${page}`); };
beforeEach(() => { at("routing"); });
afterEach(() => { cleanup(); Object.defineProperty(document, "hidden", { value: false, configurable: true }); });

describe("what is loaded", () => {
  beforeEach(() => { at("overview"); });
  it("shows the fingerprint, the settings that matter and whether the config file may be written", async () => {
    show(client(answer()));
    const loaded = (await screen.findByRole("heading", { name: "Loaded" })).closest("details") as HTMLElement;
    expect(within(loaded).getByText("7b60e6f3977d")).toBeTruthy();
    expect(within(loaded).getByText("0.0.0.0:8080")).toBeTruthy();
    expect(within(loaded).getByText("every 30 s")).toBeTruthy();
    expect(within(loaded).getByText("30 days")).toBeTruthy();
    expect(within(loaded).getByText(/on \(ready\), 2 generated targets/)).toBeTruthy();
    const dd = (label: string) => within(loaded).getByText(label).nextElementSibling?.textContent;
    expect(dd("Ledger configured")).toBe("yes");
    expect(dd("May write the config file")).toBe("no");
  });

  it("says the gateway reloaded when a later read has a different fingerprint, and not before", async () => {
    const reads = [body(), body(), body({ config: { fingerprint: "0123456789ab", loaded_at_ms: Date.UTC(2026, 11, 7, 13, 30, 0) } })];
    const configuration = vi.fn<Client["configuration"]>().mockImplementation(() => Promise.resolve(reads.shift() ?? body()));
    show(client(configuration));
    await screen.findByText("7b60e6f3977d");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => { expect(configuration).toHaveBeenCalledTimes(2); });
    expect(screen.queryByText(/reloaded its configuration/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText(/The gateway reloaded its configuration at/)).toBeTruthy();
    expect(screen.getByText("0123456789ab")).toBeTruthy();
  });
});

describe("providers", () => {
  beforeEach(() => { at("providers"); });
  it("says a key is set or not set, lists header names only, and never shows a key", async () => {
    const withSecret = body({ providers: { kilocode: { base_url: "https://x", has_api_key: true, api_key: "sk-live-abc123", headers: { authorization: "Bearer sk-live-abc123" }, header_names: ["x-title"] } } });
    const { container } = show(client(answer(withSecret)));
    await screen.findByText("kilocode");
    expect(within(section(/^Providers \(/)).getByText("set")).toBeTruthy();
    expect(within(section(/^Providers \(/)).getByText("x-title")).toBeTruthy();
    expect(container.textContent).not.toContain("sk-live-abc123");
  });

  it("shows a missing key as not set and a missing field as a dash", async () => {
    show(client(answer()));
    await screen.findByText("groq");
    const row = screen.getByText("groq").closest("tr") as HTMLElement;
    expect(within(row).getByText("not set")).toBeTruthy();
    expect(within(row).getAllByText("—").length).toBeGreaterThan(0);
  });
});

describe("targets and where they came from", () => {
  it("counts the targets by source, and the counts add up", async () => {
    show(client(answer()));
    await screen.findByText(/1 from the file · 2 added by discovery · 1 removed by an override right now/);
    expect(screen.getByRole("heading", { name: "Targets (4)" })).toBeTruthy();
  });

  it("filters by source and by text, together, keeps both in the address and sends nothing", async () => {
    const configuration = vi.fn<Client["configuration"]>().mockResolvedValue(body());
    show(client(configuration));
    await screen.findByText("kilocode-kilo-auto-free", { selector: "td[data-label='Target']" });
    fireEvent.change(screen.getByLabelText("Came from"), { target: { value: "generated" } });
    expect(screen.queryByText("kilocode-kilo-auto-free", { selector: "td[data-label='Target']" })).toBeNull();
    expect(screen.getByText("auto-kilocode-scaledown", { selector: "td[data-label='Target']" })).toBeTruthy();
    expect(screen.getByText("auto-groq-llama", { selector: "td[data-label='Target']" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Name contains"), { target: { value: "KILOCODE" } });
    expect(screen.queryByText("auto-groq-llama", { selector: "td[data-label='Target']" })).toBeNull();
    expect(screen.getByText("auto-kilocode-scaledown", { selector: "td[data-label='Target']" })).toBeTruthy();
    expect(screen.getByText("1 of 4 shown")).toBeTruthy();
    expect(window.location.hash).toBe("#view=config&page=routing&q=KILOCODE&source=generated");
    // The filters are applied in the page: the one read is still the one read, with no filter in it.
    expect(configuration).toHaveBeenCalledTimes(1);
    expect(Object.keys(configuration.mock.calls[0]?.[0] ?? {})).toEqual(["signal"]);
  });

  it("says nothing matches, and offers every target again when the filters are cleared", async () => {
    window.history.replaceState(null, "", "#view=config&page=routing&q=zzz");
    show(client(answer()));
    await screen.findByText("No target matches.");
    fireEvent.change(screen.getByLabelText("Name contains"), { target: { value: "" } });
    expect(screen.getByText("oc-glm", { selector: "td[data-label='Target']" })).toBeTruthy();
  });

  it("words the provenance, and links an overridden target to the Overrides view", async () => {
    show(client(answer()));
    const row = (await screen.findByText("oc-glm", { selector: "td[data-label='Target']" })).closest("tr") as HTMLElement;
    expect(within(row).getByText(/removed by an/)).toBeTruthy();
    expect(within(row).getByRole("link", { name: "override" }).getAttribute("href")).toBe("#view=overrides");
    expect(within(screen.getByText("kilocode-kilo-auto-free", { selector: "td[data-label='Target']" }).closest("tr") as HTMLElement).getByText("the file")).toBeTruthy();
    expect(within(screen.getByText("auto-groq-llama", { selector: "td[data-label='Target']" }).closest("tr") as HTMLElement).getByText("discovery")).toBeTruthy();
  });

  it("drops a hostile or over-long filter from the address and shows every target", async () => {
    window.history.replaceState(null, "", `#view=config&page=routing&q=${encodeURIComponent("<img src=x onerror=alert(1)>")}&source=everything`);
    const { container } = show(client(answer()));
    await screen.findByText("oc-glm", { selector: "td[data-label='Target']" });
    expect(screen.getByText("4 of 4 shown")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("routes and what they leave out", () => {
  it("shows a route's pool and each target left out with the reason", async () => {
    show(client(answer()));
    const summary = await screen.findByText("fast-thinker-public", { selector: "summary strong" });
    const route = summary.closest("details") as HTMLElement;
    expect(within(route).getByText(/2 in the pool, 1 left out/)).toBeTruthy();
    expect(within(route).getByText("In the pool (2):")).toBeTruthy();
    expect(within(route).getByText("Left out (1):")).toBeTruthy();
    expect(within(route).getByText("oc-glm: below the route's minimum context window")).toBeTruthy();
    // One target to a line, each with the provider and model it goes to.
    const pool = within(route).getAllByRole("list")[0] as HTMLElement;
    const items = within(pool).getAllByRole("listitem");
    expect(items.map((li) => li.firstChild?.textContent)).toEqual(["kilocode-kilo-auto-free", "auto-groq-llama"]);
    expect(within(items[0] as HTMLElement).getByText("kilocode/kilo-auto/free")).toBeTruthy();
    expect(within(items[1] as HTMLElement).getByText("groq/llama")).toBeTruthy();
  });

  it("lists a pool member the targets table does not know by name alone, and a very long pool one to a line", async () => {
    const names = Array.from({ length: 26 }, (_, i) => `auto-kilocode-some-quite-long-target-name-${i.toString().padStart(2, "0")}`);
    show(client(answer(body({ routes: { big: { type: "fastest", source: "file", resolved: { members: [...names, "mystery"], left_out: [] } } } }))));
    const route = (await screen.findByText("big", { selector: "summary strong" })).closest("details") as HTMLElement;
    const items = within(route).getAllByRole("listitem");
    expect(items).toHaveLength(27);
    expect(items.at(-1)?.textContent).toBe("mystery");
    expect(within(route).getByText("Nothing is left out of the pool.")).toBeTruthy();
  });

  it("says when a route has no resolved pool, and lists the targets it names itself", async () => {
    show(client(answer()));
    const route = (await screen.findByText("coding-private", { selector: "summary strong" })).closest("details") as HTMLElement;
    expect(within(route).getByText(/No resolved pool is given for this route\. It lists these targets itself:/)).toBeTruthy();
    const items = within(route).getAllByRole("listitem");
    expect(items.map((li) => li.firstChild?.textContent)).toEqual(["oc-glm"]);
    expect(within(items[0] as HTMLElement).getByText("opencode/glm")).toBeTruthy();
  });
});

describe("keys, profiles, actors and admin credentials", () => {
  beforeEach(() => { at("access"); });
  it("shows a key's limits, routes and rate beside its id, and no key value", async () => {
    const { container } = show(client(answer(body({ keys: { claude: { allowed_routes: ["fast-thinker-public"], daily_usd: 5, monthly_usd: 50, max_requests_per_minute: 60, max_concurrent: 4, read_config: false, profile: "agent", actor: "gary", owner: "gary", secret: "sk-live-zzz" } } }))));
    const row = (await screen.findByText("claude", { selector: "td[data-label='Key']" })).closest("tr") as HTMLElement;
    expect(within(row).getByText("fast-thinker-public")).toBeTruthy();
    expect(within(row).getByText("$5/day · $50/month")).toBeTruthy();
    expect(within(row).getByText("60/min · 4 at once")).toBeTruthy();
    expect(within(row).getByText("no")).toBeTruthy();
    expect(container.textContent).not.toContain("sk-live-zzz");
  });

  it("shows profiles, actors and admin credentials with their scopes and expiry", async () => {
    show(client(answer()));
    const who = (await screen.findByRole("heading", { name: /Profiles, actors and admin credentials/ })).closest("details") as HTMLElement;
    expect(within(who).getByText("$0.5/request · 30/min · 2 at once")).toBeTruthy();
    expect(within(who).getByText("Gary")).toBeTruthy();
    const credential = within(who).getByText("read").closest("tr") as HTMLElement;
    expect(within(credential).getByText("never")).toBeTruthy();
    expect(within(who).getByText(/2 selector rules in force/)).toBeTruthy();
  });
});

describe("what the page will not do", () => {
  it("shows every string from the gateway as text", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    const hostile = body({
      providers: { [evil]: { base_url: evil, has_api_key: true, header_names: [evil] } },
      targets: { [evil]: { source: "file", class: evil, strengths: [evil], endpoints: [{ provider: evil, model: evil }] } },
      routes: { [evil]: { type: evil, source: "file", resolved: { members: [evil], left_out: [{ target: evil, reason: evil }] } } },
      keys: { [evil]: { allowed_routes: [evil], profile: evil, actor: evil, owner: evil } },
    });
    for (const page of ["overview", "routing", "providers", "access"]) {
      at(page);
      const { container, unmount } = show(client(answer(hostile)));
      await screen.findByRole("navigation", { name: "Config pages" });
      expect(container.querySelector("img")).toBeNull();
      if (page !== "overview") expect(screen.getAllByText(evil, { exact: false }).length).toBeGreaterThan(0);
      unmount();
    }
  });

  it("shows a response of an unexpected shape as empty sections, not an error", async () => {
    show(client(answer({ targets: "none", routes: 3, providers: [], keys: null })));
    expect(await screen.findByRole("heading", { name: "Targets (0)" })).toBeTruthy();
    expect(screen.getByText("No target matches.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reads only the configuration", async () => {
    show(client(answer()));
    await screen.findByText("kilocode-kilo-auto-free", { selector: "td[data-label='Target']" });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("refresh and failure", () => {
  it("makes no request while the page is hidden", async () => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    const configuration = vi.fn<Client["configuration"]>().mockResolvedValue(body());
    show(client(configuration));
    await new Promise((r) => setTimeout(r, 30));
    expect(configuration).not.toHaveBeenCalled();
  });

  it("returns to sign-in when the credential is refused", async () => {
    const onRefused = vi.fn();
    show(client(() => Promise.reject(new ApiError(401, null, "no"))), onRefused);
    await waitFor(() => { expect(onRefused).toHaveBeenCalled(); });
  });

  it("shows a failed read in words and keeps the last view, marked out of date", async () => {
    const configuration = vi.fn<Client["configuration"]>().mockResolvedValueOnce(body()).mockRejectedValue(new ApiError(500, null, "boom"));
    show(client(configuration));
    await screen.findByText("kilocode-kilo-auto-free", { selector: "td[data-label='Target']" });
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    expect(screen.getByText("kilocode-kilo-auto-free", { selector: "td[data-label='Target']" })).toBeTruthy();
  });
});
