import { describe, expect, it } from "vitest";
import type { Decision } from "./api/client";
import { decisionsFor, tookPart } from "./flow-decisions";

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
