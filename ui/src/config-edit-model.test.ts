import { describe, expect, it } from "vitest";
import { addIntent, describe as words, dropIntent, explainRefusal, parseQuality, parseStrengths, pendingForRoute, pendingForTarget, routesListing, toEdits, type Intent } from "./config-edit-model";
import { readConfig } from "./config-model";

const model = readConfig({
  targets: { a: { source: "file" }, b: { source: "file" }, c: { source: "file" } },
  routes: { fast: { type: "fallback", source: "file", targets: ["a", "b"] }, deep: { type: "fallback", source: "file", targets: ["c"] } },
});

describe("the draft's intents", () => {
  it("are written in plain words", () => {
    expect(words({ kind: "add_target", route: "fast", target: "c" })).toBe("Add c to route fast");
    expect(words({ kind: "remove_target", route: "fast", target: "a" })).toBe("Remove a from route fast");
    expect(words({ kind: "strengths", target: "a", strengths: ["big", "free"] })).toBe("Set the strengths of a to big, free");
    expect(words({ kind: "strengths", target: "a", strengths: [] })).toBe("Give a no strengths");
    expect(words({ kind: "quality", target: "a", quality: 0.8 })).toBe("Set the quality of a to 0.8");
    expect(words({ kind: "quality", target: "a", quality: null })).toBe("Clear the quality of a");
    expect(words({ kind: "remove_definition", target: "a" })).toBe("Remove the target a from the file");
  });
});

describe("what was typed", () => {
  it("reads strengths separated by commas or spaces, without repeats", () => {
    expect(parseStrengths("big, free  big")).toEqual({ ok: true, strengths: ["big", "free"] });
    expect(parseStrengths("")).toEqual({ ok: true, strengths: [] });
  });
  it("refuses a strength outside the gateway's form, and more than eight", () => {
    expect(parseStrengths("Big").ok).toBe(false);
    expect(parseStrengths("a/b").ok).toBe(false);
    expect(parseStrengths("x".repeat(33)).ok).toBe(false);
    expect(parseStrengths("a b c d e f g h i").ok).toBe(false);
  });
  it("reads a quality from 0 to 1, and an empty text as clearing it", () => {
    expect(parseQuality("0.8")).toEqual({ ok: true, quality: 0.8 });
    expect(parseQuality(" ")).toEqual({ ok: true, quality: null });
    for (const bad of ["1.2", "-0.1", "abc", "NaN"]) expect(parseQuality(bad).ok).toBe(false);
  });
});

describe("adding to the draft", () => {
  it("lets the last strengths, quality or removal of a target win", () => {
    let d: Intent[] = [];
    d = addIntent(d, { kind: "quality", target: "a", quality: 0.5 });
    d = addIntent(d, { kind: "quality", target: "a", quality: 0.9 });
    d = addIntent(d, { kind: "quality", target: "b", quality: 0.1 });
    expect(d).toEqual([{ kind: "quality", target: "a", quality: 0.9 }, { kind: "quality", target: "b", quality: 0.1 }]);
  });
  it("cancels an addition with the removal of the same target, and does not repeat a line", () => {
    let d = addIntent([], { kind: "add_target", route: "fast", target: "c" });
    d = addIntent(d, { kind: "add_target", route: "fast", target: "c" });
    expect(d).toHaveLength(1);
    d = addIntent(d, { kind: "remove_target", route: "fast", target: "c" });
    expect(d).toEqual([]);
  });
});

