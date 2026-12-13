import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client, type StatsQuery } from "./api/client";
import { group, stats } from "./fixtures";
import { FlowView } from "./flow-view";
import css from "./styles.css?raw";

const routes = stats(group("fast-thinker-public", { requests: 100 }), group("deep-thinker-public", { requests: 20 }));
const targets = stats(
  group("alpha", { requests: 60, attempts: 60, failures: 0, answered: 60 }),
  group("beta", { requests: 30, attempts: 30, failures: 0, answered: 30 }),
  group("dead", { requests: 5, attempts: 5, failures: 5, answered: 0, latency_ms: { p50: null, p90: null, p99: null } }),
);

/** A client whose `stats` answers by grouping, and whose other reads fail the test if they are made. */
function client(stat: Client["stats"]): Client {
  const forbidden = () => Promise.reject(new Error("the Flow view must read only the statistics"));
  return {
    whoami: forbidden, contractVersion: forbidden, series: forbidden, health: forbidden, quota: forbidden, exchangeToken: forbidden, overrides: forbidden, configuration: forbidden, previewOverride: forbidden, createOverride: forbidden, endOverride: forbidden, patchConfig: forbidden, writeConfig: forbidden,
    config: forbidden, decisions: forbidden,
    stats: stat,
  };
}

const standard: Client["stats"] = (q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? routes : targets);
const none = () => undefined;
function show(c: Client, up = false, onRefused = none) {
  return render(<FlowView client={c} onRefused={onRefused} up={up} />);
}

beforeEach(() => { window.history.replaceState(null, "", "#view=flow"); });
afterEach(() => { cleanup(); Object.defineProperty(document, "hidden", { value: false, configurable: true }); });

