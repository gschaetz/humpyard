import { useEffect, useRef, useState } from "preact/hooks";
import { AddTarget, DraftBar, DraftLines, listsOwnTargets, useDraftFlow, rightsFor, TargetEditor, whyNotEditableTarget, type EditRights } from "./config-edit";
import { addIntent, describe, dropIntent, pendingForRoute, pendingForTarget, routesListing, type Intent } from "./config-edit-model";
import type { Client } from "./api/client";
import { timeText, timeZoneId } from "./chart-data";
import { parseConfig, serialiseConfig, SOURCE_CHOICES, type ConfigQuery } from "./config-query";
import { readConfig, type ConfigModel, type Key, type Limits, type Profile, type Route, type Source, type Target } from "./config-model";
import { clock } from "./format";
import { REFRESH_MS } from "./query";
import { useRefreshed } from "./use-refreshed";

/** The query in the URL fragment, and a way to change it. Nothing else is kept anywhere. */
function useConfigQuery(): [ConfigQuery, (change: Partial<ConfigQuery>) => void] {
  const [query, setQuery] = useState(() => parseConfig(window.location.hash));
  useEffect(() => {
    const onHash = () => { setQuery(parseConfig(window.location.hash)); };
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("hashchange", onHash); };
  }, []);
  const change = (patch: Partial<ConfigQuery>) => {
    setQuery((current) => {
      const next = { ...current, ...patch };
      window.history.replaceState(null, "", `#${serialiseConfig(next)}`);
      return next;
    });
  };
  return [query, change];
}

const DASH = "—";

function yesNo(value: boolean | null): string {
  return value === null ? DASH : value ? "yes" : "no";
}
function show(value: string | number | null): string {
  return value === null || value === "" ? DASH : value.toString();
}
function list(values: readonly string[]): string {
  return values.length === 0 ? DASH : values.join(", ");
}

/** Where a target, route or key came from, in words. An override is removing the target right now. */
function Origin(props: { source: Source | "" }) {
  switch (props.source) {
    case "file": return <>the file</>;
    case "generated": return <>discovery</>;
    case "override": return <>removed by an <a href="#view=overrides">override</a></>;
    default: return <>{DASH}</>;
  }
}

function money(value: number | null): string | null {
  return value === null ? null : `$${value.toString()}`;
}
function tokens(value: number | null): string | null {
  return value === null ? null : `${value.toLocaleString("en-US")} tokens`;
}

/** The limits a key or profile has, written once each: `$5/day · $50/month · 1,000 tokens/day`; a dash when it has none. */
function limitsText(l: Limits): string {
  const parts = [
    money(l.dailyUsd) === null ? null : `${money(l.dailyUsd) ?? ""}/day`,
    money(l.monthlyUsd) === null ? null : `${money(l.monthlyUsd) ?? ""}/month`,
    tokens(l.dailyTokens) === null ? null : `${tokens(l.dailyTokens) ?? ""}/day`,
    tokens(l.monthlyTokens) === null ? null : `${tokens(l.monthlyTokens) ?? ""}/month`,
  ].filter((p): p is string => p !== null);
  return parts.length === 0 ? DASH : parts.join(" · ");
}

function Loaded(props: { model: ConfigModel; zone: ConfigQuery["zone"]; reloadedAt: number | null }) {
  const { loaded } = props.model;
  return (
    <details open class="config-section">
      <summary><h3>Loaded</h3></summary>
      {props.reloadedAt !== null && (
        <p role="status" class="notice">The gateway reloaded its configuration at {timeText(props.reloadedAt, timeZoneId(props.zone))}, so what is shown changed while this page was open.</p>
      )}
      <dl class="config-loaded">
        <dt>Fingerprint</dt><dd><code>{show(loaded.fingerprint)}</code></dd>
        <dt>Loaded</dt><dd>{loaded.loadedAtMs === null ? DASH : timeText(loaded.loadedAtMs, timeZoneId(props.zone))}</dd>
        <dt>Listens on</dt><dd>{show(loaded.listen)}</dd>
        <dt>Ledger configured</dt><dd>{yesNo(loaded.ledgerConfigured)}</dd>
        <dt>Decisions kept for</dt><dd>{loaded.retentionDays === null ? DASH : `${loaded.retentionDays.toString()} days`}</dd>
        <dt>Reload poll</dt><dd>{loaded.reloadPollSecs === null ? DASH : loaded.reloadPollSecs === 0 ? "off" : `every ${loaded.reloadPollSecs.toString()} s`}</dd>
        <dt>Discovery</dt>
        <dd>
          {loaded.discovery.enabled === null ? DASH : loaded.discovery.enabled ? "on" : "off"}
          {loaded.discovery.state !== "" && ` (${loaded.discovery.state})`}
          {loaded.discovery.generated !== null && `, ${loaded.discovery.generated.toString()} generated targets`}
        </dd>
        <dt>Admin API</dt><dd>{loaded.adminEnabled === null ? DASH : loaded.adminEnabled ? "on" : "off"}{loaded.adminListen !== "" && `, on ${loaded.adminListen}`}</dd>
        <dt>May write the config file</dt><dd>{yesNo(loaded.allowConfigWrites)}</dd>
      </dl>
    </details>
  );
}

