import { describe, expect, it } from "vitest";
import type { Decision } from "./api/client";
import { decisionsFor, failuresOf, pickKind, tookPart } from "./flow-decisions";

type Attempt = { target: string; provider: string; model: string; outcome: string };
function decision(id: string, served: { target: string; provider: string } | null, attempts: Attempt[]): Decision {
  return { request_id: id, ts_ms: 0, key: "k", route: "r", outcome: "ok", status: 200, request: {}, attempts, served: served ?? {} } as unknown as Decision;
}

const answered = decision("a", { target: "t1", provider: "kilocode" }, [{ target: "t1", provider: "kilocode", model: "m1", outcome: "ok" }]);
const failedThenServed = decision("b", { target: "t2", provider: "groq" }, [
  { target: "t1", provider: "kilocode", model: "baidu/ernie-5.5", outcome: "upstream_error" },
  { target: "t2", provider: "groq", model: "g1", outcome: "ok" },
]);
const attemptedOnly = decision("c", null, [{ target: "t3", provider: "kilocode-eu", model: "m1", outcome: "timeout" }]);
const none = decision("d", null, []);
const all = [answered, failedThenServed, attemptedOnly, none];

describe("which decisions a track took part in", () => {
  it("matches a target that served or was attempted, newest first as given", () => {
    expect(decisionsFor(all, "target", "t1").map((d) => d.request_id)).toEqual(["a", "b"]);
    expect(decisionsFor(all, "target", "t2").map((d) => d.request_id)).toEqual(["b"]);
    expect(decisionsFor(all, "target", "t3").map((d) => d.request_id)).toEqual(["c"]);
  });

  it("matches a provider by its whole name, not a prefix of another provider's", () => {
    expect(decisionsFor(all, "provider", "kilocode").map((d) => d.request_id)).toEqual(["a", "b"]);
    expect(decisionsFor(all, "provider", "kilocode-eu").map((d) => d.request_id)).toEqual(["c"]);
    expect(decisionsFor(all, "provider", "kilo")).toEqual([]);
  });

  it("matches an endpoint as provider/model, a model id with a slash included", () => {
    expect(decisionsFor(all, "endpoint", "kilocode/m1").map((d) => d.request_id)).toEqual(["a"]);
    expect(decisionsFor(all, "endpoint", "kilocode/baidu/ernie-5.5").map((d) => d.request_id)).toEqual(["b"]);
    expect(decisionsFor(all, "endpoint", "kilocode/baidu")).toEqual([]);
  });

  it("matches nothing for a decision with no attempts and no served record, and never throws on odd shapes", () => {
    expect(tookPart(none, "target", "t1")).toBe(false);
    const odd = { ...none, attempts: "nope", served: null } as unknown as Decision;
    expect(tookPart(odd, "provider", "kilocode")).toBe(false);
    const mixed = { ...none, attempts: [null, 3, { target: "t1" }] } as unknown as Decision;
    expect(tookPart(mixed, "target", "t1")).toBe(true);
  });
});

describe("what a pick names", () => {
  it("is what the grouping says, except that under Provider a slash makes it an endpoint", () => {
    expect(pickKind("target", "t1")).toBe("target");
    expect(pickKind("endpoint", "kilocode/m1")).toBe("endpoint");
    expect(pickKind("provider", "kilocode")).toBe("provider");
    expect(pickKind("provider", "kilocode/baidu/ernie")).toBe("endpoint");
    expect(pickKind("target", "has/slash")).toBe("target");
  });

  it("matches an endpoint under Provider on attempts, leaving the provider's other endpoints out", () => {
    expect(decisionsFor(all, "provider", "kilocode/m1").map((d) => d.request_id)).toEqual(["a"]);
    expect(decisionsFor(all, "provider", "kilocode/baidu/ernie-5.5").map((d) => d.request_id)).toEqual(["b"]);
  });
});

describe("why the attempts on a track failed", () => {
  const failed = (target: string, provider: string, model: string, outcome: string, message?: string): Attempt & { message?: string } => ({ target, provider, model, outcome, ...(message === undefined ? {} : { message }) });

  it("writes the outcome and message of each failed attempt on the track, and skips what succeeded", () => {
    const d = decision("x", { target: "t2", provider: "groq" }, [
      failed("t1", "kilocode", "m1", "upstream_error", "404: model does not exist"),
      failed("t1", "kilocode", "m1", "timeout"),
      failed("t2", "groq", "g1", "ok"),
    ]);
    expect(failuresOf(d, "target", "t1")).toEqual(["upstream_error: 404: model does not exist", "timeout"]);
    expect(failuresOf(d, "target", "t2")).toEqual([]);
    expect(failuresOf(d, "provider", "kilocode")).toHaveLength(2);
  });

  it("keeps another track's failures out, and reads an endpoint pick under Provider", () => {
    const d = decision("x", null, [
      failed("t1", "kilocode", "a", "upstream_error", "one"),
      failed("t2", "kilocode", "b", "upstream_error", "two"),
    ]);
    expect(failuresOf(d, "target", "t2")).toEqual(["upstream_error: two"]);
    expect(failuresOf(d, "provider", "kilocode/a")).toEqual(["upstream_error: one"]);
    expect(failuresOf(d, "endpoint", "kilocode/b")).toEqual(["upstream_error: two"]);
  });

  it("names a failure with no outcome, and never throws on odd shapes", () => {
    const odd = { ...none, attempts: [null, 3, { target: "t1" }, { target: "t1", outcome: 7, message: 9 }] } as unknown as Decision;
    expect(failuresOf(odd, "target", "t1")).toEqual(["failed", "failed"]);
    expect(failuresOf({ ...none, attempts: "nope" } as unknown as Decision, "target", "t1")).toEqual([]);
  });
});

