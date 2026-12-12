import { useEffect, useState } from "preact/hooks";
import { ApiError, type Client, type Override } from "./api/client";
import { timeText, timeZoneId } from "./chart-data";
import { clock } from "./format";
import { OverrideForm } from "./override-form";
import { parseOverrides, serialiseOverrides, type OverridesQuery } from "./overrides-query";
import { REFRESH_MS } from "./query";
import { useRefreshed } from "./use-refreshed";

/** The query in the URL fragment, and a way to change it. Nothing else is kept anywhere. */
function useOverridesQuery(): [OverridesQuery, (change: Partial<OverridesQuery>) => void] {
  const [query, setQuery] = useState(() => parseOverrides(window.location.hash));
  useEffect(() => {
    const onHash = () => { setQuery(parseOverrides(window.location.hash)); };
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("hashchange", onHash); };
  }, []);
  const change = (patch: Partial<OverridesQuery>) => {
    setQuery((current) => {
      const next = { ...current, ...patch };
      window.history.replaceState(null, "", `#${serialiseOverrides(next)}`);
      return next;
    });
  };
  return [query, change];
}

/** What an override does, in words; the kind as the API writes it is shown beside it so a row can be matched to the docs. */
const DOES: Record<string, string> = {
  disable_target: "Takes the target out of every route",
  drain_provider: "Stops every endpoint of the provider being tried",
  pin_route: "Cuts the route to the target",
};

function does(o: Override): string {
  return (o.kind !== undefined ? DOES[o.kind] : undefined) ?? "An override of a kind this page does not know";
}

