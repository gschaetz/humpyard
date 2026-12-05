import { describe, expect, it } from "vitest";
import { DEFAULT_FLOW, parseFlow, serialiseFlow } from "./flow-query";

describe("the flow query in the fragment", () => {
  it("reads what it knows and defaults the rest", () => {
    expect(parseFlow("")).toEqual(DEFAULT_FLOW);
    expect(parseFlow("#view=flow&route=fast-thinker-public&key=alice&window=7d&perspective=failures&by=provider")).toEqual({
      route: "fast-thinker-public",
      key: "alice",
      window: "7d",
      perspective: "failures",
      by: "provider",
      pick: "",
    });
  });

  it("drops a value that is not on the list or does not match the pattern", () => {
    const hostile = [`a"b`, "a<b>", "<img src=x onerror=alert(1)>", "line\nbreak", "x".repeat(65), "a b", "a&b=c", ""];
    for (const value of hostile) {
      const q = parseFlow(`route=${encodeURIComponent(value)}&key=${encodeURIComponent(value)}`);
      expect(q.route).toBe("");
      expect(q.key).toBe("");
    }
    expect(parseFlow("window=forever").window).toBe("24h");
    expect(parseFlow("window=30d").window).toBe("24h");
    expect(parseFlow("perspective=cost").perspective).toBe("traffic");
    // The grouping is a fixed list too: anything else is the default, and nothing is repaired.
    for (const value of ["anything-else", "Provider", "providers", "", "<img src=x>", "provider&by=endpoint"]) {
      expect(parseFlow(`by=${encodeURIComponent(value)}`).by).toBe("target");
    }
  });

  it("ignores another view's parameters", () => {
    expect(parseFlow("view=flow&outcome=ok&since=24h&limit=200&zone=utc&request=req-1")).toEqual(DEFAULT_FLOW);
  });

  it("writes only what differs from the defaults, and reads back what it wrote", () => {
    expect(serialiseFlow(DEFAULT_FLOW)).toBe("view=flow");
    const query = { route: "deep-thinker-public", key: "bob", window: "1h", perspective: "failures", by: "endpoint", pick: "" } as const;
    const written = serialiseFlow(query);
    expect(written).toBe("view=flow&route=deep-thinker-public&key=bob&window=1h&perspective=failures&by=endpoint");
    expect(parseFlow(written)).toEqual(query);
  });

  it("reads a picked track by name, an endpoint with its slashes, and drops what does not fit", () => {
    expect(parseFlow("pick=oc-glm-5-3-flash").pick).toBe("oc-glm-5-3-flash");
    expect(parseFlow(`pick=${encodeURIComponent("kilocode/baidu/ernie-5.5-flash-preview:free")}`).pick).toBe("kilocode/baidu/ernie-5.5-flash-preview:free");
    const hostile = ["<img src=x onerror=alert(1)>", `a"b`, "a b", "x".repeat(65), "a//b", "/a", "a/", "a/b/c/d/e", "line\nbreak", "", "a&pick=b"];
    for (const value of hostile) expect(parseFlow(`pick=${encodeURIComponent(value)}`).pick).toBe("");
  });

  it("writes the pick only when there is one, and reads back what it wrote", () => {
    expect(serialiseFlow({ ...DEFAULT_FLOW, pick: "" })).toBe("view=flow");
    for (const pick of ["alpha", "kilocode/baidu/ernie-5.5-flash-preview:free"]) {
      const query = { ...DEFAULT_FLOW, by: "endpoint", pick } as const;
      expect(parseFlow(serialiseFlow(query))).toEqual(query);
    }
  });
});
