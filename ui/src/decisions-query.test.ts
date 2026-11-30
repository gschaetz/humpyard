import { describe, expect, it } from "vitest";
import { DEFAULT_DECISIONS, parseDecisions, parseQuotaZone, serialiseDecisions } from "./decisions-query";

describe("the decisions query in the fragment", () => {
  it("reads what it knows and defaults the rest", () => {
    expect(parseDecisions("")).toEqual(DEFAULT_DECISIONS);
    expect(parseDecisions("#route=fast&outcome=rate_limited&key=alice&since=24h&request=req-1&limit=200&zone=utc")).toEqual({
      route: "fast",
      outcome: "rate_limited",
      key: "alice",
      since: "24h",
      request: "req-1",
      limit: 200,
      zone: "utc",
    });
  });

  it("drops a value that is not on the list or does not match the pattern", () => {
    const hostile = [`a"b`, "a<b>", "line\nbreak", "x".repeat(65), "a b", ""];
    for (const value of hostile) {
      const q = parseDecisions(`route=${encodeURIComponent(value)}&key=${encodeURIComponent(value)}&request=${encodeURIComponent(value)}`);
      expect(q.route).toBe("");
      expect(q.key).toBe("");
      expect(q.request).toBe("");
    }
    expect(parseDecisions("outcome=drop table").outcome).toBe("");
    expect(parseDecisions("since=forever").since).toBe("any");
    expect(parseDecisions("limit=5000").limit).toBe(50);
    expect(parseDecisions("limit=-1").limit).toBe(50);
    expect(parseDecisions("zone=mars").zone).toBe("local");
  });

  it("accepts a name of exactly 64 characters", () => {
    expect(parseDecisions(`route=${"x".repeat(64)}`).route).toBe("x".repeat(64));
  });

  it("round-trips and leaves defaults out", () => {
    const q = parseDecisions("route=fast&since=7d&request=abc");
    expect(parseDecisions(serialiseDecisions(q))).toEqual(q);
    expect(serialiseDecisions(DEFAULT_DECISIONS)).toBe("view=decisions");
  });

  it("never holds a credential", () => {
    const text = serialiseDecisions(parseDecisions("route=fast&token=secret&authorization=Bearer%20x"));
    expect(text).not.toMatch(/token|secret|bearer|authorization/i);
  });

  it("reads the quota view's only parameter", () => {
    expect(parseQuotaZone("zone=utc")).toBe("utc");
    expect(parseQuotaZone("zone=other")).toBe("local");
    expect(parseQuotaZone("route=fast&outcome=ok")).toBe("local");
  });
});
