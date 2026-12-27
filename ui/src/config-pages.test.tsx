import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Client } from "./api/client";
import { ConfigView } from "./config-view";
import { go } from "./views";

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
/** The page the navigation would open: the fragment changes and the view is told, as `go` does. */
const openPage = (page: string) => { void act(() => { go(`view=config&page=${page}`); }); };
const ready = async () => { await screen.findByText(/^Read at /); };

beforeEach(() => { window.history.replaceState(null, "", "#view=config"); });
afterEach(() => { cleanup(); });

describe("the pages", () => {
  it("opens the Overview by default and puts each page's content on its own page", async () => {
    show(spies());
    await ready();
    expect(screen.getByRole("heading", { name: "Loaded" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /^Targets/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: /^Keys/ })).toBeNull();
    openPage("routing");
    expect(screen.getByRole("heading", { name: /^Targets/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Routes/ })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Loaded" })).toBeNull();
    openPage("providers");
    expect(screen.getByRole("heading", { name: /^Providers/ })).toBeTruthy();
    openPage("access");
    expect(screen.getByRole("heading", { name: /^Keys/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Profiles, actors/ })).toBeTruthy();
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
    openPage("routing");
    fireEvent.click(screen.getByText("fast", { selector: "strong" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove a from route fast" }));
    const reads = s.configuration.mock.calls.length;
    for (const name of ["overview", "providers", "access", "routing"]) openPage(name);
    expect(s.configuration.mock.calls.length).toBe(reads);
    expect(within(screen.getByRole("region", { name: "Draft lines" })).getByText("Remove a from route fast")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Draft changes" })).getByText("1 change")).toBeTruthy();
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

describe("the Routing page", () => {
  const three = () => body({ targets: { a: { source: "file", endpoints: [{ provider: "kilo", model: "a" }] }, b: { source: "file", endpoints: [{ provider: "groq", model: "b" }] }, c: { source: "file", endpoints: [{ provider: "kilo", model: "c" }] } } });
  const routing = async (config: unknown = three(), hash = "#view=config&page=routing") => {
    window.history.replaceState(null, "", hash);
    const s = spies(config);
    show(s);
    await ready();
    return s;
  };

  it("lists the routes, selects none by default and shows every target", async () => {
    await routing();
    expect(screen.getByText(/Choose a route to see its pool/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Targets (3)" })).toBeTruthy();
    expect(screen.getByText("fast", { selector: "button strong" })).toBeTruthy();
    expect(screen.getByText("empty", { selector: "button strong" })).toBeTruthy();
  });

  it("shows the selected route in full, keeps it in the address, and narrows the targets to that route's", async () => {
    await routing();
    fireEvent.click(screen.getByText("fast", { selector: "button strong" }));
    expect(screen.getByRole("region", { name: "Route fast" })).toBeTruthy();
    expect(window.location.hash).toBe("#view=config&page=routing&route=fast");
    expect(screen.getByRole("heading", { name: "Targets in fast (2)" })).toBeTruthy();
    expect(screen.queryByText("c", { selector: "td[data-label='Target']" })).toBeNull();
    fireEvent.click(screen.getByLabelText(/Show every target/));
    expect(screen.getByRole("heading", { name: "Targets (3)" })).toBeTruthy();
    expect(screen.getByText("c", { selector: "td[data-label='Target']" })).toBeTruthy();
  });

  it("opens the route the address names, and selects nothing for one the gateway did not list", async () => {
    await routing(three(), "#view=config&page=routing&route=fast");
    expect(screen.getByRole("region", { name: "Route fast" })).toBeTruthy();
    expect(screen.getByText("fast", { selector: "button strong" }).closest("button")?.getAttribute("aria-current")).toBe("true");
    cleanup();
    await routing(three(), "#view=config&page=routing&route=nope");
    expect(screen.queryByRole("region", { name: /^Route / })).toBeNull();
    expect(screen.getByText(/Choose a route to see its pool/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Targets (3)" })).toBeTruthy();
  });

  it("says a pool route's members follow the strengths, with no list to edit", async () => {
    await routing(three(), "#view=config&page=routing&route=empty");
    const r = within(screen.getByRole("region", { name: "Route empty" }));
    expect(r.getByText(/This is a pool: its members follow/)).toBeTruthy();
    expect(r.queryByRole("button", { name: /^Remove / })).toBeNull();
  });

  it("offers the edit controls for a file route's own list and sends nothing", async () => {
    const s = await routing(three(), "#view=config&page=routing&route=fast");
    const r = within(screen.getByRole("region", { name: "Route fast" }));
    fireEvent.click(r.getByRole("button", { name: "Remove a from route fast" }));
    expect(r.getByText("will be removed")).toBeTruthy();
    expect(s.patchConfig).not.toHaveBeenCalled();
    expect(s.writeConfig).not.toHaveBeenCalled();
  });

  it("shows a hostile route name as text and as a selectable route", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    window.history.replaceState(null, "", "#view=config&page=routing");
    const { container } = show(spies(body({ routes: { [evil]: { type: "fallback", source: "file", targets: ["a"] } } })));
    await ready();
    expect(container.querySelector("img")).toBeNull();
    fireEvent.click(screen.getByText(evil, { selector: "button strong" }));
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("region", { name: `Route ${evil}` })).toBeTruthy();
  });
});
