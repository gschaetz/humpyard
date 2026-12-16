import { cleanup, fireEvent, render, screen, within } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Client, StatsQuery } from "./api/client";
import { group, stats } from "./fixtures";
import { FlowView } from "./flow-view";

const lat = (p90: number | null) => ({ latency_ms: { p50: p90, p90, p99: p90 } });
const routes = stats(group("fast", { requests: 100 }));

function client(rows: ReturnType<typeof stats>, stat?: Client["stats"]): Client {
  const forbidden = () => Promise.reject(new Error("the Flow view must read only the statistics"));
  return {
    whoami: forbidden, contractVersion: forbidden, series: forbidden, health: forbidden, quota: forbidden, exchangeToken: forbidden, overrides: forbidden, configuration: forbidden, previewOverride: forbidden, createOverride: forbidden, endOverride: forbidden, patchConfig: forbidden, writeConfig: forbidden, config: forbidden, decisions: forbidden,
    stats: stat ?? ((q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? routes : rows)),
  };
}
const show = (c: Client) => render(<FlowView client={c} onRefused={() => undefined} up={false} />);
const names = (container: Element) => [...container.querySelectorAll("table.flow-table tbody tr")].map((r) => r.querySelector("th")?.textContent);
const drawn = (container: Element) => [...container.querySelectorAll("svg.flow .flow-name")].map((n) => n.textContent);
const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);

beforeEach(() => { window.history.replaceState(null, "", "#view=flow"); });
afterEach(cleanup);

describe("the p90 on the Flow view", () => {
  const targets = stats(
    group("slow", { answered: 50, attempts: 50, failures: 0, ...lat(2100) }),
    group("quick", { answered: 40, attempts: 40, failures: 0, ...lat(840) }),
    group("silent", { answered: 0, attempts: 5, failures: 5, ...lat(null) }),
  );

  it("writes a target's p90 in its label and its row, as the Models table writes a duration", async () => {
    const { container } = show(client(targets));
    await screen.findByRole("table");
    expect(screen.getByText("50 requests · 50% · p90 2,100 ms")).toBeTruthy();
    expect(screen.getByText("40 requests · 40% · p90 840 ms")).toBeTruthy();
    const row = screen.getByRole("button", { name: "slow" }).closest("tr");
    expect(cells(row as HTMLElement).at(-1)).toBe("2,100 ms");
    expect(container.querySelector("svg.flow")).not.toBeNull();
  });

  it("shows no p90 where a track never answered, in the drawing or the table, and never 0 ms", async () => {
    window.history.replaceState(null, "", "#view=flow&perspective=failures");
    show(client(targets));
    await screen.findByRole("table");
    expect(screen.getByText("5 attempts · 5 failed (100%)")).toBeTruthy();
    const row = screen.getByRole("button", { name: "silent" }).closest("tr");
    expect(cells(row as HTMLElement).at(-1)).toBe("—");
    expect(screen.queryByText(/p90 0 ms/)).toBeNull();
  });

  it("says a provider's figure is at most the highest of its endpoints', and lists each endpoint's own", async () => {
    window.history.replaceState(null, "", "#view=flow&by=provider");
    const eps = stats(group("p/a", { answered: 10, attempts: 10, failures: 0, ...lat(900) }), group("p/b", { answered: 10, attempts: 10, failures: 0, ...lat(3000) }));
    show(client(eps, (q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? stats(group("fast", { requests: 20 })) : eps)));
    await screen.findByRole("table");
    expect(screen.getByText("20 requests · 100% · p90 at most 3,000 ms")).toBeTruthy();
    const provider = screen.getByRole("button", { name: "p" }).closest("tr");
    expect(cells(provider as HTMLElement).at(-1)).toBe("at most 3,000 ms");
    const a = screen.getByRole("rowheader", { name: "a" }).closest("tr");
    const b = screen.getByRole("rowheader", { name: "b" }).closest("tr");
    expect(cells(a as HTMLElement).at(-1)).toBe("900 ms");
    expect(cells(b as HTMLElement).at(-1)).toBe("3,000 ms");
  });

  it("writes an endpoint's own p90 with no bound", async () => {
    window.history.replaceState(null, "", "#view=flow&by=endpoint");
    const eps = stats(group("p/a", { answered: 10, attempts: 10, failures: 0, ...lat(900) }));
    show(client(eps, (q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? stats(group("fast", { requests: 10 })) : eps)));
    await screen.findByRole("table");
    expect(screen.getByText("10 requests · 100% · p90 900 ms")).toBeTruthy();
  });

  it("sorts by p90 without touching the drawing, the address or the reads", async () => {
    const stat = vi.fn((q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? routes : targets));
    const { container } = show(client(targets, stat));
    await screen.findByRole("table");
    const before = drawn(container);
    const calls = stat.mock.calls.length;
    expect(names(container).slice(0, 2)).toEqual(["slow", "quick"]);
    fireEvent.click(screen.getByRole("button", { name: /^p90/ }));
    expect(names(container).slice(0, 2)).toEqual(["slow", "quick"]);
    fireEvent.click(screen.getByRole("button", { name: /^p90/ }));
    expect(names(container).slice(0, 2)).toEqual(["quick", "slow"]);
    expect(screen.getByRole("button", { name: /^p90/ }).closest("th")?.getAttribute("aria-sort")).toBe("ascending");
    expect(drawn(container)).toEqual(before);
    expect(window.location.hash).toBe("#view=flow");
    expect(stat.mock.calls.length).toBe(calls);
  });
});
