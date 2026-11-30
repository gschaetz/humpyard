import { useEffect, useState } from "preact/hooks";
import { ApiError, type Client, type Decision } from "./api/client";
import { timeText, timeZoneId } from "./chart-data";
import {
  LIMITS,
  OUTCOMES,
  SINCES,
  SINCE_MS,
  parseDecisions,
  serialiseDecisions,
  type DecisionsQuery,
  type Zone,
} from "./decisions-query";
import { clock } from "./format";
import { REFRESH_MS } from "./query";
import { useRefreshed } from "./use-refreshed";

/** What one read brings back: rows, or the fact that this gateway keeps no decision log (a 404 from the API). */
type Read = { log: false } | { log: true; rows: Decision[] };

const DASH = "—";

/** A value from the API as text, whatever its type: strings and numbers as they are, anything else as a dash. */
function show(value: unknown): string {
  if (typeof value === "string" && value !== "") return value;
  if (typeof value === "number") return value.toString();
  return DASH;
}

/** Who served a decision; the contract requires it, and a missing field reads as a dash. */
function served(d: Decision): Record<string, unknown> {
  return d.served;
}

/** The query in the URL fragment, and a way to change it. Nothing else is kept anywhere. */
function useDecisionsQuery(): [DecisionsQuery, (change: Partial<DecisionsQuery>) => void] {
  const [query, setQuery] = useState(() => parseDecisions(window.location.hash));
  useEffect(() => {
    const onHash = () => { setQuery(parseDecisions(window.location.hash)); };
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("hashchange", onHash); };
  }, []);
  const change = (patch: Partial<DecisionsQuery>) => {
    setQuery((current) => {
      const next = { ...current, ...patch };
      window.history.replaceState(null, "", `#${serialiseDecisions(next)}`);
      return next;
    });
  };
  return [query, change];
}

function href(query: DecisionsQuery, patch: Partial<DecisionsQuery>): string {
  return `#${serialiseDecisions({ ...query, ...patch })}`;
}

