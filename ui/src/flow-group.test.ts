import { describe, expect, it } from "vitest";
import { group } from "./fixtures";
import { byProvider, flowGroups, highest, modelOf, providerOf } from "./flow-group";

describe("the provider of an endpoint", () => {
  it("is what comes before the first slash, so a model id that contains one stays whole", () => {
    expect(providerOf("kilocode/baidu/ernie-5.5-flash-preview:free")).toBe("kilocode");
    expect(modelOf("kilocode/baidu/ernie-5.5-flash-preview:free")).toBe("baidu/ernie-5.5-flash-preview:free");
    expect(providerOf("codestral/codestral-latest")).toBe("codestral");
    expect(modelOf("codestral/codestral-latest")).toBe("codestral-latest");
  });

  it("is the whole name when there is no slash", () => {
    expect(providerOf("lonely")).toBe("lonely");
    expect(modelOf("lonely")).toBe("lonely");
    expect(providerOf("")).toBe("");
  });
});

describe("summing endpoints into providers", () => {
  const endpoints = [
    group("kilocode/a:free", { requests: 5, answered: 0, attempts: 5, failures: 5 }),
    group("kilocode/b/c:free", { requests: 5, answered: 0, attempts: 5, failures: 5 }),
    group("groq/qwen", { requests: 7, answered: 4, attempts: 11, failures: 7 }),
  ];

  it("adds the answers, attempts and failures of a provider's endpoints", () => {
    const providers = byProvider(endpoints);
    const kilo = providers.find((p) => p.group === "kilocode");
    expect([kilo?.answered, kilo?.attempts, kilo?.failures]).toEqual([0, 10, 10]);
    const groq = providers.find((p) => p.group === "groq");
    expect([groq?.answered, groq?.attempts, groq?.failures]).toEqual([4, 11, 7]);
  });

  it("never sums the request counts, which count a request once per group it touched", () => {
    for (const provider of byProvider(endpoints)) expect(Object.keys(provider)).not.toContain("requests");
  });

  it("keeps every endpoint as a member, widest first, and the members add up to the provider", () => {
    const kilo = byProvider(endpoints).find((p) => p.group === "kilocode");
    expect(kilo?.members?.map((m) => m.group)).toEqual(["kilocode/a:free", "kilocode/b/c:free"]);
    const sum = (key: "answered" | "attempts" | "failures") => (kilo?.members ?? []).reduce((s, m) => s + m[key], 0);
    expect([sum("answered"), sum("attempts"), sum("failures")]).toEqual([kilo?.answered, kilo?.attempts, kilo?.failures]);
  });

  it("makes one provider of seventeen dead endpoints", () => {
    const dead = Array.from({ length: 17 }, (_, i) => group(`kilocode/model-${i.toString()}`, { attempts: 5, failures: 5, answered: 0 }));
    const providers = byProvider(dead);
    expect(providers).toHaveLength(1);
    expect([providers[0]?.group, providers[0]?.attempts, providers[0]?.failures, providers[0]?.members?.length]).toEqual(["kilocode", 85, 85, 17]);
  });

  it("treats an endpoint with no slash as its own provider", () => {
    expect(byProvider([group("odd", { attempts: 2, failures: 0, answered: 2 })]).map((p) => p.group)).toEqual(["odd"]);
  });
});

describe("the groups for a grouping", () => {
  const stats = [group("t1", { answered: 3 }), group("p/m", { answered: 2 })];
  it("passes targets and endpoints through unchanged and sums only for the provider grouping", () => {
    expect(flowGroups(stats, "target").map((g) => g.group)).toEqual(["t1", "p/m"]);
    expect(flowGroups(stats, "endpoint").map((g) => g.group)).toEqual(["t1", "p/m"]);
    expect(flowGroups(stats, "provider").map((g) => g.group).sort()).toEqual(["p", "t1"]);
  });
});

describe("the p90 time to answer", () => {
  const lat = (p90: number | null) => ({ latency_ms: { p50: p90, p90, p99: p90 } });

  it("is the gateway's own figure for a target or an endpoint, flagged as exact", () => {
    const [one] = flowGroups([group("alpha", lat(2100))], "target");
    expect([one?.p90, one?.p90Bound]).toEqual([2100, false]);
    expect(flowGroups([group("a/b", lat(null))], "endpoint")[0]?.p90).toBeNull();
  });

  it("is, for a provider, the highest of its endpoints' p90, flagged as an upper bound, never a sum or an average", () => {
    const [p] = byProvider([group("p/a", lat(900)), group("p/b", lat(3000)), group("p/c", lat(1200))]);
    expect([p?.p90, p?.p90Bound]).toEqual([3000, true]);
    expect(p?.members?.map((m) => m.p90)).toEqual(expect.arrayContaining([900, 3000, 1200]));
  });

  it("ignores an endpoint with no figure, and is none when no endpoint has one", () => {
    expect(byProvider([group("p/a", lat(null)), group("p/b", lat(700))])[0]?.p90).toBe(700);
    const none = byProvider([group("p/a", lat(null)), group("p/b", lat(null))])[0];
    expect([none?.p90, none?.p90Bound]).toEqual([null, true]);
  });

  it("is the largest of what exists, which is what a union's p90 is at most", () => {
    expect(highest([null, undefined, 5, 9, 2])).toBe(9);
    expect(highest([])).toBeNull();
    expect(highest([null, undefined])).toBeNull();
  });
});

