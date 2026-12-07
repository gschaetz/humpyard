import { useState } from "preact/hooks";
import type { Client, Quota, QuotaProvider } from "./api/client";
import { timeText, timeZoneId } from "./chart-data";
import { parseQuotaZone, serialiseQuotaZone, type Zone } from "./decisions-query";
import { clock } from "./format";
import { REFRESH_MS } from "./query";
import { useRefreshed } from "./use-refreshed";

/** How a provider wrote a reset time, shown in the chosen zone when it is a time and as written when it is not. */
function resetText(value: string | null | undefined, zone: Zone): string {
  if (value === null || value === undefined || value === "") return "not stated";
  const at = Date.parse(value);
  return Number.isNaN(at) ? value : timeText(at, timeZoneId(zone));
}

function age(seconds: number | undefined): string {
  if (seconds === undefined) return "";
  if (seconds < 90) return `${seconds.toString()} s old`;
  if (seconds < 5400) return `${Math.round(seconds / 60).toString()} min old`;
  return `${(seconds / 3600).toFixed(1)} h old`;
}

/** How often the gateway re-reads a provider, as the API states it: seconds, or whole minutes from two up; nothing when unstated. */
function every(pollSecs: number | undefined): string {
  if (pollSecs === undefined || pollSecs <= 0) return "";
  return pollSecs >= 120 && pollSecs % 60 === 0 ? `${(pollSecs / 60).toString()} min` : `${pollSecs.toString()} s`;
}

function Provider(props: { name: string; provider: QuotaProvider; zone: Zone }) {
  const { provider } = props;
  return (
    <section class="quota-provider" aria-label={`Quota of ${props.name}`}>
      <h3>
        {props.name} <span class="muted">{provider.source}</span>
      </h3>
      {provider.state === "unknown" ? (
        <p class="muted">Unknown: {provider.reason ?? "the gateway has no reading for this provider"}.</p>
      ) : (
        <>
          <ul class="windows">
            {(provider.windows ?? []).map((w) => (
              <li key={w.name}>
                <span class="window-name">{w.name}</span>
                <progress max={100} value={Math.min(100, Math.max(0, w.percent))} aria-label={`${w.name} used`} />
                <span class="window-percent">{Math.round(w.percent).toString()}%{w.clamped === true ? " (clamped)" : ""}</span>
                <span class="muted">{w.status} · resets {resetText(w.resets_at, props.zone)}</span>
              </li>
            ))}
          </ul>
          <p class="muted">
            {age(provider.age_secs)}
            {provider.fetched_at_ms !== undefined && ` · polled at ${timeText(provider.fetched_at_ms, timeZoneId(props.zone))}`}
          </p>
          {provider.last_error !== null && provider.last_error !== undefined && (
            <p role="status" class="notice">The latest poll failed: {provider.last_error}</p>
          )}
        </>
      )}
    </section>
  );
}

/**
 * The Quota view: each provider that names a quota source, with each window's percent used, status and reset time and how
 * old the reading is, or why it is unknown. Everything is from `/admin/v1/quota`; a name or message from the gateway is
 * rendered as text.
 */
export function QuotaView(props: { client: Client; onRefused: () => void }) {
  const [zone, setZone] = useState<Zone>(() => parseQuotaZone(window.location.hash));
  const read = useRefreshed<Quota>((signal) => props.client.quota({ signal }), "quota", REFRESH_MS["1m"], props.onRefused);
  const { data, failure } = read;
  const providers = data === null ? [] : Object.entries(data.value.providers);
  return (
    <section class="quota">
      <div class="query-bar">
        <label>
          Times in{" "}
          <select
            value={zone}
            onChange={(event) => {
              const next = event.currentTarget.value === "utc" ? "utc" : "local";
              window.history.replaceState(null, "", `#${serialiseQuotaZone(next)}`);
              setZone(next);
            }}
          >
            <option value="local">my time zone</option>
            <option value="utc">UTC</option>
          </select>
        </label>
        <button type="button" onClick={read.refreshNow}>Refresh</button>
      </div>
      {data !== null && (
        <p class="muted">
          {every(data.value.poll_secs) === "" ? "The gateway re-reads each provider on its own schedule. " : `The gateway re-reads each provider every ${every(data.value.poll_secs)}. `}
          Refresh re-reads the gateway's snapshot, not the provider, so the numbers change only after the gateway's next poll. Read here at {clock(data.at)}.
        </p>
      )}
      {data === null && failure === null && <p class="status">Loading…</p>}
      {failure !== null && (
        <p role="alert" class="error">
          {failure.message}
          {data !== null && ` The numbers below are out of date: they are from ${clock(data.at)}.`}
        </p>
      )}
      {data !== null && providers.length === 0 && (
        <p class="status">
          No provider names a quota source, so there is nothing to show. A provider with a plan that has usage limits can name one
          with <code>quota_source</code> (see Provider quota in the routing docs).
        </p>
      )}
      {data !== null && (
        <div class={failure === null ? "" : "stale"}>
          {providers.map(([name, provider]) => (
            <Provider key={name} name={name} provider={provider} zone={zone} />
          ))}
        </div>
      )}
    </section>
  );
}