describe("the edits for a draft", () => {
  it("replaces a route's list whole, once, from the list the page read", () => {
    const edits = toEdits([{ kind: "add_target", route: "fast", target: "c" }, { kind: "remove_target", route: "fast", target: "a" }], model);
    expect(edits).toEqual([{ op: "set", path: ["routes", "fast", "targets"], value: ["b", "c"] }]);
  });
  it("makes no edit for a line that nets out to the list as it was", () => {
    expect(toEdits([{ kind: "remove_target", route: "fast", target: "zzz" }], model)).toEqual([]);
  });
  it("sets, and removes when empty or cleared, a target's strengths and quality", () => {
    const edits = toEdits(
      [
        { kind: "strengths", target: "a", strengths: ["big"] },
        { kind: "strengths", target: "b", strengths: [] },
        { kind: "quality", target: "a", quality: 0.8 },
        { kind: "quality", target: "b", quality: null },
      ],
      model,
    );
    expect(edits).toEqual([
      { op: "set", path: ["targets", "a", "strengths"], value: ["big"] },
      { op: "remove", path: ["targets", "b", "strengths"] },
      { op: "set", path: ["targets", "a", "quality"], value: 0.8 },
      { op: "remove", path: ["targets", "b", "quality"] },
    ]);
  });
  it("removes a target last, and drops that target's own setting edits", () => {
    const edits = toEdits([{ kind: "remove_definition", target: "a" }, { kind: "quality", target: "a", quality: 0.2 }, { kind: "quality", target: "b", quality: 0.3 }], model);
    expect(edits).toEqual([{ op: "set", path: ["targets", "b", "quality"], value: 0.3 }, { op: "remove_table", path: ["targets", "a"] }]);
  });
});

describe("the draft's lines for a route or a target", () => {
  const rm: Intent = { kind: "remove_target", route: "fast", target: "alpha" };
  const add: Intent = { kind: "add_target", route: "fast", target: "gamma" };
  const q: Intent = { kind: "quality", target: "alpha", quality: 0.9 };
  const other: Intent = { kind: "remove_target", route: "slow", target: "alpha" };
  it("finds a route's removals and additions and not another route's", () => {
    const r = pendingForRoute([rm, add, other], "fast");
    expect([...r.removed.keys()]).toEqual(["alpha"]);
    expect([...r.added.keys()]).toEqual(["gamma"]);
  });
  it("finds a target's own settings and not its route lines", () => {
    expect(pendingForTarget([rm, q], "alpha")).toEqual([q]);
  });
  it("drops only that line", () => {
    expect(dropIntent([rm, add, q], add)).toEqual([rm, q]);
  });
});

describe("removing a target from the file", () => {
  const cm = readConfig({
    targets: { a: { source: "file" }, b: { source: "file" }, c: { source: "file" } },
    routes: {
      fast: { type: "fallback", source: "file", targets: ["a", "b"] },
      slow: { type: "fallback", source: "file", targets: ["a"] },
      deep: { type: "fallback", source: "file", targets: ["c"] },
      pooled: { type: "fastest", source: "file", resolved: { members: ["a", "c"], left_out: [] } },
    },
  });
  const rd: Intent = { kind: "remove_definition", target: "a" };
  const fromFast: Intent = { kind: "remove_target", route: "fast", target: "a", with: "a" };
  const fromSlow: Intent = { kind: "remove_target", route: "slow", target: "a", with: "a" };

  it("finds the routes that list a target, apart from the pool routes that follow strengths", () => {
    expect(routesListing(cm, "a")).toEqual({ own: ["fast", "slow"], pool: ["pooled"] });
    expect(routesListing(cm, "zzz")).toEqual({ own: [], pool: [] });
  });
  it("adds its removal from each route that lists it, and makes one edit per route", () => {
    const d = addIntent([], rd, cm);
    expect(d).toEqual([rd, fromFast, fromSlow]);
    expect(toEdits(d, cm)).toEqual([
      { op: "set", path: ["routes", "fast", "targets"], value: ["b"] },
      { op: "set", path: ["routes", "slow", "targets"], value: [] },
      { op: "remove_table", path: ["targets", "a"] },
    ]);
  });
  it("adds nothing for the routes without the model, as before", () => {
    expect(addIntent([], rd)).toEqual([rd]);
  });
  it("does not repeat a line the reader already chose, and keeps it theirs when the removal is undone", () => {
    const mine: Intent = { kind: "remove_target", route: "fast", target: "a" };
    const d = addIntent([mine], rd, cm);
    expect(d).toEqual([mine, rd, fromSlow]);
    expect(dropIntent(d, rd)).toEqual([mine]);
  });
  it("undoing the removal takes its lines and nothing else", () => {
    const other: Intent = { kind: "remove_target", route: "deep", target: "c" };
    const d = addIntent([other], rd, cm);
    expect(dropIntent(d, d.find((x) => x.kind === "remove_definition") as Intent)).toEqual([other]);
  });
  it("makes a line the reader chooses afterwards their own", () => {
    const d = addIntent(addIntent([], rd, cm), { kind: "remove_target", route: "fast", target: "a" }, cm);
    expect(dropIntent(d, rd)).toEqual([{ kind: "remove_target", route: "fast", target: "a" }]);
  });
  it("cancels an addition of the same target to a route instead of removing it twice", () => {
    const d = addIntent([{ kind: "add_target", route: "deep", target: "a" }], rd, cm);
    expect(d.some((x) => x.kind === "add_target")).toBe(true);
    expect(d.flatMap((x) => (x.kind === "remove_target" ? [x.route] : []))).toEqual(["fast", "slow"]);
  });
  it("says in words that a line was added by the removal", () => {
    expect(words(fromFast)).toBe("Remove a from route fast, because it is removed from the file");
  });
});

