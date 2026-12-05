import { describe, expect, it } from "vitest";
import { group } from "./fixtures";
import { byProvider, flowGroups, modelOf, providerOf } from "./flow-group";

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
