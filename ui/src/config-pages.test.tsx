import { cleanup, fireEvent, render, screen, within } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Client } from "./api/client";
import { ConfigView } from "./config-view";

function body(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    object: "config",
    config: { fingerprint: "fp1", loaded_at_ms: Date.UTC(2026, 11, 7, 12, 0, 0) },
    settings: { listen: "0.0.0.0:8080", ledger_configured: true },
    providers: {
      kilo: { base_url: "https://k", has_api_key: true },
      groq: { base_url: "https://g", has_api_key: false },
      idle: { base_url: "https://i", has_api_key: false },
    },
    targets: {
      a: { source: "file", class: "public", strengths: [], quality: null, endpoints: [{ provider: "kilo", model: "a" }] },
      b: { source: "file", class: "public", strengths: [], quality: null, endpoints: [{ provider: "groq", model: "b" }, { provider: "kilo", model: "b" }] },
    },
    routes: {
      fast: { type: "fallback", source: "file", targets: ["a", "b"] },
      empty: { type: "fastest", source: "file", resolved: { members: [], left_out: [] } },
    },
    keys: { claude: { allowed_routes: ["fast"] } },
    admin: { enabled: true, allow_config_writes: false },
    ...over,
  };
}

interface Spies { configuration: ReturnType<typeof vi.fn<Client["configuration"]>>; patchConfig: ReturnType<typeof vi.fn<Client["patchConfig"]>>; writeConfig: ReturnType<typeof vi.fn<Client["writeConfig"]>> }
function spies(config: unknown = body()): Spies {
  return { configuration: vi.fn<Client["configuration"]>().mockResolvedValue(config), patchConfig: vi.fn<Client["patchConfig"]>(), writeConfig: vi.fn<Client["writeConfig"]>() };
}
function show(s: Spies, scopes: readonly string[] = ["read", "config"]) {
  const forbidden = () => Promise.reject(new Error("the Config view must not read this"));
  const c: Client = { whoami: forbidden, contractVersion: forbidden, stats: forbidden, series: forbidden, health: forbidden, config: forbidden, decisions: forbidden, quota: forbidden, exchangeToken: forbidden, overrides: forbidden, previewOverride: forbidden, createOverride: forbidden, endOverride: forbidden, ...s };
  return render(<ConfigView client={c} onRefused={() => undefined} scopes={scopes} />);
}
const pages = () => within(screen.getByRole("navigation", { name: "Config pages" }));
const ready = async () => { await screen.findByRole("navigation", { name: "Config pages" }); };

beforeEach(() => { window.history.replaceState(null, "", "#view=config"); });
afterEach(() => { cleanup(); });

describe("the pages", () => {
  it("opens the Overview by default and puts each page's content on its own page", async () => {
    show(spies());
    await ready();
    expect(screen.getByRole("heading", { name: "Loaded" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /^Targets/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: /^Keys/ })).toBeNull();
    fireEvent.click(pages().getByRole("button", { name: "Routing" }));
    expect(screen.getByRole("heading", { name: /^Targets/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Routes/ })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Loaded" })).toBeNull();
    fireEvent.click(pages().getByRole("button", { name: "Providers" }));
    expect(screen.getByRole("heading", { name: /^Providers/ })).toBeTruthy();
    fireEvent.click(pages().getByRole("button", { name: "Access" }));
    expect(screen.getByRole("heading", { name: /^Keys/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Profiles, actors/ })).toBeTruthy();
  });

  it("marks the current page and keeps it in the address", async () => {
    show(spies());
    await ready();
    expect(pages().getByRole("button", { name: "Overview" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(pages().getByRole("button", { name: "Providers" }));
    expect(pages().getByRole("button", { name: "Providers" }).getAttribute("aria-current")).toBe("page");
    expect(pages().getByRole("button", { name: "Overview" }).getAttribute("aria-current")).toBeNull();
    expect(window.location.hash).toBe("#view=config&page=providers");
  });

  it("opens the page the address names and falls back to the Overview for one it does not know", async () => {
    window.history.replaceState(null, "", "#view=config&page=access");
    show(spies());
    await ready();
    expect(screen.getByRole("heading", { name: /^Keys/ })).toBeTruthy();
    cleanup();
    window.history.replaceState(null, "", "#view=config&page=%3Cb%3E");
    show(spies());
    await ready();
    expect(screen.getByRole("heading", { name: "Loaded" })).toBeTruthy();
  });

  it("changes page without reading the configuration again or sending anything, and keeps the draft", async () => {
    const s = spies();
    show(s);
    await ready();
    fireEvent.click(pages().getByRole("button", { name: "Routing" }));
    fireEvent.click(screen.getByText("fast", { selector: "strong" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove a from route fast" }));
    const reads = s.configuration.mock.calls.length;
    for (const name of ["Overview", "Providers", "Access", "Routing"]) fireEvent.click(pages().getByRole("button", { name: name }));
    expect(s.configuration.mock.calls.length).toBe(reads);
    expect(within(screen.getByRole("region", { name: "Draft changes" })).getByText("Remove a from route fast")).toBeTruthy();
    expect(s.patchConfig).not.toHaveBeenCalled();
    expect(s.writeConfig).not.toHaveBeenCalled();
  });
});

describe("the Overview's warnings", () => {
  it("names a provider that has no key and is used by targets, and not one that nothing uses", async () => {
    show(spies());
    await ready();
    const w = within(screen.getByRole("heading", { name: "Warnings" }).closest("details") as HTMLElement);
    expect(w.getByText(/Provider groq has no key set, and these targets use it: b\./)).toBeTruthy();
    expect(w.queryByText(/idle/)).toBeNull();
    expect(w.getByText(/Route empty has an empty pool/)).toBeTruthy();
  });

  it("says so when there is nothing to warn about", async () => {
    show(spies(body({ providers: { kilo: { base_url: "https://k", has_api_key: true } }, targets: { a: { source: "file", endpoints: [{ provider: "kilo", model: "a" }] } }, routes: { fast: { type: "fallback", source: "file", targets: ["a"] } } })));
    await ready();
    expect(screen.getByText(/Nothing here would stop a request/)).toBeTruthy();
  });

  it("shows a hostile provider or route name as text", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    const { container } = show(spies(body({ providers: { [evil]: { base_url: "x", has_api_key: false } }, targets: { t: { source: "file", endpoints: [{ provider: evil, model: "m" }] } }, routes: { [evil]: { type: "fastest", source: "file", resolved: { members: [], left_out: [] } } } })));
    await ready();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getAllByText(evil, { exact: false }).length).toBeGreaterThan(0);
  });
});

describe("the Providers page", () => {
  it("lists the targets that use each provider", async () => {
    window.history.replaceState(null, "", "#view=config&page=providers");
    show(spies());
    await ready();
    const row = (name: string) => within(screen.getByText(name, { selector: "td[data-label='Provider']" }).closest("tr") as HTMLElement);
    expect(row("kilo").getByText("a, b")).toBeTruthy();
    expect(row("groq").getByText("b")).toBeTruthy();
    expect(row("idle").getAllByText("—").length).toBeGreaterThan(0);
  });
});
