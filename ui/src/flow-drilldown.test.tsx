import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client, type Decision, type StatsQuery } from "./api/client";
import { group, stats } from "./fixtures";
import { FlowView } from "./flow-view";

const routes = stats(group("fast", { requests: 100 }), group("deep", { requests: 20 }));
const targets = stats(
  group("alpha", { requests: 60, attempts: 60, failures: 0, answered: 60 }),
  group("beta", { requests: 30, attempts: 30, failures: 0, answered: 30 }),
  group("dead", { requests: 5, attempts: 5, failures: 5, answered: 0, latency_ms: { p50: null, p90: null, p99: null } }),
);
const standard: Client["stats"] = (q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? routes : targets);

type Attempt = { target: string; provider: string; model: string; outcome: string; message?: string };
function decision(id: string, target: string, attempts: Attempt[] = [], over: Record<string, unknown> = {}): Decision {
  return {
    request_id: id, ts_ms: Date.UTC(2026, 11, 5, 12, 0, 0), key: "alice", route: "fast", outcome: "ok", status: 200, request: {},
    attempts: attempts.length > 0 ? attempts : [{ target, provider: "p1", model: "m1", outcome: "ok" }],
    served: { target, provider: "p1" }, ...over,
  } as unknown as Decision;
}

function client(decisions: Client["decisions"], stat: Client["stats"] = standard): Client {
  const forbidden = () => Promise.reject(new Error("not read by the Flow view"));
  return { whoami: forbidden, contractVersion: forbidden, series: forbidden, health: forbidden, quota: forbidden, exchangeToken: forbidden, overrides: forbidden, configuration: forbidden, previewOverride: forbidden, createOverride: forbidden, endOverride: forbidden, patchConfig: forbidden, writeConfig: forbidden, config: forbidden, decisions, stats: stat };
}
const noDecisions = () => Promise.reject(new Error("no decisions may be read"));
const none = () => undefined;
const show = (c: Client) => render(<FlowView client={c} onRefused={none} up={false} />);
const names = (container: Element) => [...container.querySelectorAll("table.flow-table tbody tr")].map((r) => r.querySelector("th")?.textContent ?? "");
const drawn = (container: Element) => [...container.querySelectorAll("svg.flow .flow-name")].map((n) => n.textContent);

beforeEach(() => { window.history.replaceState(null, "", "#view=flow"); });
afterEach(() => { cleanup(); Object.defineProperty(document, "hidden", { value: false, configurable: true }); });