/** What would not work as the gateway loaded it: a provider that targets use and that has no key, and a route whose pool is empty. */
function Warnings(props: { model: ConfigModel }) {
  const used = usedBy(props.model);
  const noKey = props.model.providers.filter((p) => p.hasKey === false && (used.get(p.name) ?? []).length > 0);
  const emptyPool = props.model.routes.filter((r) => r.members !== null && r.members.length === 0);
  return (
    <details open class="config-section">
      <summary><h3>Warnings</h3></summary>
      {noKey.length === 0 && emptyPool.length === 0 && <p class="muted">Nothing here would stop a request: every provider that targets use has a key, and every route has a pool.</p>}
      {noKey.length > 0 && (
        <ul>
          {noKey.map((p) => <li key={p.name}>Provider {p.name} has no key set, and these targets use it: {list(used.get(p.name) ?? [])}.</li>)}
        </ul>
      )}
      {emptyPool.length > 0 && (
        <ul>
          {emptyPool.map((r) => <li key={r.name}>Route {r.name} has an empty pool, so a request to it has nowhere to go.</li>)}
        </ul>
      )}
    </details>
  );
}

/** The targets that send to each provider, by name, from the endpoints each target lists. */
function usedBy(model: ConfigModel): ReadonlyMap<string, string[]> {
  const by = new Map<string, string[]>();
  for (const t of model.targets) {
    for (const e of t.endpoints) by.set(e.provider, [...new Set([...(by.get(e.provider) ?? []), t.name])]);
  }
  return by;
}

