import { describe, expect, it } from "vitest";
import { firstClick, pressed, sortRows, type Figures } from "./flow-sort";

const row = (name: string, over: Partial<Figures> = {}): Figures => ({ name, answered: 0, share: 0, attempts: 0, failures: 0, rate: 0, p90: 0, ...over });
const rows = [
  row("b", { answered: 10, attempts: 20, failures: 10, rate: 0.5, share: 0.1, p90: 900 }),
  row("a", { answered: 30, attempts: 30, failures: 0, rate: 0, share: 0.3, p90: 3000 }),
  row("c", { answered: 20, attempts: 40, failures: 20, rate: 0.5, share: 0.2, p90: 1500 }),
  row("none", { answered: null, attempts: null, failures: null, rate: null, share: 0.4, p90: null }),
];
const names = (sorted: Figures[]) => sorted.map((r) => r.name);
const same = (r: Figures) => r;

describe("sorting the Flow table's rows", () => {
  it("leaves the rows as given when there is no sort, and never changes its input", () => {
    const before = names(rows);
    expect(names(sortRows(rows, same, null))).toEqual(before);
    sortRows(rows, same, { by: "answered", descending: true });
    expect(names(rows)).toEqual(before);
  });

  it("sorts by each column both ways, ties by name", () => {
    expect(names(sortRows(rows, same, { by: "name", descending: false }))).toEqual(["a", "b", "c", "none"]);
    expect(names(sortRows(rows, same, { by: "name", descending: true }))).toEqual(["none", "c", "b", "a"]);
    expect(names(sortRows(rows, same, { by: "answered", descending: true }))).toEqual(["a", "c", "b", "none"]);
    expect(names(sortRows(rows, same, { by: "attempts", descending: false }))).toEqual(["b", "a", "c", "none"]);
    expect(names(sortRows(rows, same, { by: "failures", descending: true }))).toEqual(["c", "b", "a", "none"]);
    expect(names(sortRows(rows, same, { by: "share", descending: true }))).toEqual(["none", "a", "c", "b"]);
    // b and c both fail half their attempts: the tie is broken by name, in both directions of the column.
    expect(names(sortRows(rows, same, { by: "rate", descending: true }))).toEqual(["b", "c", "a", "none"]);
    expect(names(sortRows(rows, same, { by: "rate", descending: false }))).toEqual(["a", "b", "c", "none"]);
  });

  it("sorts by p90 both ways, the row with none last either way, and a first press runs largest first", () => {
    expect(names(sortRows(rows, same, { by: "p90", descending: true }))).toEqual(["a", "c", "b", "none"]);
    expect(names(sortRows(rows, same, { by: "p90", descending: false }))).toEqual(["b", "c", "a", "none"]);
    expect(firstClick("p90")).toEqual({ by: "p90", descending: true });
  });

  it("puts a row with no figure last whichever way the column runs", () => {
    for (const descending of [true, false]) {
      expect(names(sortRows(rows, same, { by: "attempts", descending })).at(-1)).toBe("none");
    }
  });

  it("starts a column the way a reader wants it and reverses it on the next press", () => {
    expect(firstClick("name")).toEqual({ by: "name", descending: false });
    expect(firstClick("failures")).toEqual({ by: "failures", descending: true });
    const once = pressed(null, "rate");
    expect(once).toEqual({ by: "rate", descending: true });
    expect(pressed(once, "rate")).toEqual({ by: "rate", descending: false });
    expect(pressed(once, "name")).toEqual({ by: "name", descending: false });
  });
});
