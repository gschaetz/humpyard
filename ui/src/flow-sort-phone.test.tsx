import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Client, StatsQuery } from "./api/client";
import { group, stats } from "./fixtures";
import { FlowView } from "./flow-view";
import css from "./styles.css?raw";

const routes = stats(group("fast", { requests: 100 }));
const targets = stats(
  group("alpha", { requests: 60, attempts: 60, failures: 0, answered: 60 }),
  group("beta", { requests: 30, attempts: 30, failures: 3, answered: 27 }),
  group("dead", { requests: 5, attempts: 5, failures: 5, answered: 0, latency_ms: { p50: null, p90: null, p99: null } }),
);

function client(stat: Client["stats"]): Client {
  const forbidden = () => Promise.reject(new Error("the Flow view must read only the statistics"));
  return {
    whoami: forbidden, contractVersion: forbidden, series: forbidden, health: forbidden, quota: forbidden, exchangeToken: forbidden, config: forbidden, decisions: forbidden, overrides: forbidden, configuration: forbidden, previewOverride: forbidden, createOverride: forbidden, endOverride: forbidden, patchConfig: forbidden, writeConfig: forbidden,
    stats: stat,
  };
}
const standard: Client["stats"] = (q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? routes : targets);
const names = (container: Element) => [...container.querySelectorAll("table.flow-table tbody tr")].map((r) => r.querySelector("th")?.textContent);
const drawn = (container: Element) => [...container.querySelectorAll("svg.flow .flow-name")].map((n) => n.textContent);
const select = () => screen.getByLabelText<HTMLSelectElement>("Sort by");

beforeEach(() => { window.history.replaceState(null, "", "#view=flow&perspective=failures"); });
afterEach(cleanup);

async function open(stat: Client["stats"] = standard) {
  const view = render(<FlowView client={client(stat)} onRefused={() => undefined} up={false} />);
  await screen.findByRole("table");
  return view;
}

describe("sorting the Flow table from the phone control", () => {
  it("offers the drawing's order and every column the headers offer, starting at the drawing's order", async () => {
    await open();
    const options = [...select().options].map((o) => o.textContent);
    expect(options).toEqual(["Drawing order", "Target", "Answered", "Share", "Attempts", "Failures", "Failure rate", "p90"]);
    expect(select().value).toBe("");
    expect(screen.queryByRole("button", { name: /first$|A to Z|Z to A/ })).toBeNull();
  });

  it("sorts by the chosen column the way a header's first press does: figures largest first, names A to Z", async () => {
    const { container } = await open();
    expect(names(container)).toEqual(["alpha", "beta", "dead"]);
    fireEvent.change(select(), { target: { value: "rate" } });
    expect(names(container)).toEqual(["dead", "beta", "alpha"]);
    expect(screen.getByRole("button", { name: "Largest first" })).toBeTruthy();
    fireEvent.change(select(), { target: { value: "name" } });
    expect(names(container)).toEqual(["alpha", "beta", "dead"]);
    expect(screen.getByRole("button", { name: "A to Z" })).toBeTruthy();
  });

  it("reverses the direction with its button, and the wording follows the column", async () => {
    const { container } = await open();
    fireEvent.change(select(), { target: { value: "failures" } });
    expect(names(container)).toEqual(["dead", "beta", "alpha"]);
    fireEvent.click(screen.getByRole("button", { name: "Largest first" }));
    expect(names(container)).toEqual(["alpha", "beta", "dead"]);
    expect(screen.getByRole("button", { name: "Smallest first" })).toBeTruthy();
    fireEvent.change(select(), { target: { value: "name" } });
    fireEvent.click(screen.getByRole("button", { name: "A to Z" }));
    expect(names(container)).toEqual(["dead", "beta", "alpha"]);
    expect(screen.getByRole("button", { name: "Z to A" })).toBeTruthy();
  });

  it("goes back to the drawing's order, with no column marked sorted", async () => {
    const { container } = await open();
    fireEvent.change(select(), { target: { value: "rate" } });
    fireEvent.change(select(), { target: { value: "" } });
    expect(names(container)).toEqual(["alpha", "beta", "dead"]);
    expect(container.querySelectorAll('th[aria-sort="ascending"], th[aria-sort="descending"]')).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /first$|A to Z|Z to A/ })).toBeNull();
  });

  it("agrees with the header buttons both ways, because it is the same sort", async () => {
    const { container } = await open();
    fireEvent.click(screen.getByRole("button", { name: /^Failure rate/ }));
    expect(select().value).toBe("rate");
    expect(screen.getByRole("button", { name: "Largest first" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Failure rate/ }));
    expect(screen.getByRole("button", { name: "Smallest first" })).toBeTruthy();
    fireEvent.change(select(), { target: { value: "attempts" } });
    expect(screen.getByRole("button", { name: /^Attempts/ }).closest("th")?.getAttribute("aria-sort")).toBe("descending");
    fireEvent.click(screen.getByRole("button", { name: "Largest first" }));
    expect(screen.getByRole("button", { name: /^Attempts/ }).closest("th")?.getAttribute("aria-sort")).toBe("ascending");
    // "Back to the drawing's order" resets it for both.
    fireEvent.click(screen.getByRole("button", { name: "Back to the drawing's order" }));
    expect(select().value).toBe("");
    expect(names(container)).toEqual(["alpha", "beta", "dead"]);
  });

  it("changes only the order of the rows: not the drawing, the address or the reads", async () => {
    const stat = vi.fn(standard);
    const { container } = await open(stat);
    const before = drawn(container);
    const hash = window.location.hash;
    const calls = stat.mock.calls.length;
    fireEvent.change(select(), { target: { value: "p90" } });
    fireEvent.click(screen.getByRole("button", { name: "Largest first" }));
    expect(drawn(container)).toEqual(before);
    expect(window.location.hash).toBe(hash);
    expect(stat.mock.calls.length).toBe(calls);
  });

  it("sorts a provider's endpoints under their provider, as the headers do", async () => {
    window.history.replaceState(null, "", "#view=flow&by=provider&perspective=failures");
    const eps = stats(
      group("p1/a", { answered: 10, attempts: 10, failures: 0 }),
      group("p1/b", { answered: 10, attempts: 30, failures: 20 }),
      group("p2/c", { answered: 25, attempts: 25, failures: 0 }),
    );
    const { container } = await open((q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? stats(group("fast", { requests: 45 })) : eps));
    fireEvent.change(select(), { target: { value: "attempts" } });
    expect(names(container).slice(0, 5)).toEqual(["p1", "b", "a", "p2", "c"]);
  });
});

describe("where the control is shown", () => {
  it("is hidden by default and shown inside the phone breakpoint, where the header row is hidden", () => {
    expect(css).toMatch(/\n\.flow-sort-phone \{ display: none; \}/);
    const phone = css.slice(css.indexOf("@media (max-width: 40rem) {\n  .flow-label"));
    expect(phone).toMatch(/\.flow-sort-phone \{ display: flex;/);
    expect(phone).toContain(".flow-table thead { display: none; }");
    // The rule that shows it sits in the same block as the rule that hides the headers it replaces.
    const block = phone.slice(0, phone.indexOf("\n}\n"));
    expect(block).toContain(".flow-sort-phone");
    expect(block).toContain(".flow-table thead");
  });
});