describe("selecting a track", () => {
  it("reads no decisions until a track is selected", async () => {
    const decisions = vi.fn(noDecisions);
    show(client(decisions));
    await screen.findByRole("table");
    await new Promise((r) => setTimeout(r, 30));
    expect(decisions).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: /Decisions behind/ })).toBeNull();
  });

  it("selects from a real button in the table, keeps the pick in the address and lists only the decisions it took part in", async () => {
    const decisions = vi.fn(() => Promise.resolve([decision("r1", "alpha"), decision("r2", "beta"), decision("r3", "beta", [{ target: "alpha", provider: "p1", model: "m1", outcome: "upstream_error" }, { target: "beta", provider: "p1", model: "m1", outcome: "ok" }])]));
    const stat = vi.fn(standard);
    show(client(decisions, stat));
    await screen.findByRole("table");
    const statCalls = stat.mock.calls.length;
    const button = screen.getByRole("button", { name: "alpha" });
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    const region = await screen.findByRole("region", { name: "Decisions behind alpha" });
    await within(region).findByText(/2 of the newest 3 decisions of fast in the last 24h involve alpha/);
    expect(window.location.hash).toBe("#view=flow&pick=alpha");
    expect(screen.getByRole("button", { name: "alpha" }).getAttribute("aria-pressed")).toBe("true");
    // Both decisions in which alpha took part are listed, each linked to the detail the Decisions view opens.
    const links = within(region).getAllByRole("link", { name: "Open" }).map((a) => a.getAttribute("href"));
    expect(links).toEqual(["#view=decisions&request=r1", "#view=decisions&request=r3"]);
    // One decisions read, for the route, window and limit on the page, and no further statistics read because of it.
    expect(decisions).toHaveBeenCalledTimes(1);
    const first = (decisions.mock.calls as unknown[][])[0]?.[0] as { route: string; key?: string; limit: number; sinceMs: number };
    expect(first.route).toBe("fast");
    expect(first.key).toBeUndefined();
    expect(first.limit).toBe(500);
    expect(Math.abs(Date.now() - first.sinceMs - 86_400_000)).toBeLessThan(5_000);
    expect(stat.mock.calls.length).toBe(statCalls);
  });

  it("sends the key on the page to the decisions read", async () => {
    window.history.replaceState(null, "", "#view=flow&key=alice&pick=alpha");
    const decisions = vi.fn(() => Promise.resolve([decision("r1", "alpha")]));
    show(client(decisions));
    await screen.findByRole("region", { name: "Decisions behind alpha" });
    await waitFor(() => { expect(decisions).toHaveBeenCalled(); });
    expect(((decisions.mock.calls as unknown[][])[0]?.[0] as { key: string }).key).toBe("alice");
  });

  it("selects by clicking the track in the drawing too, and clears on a second click", async () => {
    const decisions = vi.fn(() => Promise.resolve([decision("r1", "alpha")]));
    const { container } = show(client(decisions));
    await screen.findByRole("table");
    const track = container.querySelector<HTMLElement>(".flow-pickable");
    expect(track).not.toBeNull();
    fireEvent.click(track as Element);
    await screen.findByRole("region", { name: "Decisions behind alpha" });
    fireEvent.click(container.querySelector(".flow-picked") as Element);
    await waitFor(() => { expect(screen.queryByRole("region", { name: /Decisions behind/ })).toBeNull(); });
    expect(window.location.hash).toBe("#view=flow");
  });

  it("clears the selection with its button, and the address loses the pick", async () => {
    window.history.replaceState(null, "", "#view=flow&pick=alpha");
    show(client(() => Promise.resolve([decision("r1", "alpha")])));
    await screen.findByRole("region", { name: "Decisions behind alpha" });
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    await waitFor(() => { expect(screen.queryByRole("region", { name: /Decisions behind/ })).toBeNull(); });
    expect(window.location.hash).toBe("#view=flow");
  });

  it("gives the summed 'others' track and the 'answered by no target' row no button", async () => {
    const many = stats(...Array.from({ length: 14 }, (_, i) => group(`t${i.toString().padStart(2, "0")}`, { answered: 14 - i, attempts: 14 - i, failures: 0 })));
    show(client(noDecisions, (q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? stats(group("fast", { requests: 200 })) : many)));
    await screen.findByRole("table");
    const others = screen.getByRole("rowheader", { name: "2 other targets" });
    expect(within(others).queryByRole("button")).toBeNull();
    const unanswered = screen.getByRole("rowheader", { name: "answered by no target" });
    expect(within(unanswered).queryByRole("button")).toBeNull();
    expect(screen.getByRole("button", { name: "t00" })).toBeTruthy();
  });
});

describe("a selection does not outlive what it was made in", () => {
  async function selected() {
    window.history.replaceState(null, "", "#view=flow&pick=alpha");
    const view = show(client(() => Promise.resolve([decision("r1", "alpha")])));
    await screen.findByRole("region", { name: "Decisions behind alpha" });
    return view;
  }

  it("clears when the window changes", async () => {
    await selected();
    fireEvent.change(screen.getByLabelText("Last"), { target: { value: "7d" } });
    await waitFor(() => { expect(screen.queryByRole("region", { name: /Decisions behind/ })).toBeNull(); });
    expect(window.location.hash).not.toContain("pick");
  });

  it("clears when the grouping, the key or the route changes", async () => {
    await selected();
    fireEvent.change(screen.getByLabelText("Group by"), { target: { value: "provider" } });
    await waitFor(() => { expect(window.location.hash).not.toContain("pick"); });
    cleanup();
    await selected();
    fireEvent.change(screen.getByLabelText("Key"), { target: { value: "bob" } });
    await waitFor(() => { expect(window.location.hash).not.toContain("pick"); });
    cleanup();
    await selected();
    fireEvent.change(screen.getByLabelText("Route"), { target: { value: "deep" } });
    await waitFor(() => { expect(window.location.hash).not.toContain("pick"); });
  });

  it("keeps the selection when only the perspective changes", async () => {
    await selected();
    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "failures" } });
    await waitFor(() => { expect(window.location.hash).toContain("perspective=failures"); });
    expect(window.location.hash).toContain("pick=alpha");
    expect(screen.getByRole("region", { name: "Decisions behind alpha" })).toBeTruthy();
  });

  it("drops a pick that names no track of the figures, says so, and reads no decisions for it", async () => {
    window.history.replaceState(null, "", "#view=flow&pick=ghost");
    const decisions = vi.fn(noDecisions);
    show(client(decisions));
    await screen.findByText(/ghost is not one of these figures, so no decisions are shown for it/);
    await new Promise((r) => setTimeout(r, 30));
    expect(decisions).not.toHaveBeenCalled();
    // The pick has left the address already; the note stays until dismissed.
    expect(window.location.hash).toBe("#view=flow");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/ghost is not one of these figures/)).toBeNull();
  });

  it("keeps a pick whose track is not drawn in this perspective (it answered nothing in Traffic)", async () => {
    window.history.replaceState(null, "", "#view=flow&pick=dead");
    const decisions = vi.fn(() => Promise.resolve([decision("r9", "dead", [{ target: "dead", provider: "p1", model: "m1", outcome: "upstream_error" }], { outcome: "upstream_error", status: 502 })]));
    show(client(decisions));
    await screen.findByRole("region", { name: "Decisions behind dead" });
    await waitFor(() => { expect(decisions).toHaveBeenCalledTimes(1); });
  });
});