/** Time left, from the expiry and the time of the read (never from `expires_in_secs`, which is already old when it is shown). */
export function timeLeft(expiresMs: number | undefined, nowMs: number): string {
  if (expiresMs === undefined) return "";
  const secs = Math.floor((expiresMs - nowMs) / 1000);
  if (secs <= 0) return "ended";
  if (secs < 60) return "in under a minute";
  const mins = Math.floor(secs / 60);
  if (mins < 90) return `in ${mins.toString()} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `in ${hours.toString()} h ${(mins % 60).toString()} min`;
  return `in ${Math.floor(hours / 24).toString()} days`;
}

function text(value: unknown): string {
  return typeof value === "string" && value !== "" ? value : "—";
}

function when(ms: number | null | undefined, zone: OverridesQuery["zone"]): string {
  return typeof ms === "number" ? timeText(ms, timeZoneId(zone)) : "—";
}

/** What the override names: the target or provider, and for a pin the route it is pinned on. */
function Subject(props: { o: Override }) {
  const { o } = props;
  return (
    <>
      {text(o.subject)}
      {o.kind === "pin_route" && o.route !== undefined && o.route !== null && <span class="kind">on route {o.route}</span>}
    </>
  );
}

function What(props: { o: Override }) {
  const { o } = props;
  return (
    <>
      {does(o)}
      <span class="kind">{text(o.kind)}</span>
      {o.stale === true && <span class="notice">It names something a reload removed, so it does nothing now.</span>}
    </>
  );
}

/** Ending an override: one press to ask, one to confirm, and Cancel sends nothing. */
function EndControl(props: { o: Override; asking: boolean; onAsk: () => void; onCancel: () => void; onConfirm: () => void }) {
  const { o } = props;
  // `text` writes strings; an id is a number.
  const id = o.id === undefined ? "—" : o.id.toString();
  if (!props.asking) return <button type="button" onClick={props.onAsk}>End</button>;
  return (
    <span class="override-end" role="group" aria-label={`End override ${id}`}>
      End override {id} ({does(o).toLowerCase()}: {text(o.subject)})?{" "}
      <button type="button" onClick={props.onConfirm}>End it</button>{" "}
      <button type="button" onClick={props.onCancel}>Cancel</button>
    </span>
  );
}

function InForce(props: { rows: Override[]; zone: OverridesQuery["zone"]; now: number; actions?: { asking: number | null; onAsk: (id: number) => void; onCancel: () => void; onConfirm: (o: Override) => void } }) {
  const { actions } = props;
  return (
    <table class="overrides-table">
      <thead>
        <tr><th>#</th><th>What it does</th><th>Subject</th><th>Reason</th><th>Made by</th><th>Made</th><th>Ends</th>{actions !== undefined && <th />}</tr>
      </thead>
      <tbody>
        {props.rows.map((o) => (
          <tr key={o.id}>
            <td data-label="#">{o.id}</td>
            <td data-label="What it does"><What o={o} /></td>
            <td data-label="Subject"><Subject o={o} /></td>
            <td data-label="Reason">{text(o.reason)}</td>
            <td data-label="Made by">{text(o.created_by)}</td>
            <td data-label="Made">{when(o.created_ms, props.zone)}</td>
            <td data-label="Ends">
              {when(o.expires_ms, props.zone)}
              <span class="kind">{timeLeft(o.expires_ms, props.now)}</span>
            </td>
            {actions !== undefined && (
              <td>
                <EndControl o={o} asking={actions.asking === o.id} onAsk={() => { actions.onAsk(o.id ?? -1); }} onCancel={actions.onCancel} onConfirm={() => { actions.onConfirm(o); }} />
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Ended(props: { rows: Override[]; zone: OverridesQuery["zone"] }) {
  return (
    <table class="overrides-table">
      <thead>
        <tr><th>#</th><th>What it did</th><th>Subject</th><th>Reason</th><th>Made by</th><th>Made</th><th>Ended</th><th>How</th></tr>
      </thead>
      <tbody>
        {props.rows.map((o) => (
          <tr key={o.id}>
            <td data-label="#">{o.id}</td>
            <td data-label="What it did"><What o={{ ...o, stale: false }} /></td>
            <td data-label="Subject"><Subject o={o} /></td>
            <td data-label="Reason">{text(o.reason)}</td>
            <td data-label="Made by">{text(o.created_by)}</td>
            <td data-label="Made">{when(o.created_ms, props.zone)}</td>
            <td data-label="Ended">{when(o.ended_ms ?? o.expires_ms, props.zone)}</td>
            <td data-label="How">{text(o.status)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The Overrides view: the runtime overrides in force and, on request, those that ended in the last 30 days, from
 * `/admin/v1/overrides` with the `read` scope the page already holds. It only reads: making and ending overrides is another
 * change. Every string from the gateway, an operator's free text among them, is rendered as text.
 */
export function OverridesView(props: { client: Client; onRefused: () => void; scopes?: readonly string[] }) {
  const [query, change] = useOverridesQuery();
  // The controls are shown for a credential that holds the `overrides` scope. That is a convenience: the gateway checks the
  // scope on every call, and a refusal is shown in its own words.
  const canAct = (props.scopes ?? []).includes("overrides");
  const [asking, setAsking] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [actionFailure, setActionFailure] = useState("");
  const read = useRefreshed<Override[]>((signal) => props.client.overrides(query.history, { signal }), JSON.stringify({ history: query.history }), REFRESH_MS["1m"], props.onRefused);
  const { data, failure } = read;
  const rows = data?.value ?? [];
  // With history the gateway returns every override of the last 30 days; `active` ones are in force, the rest have ended.
  const inForce = rows.filter((o) => o.status === undefined || o.status === "active");
  const ended = rows.filter((o) => o.status !== undefined && o.status !== "active");
  const now = data?.at ?? Date.now();

  const end = (o: Override) => {
    if (o.id === undefined) return;
    setActionFailure("");
    props.client.endOverride(o.id).then(
      () => { setAsking(null); setNotice(`Ended override ${o.id?.toString() ?? ""}.`); read.refreshNow(); },
      (failure: unknown) => {
        if (failure instanceof ApiError && failure.status === 401) props.onRefused();
        setAsking(null);
        setActionFailure(failure instanceof ApiError ? failure.message : "The override could not be ended.");
      },
    );
  };

  return (
    <section class="overrides">
      <div class="query-bar overrides-bar">
        <label>
          Times in{" "}
          <select value={query.zone} onChange={(e) => { change({ zone: e.currentTarget.value === "utc" ? "utc" : "local" }); }}>
            <option value="local">my time zone</option>
            <option value="utc">UTC</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={query.history} onChange={(e) => { change({ history: e.currentTarget.checked }); }} />{" "}
          Include the last 30 days of ended overrides
        </label>
        <button type="button" onClick={read.refreshNow}>Refresh</button>
      </div>
      <p class="muted">
        An override only removes: it never adds a target or widens a key. It expires on its own. And it fails closed: if overrides
        leave a route with no target, that route answers 503 until the override ends or is removed.
      </p>
      {canAct ? (
        <OverrideForm
          client={props.client}
          onRefused={props.onRefused}
          onMade={(made) => { setNotice(`Made override ${made.id?.toString() ?? ""}: ${does(made).toLowerCase()} (${text(made.subject)}).`); read.refreshNow(); }}
        />
      ) : (
        <p class="muted">
          This credential can only read, so overrides are listed but cannot be made or ended here. Making or ending one needs a credential
          with the <code>overrides</code> scope.
        </p>
      )}
      {notice !== "" && <p role="status" class="notice">{notice}</p>}
      {actionFailure !== "" && <p role="alert" class="error">{actionFailure}</p>}
      {data === null && failure === null && <p class="status">Loading…</p>}
      {failure !== null && (
        <p role="alert" class="error">
          {failure.message}
          {data !== null && ` What is shown is out of date: it is from ${clock(data.at)}.`}
        </p>
      )}
      {data !== null && (
        <div class={failure === null ? "" : "stale"}>
          <h3>In force</h3>
          {inForce.length === 0 ? (
            <p class="status">
              No override is in force, so every target is eligible apart from endpoint health. (Overrides are kept in the ledger, so a
              gateway without one never has any.)
            </p>
          ) : (
            <InForce
              rows={inForce}
              zone={query.zone}
              now={now}
              actions={canAct ? { asking, onAsk: setAsking, onCancel: () => { setAsking(null); }, onConfirm: end } : undefined}
            />
          )}
          {query.history && (
            <>
              <h3>Ended in the last 30 days</h3>
              {ended.length === 0 ? <p class="status">No override ended in the last 30 days.</p> : <Ended rows={ended} zone={query.zone} />}
            </>
          )}
          <p class="muted">Read at {clock(data.at)}.</p>
        </div>
      )}
    </section>
  );
}
