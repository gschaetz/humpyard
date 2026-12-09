import { describe, expect, it } from "vitest";
import { DEFAULT_OVERRIDES, parseOverrides, serialiseOverrides } from "./overrides-query";

describe("the overrides query in the fragment", () => {
  it("reads what it knows and defaults the rest", () => {
    expect(parseOverrides("")).toEqual(DEFAULT_OVERRIDES);
    expect(parseOverrides("#view=overrides&history=1&zone=utc")).toEqual({ history: true, zone: "utc" });
  });

  it("drops a value that is not on its list, and ignores another view's parameters", () => {
    for (const value of ["true", "yes", "2", "", "<img src=x>", "1&history=0", "on"]) {
      expect(parseOverrides(`history=${encodeURIComponent(value)}`).history).toBe(false);
    }
    expect(parseOverrides("zone=Europe/Paris").zone).toBe("local");
    expect(parseOverrides("zone=UTC").zone).toBe("local");
    expect(parseOverrides("view=flow&route=x&pick=y&outcome=ok&since=24h&window=7d")).toEqual(DEFAULT_OVERRIDES);
  });

  it("writes only what differs from the defaults, and reads back what it wrote", () => {
    expect(serialiseOverrides(DEFAULT_OVERRIDES)).toBe("view=overrides");
    for (const query of [{ history: true, zone: "local" }, { history: false, zone: "utc" }, { history: true, zone: "utc" }] as const) {
      expect(parseOverrides(serialiseOverrides(query))).toEqual(query);
    }
    expect(serialiseOverrides({ history: true, zone: "utc" })).toBe("view=overrides&history=1&zone=utc");
  });
});
