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

/**
 * What a pick names. It is what the grouping says, except in the Provider grouping, where an endpoint is listed under its
 * provider and can be picked too: a provider id never contains a `/` and an endpoint (`provider/model`) always does.
 */
export function pickKind(by: Grouping, pick: string): Grouping {
  return by === "provider" && pick.includes("/") ? "endpoint" : by;
}

/** Whether one attempt was made on `pick`, by what `pick` names. */
function attemptOn(attempt: Record<string, unknown>, kind: Grouping, pick: string): boolean {
  switch (kind) {
    case "target":
      return text(attempt.target) === pick;
    case "provider":
      return text(attempt.provider) === pick;
    case "endpoint":
      return `${text(attempt.provider)}/${text(attempt.model)}` === pick;
  }
}

/** Whether `pick` (a target, endpoint or provider name, by `by`) served or was attempted in the decision. */
export function tookPart(d: Decision, by: Grouping, pick: string): boolean {
  const kind = pickKind(by, pick);
  const record: unknown = d.served;
  const served: Record<string, unknown> = typeof record === "object" && record !== null ? (record as Record<string, unknown>) : {};
  // A served record names only a target and a provider; the attempt that answered carries the model.
  const servedIt = (kind === "target" && text(served.target) === pick) || (kind === "provider" && text(served.provider) === pick);
  return servedIt || attemptsOf(d).some((a) => attemptOn(a, kind, pick));
}

/** The decisions in which `pick` took part, in the order given (newest first, as the gateway returns them). */
export function decisionsFor(decisions: readonly Decision[], by: Grouping, pick: string): Decision[] {
  return decisions.filter((d) => tookPart(d, by, pick));
}

/**
 * One line per attempt on `pick` that did not succeed: its outcome and, when the provider gave one, its scrubbed message.
 * What is written is for display as text.
 */
export function failuresOf(d: Decision, by: Grouping, pick: string): string[] {
  const kind = pickKind(by, pick);
  return attemptsOf(d)
    .filter((a) => attemptOn(a, kind, pick) && text(a.outcome) !== "ok")
    .map((a) => {
      const outcome = text(a.outcome) === "" ? "failed" : text(a.outcome);
      const message = text(a.message);
      return message === "" ? outcome : `${outcome}: ${message}`;
    });
}