describe("what the list says it covers", () => {
  it("says it covers only the newest decisions when the read returned its limit, and links to the Decisions view", async () => {
    window.history.replaceState(null, "", "#view=flow&pick=alpha&key=alice&window=7d");
    const rows = Array.from({ length: 500 }, (_, i) => decision(`r${i.toString()}`, i < 3 ? "alpha" : "beta"));
    show(client(() => Promise.resolve(rows)));
    const region = await screen.findByRole("region", { name: "Decisions behind alpha" });
    await within(region).findByText(/3 of the newest 500 decisions of fast in the last 7d involve alpha/);
    expect(within(region).getByRole("status").textContent).toContain("covers only the newest 500 decisions of the route");
    const link = within(region).getByRole("link", { name: /Search the Decisions view/ });
    expect(link.getAttribute("href")).toBe("#view=decisions&route=fast&key=alice&since=7d");
  });

  it("does not claim completeness it lacks, and does not say none exist when none were read", async () => {
    window.history.replaceState(null, "", "#view=flow&pick=alpha");
    show(client(() => Promise.resolve([decision("r1", "beta")])));
    const region = await screen.findByRole("region", { name: "Decisions behind alpha" });
    await within(region).findByText(/None of the newest 1 decisions of fast in the last 24h involve alpha\./);
    expect(within(region).queryByRole("table")).toBeNull();
    expect(within(region).queryByRole("status")).toBeNull();
  });

  it("matches an endpoint by provider and model, slashes in the model included", async () => {
    window.history.replaceState(null, "", `#view=flow&by=endpoint&pick=${encodeURIComponent("kilocode/baidu/ernie-5.5")}`);
    const eps = stats(group("kilocode/baidu/ernie-5.5", { answered: 4, attempts: 9, failures: 5 }), group("kilocode/other", { answered: 6, attempts: 6, failures: 0 }));
    const decisions = vi.fn(() => Promise.resolve([
      decision("hit", "t1", [{ target: "t1", provider: "kilocode", model: "baidu/ernie-5.5", outcome: "upstream_error", message: "401" }]),
      decision("miss", "t1", [{ target: "t1", provider: "kilocode", model: "other", outcome: "ok" }]),
    ]));
    show(client(decisions, (q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? stats(group("fast", { requests: 10 })) : eps)));
    const region = await screen.findByRole("region", { name: /Decisions behind/ });
    await within(region).findByText(/1 of the newest 2 decisions/);
    expect(within(region).getAllByRole("link", { name: "Open" }).map((a) => a.getAttribute("href"))).toEqual(["#view=decisions&request=hit"]);
  });
});