describe("the Flow view", () => {
  it("draws the busiest route, names it and gives each answering target a track and a row", async () => {
    show(client(standard));
    await screen.findByText(/fast-thinker-public · last 24h · 100 requests/);
    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    // Traffic: alpha and beta answered; the 5 attempts on `dead` are not a track; 10 requests were answered by no one.
    expect(rows.map((r) => within(r).getByRole("rowheader").textContent)).toEqual(["alpha", "beta", "answered by no target"]);
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("fast-thinker-public: 100 requests in the last 24h");
    expect(screen.getByText(/1 target took part but answered nothing/)).toBeTruthy();
    // The trunk is named on the drawing too.
    expect(screen.getAllByText("fast-thinker-public").length).toBeGreaterThan(0);
    expect(screen.getByText("100 requests")).toBeTruthy();
  });

  it("reads the routes and then the route's targets, one after the other, with no other endpoint", async () => {
    let releaseRoutes: (s: typeof routes) => void = () => undefined;
    const calls: StatsQuery[] = [];
    const stat = vi.fn((q: StatsQuery = {}) => {
      calls.push(q);
      return q.groupBy === "route" ? new Promise<typeof routes>((resolve) => { releaseRoutes = resolve; }) : Promise.resolve(targets);
    });
    show(client(stat));
    await waitFor(() => { expect(calls).toHaveLength(1); });
    // The second read has not started while the first is outstanding.
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toHaveLength(1);
    releaseRoutes(routes);
    await screen.findByRole("table");
    expect(calls.map((c) => [c.groupBy, c.route])).toEqual([["route", undefined], ["target", "fast-thinker-public"]]);
  });

  it("changes what the widths mean with the perspective, and hatches and labels the failed part", async () => {
    const { container } = show(client(standard));
    await screen.findByRole("table");
    expect(container.querySelectorAll(".flow-failed")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "failures" } });
    await screen.findByText(/In Failures the trunk counts attempts/);
    // The dead target is all failed part: hatched, ending at a cross, and the percentage is written on it.
    expect(container.querySelectorAll(".flow-failed")).toHaveLength(1);
    expect(container.querySelectorAll(".flow-cross")).toHaveLength(1);
    expect(screen.getByText("5 attempts · 5 failed (100%)")).toBeTruthy();
    const dead = screen.getByRole("rowheader", { name: "dead" }).closest("tr");
    expect(dead?.textContent).toContain("100%");
    // No link is drawn from a failed part to another track: the only paths are the trunk and one or two bands per track.
    expect(container.querySelectorAll("path.flow-band").length).toBeLessThanOrEqual(1 + 2 * 3);
  });

  it("keeps the perspective, window and key in the fragment and reads them back", async () => {
    window.history.replaceState(null, "", "#view=flow&route=deep-thinker-public&key=alice&window=7d&perspective=failures");
    const stat = vi.fn(standard);
    show(client(stat));
    await screen.findByText(/deep-thinker-public · last 7d/);
    expect(stat.mock.calls[0]?.[0]).toEqual({ window: "7d", groupBy: "route", key: "alice" });
    expect(stat.mock.calls[1]?.[0]).toEqual({ window: "7d", groupBy: "target", route: "deep-thinker-public", key: "alice" });
    fireEvent.change(screen.getByLabelText("Last"), { target: { value: "1h" } });
    expect(window.location.hash).toBe("#view=flow&route=deep-thinker-public&key=alice&window=1h&perspective=failures");
  });

  it("shortens a long pool to twelve and a summed track, and shows all on request", async () => {
    const pool = stats(...Array.from({ length: 22 }, (_, i) => group(`t${i.toString().padStart(2, "0")}`, { answered: 100 - i, attempts: 100 - i, failures: 0 })));
    show(client((q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? routes : pool)));
    await screen.findByRole("table");
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(1 + 12 + 1); // header, 12 targets, the summed track
    expect(screen.getByRole("rowheader", { name: "10 other targets" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all 22 targets" }));
    expect(screen.queryByRole("rowheader", { name: "10 other targets" })).toBeNull();
    expect(screen.getByRole("rowheader", { name: "t21" })).toBeTruthy();
  });
});

describe("the drawing's frame", () => {
  it("keeps the trunk and its label inside the picture when one target carries the whole route", async () => {
    const one: Client["stats"] = (q: StatsQuery = {}) =>
      Promise.resolve(q.groupBy === "route" ? stats(group("solo", { requests: 154 })) : stats(group("only", { answered: 154, attempts: 154, failures: 0 })));
    const { container } = show(client(one));
    await screen.findByRole("table");
    for (const perspective of ["traffic", "failures"] as const) {
      fireEvent.change(screen.getByLabelText("Show"), { target: { value: perspective } });
      await waitFor(() => { expect(container.querySelector("svg.flow")).toBeTruthy(); });
      const svg = container.querySelector("svg.flow");
      const height = Number(svg?.getAttribute("viewBox")?.split(" ")[3]);
      const trunk = container.querySelector("path.flow-muted");
      const mid = Number(/^M[\d.]+,([\d.]+)/.exec(trunk?.getAttribute("d") ?? "")?.[1]);
      const half = Number.parseFloat(trunk?.getAttribute("style")?.match(/stroke-width:\s*([\d.]+)/)?.[1] ?? "0") / 2;
      expect(mid - half).toBeGreaterThanOrEqual(0);
      expect(mid + half).toBeLessThanOrEqual(height);
      // Every line of text is inside the picture too, the trunk's two-line label included.
      for (const text of Array.from(container.querySelectorAll("svg.flow text"))) {
        const y = Number(text.getAttribute("y"));
        expect(y).toBeGreaterThanOrEqual(12);
        expect(y).toBeLessThanOrEqual(height);
      }
    }
  });
});


describe("changing the window", () => {
  // The busiest route is not the same in every window: deep-thinker-public at 24h, fast-thinker-paid at 7d.
  const day = { routes: stats(group("deep-thinker-public", { requests: 22 }), group("fast-thinker-paid", { requests: 19 })), targets: stats(group("t-deep", { answered: 22, attempts: 22, failures: 0 })) };
  const week = { routes: stats(group("fast-thinker-paid", { requests: 154 }), group("deep-thinker-public", { requests: 120 })), targets: stats(group("t-deep", { answered: 120, attempts: 120, failures: 0 })) };
  const byWindow: Client["stats"] = (q: StatsQuery = {}) => {
    const w = q.window === "7d" ? week : day;
    return Promise.resolve(q.groupBy === "route" ? w.routes : q.route === "deep-thinker-public" ? w.targets : stats(group("t-paid", { answered: 154, attempts: 154, failures: 0 })));
  };

  it("keeps the route you were looking at instead of jumping to the new window's busiest", async () => {
    show(client(byWindow));
    await screen.findByText(/deep-thinker-public · last 24h/);
    fireEvent.change(screen.getByLabelText("Last"), { target: { value: "7d" } });
    await screen.findByText(/deep-thinker-public · last 7d · 120 requests/);
    expect(window.location.hash).toContain("route=deep-thinker-public");
    expect(screen.queryByRole("rowheader", { name: "t-paid" })).toBeNull();
  });

  it("does not write a route name into the address that the address would not read back", async () => {
    const odd = "route with spaces & <markup>";
    const stat: Client["stats"] = (q: StatsQuery = {}) =>
      Promise.resolve(q.groupBy === "route" ? stats(group(odd, { requests: 5 })) : stats(group("t", { answered: 5, attempts: 5, failures: 0 })));
    show(client(stat));
    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Last"), { target: { value: "7d" } });
    await waitFor(() => { expect(window.location.hash).toContain("window=7d"); });
    expect(window.location.hash).not.toContain("route=");
  });

  it("keeps the route when the key filter changes too", async () => {
    show(client(byWindow));
    await screen.findByText(/deep-thinker-public · last 24h/);
    fireEvent.change(screen.getByLabelText("Key"), { target: { value: "alice" } });
    await screen.findByText(/key alice/);
    expect(window.location.hash).toContain("route=deep-thinker-public");
  });

  it("does not label the old figures with the new window while the new read is outstanding", async () => {
    let release: (s: ReturnType<typeof stats>) => void = () => undefined;
    const slow: Client["stats"] = (q: StatsQuery = {}) =>
      q.window === "7d" && q.groupBy === "route" ? new Promise((resolve) => { release = resolve; }) : byWindow(q);
    show(client(slow));
    await screen.findByText(/deep-thinker-public · last 24h/);
    fireEvent.change(screen.getByLabelText("Last"), { target: { value: "7d" } });
    // The figures on the page are the 24h ones, so they are still called that, and the page says what it is waiting for.
    expect(await screen.findByText(/Reading the last 7d/)).toBeTruthy();
    expect(screen.getByText(/deep-thinker-public · last 24h/)).toBeTruthy();
    expect(screen.queryByText(/last 7d · /)).toBeNull();
    release(week.routes);
    await screen.findByText(/deep-thinker-public · last 7d/);
    expect(screen.queryByText(/Reading the last/)).toBeNull();
  });
});

describe("grouping the tracks", () => {
  const dead = Array.from({ length: 17 }, (_, i) => group(`kilocode/model-${i.toString()}`, { requests: 5, attempts: 5, failures: 5, answered: 0 }));
  const endpoints = stats(...dead, group("groq/qwen", { requests: 20, attempts: 20, failures: 0, answered: 20 }), group("groq/oss", { requests: 4, attempts: 4, failures: 1, answered: 3 }));
  const byTarget = stats(...dead.map((_, i) => group(`auto-kilocode-${i.toString()}`, { requests: 5, attempts: 5, failures: 5, answered: 0 })), group("groq-qwen", { requests: 20, attempts: 20, failures: 0, answered: 20 }));
  const calls: StatsQuery[] = [];
  const grouped: Client["stats"] = (q: StatsQuery = {}) => {
    calls.push(q);
    return Promise.resolve(q.groupBy === "route" ? stats(group("pool", { requests: 100 })) : q.groupBy === "endpoint" ? endpoints : byTarget);
  };
  beforeEach(() => { calls.length = 0; });

  it("draws seventeen dead endpoints as one provider, entirely the failed part", async () => {
    window.history.replaceState(null, "", "#view=flow&by=provider&perspective=failures");
    const { container } = show(client(grouped));
    await screen.findByRole("table");
    const kilo = screen.getByRole("rowheader", { name: "kilocode" }).closest("tr");
    expect(kilo?.textContent).toContain("85");
    expect(kilo?.textContent).toContain("100%");
    // One red track for the provider, not seventeen.
    expect(container.querySelectorAll(".flow-failed").length).toBeLessThanOrEqual(2);
    expect(screen.getByRole("columnheader", { name: "Provider" })).toBeTruthy();
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("one per provider");
  });

  it("lists a provider's endpoints under its row, adding up to it", async () => {
    window.history.replaceState(null, "", "#view=flow&by=provider&perspective=failures");
    show(client(grouped));
    await screen.findByRole("table");
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    const at = rows.findIndex((r) => within(r).queryByRole("rowheader", { name: "groq" }) !== null);
    const provider = rows[at];
    const members = [rows[at + 1], rows[at + 2]];
    expect(members.map((r) => r?.className)).toEqual(["flow-member", "flow-member"]);
    expect(members.map((r) => within(r as HTMLElement).getByRole("rowheader").textContent).sort()).toEqual(["oss", "qwen"]);
    const attempts = (r: Element | undefined): number => Number(r?.querySelector('td[data-label="Attempts"]')?.textContent);
    expect(attempts(members[0]) + attempts(members[1])).toBe(attempts(provider));
  });

  it("makes no new read when switching between Endpoint and Provider, and one when switching to Target", async () => {
    window.history.replaceState(null, "", "#view=flow&by=endpoint&perspective=failures");
    show(client(grouped));
    await screen.findByRole("table");
    const reads = calls.length;
    fireEvent.change(screen.getByLabelText("Group by"), { target: { value: "provider" } });
    await screen.findByRole("rowheader", { name: "kilocode" });
    expect(calls.length).toBe(reads);
    fireEvent.change(screen.getByLabelText("Group by"), { target: { value: "target" } });
    await screen.findByRole("rowheader", { name: "auto-kilocode-0" });
    expect(calls.length).toBeGreaterThan(reads);
    expect(calls.at(-1)?.groupBy).toBe("target");
  });

  it("asks the gateway for the endpoint grouping for Endpoint and for Provider", async () => {
    window.history.replaceState(null, "", "#view=flow&by=provider");
    show(client(grouped));
    await screen.findByRole("table");
    expect(calls.map((c) => c.groupBy)).toEqual(["route", "endpoint"]);
  });

  it("uses the grouping's own word in the note, the summed track and the control that shows all", async () => {
    window.history.replaceState(null, "", "#view=flow&by=provider");
    show(client(grouped));
    // Traffic: the dead provider took part and answered nothing, so it has no track, and the note says provider.
    await screen.findByText(/1 provider took part but answered nothing/);
    cleanup();
    const many = stats(...Array.from({ length: 15 }, (_, i) => group(`p${i.toString().padStart(2, "0")}/m`, { answered: 10, attempts: 10, failures: 0 })));
    window.history.replaceState(null, "", "#view=flow&by=provider");
    show(client((q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? stats(group("r", { requests: 150 })) : many)));
    expect(await screen.findByRole("rowheader", { name: "3 other providers" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show all 15 providers" })).toBeTruthy();
  });

  it("keeps the same route on the page when the grouping changes, and writes the grouping to the address", async () => {
    show(client(grouped));
    await screen.findByText(/pool · last 24h/);
    fireEvent.change(screen.getByLabelText("Group by"), { target: { value: "endpoint" } });
    await waitFor(() => { expect(window.location.hash).toContain("by=endpoint"); });
    await screen.findByRole("rowheader", { name: "kilocode/model-0" }).catch(() => undefined);
    expect(screen.getByText(/pool · last 24h/)).toBeTruthy();
  });

  it("shows a provider or endpoint name from the gateway as text, and an endpoint with no slash as its own provider", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    const odd = stats(group(`${evil}/model`, { answered: 3, attempts: 3, failures: 0 }), group("lonely", { answered: 2, attempts: 2, failures: 0 }));
    window.history.replaceState(null, "", "#view=flow&by=provider");
    const { container } = show(client((q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? stats(group("pool", { requests: 5 })) : odd)));
    await screen.findByRole("table");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("rowheader", { name: evil })).toBeTruthy();
    // A provider with one endpoint named without a slash has the same name on its own row and on its endpoint's row.
    expect(screen.getAllByRole("rowheader", { name: "lonely" }).length).toBeGreaterThanOrEqual(1);
  });
});

describe("what the Flow view will not do with untrusted text", () => {
  it("drops a hostile route and key from the fragment and sends neither", async () => {
    const hostile = encodeURIComponent("<img src=x onerror=alert(1)>");
    window.history.replaceState(null, "", `#view=flow&route=${hostile}&key=${hostile}`);
    const stat = vi.fn(standard);
    show(client(stat));
    await screen.findByRole("table");
    expect(stat.mock.calls[0]?.[0]).toEqual({ window: "24h", groupBy: "route", key: undefined });
  });

  it("renders a route, target or key name from the gateway as text, never as markup", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    const stat: Client["stats"] = (q: StatsQuery = {}) =>
      Promise.resolve(q.groupBy === "route" ? stats(group(evil, { requests: 5 })) : stats(group(evil, { answered: 5, attempts: 5, failures: 0 })));
    const { container } = show(client(stat));
    await screen.findByRole("table");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getAllByText(evil, { exact: false }).length).toBeGreaterThan(0);
  });
});

