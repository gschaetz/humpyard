import { describe, expect, it } from "vitest";
import type { ConfigEdit } from "./api/client";
import { toToml, tomlString } from "./config-export";

/** Every line of the text is blank, a comment, a section header or a key with a string, number or list of strings: nothing else can sneak in. */
const STR = String.raw`"(?:[^"\\\n]|\\["\\nrt]|\\u[0-9A-F]{4})*"`;
const LINE = new RegExp(String.raw`^(?:|#[^\n]*|\[[a-z]+(?:\.${STR})*\]|[a-z]+ = (?:${STR}|-?\d+(?:\.\d+)?|\[(?:${STR}(?:, ${STR})*)?\]))$`);
const wellFormed = (text: string) => text.split("\n").slice(0, -1).every((l) => LINE.test(l));
/** Comments end at the line end, so a comment must be one line: no raw newline or separator may appear inside the text of any line. */
const SEPARATORS = [0x0d, 0x85, 0x2028, 0x2029].map((c) => String.fromCharCode(c));
const oneLineEach = (text: string) => !SEPARATORS.some((c) => text.includes(c));

describe("the text of a change", () => {
  it("writes a route's whole list under its quoted section", () => {
    const text = toToml([{ op: "set", path: ["routes", "fast", "targets"], value: ["a", "b", "gamma"] }], "fp1");
    expect(text).toContain('[routes."fast"]\ntargets = ["a", "b", "gamma"]');
    expect(text).toContain("fingerprint fp1");
    expect(text).toContain("The gateway's file has not been changed.");
    expect(wellFormed(text)).toBe(true);
  });

  it("groups a target's strengths and quality under one section, with a float for a whole quality", () => {
    const edits: ConfigEdit[] = [
      { op: "set", path: ["targets", "alpha", "strengths"], value: ["big", "free"] },
      { op: "set", path: ["targets", "alpha", "quality"], value: 1 },
    ];
    const text = toToml(edits, "fp1");
    expect(text).toContain('[targets."alpha"]\nstrengths = ["big", "free"]\nquality = 1.0');
    expect(text.match(/\[targets\./g)).toHaveLength(1);
    expect(toToml([{ op: "set", path: ["targets", "a", "quality"], value: 0.85 }], "fp")).toContain("quality = 0.85");
    expect(wellFormed(text)).toBe(true);
  });

  it("says in a comment what to delete, for a key and for a whole section", () => {
    const text = toToml([{ op: "remove", path: ["targets", "alpha", "quality"] }, { op: "remove_table", path: ["targets", "beta"] }], "fp1");
    expect(text).toContain('[targets."alpha"]\n# delete the key "quality" from this section');
    expect(text).toContain('# delete the section [targets."beta"]');
    expect(wellFormed(text)).toBe(true);
  });

  it("escapes a hostile name so it cannot end a string, start a line or open a section", () => {
    const ch = (c: number) => String.fromCharCode(c);
    const hostile = ['a"]\n[routes."x', "back\\slash", "tab\there", `line${ch(0x2028)}sep`, "cr\rlf", `nul${ch(0)}x`, `del${ch(0x7f)}x`, `bom${ch(0xfeff)}x`, `c1${ch(0x85)}x`, "emoji 😀 é"];
    for (const name of hostile) {
      const text = toToml([
        { op: "set", path: ["routes", name, "targets"], value: [name, "ok"] },
        { op: "set", path: ["targets", name, "strengths"], value: [name] },
        { op: "remove", path: ["targets", name, "quality"] },
        { op: "remove_table", path: ["targets", name] },
      ], "fp1");
      expect(wellFormed(text), JSON.stringify(name)).toBe(true);
      expect(oneLineEach(text), JSON.stringify(name)).toBe(true);
      // Only the sections the edits name: the injected "[routes." never starts a line of its own.
      const headers = text.split("\n").filter((l) => l.startsWith("["));
      expect(headers).toHaveLength(2);
    }
  });

  it("does not trust a fingerprint it is given", () => {
    expect(toToml([], "bad\nfingerprint")).toContain("fingerprint unknown");
    expect(toToml([], "d3c08bf388e3")).toContain("fingerprint d3c08bf388e3");
  });

  it("names an edit it has no text for in a comment, not as data", () => {
    const text = toToml([{ op: "add_table", path: ["targets", "x\ny"], value: {} }], "fp1");
    expect(text).toContain("# (an edit of kind");
    expect(oneLineEach(text)).toBe(true);
    expect(text.split("\n").filter((l) => !l.startsWith("#") && l !== "")).toEqual([]);
  });

  it("escapes control characters in a single string", () => {
    expect(tomlString('a"b\\c\nd')).toBe('"a\\"b\\\\c\\nd"');
    expect(tomlString(String.fromCharCode(1))).toBe('"\\u0001"');
  });
});