function Filters(props: {
  query: DecisionsQuery;
  routes: string[];
  onChange: (patch: Partial<DecisionsQuery>) => void;
  onRefresh: () => void;
}) {
  const { query, onChange } = props;
  // A route in the link that the configuration does not list is still shown, so the filter in force is never hidden.
  const routes = query.route !== "" && !props.routes.includes(query.route) ? [query.route, ...props.routes] : props.routes;
  return (
    <div class="query-bar decisions-bar">
      <label>
        Route{" "}
        {routes.length > 0 ? (
          <select value={query.route} onChange={(e) => { onChange({ route: e.currentTarget.value, request: "" }); }}>
            <option value="">any</option>
            {routes.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        ) : (
          <input type="search" value={query.route} maxLength={64} onChange={(e) => { onChange({ route: e.currentTarget.value.trim(), request: "" }); }} />
        )}
      </label>
      <label>
        Outcome{" "}
        <select value={query.outcome} onChange={(e) => { onChange({ outcome: parseDecisions(`outcome=${e.currentTarget.value}`).outcome, request: "" }); }}>
          <option value="">any</option>
          {OUTCOMES.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
      <label>
        Key{" "}
        <input type="search" value={query.key} maxLength={64} placeholder="any" onChange={(e) => { onChange({ key: parseDecisions(`key=${e.currentTarget.value.trim()}`).key, request: "" }); }} />
      </label>
      <label>
        Since{" "}
        <select value={query.since} onChange={(e) => { onChange({ since: parseDecisions(`since=${e.currentTarget.value}`).since, request: "" }); }}>
          {SINCES.map((s) => <option key={s} value={s}>{s === "any" ? "any time" : `last ${s}`}</option>)}
        </select>
      </label>
      <label>
        Times in{" "}
        <select value={query.zone} onChange={(e) => { onChange({ zone: e.currentTarget.value === "utc" ? "utc" : "local" }); }}>
          <option value="local">my time zone</option>
          <option value="utc">UTC</option>
        </select>
      </label>
      <button type="button" onClick={props.onRefresh}>Refresh</button>
    </div>
  );
}

function Row(props: { decision: Decision; query: DecisionsQuery }) {
  const { decision: d, query } = props;
  return (
    <tr>
      <td data-label="When">{timeText(d.ts_ms, timeZoneId(query.zone))}</td>
      <td data-label="Route">{show(d.route)}</td>
      <td data-label="Key">{show(d.key)}</td>
      <td data-label="Outcome">{show(d.outcome)}</td>
      <td data-label="Status">{show(d.status)}</td>
      <td data-label="Served by">{show(served(d).target)}</td>
      <td><a href={href(query, { request: d.request_id })}>Open</a></td>
    </tr>
  );
}

function Attempts(props: { attempts: Record<string, unknown>[] }) {
  return (
    <ol class="attempts">
      {props.attempts.map((a, i) => (
        <li key={i}>
          <strong>{show(a.target)}</strong> <span class="muted">on {show(a.provider)}{a.model !== undefined ? ` · ${show(a.model)}` : ""}</span>
          <div>
            {show(a.outcome)}
            {a.class !== undefined && <span class="muted"> · class {show(a.class)}</span>}
            {a.ms !== undefined && <span class="muted"> · {show(a.ms)} ms</span>}
          </div>
          {typeof a.message === "string" && a.message !== "" && <div class="attempt-message">{a.message}</div>}
        </li>
      ))}
    </ol>
  );
}

function Detail(props: { decision: Decision; query: DecisionsQuery }) {
  const { decision: d, query } = props;
  const r = d.request as Record<string, unknown>;
  const facts = (["stream", "prompt_tokens_estimate", "tools", "images", "repaired_tool_arguments"] as const)
    .filter((k) => r[k] !== undefined)
    .map((k) => `${k.replace(/_/g, " ")}: ${typeof r[k] === "boolean" ? (r[k] ? "yes" : "no") : show(r[k])}`);
  const signals = d.response_signals ?? [];
  return (
    <article class="decision-detail" aria-label="Decision">
      <p><a href={href(query, { request: "" })}>← Back to the list</a></p>
      <h3>{d.request_id}</h3>
      <p class="muted">
        {timeText(d.ts_ms, timeZoneId(query.zone))} · route {show(d.route)} · key {show(d.key)}
        {d.actor !== null && d.actor !== undefined ? ` · actor ${d.actor}` : ""}
        {d.owner !== null && d.owner !== undefined ? ` · owner ${d.owner}` : ""}
      </p>
      <p>
        <strong>{show(d.outcome)}</strong> ({show(d.status)}), served by {show(served(d).target)} on {show(served(d).provider)}
      </p>
      <h4>Attempts</h4>
      {d.attempts.length === 0 ? <p class="muted">No attempt was made.</p> : <Attempts attempts={d.attempts} />}
      {facts.length > 0 && <p class="muted">Request: {facts.join(" · ")}</p>}
      {signals.length > 0 && <p class="muted">Signals on the answer: {signals.join(", ")}</p>}
    </article>
  );
}

/**
 * The Decisions view: the newest decisions of every key, filtered by the gateway, and one opened by its request id. The
 * filters are sent to the API and never applied to a list held here, because the API filters before it limits. Everything
 * shown is routing facts from `/admin/v1/decisions`; no prompt or response content exists in it. A string from the gateway
 * (a key, a route, a provider's failure message) is rendered as text.
 */
export function DecisionsView(props: { client: Client; onRefused: () => void; up: boolean }) {
  const { client } = props;
  const [query, change] = useDecisionsQuery();
  const [routes, setRoutes] = useState<string[]>([]);
  useEffect(() => {
    // The configuration only names the routes to offer; a gateway that will not say leaves a text box.
    client.config().then((config) => { setRoutes(Object.keys(config.routes ?? {}).sort()); }, () => { setRoutes([]); });
  }, [client]);

  const key = JSON.stringify(query);
  const read = useRefreshed<Read>(
    async (signal) => {
      try {
        const since = SINCE_MS[query.since];
        const rows = await client.decisions(
          query.request !== ""
            ? { requestId: query.request, limit: 1 }
            : {
                route: query.route === "" ? undefined : query.route,
                outcome: query.outcome === "" ? undefined : query.outcome,
                key: query.key === "" ? undefined : query.key,
                sinceMs: since === 0 ? undefined : Date.now() - since,
                limit: query.limit,
              },
          { signal },
        );
        return { log: true, rows };
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 404) return { log: false };
        throw failure;
      }
    },
    key,
    REFRESH_MS["1m"],
    props.onRefused,
    query.request !== "",
  );
  const { data, failure } = read;
  const filtered = query.route !== "" || query.outcome !== "" || query.key !== "" || query.since !== "any";
  const rows = data !== null && data.value.log ? data.value.rows : [];
  const opened = query.request !== "";

  return (
    <section class="decisions">
      <Filters query={query} routes={routes} onChange={change} onRefresh={read.refreshNow} />
      {data === null && failure === null && <p class="status">Loading…</p>}
      {failure !== null && (
        <p role="alert" class="error">
          {failure.message}
          {data !== null && ` What is shown is out of date: it is from ${clock(data.at)}.`}
        </p>
      )}
      {data !== null && !data.value.log && (
        <p class="status">This gateway keeps no decision log, so there is nothing to show. It needs a ledger (the <code>[ledger]</code> setting).</p>
      )}
      {data !== null && data.value.log && opened && (
        <div class={failure === null ? "" : "stale"}>
          {rows[0] === undefined ? (
            <p class="status">No decision was found for that request id. <a href={href(query, { request: "" })}>Back to the list</a></p>
          ) : (
            <Detail decision={rows[0]} query={query} />
          )}
        </div>
      )}
      {data !== null && data.value.log && !opened && (
        <div class={failure === null ? "" : "stale"}>
          {rows.length === 0 ? (
            filtered ? (
              <p class="status">
                No decision matched these filters. <a href={`#${serialiseDecisions({ ...query, route: "", outcome: "", key: "", since: "any" })}`}>Clear the filters</a>
              </p>
            ) : (
              <p class="status">
                {props.up
                  ? "Nothing has gone through the gateway yet. Open Models and use Connect a tool to send a request."
                  : "No request has been recorded yet."}
              </p>
            )
          ) : (
            <>
              <table class="decisions-table">
                <thead>
                  <tr><th>When</th><th>Route</th><th>Key</th><th>Outcome</th><th>Status</th><th>Served by</th><th /></tr>
                </thead>
                <tbody>
                  {rows.map((d) => <Row key={d.request_id} decision={d} query={query} />)}
                </tbody>
              </table>
              <p class="muted">
                {rows.length.toString()} shown
                {rows.length >= query.limit && query.limit < 500 && (
                  <>
                    {" · "}
                    <button type="button" onClick={() => { change({ limit: LIMITS[LIMITS.indexOf(query.limit) + 1] ?? 500 }); }}>Show more</button>
                  </>
                )}
                {rows.length >= query.limit && query.limit === 500 && " · this is the most the gateway returns; narrow the time or route to reach older decisions"}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export type { Zone };
