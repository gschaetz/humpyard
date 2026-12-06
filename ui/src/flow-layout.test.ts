import { describe, expect, it } from "vitest";
import { group } from "./fixtures";
import { byProvider, flowGroups } from "./flow-group";
import { layoutFlow, MAX_TRACKS, MIN_PX, TRUNK_PX } from "./flow-layout";

describe("the flow layout in the Traffic perspective", () => {
  it("makes a track as wide as its share of the trunk", () => {
    const layout = layoutFlow(100, [group("a", { answered: 60 }), group("b", { answered: 40 })], "traffic");
    expect(layout.unit).toBe("requests");
    expect(layout.trunk).toBe(100);
    expect(layout.tracks.map((t) => [t.id, t.value, t.share])).toEqual([
      ["a", 60, 0.6],
      ["b", 40, 0.4],
    ]);
    expect(layout.tracks[0]?.width).toBeCloseTo(0.6 * TRUNK_PX);
  });

  it("draws what nothing answered as its own track, so the tracks add up to the trunk", () => {
    const layout = layoutFlow(100, [group("a", { answered: 90 })], "traffic");
    const unanswered = layout.tracks.find((t) => t.kind === "unanswered");
    expect(unanswered?.value).toBe(10);
    expect(layout.tracks.reduce((sum, t) => sum + t.value, 0)).toBe(100);
  });

  it("draws no unanswered track when everything was answered", () => {
    const layout = layoutFlow(100, [group("a", { answered: 100 })], "traffic");
    expect(layout.tracks.some((t) => t.kind === "unanswered")).toBe(false);
  });

  it("does not draw a target that answered nothing, and counts it", () => {
    const layout = layoutFlow(10, [group("a", { answered: 10 }), group("dead", { answered: 0, attempts: 5, failures: 5 })], "traffic");
    expect(layout.tracks.map((t) => t.id)).toEqual(["a"]);
    expect(layout.silent).toBe(1);
  });

  it("never lets the trunk be smaller than what the targets answered", () => {
    // A request counts once per target it touched, but an answer once: a trunk read a moment earlier can be short.
    const layout = layoutFlow(5, [group("a", { answered: 8 })], "traffic");
    expect(layout.trunk).toBe(8);
    expect(layout.tracks).toHaveLength(1);
  });
});

describe("the flow layout in the Failures perspective", () => {
  it("splits a track into the attempts that succeeded and the ones that did not", () => {
    const layout = layoutFlow(0, [group("a", { attempts: 10, failures: 4 })], "failures");
    expect(layout.unit).toBe("attempts");
    const t = layout.tracks[0];
    expect([t?.ok, t?.failed, t?.value]).toEqual([6, 4, 10]);
    expect(t?.failedWidth).toBeCloseTo((t?.width ?? 0) * 0.4);
  });

  it("makes a target whose every attempt failed entirely failed part", () => {
    const layout = layoutFlow(0, [group("dead", { attempts: 5, failures: 5, answered: 0 }), group("ok", { attempts: 5, failures: 0 })], "failures");
    const dead = layout.tracks.find((t) => t.id === "dead");
    expect(dead?.failedWidth).toBe(dead?.width);
    expect(layout.trunk).toBe(10);
  });

  it("has no unanswered track and counts nothing as silent", () => {
    const layout = layoutFlow(100, [group("a", { attempts: 3, failures: 0 })], "failures");
    expect(layout.tracks.some((t) => t.kind === "unanswered")).toBe(false);
    expect(layout.silent).toBe(0);
  });
});