describe("empty and partial states", () => {
  it("says a route had no traffic and shows the busiest, naming both", async () => {
    window.history.replaceState(null, "", "#view=flow&route=gone");
    show(client(standard));
    expect((await screen.findByRole("status")).textContent).toContain("Route gone had no requests in the last 24h, so fast-thinker-public, the busiest, is shown.");
  });

  it("says nothing went through and offers a longer window", async () => {
    window.history.replaceState(null, "", "#view=flow&window=1h");
    show(client(() => Promise.resolve(stats())));
    await screen.findByText(/No request went through any route in the last 1h/);
    fireEvent.click(screen.getByRole("button", { name: "24h" }));
    expect(window.location.hash).toBe("#view=flow");
    expect(screen.queryByRole("button", { name: "1h" })).toBeNull();
  });

  it("points to the connect settings under `humpyard up` when nothing has gone through", async () => {
    show(client(() => Promise.resolve(stats())), true);
    await screen.findByText(/Nothing has gone through the gateway yet/);
  });

  it("says when the figures cover only the newest decisions", async () => {
    show(client((q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? routes : { ...targets, truncated: true })));
    await screen.findByText(/cover the newest decisions only/);
  });
});

describe("refresh", () => {
  it("makes no request while the page is hidden", async () => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    const stat = vi.fn(standard);
    show(client(stat));
    await new Promise((r) => setTimeout(r, 30));
    expect(stat).not.toHaveBeenCalled();
  });

  it("returns to sign-in when the credential is refused", async () => {
    const onRefused = vi.fn();
    show(client(() => Promise.reject(new ApiError(403, null, "no"))), false, onRefused);
    await waitFor(() => { expect(onRefused).toHaveBeenCalled(); });
  });

  it("shows a failed read in words with the figures kept and marked out of date", async () => {
    const stat = vi.fn(standard).mockImplementationOnce(standard).mockImplementationOnce(standard).mockRejectedValue(new ApiError(500, null, "boom"));
    show(client(stat));
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    expect(screen.getByRole("table")).toBeTruthy();
  });
});

describe("motion and small screens", () => {
  it("transitions widths, except when the system asks for reduced motion", () => {
    expect(css).toMatch(/\.flow-band\s*\{[^}]*transition:\s*stroke-width/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.flow-band\s*\{\s*transition:\s*none/);
  });

  it("hides the drawing's tiny text on a phone and reflows the table", () => {
    const phone = css.slice(css.indexOf("@media (max-width: 40rem) {\n  .flow-label"));
    expect(phone).toContain(".flow-label { display: none; }");
    expect(phone).toContain(".flow-table tr");
    // Each value keeps its heading once the header row is hidden.
    expect(phone).toContain(".flow-table td[data-label]::before");
    // The page's tables keep cells on one line; a long target name must be allowed to wrap.
    expect(css).toMatch(/\.flow-table th, \.flow-table td \{ white-space: normal; \}/);
  });
});