describe("failures and untrusted text", () => {
  it("shows a failed read in words and keeps the flow", async () => {
    window.history.replaceState(null, "", "#view=flow&pick=alpha");
    show(client(() => Promise.reject(new ApiError(500, null, "ledger exploded"))));
    expect((await screen.findByRole("alert")).textContent).toContain("ledger exploded");
    expect(screen.getByRole("table")).toBeTruthy();
  });

  it("says so when the gateway keeps no decision log", async () => {
    window.history.replaceState(null, "", "#view=flow&pick=alpha");
    show(client(() => Promise.reject(new ApiError(404, null, "no ledger"))));
    await screen.findByText(/keeps no decision log/);
  });

  it("renders a hostile key or route from a decision as text and gives a hostile track name no button", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    window.history.replaceState(null, "", "#view=flow&pick=alpha");
    const { container } = show(client(() => Promise.resolve([decision("r1", "alpha", [], { key: evil, route: evil })])));
    await screen.findByRole("region", { name: "Decisions behind alpha" });
    await waitFor(() => { expect(screen.getAllByText(evil).length).toBeGreaterThan(0); });
    expect(container.querySelector("img")).toBeNull();
    cleanup();
    window.history.replaceState(null, "", "#view=flow");
    const hostile = stats(group(evil, { answered: 5, attempts: 5, failures: 0 }));
    const second = show(client(noDecisions, (q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? stats(group("fast", { requests: 5 })) : hostile)));
    await screen.findByRole("table");
    expect(second.container.querySelector("img")).toBeNull();
    expect(screen.getByRole("rowheader", { name: evil }).querySelector("button")).toBeNull();
  });

  it("makes no decisions read while the page is hidden", async () => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    window.history.replaceState(null, "", "#view=flow&pick=alpha");
    const decisions = vi.fn(noDecisions);
    show(client(decisions));
    await new Promise((r) => setTimeout(r, 30));
    expect(decisions).not.toHaveBeenCalled();
  });
});

describe("sorting the table", () => {
  it("sorts the rows by a column both ways, leaves the drawing and the address alone and makes no request", async () => {
    window.history.replaceState(null, "", "#view=flow&perspective=failures");
    const stat = vi.fn(standard);
    const { container } = show(client(noDecisions, stat));
    await screen.findByRole("table");
    const before = drawn(container);
    const calls = stat.mock.calls.length;
    expect(names(container)).toEqual(["alpha", "beta", "dead"]);
    const header = screen.getByRole("button", { name: /Failure rate/ });
    fireEvent.click(header);
    expect(names(container)).toEqual(["dead", "alpha", "beta"]);
    expect(header.closest("th")?.getAttribute("aria-sort")).toBe("descending");
    fireEvent.click(header);
    expect(names(container)).toEqual(["alpha", "beta", "dead"]);
    expect(header.closest("th")?.getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(screen.getByRole("button", { name: /Attempts/ }));
    expect(names(container)).toEqual(["alpha", "beta", "dead"]);
    fireEvent.click(screen.getByRole("button", { name: /Attempts/ }));
    expect(names(container)).toEqual(["dead", "beta", "alpha"]);
    // The drawing, the address and the reads are what they were.
    expect(drawn(container)).toEqual(before);
    expect(window.location.hash).toBe("#view=flow&perspective=failures");
    expect(stat.mock.calls.length).toBe(calls);
    expect(screen.getByText(/The drawing keeps its own order/)).toBeTruthy();
  });

  it("puts the table back in the drawing's order", async () => {
    const { container } = show(client(noDecisions));
    await screen.findByRole("table");
    expect(screen.queryByText(/The drawing keeps its own order/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Target/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Target/ }));
    expect(names(container)).toEqual(["beta", "answered by no target", "alpha"]);
    fireEvent.click(screen.getByRole("button", { name: "Back to the drawing's order" }));
    expect(names(container)).toEqual(["alpha", "beta", "answered by no target"]);
  });

  it("sorts providers and keeps each one's endpoints directly beneath it", async () => {
    window.history.replaceState(null, "", "#view=flow&by=provider");
    const eps = stats(
      group("p1/a", { answered: 10, attempts: 10, failures: 0 }),
      group("p1/b", { answered: 10, attempts: 30, failures: 20 }),
      group("p2/c", { answered: 25, attempts: 25, failures: 0 }),
    );
    const { container } = show(client(noDecisions, (q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? stats(group("fast", { requests: 45 })) : eps)));
    await screen.findByRole("table");
    // The drawing's order: p2 answered most, and a provider's endpoints come widest first.
    expect(names(container).slice(0, 5)).toEqual(["p2", "c", "p1", "b", "a"]);
    fireEvent.click(screen.getByRole("button", { name: /Attempts/ }));
    // Most attempts first: p1 moves up with its endpoints beneath it, in the same order.
    expect(names(container).slice(0, 5)).toEqual(["p1", "b", "a", "p2", "c"]);
    fireEvent.click(screen.getByRole("button", { name: /Attempts/ }));
    // Fewest first: the smaller provider, and inside p1 the smaller endpoint.
    expect(names(container).slice(0, 5)).toEqual(["p2", "c", "p1", "a", "b"]);
  });
});