describe("a long pool and tiny shares", () => {
  const pool = Array.from({ length: 22 }, (_, i) => group(`t${i.toString().padStart(2, "0")}`, { answered: 100 - i }));

  it("draws the widest twelve and sums the rest into one track", () => {
    const layout = layoutFlow(1000, pool, "traffic");
    expect(layout.tracks.filter((t) => t.kind === "target")).toHaveLength(MAX_TRACKS);
    const others = layout.tracks.find((t) => t.kind === "others");
    expect(others?.count).toBe(10);
    expect(layout.hidden).toBe(10);
    expect(others?.value).toBe(pool.slice(MAX_TRACKS).reduce((s, g) => s + g.answered, 0));
    expect(layout.all).toHaveLength(22);
    // The summed track carries the hidden targets' own figures too, so the table can say them.
    const hidden = pool.slice(MAX_TRACKS);
    expect([others?.answered, others?.attempts, others?.failures]).toEqual([
      hidden.reduce((s, g) => s + g.answered, 0),
      hidden.reduce((s, g) => s + g.attempts, 0),
      hidden.reduce((s, g) => s + g.failures, 0),
    ]);
  });

  it("draws all of them on request", () => {
    const layout = layoutFlow(1000, pool, "traffic", true);
    expect(layout.tracks.filter((t) => t.kind === "target")).toHaveLength(22);
    expect(layout.tracks.some((t) => t.kind === "others")).toBe(false);
    expect(layout.hidden).toBe(0);
  });

  it("gives a rare target a visible width", () => {
    const layout = layoutFlow(100_000, [group("big", { answered: 99_999 }), group("rare", { answered: 1 })], "traffic");
    expect(layout.tracks.find((t) => t.id === "rare")?.width).toBe(MIN_PX);
  });

  it("orders by width and then by name, so a refresh does not reshuffle ties", () => {
    const layout = layoutFlow(30, [group("b", { answered: 10 }), group("a", { answered: 10 }), group("c", { answered: 10 })], "traffic");
    expect(layout.tracks.map((t) => t.id)).toEqual(["a", "b", "c"]);
  });
});

describe("an empty route", () => {
  it("has no tracks and no division by zero", () => {
    const layout = layoutFlow(0, [], "traffic");
    expect(layout.trunk).toBe(0);
    expect(layout.tracks).toEqual([]);
    expect(layoutFlow(0, [group("a", { answered: 0, attempts: 0, failures: 0 })], "failures").tracks).toEqual([]);
  });
});

describe("a provider's members", () => {
  it("are carried on its track, for the table, and are empty on the summed and unanswered tracks", () => {
    const endpoints = [
      group("kilocode/a", { answered: 6, attempts: 8, failures: 2 }),
      group("kilocode/b", { answered: 2, attempts: 2, failures: 0 }),
      group("groq/x", { answered: 4, attempts: 4, failures: 0 }),
    ];
    const layout = layoutFlow(20, byProvider(endpoints), "traffic");
    const kilo = layout.tracks.find((t) => t.id === "kilocode");
    expect(kilo?.members.map((m) => m.group)).toEqual(["kilocode/a", "kilocode/b"]);
    expect([kilo?.answered, kilo?.attempts, kilo?.failures]).toEqual([8, 10, 2]);
    expect(layout.tracks.find((t) => t.kind === "unanswered")?.members).toEqual([]);
    const pool = Array.from({ length: 15 }, (_, i) => group(`p${i.toString().padStart(2, "0")}/m`, { answered: 10 - (i % 5) }));
    const many = layoutFlow(500, byProvider(pool), "traffic");
    expect(many.tracks.find((t) => t.kind === "others")?.members).toEqual([]);
  });
});

describe("the p90 on a track", () => {
  const lat = (p90: number | null) => ({ latency_ms: { p50: p90, p90, p99: p90 } });

  it("is carried from the group, exact for a target and none when the group has none", () => {
    const layout = layoutFlow(100, flowGroups([group("a", { answered: 60, ...lat(2100) }), group("b", { answered: 40, ...lat(null) })], "target"), "traffic");
    expect(layout.tracks.map((t) => [t.id, t.p90, t.p90Bound])).toEqual([["a", 2100, false], ["b", null, false]]);
  });

  it("is an upper bound for a provider, and for the summed others track the largest of what it sums", () => {
    const providers = flowGroups([group("p/a", { answered: 5, ...lat(800) }), group("p/b", { answered: 5, ...lat(1500) })], "provider");
    expect(layoutFlow(10, providers, "traffic").tracks[0]).toMatchObject({ id: "p", p90: 1500, p90Bound: true });
    const many = Array.from({ length: MAX_TRACKS + 2 }, (_, i) => group(`t${i.toString().padStart(2, "0")}`, { answered: 100 - i, ...lat(100 + i) }));
    const others = layoutFlow(1000, flowGroups(many, "target"), "traffic").tracks.find((t) => t.kind === "others");
    expect(others).toMatchObject({ p90: 100 + MAX_TRACKS + 1, p90Bound: true });
  });

  it("is none on the track for what nothing answered", () => {
    const layout = layoutFlow(100, flowGroups([group("a", { answered: 90, ...lat(500) })], "target"), "traffic");
    expect(layout.tracks.find((t) => t.kind === "unanswered")).toMatchObject({ p90: null, p90Bound: false });
  });
});

