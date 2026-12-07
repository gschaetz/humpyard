import { Fragment } from "preact";
import type { Decision } from "./api/client";
import { timeText, timeZoneId } from "./chart-data";
import type { Zone } from "./decisions-query";

export const DASH = "—";

/** A value from the API as text, whatever its type: strings and numbers as they are, anything else as a dash. */
export function show(value: unknown): string {
  if (typeof value === "string" && value !== "") return value;
  if (typeof value === "number") return value.toString();
  return DASH;
}

/** Who served a decision; the contract requires it, and a missing field reads as a dash. */
export function served(d: Decision): Record<string, unknown> {
  return d.served;
}

/**
 * The table of decisions the Decisions view and the Flow view both show: one row per decision with a link to its detail.
 * Everything from the gateway is rendered as text. `open` says where a decision's detail is, so each view links to the
 * place it opens it from. `note` may give lines to write under a decision, as text (the Flow view uses it for why an attempt failed).
 */
export function DecisionsTable(props: { decisions: readonly Decision[]; zone: Zone; open: (requestId: string) => string; note?: (d: Decision) => readonly string[] }) {
  return (
    <table class="decisions-table">
      <thead>
        <tr><th>When</th><th>Route</th><th>Key</th><th>Outcome</th><th>Status</th><th>Served by</th><th /></tr>
      </thead>
      <tbody>
        {props.decisions.map((d) => (
          <Fragment key={d.request_id}>
          <tr>
            <td data-label="When">{timeText(d.ts_ms, timeZoneId(props.zone))}</td>
            <td data-label="Route">{show(d.route)}</td>
            <td data-label="Key">{show(d.key)}</td>
            <td data-label="Outcome">{show(d.outcome)}</td>
            <td data-label="Status">{show(d.status)}</td>
            <td data-label="Served by">{show(served(d).target)}</td>
            <td><a href={props.open(d.request_id)}>Open</a></td>
          </tr>
          {(props.note?.(d) ?? []).length > 0 && (
            <tr class="decision-note">
              <td colSpan={7}>{(props.note?.(d) ?? []).map((line, i) => <div key={i}>{line}</div>)}</td>
            </tr>
          )}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}