describe("explaining a refusal from the draft", () => {
  const em = readConfig({
    targets: { "free-fast": { source: "file" }, other: { source: "file" } },
    routes: {
      cheap: { type: "fallback", source: "file", targets: ["free-fast", "other"] },
      auto: { type: "fallback", source: "file", targets: ["free-fast"] },
      deep: { type: "fallback", source: "file", targets: ["other"] },
    },
  });
  const rd: Intent = { kind: "remove_definition", target: "free-fast" };
  const message = "invalid config: route `auto` names unknown target `free-fast`";

  it("says every route that still lists a target the draft removes from the file, not only the one the gateway named", () => {
    const r = explainRefusal(message, [rd], em);
    expect(r.lines.map((l) => l.text)).toEqual([
      "free-fast is still listed in route auto, and the draft removes it from the file.",
      "free-fast is still listed in route cheap, and the draft removes it from the file.",
    ]);
    expect(r.lines[0]?.fix).toEqual({ label: "Remove free-fast from route auto", intent: { kind: "remove_target", route: "auto", target: "free-fast", with: "free-fast" } });
    expect(r.causes).toEqual([rd]);
  });
  it("does not name a route the draft already takes it out of", () => {
    const r = explainRefusal(message, [rd, { kind: "remove_target", route: "cheap", target: "free-fast" }], em);
    expect(r.lines.map((l) => l.text)).toEqual(["free-fast is still listed in route auto, and the draft removes it from the file."]);
  });
  it("adds the draft's own line for a name it touches, and nothing for a name it does not", () => {
    const q: Intent = { kind: "quality", target: "other", quality: 0.4 };
    expect(explainRefusal("route `deep` has no target", [{ kind: "add_target", route: "deep", target: "other" }, q], em)).toEqual({
      lines: [{ text: "The draft has: Add other to route deep.", fix: null }],
      causes: [{ kind: "add_target", route: "deep", target: "other" }],
    });
    expect(explainRefusal("route `zzz` has no target `yyy`", [rd, q], em)).toEqual({ lines: [], causes: [] });
    expect(explainRefusal("a message with no names", [rd], em)).toEqual({ lines: [], causes: [] });
  });
  it("uses only names in backticks, exactly", () => {
    expect(explainRefusal("route auto names unknown target free-fast", [rd], em).lines).toEqual([]);
    expect(explainRefusal("`free-fast ` and `Free-fast`", [rd], em).lines).toEqual([]);
  });
});