function Providers(props: { model: ConfigModel }) {
  const used = usedBy(props.model);
  return (
    <details open class="config-section">
      <summary><h3>Providers ({props.model.providers.length.toString()})</h3></summary>
      <table class="overrides-table config-table">
        <thead><tr><th>Provider</th><th>Base URL</th><th>API key</th><th>Timeout</th><th>Retries</th><th>Extra headers</th><th>Price source</th><th>Quota source</th><th>Used by</th></tr></thead>
        <tbody>
          {props.model.providers.map((p) => (
            <tr key={p.name}>
              <td data-label="Provider">{p.name}</td>
              <td data-label="Base URL">{show(p.baseUrl)}</td>
              <td data-label="API key">{p.hasKey === null ? DASH : p.hasKey ? "set" : "not set"}</td>
              <td data-label="Timeout">{p.timeoutSecs === null ? DASH : `${p.timeoutSecs.toString()} s`}</td>
              <td data-label="Retries">{show(p.maxRetries)}</td>
              <td data-label="Extra headers">{list(p.headerNames)}</td>
              <td data-label="Price source">{show(p.priceSource)}</td>
              <td data-label="Quota source">{show(p.quotaSource)}</td>
              <td data-label="Used by">{list(used.get(p.name) ?? [])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function matches(t: Target, query: ConfigQuery): boolean {
  return (query.source === "any" || t.source === query.source) && (query.q === "" || t.name.toLowerCase().includes(query.q.toLowerCase()));
}

function Targets(props: { model: ConfigModel; query: ConfigQuery; onChange: (patch: Partial<ConfigQuery>) => void; edit: Editing | null; only?: { route: string; names: ReadonlySet<string>; showAll: boolean; setShowAll: (all: boolean) => void } | null }) {
  const only = props.only ?? null;
  const { targets: every } = props.model;
  const targets = only === null || only.showAll ? every : every.filter((t) => only.names.has(t.name));
  const count = (source: Source) => targets.filter((t) => t.source === source).length;
  const shown = targets.filter((t) => matches(t, props.query));
  return (
    <details open class="config-section">
      <summary><h3>{only === null || only.showAll ? "Targets" : `Targets in ${only.route}`} ({targets.length.toString()})</h3></summary>
      <p class="muted">
        {count("file").toString()} from the file · {count("generated").toString()} added by discovery · {count("override").toString()} removed by an override right now
      </p>
      <div class="query-bar config-bar">
        <label>
          Name contains{" "}
          <input type="search" value={props.query.q} maxLength={64} placeholder="any" onChange={(e) => { props.onChange({ q: parseConfig(`q=${encodeURIComponent(e.currentTarget.value.trim())}`).q }); }} />
        </label>
        <label>
          Came from{" "}
          <select value={props.query.source} onChange={(e) => { props.onChange({ source: parseConfig(`source=${e.currentTarget.value}`).source }); }}>
            {SOURCE_CHOICES.map((s) => <option key={s} value={s}>{s === "any" ? "anywhere" : s}</option>)}
          </select>
        </label>
        {only !== null && (
          <label>
            <input type="checkbox" checked={only.showAll} onChange={(e) => { only.setShowAll(e.currentTarget.checked); }} />{" "}
            Show every target, not only route {only.route}'s
          </label>
        )}
        <span class="muted">{shown.length.toString()} of {targets.length.toString()} shown</span>
      </div>
      {props.edit !== null && <Note edit={props.edit} where="targets" />}
      {shown.length === 0 ? (
        <p class="status">No target matches.</p>
      ) : (
        <table class="overrides-table config-table">
          <thead><tr><th>Target</th><th>Came from</th><th>Class</th><th>Strengths</th><th>Quality</th><th>Endpoints</th>{props.edit !== null && <th>Edit</th>}</tr></thead>
          <tbody>
            {shown.map((t) => (
              <tr key={t.name} class={props.edit !== null && pendingForTarget(props.edit.draft, t.name).length > 0 ? "config-pending-row" : undefined}>
                <td data-label="Target">{t.name}{props.edit?.draft.some((d) => d.kind === "remove_definition" && d.target === t.name) === true && <> <span class="config-mark">will be removed from the file</span></>}</td>
                <td data-label="Came from"><Origin source={t.source} /></td>
                <td data-label="Class">{show(t.class)}</td>
                <td data-label="Strengths">{list(t.strengths)}</td>
                <td data-label="Quality">{show(t.quality)}</td>
                <td data-label="Endpoints">
                  {t.endpoints.length === 0 ? DASH : t.endpoints.map((e, i) => (
                    <span class="kind" key={i}>{e.provider}/{e.model}{e.contextWindow !== null && ` · ${e.contextWindow.toLocaleString("en-US")} ctx`}</span>
                  ))}
                </td>
                {props.edit !== null && (
                  <td data-label="Edit">
                    {whyNotEditableTarget(t) === null ? <TargetEditor target={t} draft={props.edit.draft} listedIn={routesListing(props.model, t.name)} onAdd={props.edit.add} onDrop={props.edit.drop} /> : <span class="muted">{whyNotEditableTarget(t)}</span>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}

/**
 * Targets one to a line, in columns that fit the width, each with the provider and model it goes to when the target is known: a
 * pool of two dozen long names reads as a list and not as one run of text.
 */
function TargetList(props: { names: readonly string[]; byName: ReadonlyMap<string, Target> }) {
  return (
    <ul class="config-pool">
      {props.names.map((name) => {
        const endpoints = props.byName.get(name)?.endpoints ?? [];
        return (
          <li key={name}>
            {name}
            {endpoints.length > 0 && <span class="kind">{endpoints.map((e) => `${e.provider}/${e.model}`).join(", ")}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** One route in full: how it was chosen, its pool or its own list, what it leaves out, and (with the edit controls) what the draft does to it. */
function RouteDetail(props: { route: Route; model: ConfigModel; byName: ReadonlyMap<string, Target>; edit: Editing | null }) {
  const { route } = props;
  const editable = props.edit !== null && listsOwnTargets(route);
  const pending = pendingForRoute(props.edit?.draft ?? [], route.name);
  return (
    <div class="config-route-detail" role="region" aria-label={`Route ${route.name}`}>
      <h4>{route.name}</h4>
      <p class="muted">{show(route.type)} · from <Origin source={route.source} />{route.members !== null && ` · ${route.members.length.toString()} in the pool, ${route.leftOut.length.toString()} left out`}</p>
      {route.members === null ? (
        <>
          <p class="muted">No resolved pool is given for this route.{route.targets.length > 0 && " It lists these targets itself:"}</p>
          {route.targets.length > 0 && !editable && <TargetList names={route.targets} byName={props.byName} />}
          {editable && props.edit !== null && (
            <>
              <ul class="config-edit-list">
                {route.targets.map((n) => {
                  const gone = pending.removed.get(n);
                  return (
                    <li key={n}>
                      {gone === undefined ? n : <><s class="config-struck">{n}</s> <span class="config-mark">will be removed</span></>}{" "}
                      {gone === undefined
                        ? <button type="button" onClick={() => { props.edit?.add({ kind: "remove_target", route: route.name, target: n }); }} aria-label={`Remove ${n} from route ${route.name}`}>Remove</button>
                        : <button type="button" onClick={() => { props.edit?.drop(gone); }} aria-label={`Undo removing ${n} from route ${route.name}`}>Undo</button>}
                    </li>
                  );
                })}
                {[...pending.added].map(([n, line]) => (
                  <li key={`add-${n}`}>{n} <span class="config-mark">will be added</span>{" "}<button type="button" onClick={() => { props.edit?.drop(line); }} aria-label={`Undo adding ${n} to route ${route.name}`}>Undo</button></li>
                ))}
              </ul>
              <AddTarget route={route} model={props.model} onAdd={props.edit.add} />
            </>
          )}
        </>
      ) : (
        <>
          <p><strong>In the pool ({route.members.length.toString()}):</strong></p>
          <TargetList names={route.members} byName={props.byName} />
          {props.edit !== null && <p class="muted">This is a pool: its members follow the targets' strengths, so change a target's strengths to change it.</p>}
          {route.leftOut.length === 0 ? (
            <p class="muted">Nothing is left out of the pool.</p>
          ) : (
            <>
              <p><strong>Left out ({route.leftOut.length.toString()}):</strong></p>
              <ul>{route.leftOut.map((l) => <li key={l.target}>{l.target}: {show(l.reason)}</li>)}</ul>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** The routes as a list, and the one selected in full beside it. The selection is the `route` in the address, matched against the names listed. */
function Routes(props: { model: ConfigModel; edit: Editing | null; selected: Route | null; select: (name: string) => void }) {
  const byName = new Map(props.model.targets.map((t) => [t.name, t] as const));
  return (
    <details open class="config-section">
      <summary><h3>Routes ({props.model.routes.length.toString()})</h3></summary>
      {props.edit !== null && <Note edit={props.edit} where="routes" />}
      <div class="config-routes-layout">
        <ul class="config-route-list">
          {props.model.routes.map((r) => (
            <li key={r.name}>
              <button type="button" class={r === props.selected ? "nav-item current" : "nav-item"} aria-current={r === props.selected ? "true" : undefined} onClick={() => { props.select(r.name); }}>
                <strong>{r.name}</strong>
                <span class="muted">{show(r.type)} · {r.members !== null ? `${r.members.length.toString()} in the pool` : `${r.targets.length.toString()} listed`}</span>
              </button>
            </li>
          ))}
        </ul>
        {props.selected === null
          ? <p class="muted">Choose a route to see its pool, what it leaves out and its targets.</p>
          : <RouteDetail route={props.selected} model={props.model} byName={byName} edit={props.edit} />}
      </div>
    </details>
  );
}

function keyLine(k: Key): string {
  return [k.requestsPerMinute === null ? null : `${k.requestsPerMinute.toString()}/min`, k.concurrent === null ? null : `${k.concurrent.toString()} at once`].filter((p): p is string => p !== null).join(" · ") || DASH;
}

function Keys(props: { model: ConfigModel }) {
  return (
    <details open class="config-section">
      <summary><h3>Keys ({props.model.keys.length.toString()})</h3></summary>
      <table class="overrides-table config-table">
        <thead><tr><th>Key</th><th>May use</th><th>Over budget</th><th>Limits</th><th>Rate</th><th>Profile</th><th>Actor</th><th>Owner</th><th>Reads config</th></tr></thead>
        <tbody>
          {props.model.keys.map((k) => (
            <tr key={k.id}>
              <td data-label="Key">{k.id}</td>
              <td data-label="May use">{list(k.allowedRoutes)}</td>
              <td data-label="Over budget">{show(k.overBudget)}</td>
              <td data-label="Limits">{limitsText(k)}</td>
              <td data-label="Rate">{keyLine(k)}</td>
              <td data-label="Profile">{show(k.profile)}</td>
              <td data-label="Actor">{show(k.actor)}</td>
              <td data-label="Owner">{show(k.owner)}</td>
              <td data-label="Reads config">{yesNo(k.readConfig)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function profileLine(p: Profile): string {
  return [p.maxRequestUsd === null ? null : `${money(p.maxRequestUsd) ?? ""}/request`, p.requestsPerMinute === null ? null : `${p.requestsPerMinute.toString()}/min`, p.concurrent === null ? null : `${p.concurrent.toString()} at once`].filter((x): x is string => x !== null).join(" · ") || DASH;
}

function Who(props: { model: ConfigModel }) {
  const { profiles, actors, credentials, selectors } = props.model;
  return (
    <details open class="config-section">
      <summary><h3>Profiles, actors and admin credentials</h3></summary>
      <h4>Profiles ({profiles.length.toString()})</h4>
      {profiles.length === 0 ? <p class="muted">No profile is defined.</p> : (
        <table class="overrides-table config-table">
          <thead><tr><th>Profile</th><th>May use</th><th>Over budget</th><th>Limits</th><th>Per request, rate</th></tr></thead>
          <tbody>
            {profiles.map((p) => (
              <tr key={p.name}>
                <td data-label="Profile">{p.name}</td>
                <td data-label="May use">{list(p.allowedRoutes)}</td>
                <td data-label="Over budget">{show(p.overBudget)}</td>
                <td data-label="Limits">{limitsText(p)}</td>
                <td data-label="Per request, rate">{profileLine(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h4>Actors ({actors.length.toString()})</h4>
      {actors.length === 0 ? <p class="muted">No actor is defined.</p> : (
        <table class="overrides-table config-table">
          <thead><tr><th>Actor</th><th>Kind</th><th>Name</th><th>Owner</th><th>Keys</th></tr></thead>
          <tbody>
            {actors.map((a) => (
              <tr key={a.id}>
                <td data-label="Actor">{a.id}</td>
                <td data-label="Kind">{show(a.kind)}</td>
                <td data-label="Name">{show(a.displayName)}</td>
                <td data-label="Owner">{show(a.owner)}</td>
                <td data-label="Keys">{list(a.keys)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h4>Admin credentials ({credentials.length.toString()})</h4>
      {credentials.length === 0 ? <p class="muted">No admin credential is configured.</p> : (
        <table class="overrides-table config-table">
          <thead><tr><th>Credential</th><th>Scopes</th><th>Expires</th><th>Revoked</th></tr></thead>
          <tbody>
            {credentials.map((c) => (
              <tr key={c.id}>
                <td data-label="Credential">{c.id}</td>
                <td data-label="Scopes">{list(c.scopes)}</td>
                <td data-label="Expires">{c.expires === "" ? "never" : c.expires}</td>
                <td data-label="Revoked">{yesNo(c.revoked)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p class="muted">{selectors.toString()} selector rule{selectors === 1 ? "" : "s"} in force; they are matched in order and are read in the configuration file.</p>
    </details>
  );
}

/**
 * The Config view: what the running gateway loaded, from `GET /admin/v1/config` with the `read` scope the page holds. It only
 * reads. The API omits every secret and the page shows only the fields `readConfig` names (a provider's key is "set" or "not
 * set", never shown), and every string from the gateway is rendered as text. The target filter is applied here and never sent.
 */
interface Editing {
  add: (intent: Intent) => void;
  drop: (intent: Intent) => void;
  draft: readonly Intent[];
  /** What the last choice was, in words, and which section it was made in. */
  note: { where: "targets" | "routes"; text: string } | null;
}

/** A polite line naming the last choice and the draft's size, where the controls are. Text only. */
function Note(props: { edit: Editing | null; where: "targets" | "routes" }) {
  const note = props.edit?.note ?? null;
  return <p role="status" class="muted config-note">{note !== null && note.where === props.where ? note.text : ""}</p>;
}

export function ConfigView(props: { client: Client; onRefused: () => void; scopes?: readonly string[] }) {
  const [query, change] = useConfigQuery();
  const read = useRefreshed<ConfigModel>(async (signal) => readConfig(await props.client.configuration({ signal })), "config", REFRESH_MS["1m"], props.onRefused);
  const { data, failure } = read;
  // The first fingerprint this page saw, so a later one says the gateway reloaded while the page was open. Kept in memory only.
  const first = useRef<string | null>(null);
  const fingerprint = data?.value.loaded.fingerprint ?? null;
  if (first.current === null && fingerprint !== null && fingerprint !== "") first.current = fingerprint;
  const [draft, setDraft] = useState<Intent[]>([]);
  const [showAll, setShowAll] = useState(false);
  // The route in the address counts only if the gateway lists it; any other value selects nothing.
  const selected = data?.value.routes.find((r) => r.name === query.route) ?? null;
  const rights: EditRights = rightsFor(props.scopes ?? []);
  const [note, setNote] = useState<Editing["note"]>(null);
  const size = (n: number) => `${n.toString()} ${n === 1 ? "change" : "changes"} in the draft`;
  const editing: Editing | null = rights.edit && (data?.value.loaded.fingerprint ?? "") !== ""
    ? {
        draft,
        note,
        add: (intent) => {
          const next = addIntent(draft, intent, data?.value);
          setDraft(next);
          const also = next.filter((d) => d.kind === "remove_target" && d.with !== undefined && intent.kind === "remove_definition" && d.with === intent.target && !draft.includes(d)).map((d) => (d.kind === "remove_target" ? d.route : ""));
          setNote({ where: intent.kind === "add_target" || intent.kind === "remove_target" ? "routes" : "targets", text: `${describe(intent)} is in the draft${also.length > 0 ? `, and so is removing it from ${also.length === 1 ? "route" : "routes"} ${also.join(", ")}` : ""}: ${size(next.length)}.` });
        },
        drop: (intent) => {
          const next = dropIntent(draft, intent);
          setDraft(next);
          setNote({ where: intent.kind === "add_target" || intent.kind === "remove_target" ? "routes" : "targets", text: `Undone: ${describe(intent)}. ${size(next.length)}.` });
        },
      }
    : null;
  const flow = useDraftFlow({ client: props.client, model: editing === null ? null : (data?.value ?? null), draft, refreshNow: read.refreshNow, onRefused: props.onRefused });
  const reloaded = first.current !== null && fingerprint !== null && fingerprint !== "" && fingerprint !== first.current;

  return (
    <section class="config-view">
      <div class="query-bar config-bar">
        <label>
          Times in{" "}
          <select value={query.zone} onChange={(e) => { change({ zone: e.currentTarget.value === "utc" ? "utc" : "local" }); }}>
            <option value="local">my time zone</option>
            <option value="utc">UTC</option>
          </select>
        </label>
        <button type="button" onClick={read.refreshNow}>Refresh</button>
      </div>
      {data === null && failure === null && <p class="status">Loading…</p>}
      {failure !== null && (
        <p role="alert" class="error">
          {failure.message}
          {data !== null && ` What is shown is out of date: it is from ${clock(data.at)}.`}
        </p>
      )}
      {data !== null && (
        <div class={failure === null ? "" : "stale"}>
          {editing !== null && <DraftBar draft={draft} flow={flow} onDiscard={() => { setDraft([]); }} onAdd={editing.add} />}
          {query.page === "overview" && (
            <>
              <Loaded model={data.value} zone={query.zone} reloadedAt={reloaded ? data.value.loaded.loadedAtMs : null} />
              <Warnings model={data.value} />
            </>
          )}
          {query.page === "routing" && (
            <>
              {!rights.edit && <p class="muted">Editing the configuration needs a credential with the config scope; this one can only read it.</p>}
              {editing !== null && <DraftLines draft={draft} causes={flow.why.causes} onDrop={(line) => { setDraft(draft.filter((x) => x !== line)); }} />}
              <Routes model={data.value} edit={editing} selected={selected} select={(name) => { change({ route: name }); setShowAll(false); }} />
              <Targets model={data.value} query={query} onChange={change} edit={editing} only={selected === null ? null : { route: selected.name, names: new Set(selected.members ?? selected.targets), showAll, setShowAll }} />
            </>
          )}
          {query.page === "providers" && <Providers model={data.value} />}
          {query.page === "access" && (
            <>
              <Keys model={data.value} />
              <Who model={data.value} />
            </>
          )}
          <p class="muted">Read at {clock(data.at)}. This is what the gateway loaded, not the file; compare the fingerprint with the one for your configuration.</p>
        </div>
      )}
    </section>
  );
}
