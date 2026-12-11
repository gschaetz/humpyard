import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, parseConfig, serialiseConfig } from "./config-query";

describe("the config query in the fragment", () => {
  it("reads what it knows and defaults the rest", () => {
    expect(parseConfig("")).toEqual(DEFAULT_CONFIG);
    expect(parseConfig("#view=config&q=kilocode&source=generated&zone=utc")).toEqual({ q: "kilocode", source: "generated", zone: "utc" });
  });

  it("drops a filter that is hostile or too long, and a source or zone not on the list", () => {
    for (const q of ["<img src=x onerror=alert(1)>", "a".repeat(65), `a"b`, "a&q=b", "line\nbreak", ""]) {
      expect(parseConfig(`q=${encodeURIComponent(q)}`).q).toBe("");
    }
    for (const source of ["Generated", "all", "<b>", "file&x=1", ""]) {
      expect(parseConfig(`source=${encodeURIComponent(source)}`).source).toBe("any");
    }
    expect(parseConfig("zone=Mars").zone).toBe("local");
  });

  it("keeps the characters a target or route name has, and the longest allowed filter", () => {
    expect(parseConfig(`q=${encodeURIComponent("tag:coding+min_ctx:32000")}`).q).toBe("tag:coding+min_ctx:32000");
    expect(parseConfig(`q=${encodeURIComponent("kilocode/baidu/ernie-5.5 free")}`).q).toBe("kilocode/baidu/ernie-5.5 free");
    expect(parseConfig(`q=${"a".repeat(64)}`).q).toHaveLength(64);
  });

  it("ignores another view's parameters", () => {
    expect(parseConfig("view=flow&route=fast&pick=x&window=7d&history=1&outcome=ok&since=24h")).toEqual(DEFAULT_CONFIG);
  });

  it("writes only what differs from the defaults, and reads back what it wrote", () => {
    expect(serialiseConfig(DEFAULT_CONFIG)).toBe("view=config");
    for (const query of [{ q: "kilo", source: "any", zone: "local" }, { q: "", source: "override", zone: "local" }, { q: "a b", source: "file", zone: "utc" }] as const) {
      expect(parseConfig(serialiseConfig(query))).toEqual(query);
    }
  });
});
