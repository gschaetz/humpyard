/**
 * Which decisions a selected Flow track took part in. The decisions endpoint filters by route, key and time but not by target,
 * endpoint or provider, so the page matches what it read: a decision involves a track when the track served the request or
 * was attempted. An endpoint is `provider/model`, as the statistics name it; a served record names only its target and provider,
 * and the attempt that answered carries the model, so an endpoint is matched on attempts.
 */
import type { Decision } from "./api/client";
import type { Grouping } from "./flow-query";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The attempts of a decision, whatever shape the gateway sent: anything that is not an object is left out. */
function attemptsOf(d: Decision): Record<string, unknown>[] {
  const list: unknown = d.attempts;
  return Array.isArray(list) ? list.filter((a): a is Record<string, unknown> => typeof a === "object" && a !== null) : [];
}

/** Whether `pick` (a target, endpoint or provider name, by `by`) served or was attempted in the decision. */
export function tookPart(d: Decision, by: Grouping, pick: string): boolean {
  const attempts = attemptsOf(d);
  const record: unknown = d.served;
  const served: Record<string, unknown> = typeof record === "object" && record !== null ? (record as Record<string, unknown>) : {};
  switch (by) {
    case "target":
      return text(served.target) === pick || attempts.some((a) => text(a.target) === pick);
    case "provider":
      return text(served.provider) === pick || attempts.some((a) => text(a.provider) === pick);
    case "endpoint":
      return attempts.some((a) => `${text(a.provider)}/${text(a.model)}` === pick);
  }
}

/** The decisions in which `pick` took part, in the order given (newest first, as the gateway returns them). */
export function decisionsFor(decisions: readonly Decision[], by: Grouping, pick: string): Decision[] {
  return decisions.filter((d) => tookPart(d, by, pick));
}
