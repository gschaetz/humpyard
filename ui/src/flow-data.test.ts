import { describe, expect, it, vi } from "vitest";
import type { Client, StatsQuery } from "./api/client";
import { group, stats } from "./fixtures";
import { loadFlow } from "./flow-data";
import { DEFAULT_FLOW } from "./flow-query";

/** A client that answers `stats` from a function of the query, and records the queries in order. */
function fake(answer: (query: StatsQuery) => ReturnType<typeof stats>) {
  const calls: StatsQuery[] = [];
  const client = {
    stats: vi.fn((query: StatsQuery = {}) => {
      calls.push(query);
      return Promise.resolve(answer(query));
    }),
  } as unknown as Client;
  return { client, calls };
}

const routes = stats(group("busy", { requests: 90 }), group("quiet", { requests: 10 }));
const targets = stats(group("t1", { answered: 80 }), group("t2", { answered: 5 }));
const signal = new AbortController().signal;

describe("the flow's two reads", () => {
  it("reads the routes and then the chosen route's targets, in that order", async () => {
    const { client, calls } = fake((q) => (q.groupBy === "route" ? routes : targets));
    const data = await loadFlow(client, { ...DEFAULT_FLOW, route: "quiet", key: "alice", window: "7d" }, signal);
    expect(calls).toEqual([
      { window: "7d", groupBy: "route", key: "alice" },
      { window: "7d", groupBy: "target", route: "quiet", key: "alice" },
    ]);
    expect([data.route, data.requests, data.fellBack]).toEqual(["quiet", 10, false]);
    expect(data.targets.map((t) => t.group)).toEqual(["t1", "t2"]);
  });

  it("asks for the grouping the view needs: target for Target, endpoint for Endpoint and for Provider", async () => {
    for (const [by, asked] of [["target", "target"], ["endpoint", "endpoint"], ["provider", "endpoint"]] as const) {
      const { client, calls } = fake((q) => (q.groupBy === "route" ? routes : targets));
      const data = await loadFlow(client, { ...DEFAULT_FLOW, by }, signal);
      expect(calls[1]?.groupBy, by).toBe(asked);
      expect(data.grouping, by).toBe(asked);
    }
  });

  it("draws the busiest route when none is named, and leaves the key out when there is none", async () => {
    const { client, calls } = fake((q) => (q.groupBy === "route" ? routes : targets));
    const data = await loadFlow(client, DEFAULT_FLOW, signal);
    expect([data.route, data.requests, data.fellBack]).toEqual(["busy", 90, false]);
    expect(calls[0]).toEqual({ window: "24h", groupBy: "route", key: undefined });
  });

  it("falls back to the busiest route, and says so, when the named one had no traffic", async () => {
    const { client } = fake((q) => (q.groupBy === "route" ? routes : targets));
    const data = await loadFlow(client, { ...DEFAULT_FLOW, route: "gone" }, signal);
    expect([data.route, data.fellBack]).toEqual(["busy", true]);
  });

  it("makes one read and draws nothing when no route has traffic", async () => {
    const { client, calls } = fake(() => stats());
    const data = await loadFlow(client, { ...DEFAULT_FLOW, route: "gone" }, signal);
    expect(calls).toHaveLength(1);
    expect([data.route, data.requests, data.targets, data.fellBack]).toEqual(["", 0, [], true]);
  });

  it("is truncated when either read was", async () => {
    const cut = { ...targets, truncated: true };
    const { client } = fake((q) => (q.groupBy === "route" ? routes : cut));
    expect((await loadFlow(client, DEFAULT_FLOW, signal)).truncated).toBe(true);
  });
});
