/**
 * The draft's typed edits as TOML text for the reader to put into their own configuration. Nothing here is sent anywhere. Every
 * name and value that came from the gateway is written as a quoted, escaped string (or a number the page parsed), and section
 * names are always quoted keys, so a name cannot end a string, start a line or open a section when the text is pasted.
 */
import type { ConfigEdit } from "./api/client";

/** A TOML basic string: quotes, backslashes and every control or line-separating character escaped. */
export function tomlString(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f) || code === 0x2028 || code === 0x2029 || code === 0xfeff) {
      out += `\\u${code.toString(16).toUpperCase().padStart(4, "0")}`;
    } else out += ch;
  }
  return `"${out}"`;
}

/** A number as TOML, with a decimal point so a whole quality (0 or 1) is read as a float. */
function tomlNumber(n: number): string {
  if (!Number.isFinite(n)) return "0.0";
  return Number.isInteger(n) ? `${n.toString()}.0` : n.toString();
}

function tomlValue(value: unknown): string {
  if (typeof value === "number") return tomlNumber(value);
  if (typeof value === "string") return tomlString(value);
  if (Array.isArray(value)) return `[${value.map(tomlValue).join(", ")}]`;
  return tomlString("(unsupported value)");
}

const asText = (part: string | number): string => (typeof part === "number" ? part.toString() : part);

/** `[targets."alpha"]`: the section header for a path of names, each after the first as a quoted key. */
function header(names: readonly string[]): string {
  const [first, ...rest] = names;
  return `[${[first ?? "", ...rest.map(tomlString)].join(".")}]`;
}

const SAFE_FINGERPRINT = /^[A-Za-z0-9:_-]{1,128}$/;

/**
 * The text for `edits`, made against `fingerprint`: one block per section with the keys to set, and a comment for each key or
 * section to delete (the page cannot say where in the reader's source a deletion belongs, only what to delete).
 */
export function toToml(edits: readonly ConfigEdit[], fingerprint: string): string {
  const blocks = new Map<string, string[]>();
  const order: string[] = [];
  const add = (head: string, line: string) => {
    if (!blocks.has(head)) { blocks.set(head, []); order.push(head); }
    blocks.get(head)?.push(line);
  };
  const loose: string[] = [];
  for (const e of edits) {
    const path = e.path.map(asText);
    const last = path.at(-1) ?? "";
    const table = path.slice(0, -1);
    if (e.op === "set") {
      add(header(table), `${last} = ${tomlValue(e.value)}`);
    } else if (e.op === "remove") {
      add(header(table), `# delete the key ${tomlString(last)} from this section`);
    } else if (e.op === "remove_table") {
      loose.push(`# delete the section ${header(path)}`);
    } else {
      loose.push(`# (an edit of kind ${tomlString(e.op)} on ${tomlString(path.join("."))} has no text form here)`);
    }
  }
  const finger = SAFE_FINGERPRINT.test(fingerprint) ? fingerprint : "unknown";
  const lines = [
    "# Changes to make in your humpyard configuration source.",
    `# Made against the configuration with fingerprint ${finger}. The gateway's file has not been changed.`,
  ];
  for (const head of order) lines.push("", head, ...(blocks.get(head) ?? []));
  if (loose.length > 0) lines.push("", ...loose);
  return `${lines.join("\n")}\n`;
}
