/**
 * What the Config view's edit controls collect before anything is sent: a draft of intents in words, and the typed edits the
 * gateway's patch endpoint takes, worked out from them. Whether the result loads is the gateway's decision; this only checks
 * the shape of what the reader typed (a name from the loaded configuration, a number in range, a strength of the gateway's form).
 */
import type { ConfigEdit } from "./api/client";
import type { ConfigModel, Route } from "./config-model";

export type Intent =
  | { kind: "add_target"; route: string; target: string }
  /** `with` names the target whose removal from the file added this line; a line the reader chose themselves has none. */
  | { kind: "remove_target"; route: string; target: string; with?: string }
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
    case "remove_target": return i.with === undefined ? `Remove ${i.target} from route ${i.route}` : `Remove ${i.target} from route ${i.route}, because it is removed from the file`;
    case "strengths": return i.strengths.length === 0 ? `Give ${i.target} no strengths` : `Set the strengths of ${i.target} to ${i.strengths.join(", ")}`;
    case "quality": return i.quality === null ? `Clear the quality of ${i.target}` : `Set the quality of ${i.target} to ${i.quality.toString()}`;
    case "remove_definition": return `Remove the target ${i.target} from the file`;
  }
}

/** A route whose targets the file lists itself: the only kind this page adds targets to or removes them from. */
export function listsOwnTargets(route: Route): boolean {
  return route.source === "file" && route.members === null && route.targets.length > 0;
}

/** The routes that include a target: those whose own list names it (their lines can be drafted) and pool routes that resolved to it (they follow strengths). */
export function routesListing(model: ConfigModel, target: string): { own: string[]; pool: string[] } {
  const own: string[] = [];
  const pool: string[] = [];
  for (const r of model.routes) {
    if (listsOwnTargets(r)) { if (r.targets.includes(target)) own.push(r.name); }
    else if (r.members?.includes(target) === true) pool.push(r.name);
  }
  return { own, pool };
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
 * that contradict each other. Removing a target from the file, given the configuration the page read, also adds its removal from
 * each route that lists its own targets (marked with `with`, so undoing the removal takes them back); a line the reader chose
 * themselves for the same route stays theirs.
 */
export function addIntent(draft: readonly Intent[], intent: Intent, model?: ConfigModel): Intent[] {
  if (intent.kind === "remove_definition") {
    let next = [...draft.filter((d) => !(d.kind === "remove_definition" && d.target === intent.target)), intent];
    if (model !== undefined) {
      for (const route of routesListing(model, intent.target).own) next = addIntent(next, { kind: "remove_target", route, target: intent.target, with: intent.target });
    }
    return next;
  }
  switch (intent.kind) {
    case "add_target":
    case "remove_target": {
      const opposite = intent.kind === "add_target" ? "remove_target" : "add_target";
      const cancels = draft.find((d) => d.kind === opposite && d.route === intent.route && d.target === intent.target);
      if (cancels !== undefined) return draft.filter((d) => d !== cancels);
      const same = draft.find((d) => d.kind === intent.kind && d.route === intent.route && d.target === intent.target);
      if (same !== undefined) {
        // The reader choosing a line the removal added makes it theirs: it then stays when the removal is undone.
        return intent.kind === "remove_target" && intent.with === undefined && same.kind === "remove_target" && same.with !== undefined ? draft.map((d) => (d === same ? intent : d)) : [...draft];
      }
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

/** The draft without that line (and, for a removal from the file, the route removals it added). */
export function dropIntent(draft: readonly Intent[], intent: Intent): Intent[] {
  return draft.filter((d) => d !== intent && !(intent.kind === "remove_definition" && d.kind === "remove_target" && d.with === intent.target));
}

/** A sentence added to a refusal, and when the page can mend it in one step, the draft line that does. */
export interface RefusalLine { text: string; fix: { label: string; intent: Intent } | null }

/**
 * What the draft has to do with a refusal. The gateway's message is shown as it is; this reads the names between backticks in it
 * and keeps only those the draft itself touches (a target it removes from the file or from a route, a route it changes), so a
 * message cannot make the page write about something the reader did not touch. For a target the draft removes from the file it
 * says every route that still lists it, from the page's own read, not only the one the gateway named first. `lines` are the
 * sentences to add and `causes` the lines of the draft involved, for marking.
 */
export function explainRefusal(message: string, draft: readonly Intent[], model: ConfigModel): { lines: RefusalLine[]; causes: Intent[] } {
  const names = new Set<string>();
  for (const m of message.matchAll(/`([^`\n]{1,200})`/g)) if (m[1] !== undefined) names.add(m[1]);
  const lines: RefusalLine[] = [];
  const causes = new Set<Intent>();
  for (const d of draft) {
    if (d.kind !== "remove_definition" || !names.has(d.target)) continue;
    const droppedFrom = new Set(draft.flatMap((x) => (x.kind === "remove_target" && x.target === d.target ? [x.route] : [])));
    for (const route of routesListing(model, d.target).own) {
      if (droppedFrom.has(route)) continue;
      lines.push({ text: `${d.target} is still listed in route ${route}, and the draft removes it from the file.`, fix: { label: `Remove ${d.target} from route ${route}`, intent: { kind: "remove_target", route, target: d.target, with: d.target } } });
      causes.add(d);
    }
  }
  const explained = new Set([...causes].flatMap((d) => (d.kind === "remove_definition" ? [d.target] : [])));
  for (const d of draft) {
    if (causes.has(d) || explained.has(d.target)) continue;
    const touched = "route" in d ? [d.route, d.target] : [d.target];
    if (touched.some((n) => names.has(n))) {
      lines.push({ text: `The draft has: ${describe(d)}.`, fix: null });
      causes.add(d);
    }
  }
  return { lines: lines.filter((l, i) => lines.findIndex((x) => x.text === l.text) === i).slice(0, 8), causes: [...causes] };
}