describe("why an attempt failed, written under the decision", () => {
  const retired: Attempt = { target: "alpha", provider: "p1", model: "m1", outcome: "upstream_error", message: "404: the requested model does not exist" };
  const served: Attempt = { target: "beta", provider: "p1", model: "m2", outcome: "ok" };

  it("shows the failed attempt's outcome and message under its decision, and nothing under a decision that did not fail", async () => {
    window.history.replaceState(null, "", "#view=flow&pick=alpha");
    show(client(() => Promise.resolve([decision("fail", "beta", [retired, served]), decision("clean", "alpha")])));
    const region = await screen.findByRole("region", { name: "Decisions behind alpha" });
    await within(region).findByText("upstream_error: 404: the requested model does not exist");
    expect(within(region).getAllByRole("link", { name: "Open" })).toHaveLength(2);
    // Only the failed one has a note; the decision alpha served without failing has none.
    expect(region.querySelectorAll(".decision-note")).toHaveLength(1);
  });

  it("lists only the picked track's failures when a decision failed on two", async () => {
    window.history.replaceState(null, "", "#view=flow&pick=alpha");
    const other: Attempt = { target: "beta", provider: "p1", model: "m2", outcome: "timeout", message: "took too long" };
    show(client(() => Promise.resolve([decision("both", "gamma", [retired, other, { target: "gamma", provider: "p1", model: "m3", outcome: "ok" }])])));
    const region = await screen.findByRole("region", { name: "Decisions behind alpha" });
    await within(region).findByText(/404: the requested model does not exist/);
    expect(within(region).queryByText(/took too long/)).toBeNull();
  });

  it("writes a hostile message as text", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    window.history.replaceState(null, "", "#view=flow&pick=alpha");
    const { container } = show(client(() => Promise.resolve([decision("x", "beta", [{ ...retired, message: evil }, served])])));
    const region = await screen.findByRole("region", { name: "Decisions behind alpha" });
    await within(region).findByText(`upstream_error: ${evil}`);
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("an endpoint under its provider", () => {
  const eps = stats(
    group("kilocode/scaledown/toolcall", { answered: 3, attempts: 33, failures: 30 }),
    group("kilocode/other", { answered: 6, attempts: 6, failures: 0 }),
  );
  const flowStats = (q: StatsQuery = {}) => Promise.resolve(q.groupBy === "route" ? stats(group("fast", { requests: 40 })) : eps);
  const rows = () => Promise.resolve([
    decision("a", "t1", [{ target: "t1", provider: "kilocode", model: "scaledown/toolcall", outcome: "upstream_error", message: "401" }]),
    decision("b", "t2", [{ target: "t2", provider: "kilocode", model: "other", outcome: "ok" }]),
  ]);

  it("selects one endpoint of a provider, and only its decisions are listed", async () => {
    window.history.replaceState(null, "", "#view=flow&by=provider");
    show(client(rows, flowStats));
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: "scaledown/toolcall" }));
    const region = await screen.findByRole("region", { name: "Decisions behind kilocode/scaledown/toolcall" });
    await within(region).findByText(/1 of the newest 2 decisions/);
    expect(within(region).getAllByRole("link", { name: "Open" }).map((a) => a.getAttribute("href"))).toEqual(["#view=decisions&request=a"]);
    expect(window.location.hash).toContain(`pick=${encodeURIComponent("kilocode/scaledown/toolcall")}`);
  });

  it("still selects every endpoint when the provider itself is selected", async () => {
    window.history.replaceState(null, "", "#view=flow&by=provider");
    show(client(rows, flowStats));
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: "kilocode" }));
    const region = await screen.findByRole("region", { name: "Decisions behind kilocode" });
    await within(region).findByText(/2 of the newest 2 decisions/);
  });

  it("drops an endpoint that is not under any provider shown, and reads nothing", async () => {
    window.history.replaceState(null, "", `#view=flow&by=provider&pick=${encodeURIComponent("kilocode/nowhere")}`);
    const decisions = vi.fn(noDecisions);
    show(client(decisions, flowStats));
    await screen.findByText(/kilocode\/nowhere is not one of these figures/);
    expect(decisions).not.toHaveBeenCalled();
    expect(window.location.hash).not.toContain("pick");
  });

  it("gives no endpoint button outside the Provider grouping", async () => {
    window.history.replaceState(null, "", "#view=flow&by=endpoint");
    show(client(rows, flowStats));
    await screen.findByRole("table");
    // Each endpoint is itself a track there, with its own button, and there are no member rows to add another.
    expect(screen.getAllByRole("button", { name: /^kilocode\// })).toHaveLength(2);
  });
});

