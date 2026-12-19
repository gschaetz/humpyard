/**
 * What the Config view's edit controls collect before anything is sent: a draft of intents in words, and the typed edits the
 * gateway's patch endpoint takes, worked out from them. Whether the result loads is the gateway's decision; this only checks
 * the shape of what the reader typed (a name from the loaded configuration, a number in range, a strength of the gateway's form).
 */
import type { ConfigEdit } from "./api/client";
import type { ConfigModel } from "./config-model";

export type Intent =
  | { kind: "add_target"; route: string; target: string }
  | { kind: "remove_target"; route: string; target: string }
  | { kind: "strengths"; target: string; strengths: string[] }
  | { kind: "quality"; target: string; quality: number | null }
  | { kind: "remove_definition"; target: string };

/** The most edits one request may carry (the gateway's limit). */
export const MAX_EDITS = 64;
/** The most strengths a target may have, and the form of each (docs/routing.md). */
export const MAX_STRENGTHS = 8;
const STRENGTH = /^[a-z0-9_-]{1,32}$/;

/** The intent in plain words, for the draft. */
export function describe(i: Intent): string {
  switch (i.kind) {
    case "add_target": return `Add ${i.target} to route ${i.route}`;
    case "remove_target": return `Remove ${i.target} from route ${i.route}`;
    case "strengths": return i.strengths.length === 0 ? `Give ${i.target} no strengths` : `Set the strengths of ${i.target} to ${i.strengths.join(", ")}`;
    case "quality": return i.quality === null ? `Clear the quality of ${i.target}` : `Set the quality of ${i.target} to ${i.quality.toString()}`;
    case "remove_definition": return `Remove the target ${i.target} from the file`;
  }
}

/** Reads what was typed as strengths: separated by commas or spaces, each of the gateway's form, no repeats; or why not. */
export function parseStrengths(text: string): { ok: true; strengths: string[] } | { ok: false; why: string } {
  const parts = text.split(/[\s,]+/).filter((p) => p !== "");
  const unique = [...new Set(parts)];
  const bad = unique.find((p) => !STRENGTH.test(p));
  if (bad !== undefined) return { ok: false, why: `"${bad.slice(0, 40)}" is not a strength: use 1 to 32 lowercase letters, digits, - or _.` };
  if (unique.length > MAX_STRENGTHS) return { ok: false, why: `A target has at most ${MAX_STRENGTHS.toString()} strengths.` };
  return { ok: true, strengths: unique };
}

/** Reads what was typed as a quality, 0 to 1; an empty text is no quality (it clears it). */
export function parseQuality(text: string): { ok: true; quality: number | null } | { ok: false; why: string } {
  const t = text.trim();
  if (t === "") return { ok: true, quality: null };
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 1) return { ok: false, why: "A quality is a number from 0 to 1." };
  return { ok: true, quality: n };
}

const sameTarget = (a: Intent, b: Intent): boolean => "target" in a && "target" in b && a.target === b.target;

/**
 * The draft with `intent` added. A second choice of the same thing replaces the first (the last strengths, quality or removal of
 * a target wins), and adding a target a route's draft removes (or the reverse) cancels both, so the draft never holds two lines
 * that contradict each other.
 */
export function addIntent(draft: readonly Intent[], intent: Intent): Intent[] {
  switch (intent.kind) {
    case "add_target":
    case "remove_target": {
      const opposite = intent.kind === "add_target" ? "remove_target" : "add_target";
      const cancels = draft.find((d) => d.kind === opposite && d.route === intent.route && d.target === intent.target);
      if (cancels !== undefined) return draft.filter((d) => d !== cancels);
      if (draft.some((d) => d.kind === intent.kind && d.route === intent.route && d.target === intent.target)) return [...draft];
      return [...draft, intent];
    }
    default:
      return [...draft.filter((d) => !(d.kind === intent.kind && sameTarget(d, intent))), intent];
  }
}

/**
 * The typed edits for the draft against the configuration the page read. A route's list is replaced whole (one edit per route,
 * from the list the page read with that route's additions and removals applied in order), so two lines on one route make one
 * edit and a line that nets out to the list as it was makes none. A removed target takes its own strengths and quality edits
 * with it.
 */
export function toEdits(draft: readonly Intent[], model: ConfigModel): ConfigEdit[] {
  const edits: ConfigEdit[] = [];
  const removed = new Set(draft.filter((d) => d.kind === "remove_definition").map((d) => d.target));

  const routes = new Set(draft.flatMap((d) => (d.kind === "add_target" || d.kind === "remove_target" ? [d.route] : [])));
  for (const name of routes) {
    const before = model.routes.find((r) => r.name === name)?.targets ?? [];
    let list = [...before];
    for (const d of draft) {
      if (d.kind === "add_target" && d.route === name && !list.includes(d.target)) list.push(d.target);
      if (d.kind === "remove_target" && d.route === name) list = list.filter((t) => t !== d.target);
    }
    if (list.length !== before.length || list.some((t, i) => t !== before[i])) edits.push({ op: "set", path: ["routes", name, "targets"], value: list });
  }
  for (const d of draft) {
    if (d.kind === "strengths" && !removed.has(d.target)) {
      edits.push(d.strengths.length === 0 ? { op: "remove", path: ["targets", d.target, "strengths"] } : { op: "set", path: ["targets", d.target, "strengths"], value: d.strengths });
    } else if (d.kind === "quality" && !removed.has(d.target)) {
      edits.push(d.quality === null ? { op: "remove", path: ["targets", d.target, "quality"] } : { op: "set", path: ["targets", d.target, "quality"], value: d.quality });
    }
  }
  for (const name of removed) edits.push({ op: "remove_table", path: ["targets", name] });
  return edits;
}

/** The draft's lines about one route's list: the targets it will lose and the ones it will gain, each with the line that says so. */
export function pendingForRoute(draft: readonly Intent[], route: string): { removed: Map<string, Intent>; added: Map<string, Intent> } {
  const removed = new Map<string, Intent>();
  const added = new Map<string, Intent>();
  for (const d of draft) {
    if (d.kind === "remove_target" && d.route === route) removed.set(d.target, d);
    if (d.kind === "add_target" && d.route === route) added.set(d.target, d);
  }
  return { removed, added };
}

/** The draft's lines about one target itself: its strengths, quality and removal from the file. */
export function pendingForTarget(draft: readonly Intent[], target: string): Intent[] {
  return draft.filter((d) => (d.kind === "strengths" || d.kind === "quality" || d.kind === "remove_definition") && d.target === target);
}

/** The draft without that line. */
export function dropIntent(draft: readonly Intent[], intent: Intent): Intent[] {
  return draft.filter((d) => d !== intent);
}
