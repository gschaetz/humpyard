import { Fragment } from "preact";
import { useEffect, useState } from "preact/hooks";
import { ApiError, type Client, type Decision } from "./api/client";
import { DecisionsTable } from "./decision-rows";
import { DEFAULT_DECISIONS, NAME, SINCE_MS, serialiseDecisions } from "./decisions-query";
import { decisionsFor, failuresOf } from "./flow-decisions";
import { clock, ms } from "./format";
import { loadFlow, readGrouping, type FlowData } from "./flow-data";
import { flowGroups, modelOf, NOUNS, type FlowGroup } from "./flow-group";
import { layoutFlow, type Layout, type Track } from "./flow-layout";
import { firstClick, pressed, sortRows, type Figures, type Sort, type SortKey } from "./flow-sort";
import { DEFAULT_FLOW, FLOW_WINDOWS, GROUPINGS, GROUPING_LABELS, PERSPECTIVES, PERSPECTIVE_LABELS, PICK, parseFlow, serialiseFlow, type FlowQuery, type Grouping } from "./flow-query";
import { REFRESH_MS } from "./query";
import { useRefreshed } from "./use-refreshed";

/** The query in the URL fragment, and a way to change it. Nothing else is kept anywhere. */
function useFlowQuery(): [FlowQuery, (change: Partial<FlowQuery>) => void] {
  const [query, setQuery] = useState(() => parseFlow(window.location.hash));
  useEffect(() => {
    const onHash = () => { setQuery(parseFlow(window.location.hash)); };
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("hashchange", onHash); };
  }, []);
  const change = (patch: Partial<FlowQuery>) => {
    setQuery((current) => {
      // A selection belongs to the route, grouping, window and key it was made in: change one and it goes.
      const moved = patch.pick === undefined && (patch.route !== undefined || patch.by !== undefined || patch.window !== undefined || patch.key !== undefined);
      const next = { ...current, ...patch, ...(moved ? { pick: "" } : {}) };
      window.history.replaceState(null, "", `#${serialiseFlow(next)}`);
      return next;
    });
  };
  return [query, change];
}

// The drawing's geometry, in the units of its viewBox.
const WIDTH = 960;
const TRUNK_X0 = 0;
const SWITCH_X = 150;
const BEND_END_X = 400;
const TRACK_END_X = 460;
const RING_X = 494;
const LABEL_X = 516;
const SLOT_MIN = 32;
const SLOT_GAP = 8;
const PAD = 16;
/** Room above the trunk for its two-line label, so a route with a single thick track is not drawn off the top. */
const LABEL_SPACE = 44;
const NAME_CHARS = 34;

function percent(share: number): string {
  if (share <= 0) return "0%";
  if (share < 0.001) return "<0.1%";
  return `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;
}

function shorten(name: string, chars = NAME_CHARS): string {
  return name.length <= chars ? name : `${name.slice(0, chars - 1)}…`;
}

type Noun = (typeof NOUNS)[Grouping];

function title(track: Track, noun: Noun): string {
  if (track.kind === "others") return `${track.count.toString()} other ${noun.many}`;
  if (track.kind === "unanswered") return "answered by no target";
  return track.id;
}

interface Placed {
  track: Track;
  /** Where the track's band sits against the trunk at the switch, and where its row is. */
  from: number;
  to: number;
}

/** Stacks the tracks inside the trunk's thickness at the switch and gives each its own row on the right. */
function place(tracks: readonly Track[]): { placed: Placed[]; trunk: number; mid: number; height: number } {
  const trunk = tracks.reduce((sum, t) => sum + t.width, 0);
  const rows = tracks.map((t) => Math.max(SLOT_MIN, t.width + SLOT_GAP));
  const rowsHeight = rows.reduce((sum, r) => sum + r, 0);
  // The trunk's centre line: the middle of the rows, unless the trunk is so thick (one track carrying everything) that
  // its label would then sit above the drawing.
  const mid = Math.max(rowsHeight / 2, trunk / 2 + LABEL_SPACE) + PAD;
  const height = mid + Math.max(rowsHeight / 2, trunk / 2) + PAD;
  let packed = mid - trunk / 2;
  let top = mid - rowsHeight / 2;
  const placed = tracks.map((track, i) => {
    const row = rows[i] ?? SLOT_MIN;
    const item = { track, from: packed + track.width / 2, to: top + row / 2 };
    packed += track.width;
    top += row;
    return item;
  });
  return { placed, trunk, mid, height };
}

function curve(from: number, to: number): string {
  const mid = (SWITCH_X + BEND_END_X) / 2;
  return `M${SWITCH_X.toString()},${from.toFixed(1)} C${mid.toString()},${from.toFixed(1)} ${mid.toString()},${to.toFixed(1)} ${BEND_END_X.toString()},${to.toFixed(1)} L${TRACK_END_X.toString()},${to.toFixed(1)}`;
}

function Band(props: { d: string; width: number; dy: number; failed?: boolean; muted?: boolean }) {
  if (props.width <= 0) return null;
  const cls = props.failed === true ? "flow-band flow-failed" : props.muted === true ? "flow-band flow-muted" : "flow-band";
  return <path class={cls} d={props.d} style={{ strokeWidth: props.width, transform: `translateY(${props.dy.toFixed(1)}px)` }} fill="none" />;
}

/** A p90 as written beside a figure: the Models table's duration, and "at most" when it is an upper bound (a provider's). */
function p90Text(p90: number | null, bound: boolean): string {
  return p90 === null ? "" : `p90 ${bound ? "at most " : ""}${ms(p90)}`;
}

function Label(props: { track: Track; layout: Layout; y: number; noun: Noun }) {
  const { track, layout } = props;
  const failures = layout.perspective === "failures";
  const detail =
    track.kind === "unanswered"
      ? `${track.value.toString()} requests · ${percent(track.share)}`
      : failures
        ? `${track.value.toString()} attempts · ${track.failed.toString()} failed (${percent(track.value > 0 ? track.failed / track.value : 0)})`
        : `${track.value.toString()} requests · ${percent(track.share)}`;
  const latency = p90Text(track.p90, track.p90Bound);
  return (
    <g class="flow-label">
      <text x={LABEL_X} y={props.y - 3} class="flow-name">{shorten(track.kind === "target" ? track.id : title(track, props.noun))}</text>
      <text x={LABEL_X} y={props.y + 12} class="flow-detail">{latency === "" ? detail : `${detail} · ${latency}`}</text>
    </g>
  );
}

/**
 * One route drawn as the mark is: a trunk, a switch and a track per target. A track's width is its share of the trunk. In
 * Failures the failed part is a hatched band beside the one that succeeded; it ends at a cross, because the statistics do
 * not say which target an attempt went on to. Every figure is also in the table below, and names are text nodes.
 */
function Diagram(props: { layout: Layout; route: string; window: string; by: Grouping; pick: string; onPick: (id: string) => void }) {
  const noun = NOUNS[props.by];
  const { layout } = props;
  const { placed, trunk, mid, height } = place(layout.tracks);
  const name = `${props.route}: ${layout.trunk.toString()} ${layout.unit} in the last ${props.window}, drawn as ${layout.tracks.length.toString()} tracks, one per ${noun.one} (${PERSPECTIVE_LABELS[layout.perspective]}). The table below has the figures.`;
  return (
    <svg class="flow" viewBox={`0 0 ${WIDTH.toString()} ${height.toFixed(0)}`} role="img" aria-label={name}>
      <defs>
        <pattern id="flow-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="7" height="7" class="flow-hatch-bg" />
          <rect width="3" height="7" class="flow-hatch-line" />
        </pattern>
      </defs>
      <path class="flow-band flow-muted" d={`M${TRUNK_X0.toString()},${mid.toFixed(1)} L${SWITCH_X.toString()},${mid.toFixed(1)}`} fill="none" style={{ strokeWidth: trunk }} />
      <g class="flow-label">
        <text x={TRUNK_X0} y={mid - trunk / 2 - 26} class="flow-name">{shorten(props.route, 20)}</text>
        <text x={TRUNK_X0} y={mid - trunk / 2 - 10} class="flow-detail">{`${layout.trunk.toString()} ${layout.unit}`}</text>
      </g>
      {placed.map(({ track, from, to }) => {
        const d = curve(from, to);
        const failedWidth = track.failedWidth;
        const okWidth = track.width - failedWidth;
        const muted = track.kind !== "target";
        // The drawing is an image to assistive technology, so selecting here is for the pointer; the table has the buttons.
        const pickable = track.kind === "target" && PICK.test(track.id);
        const picked = pickable && track.id === props.pick;
        return (
          <g key={track.id} class={picked ? "flow-track flow-picked" : pickable ? "flow-track flow-pickable" : "flow-track"} onClick={pickable ? () => { props.onPick(track.id); } : undefined}>
            <title>{title(track, noun)}</title>
            <Band d={d} width={okWidth} dy={-failedWidth / 2} muted={muted} />
            <Band d={d} width={failedWidth} dy={okWidth / 2} failed />
            {failedWidth > 0 && (
              <path class="flow-cross" d={`M${(TRACK_END_X + 6).toString()},${(to + okWidth / 2 - 5).toFixed(1)} l10,10 m-10,0 l10,-10`} fill="none" />
            )}
            <circle cx={RING_X} cy={to} r={7} class="flow-ring" />
            <Label track={track} layout={layout} y={to} noun={noun} />
          </g>
        );
      })}
      <circle cx={SWITCH_X} cy={mid} r={28} class="flow-switch-ring" />
      <circle cx={SWITCH_X} cy={mid} r={18} class="flow-switch" />
    </svg>
  );
}

/** A row's figures for sorting, as the table shows them: a dash is no figure. */
function figuresOf(t: Track): Figures {
  const none = t.kind === "unanswered";
  return {
    name: title(t, NOUNS.target),
    answered: none ? null : t.answered,
    share: t.share,
    attempts: none ? null : t.attempts,
    failures: none ? null : t.failures,
    rate: none || t.attempts === 0 ? null : t.failures / t.attempts,
    p90: none ? null : t.p90,
  };
}

function memberFigures(m: FlowGroup, trunk: number, traffic: boolean): Figures {
  return {
    name: modelOf(m.group),
    answered: m.answered,
    share: trunk > 0 ? (traffic ? m.answered : m.attempts) / trunk : 0,
    attempts: m.attempts,
    failures: m.failures,
    rate: m.attempts === 0 ? null : m.failures / m.attempts,
    p90: m.p90 ?? null,
  };
}

const COLUMNS: readonly { key: SortKey; label: (by: Grouping) => string }[] = [
  { key: "name", label: (by) => GROUPING_LABELS[by] },
  { key: "answered", label: () => "Answered" },
  { key: "share", label: () => "Share" },
  { key: "attempts", label: () => "Attempts" },
  { key: "failures", label: () => "Failures" },
  { key: "rate", label: () => "Failure rate" },
  { key: "p90", label: () => "p90" },
];

function ariaSort(sort: Sort | null, key: SortKey): "ascending" | "descending" | "none" {
  return sort?.by !== key ? "none" : sort.descending ? "descending" : "ascending";
}

/** The direction a sort runs, worded for the column: names A to Z, figures largest first. */
function directionText(sort: Sort): string {
  if (sort.by === "name") return sort.descending ? "Z to A" : "A to Z";
  return sort.descending ? "Largest first" : "Smallest first";
}

/**
 * The table's sort for a phone, where the header row (and its buttons) is hidden: a select of the same columns and a way to
 * reverse the direction. It reads and writes the same sort the headers do, so the two cannot disagree. A stylesheet rule shows
 * it at phone width only; at other widths the headers are the control.
 */
function PhoneSort(props: { by: Grouping; sort: Sort | null; onSetSort: (sort: Sort | null) => void }) {
  const { sort } = props;
  return (
    <div class="flow-sort-phone">
      <label>
        Sort by{" "}
        <select
          value={sort?.by ?? ""}
          onChange={(e) => {
            const column = COLUMNS.find((c) => c.key === e.currentTarget.value);
            props.onSetSort(column === undefined ? null : firstClick(column.key));
          }}
        >
          <option value="">Drawing order</option>
          {COLUMNS.map((c) => <option key={c.key} value={c.key}>{c.label(props.by)}</option>)}
        </select>
      </label>
      {sort !== null && (
        <button type="button" title="Reverse the order" onClick={() => { props.onSetSort({ by: sort.by, descending: !sort.descending }); }}>
          {directionText(sort)}
        </button>
      )}
    </div>
  );
}

function Table(props: { layout: Layout; by: Grouping; sort: Sort | null; onSort: (key: SortKey) => void; onSetSort: (sort: Sort | null) => void; onResetSort: () => void; pick: string; onPick: (id: string) => void }) {
  const { layout, sort } = props;
  const noun = NOUNS[props.by];
  const traffic = layout.perspective === "traffic";
  const rows = sortRows(layout.tracks, figuresOf, sort);
  return (
    <>
    <PhoneSort by={props.by} sort={sort} onSetSort={props.onSetSort} />
    <table class="flow-table">
      <caption class="muted">
        Each track as text. In {PERSPECTIVE_LABELS[layout.perspective]}, share is of the {layout.trunk.toString()} {layout.unit} on the trunk.
        {sort !== null && (
          <>
            {" "}The drawing keeps its own order.{" "}
            <button type="button" onClick={props.onResetSort}>Back to the drawing's order</button>
          </>
        )}
      </caption>
      <thead>
        <tr>
          {COLUMNS.map((c) => (
            <th key={c.key} aria-sort={ariaSort(sort, c.key)}>
              <button type="button" class="sort" onClick={() => { props.onSort(c.key); }}>
                {c.label(props.by)}
                {sort?.by === c.key && <span aria-hidden="true">{sort.descending ? " ↓" : " ↑"}</span>}
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <Fragment key={t.id}>
            <tr>
              <th scope="row">
                {t.kind === "target" && PICK.test(t.id) ? (
                  <button type="button" class="pick" aria-pressed={t.id === props.pick} title={`Show the decisions behind ${t.id}`} onClick={() => { props.onPick(t.id); }}>{t.id}</button>
                ) : (
                  title(t, noun)
                )}
              </th>
              <td data-label="Answered">{t.kind === "unanswered" ? "none" : t.answered.toString()}</td>
              <td data-label="Share">{percent(t.share)}</td>
              <td data-label="Attempts">{t.kind === "unanswered" ? "—" : t.attempts.toString()}</td>
              <td data-label="Failures">{t.kind === "unanswered" ? "—" : t.failures.toString()}</td>
              <td data-label="Failure rate">{t.kind === "unanswered" || t.attempts === 0 ? "—" : percent(t.failures / t.attempts)}</td>
              <td data-label="p90">{t.kind === "unanswered" || t.p90 === null ? "—" : `${t.p90Bound ? "at most " : ""}${ms(t.p90)}`}</td>
            </tr>
            {/* A provider's endpoints, so what its track merges is still written down. */}
            {sortRows(t.members, (m) => memberFigures(m, layout.trunk, traffic), sort).map((m) => (
              <tr key={m.group} class="flow-member">
                <th scope="row">
                  {props.by === "provider" && PICK.test(m.group) ? (
                    <button type="button" class="pick" aria-pressed={m.group === props.pick} title={`Show the decisions behind ${m.group}`} onClick={() => { props.onPick(m.group); }}>{modelOf(m.group)}</button>
                  ) : (
                    modelOf(m.group)
                  )}
                </th>
                <td data-label="Answered">{m.answered.toString()}</td>
                <td data-label="Share">{percent(layout.trunk > 0 ? (traffic ? m.answered : m.attempts) / layout.trunk : 0)}</td>
                <td data-label="Attempts">{m.attempts.toString()}</td>
                <td data-label="Failures">{m.failures.toString()}</td>
                <td data-label="Failure rate">{m.attempts === 0 ? "—" : percent(m.failures / m.attempts)}</td>
                <td data-label="p90">{m.p90 === null || m.p90 === undefined ? "—" : ms(m.p90)}</td>
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
    </>
  );
}

/** The most decisions the gateway returns in one read: the page asks for all of them and says so when they were all used. */
const READ_LIMIT = 500;

type Behind = { log: false } | { log: true; rows: Decision[] };

/**
 * The decisions behind a selected track. It exists only while a track is selected, so nothing is read until then: one read of
 * the newest decisions of the route, key and window on the page, kept to the ones the track took part in. The gateway cannot
 * filter by track, so what is shown is what was read, and the list says when that was everything it could ask for.
 */
function Behind(props: { client: Client; route: string; key_: string; window: (typeof FLOW_WINDOWS)[number]; by: Grouping; pick: string; onClear: () => void; onRefused: () => void }) {
  const { client, route, window: span, by, pick } = props;
  const read = useRefreshed<Behind>(
    async (signal) => {
      try {
        const rows = await client.decisions({ route, key: props.key_ === "" ? undefined : props.key_, sinceMs: Date.now() - SINCE_MS[span], limit: READ_LIMIT }, { signal });
        return { log: true, rows };
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 404) return { log: false };
        throw failure;
      }
    },
    JSON.stringify({ route, key: props.key_, span }),
    REFRESH_MS["1m"],
    props.onRefused,
  );
  const { data, failure } = read;
  const rows = data !== null && data.value.log ? data.value.rows : [];
  const matched = decisionsFor(rows, by, pick);
  const wider = `#${serialiseDecisions({ ...DEFAULT_DECISIONS, route, key: props.key_, since: span })}`;
  return (
    <section class="flow-behind" aria-label={`Decisions behind ${pick}`}>
      <h3>
        Decisions behind {pick}{" "}
        <button type="button" onClick={props.onClear}>Clear selection</button>
      </h3>
      {data === null && failure === null && <p class="status">Loading…</p>}
      {failure !== null && (
        <p role="alert" class="error">
          {failure.message}
          {data !== null && ` What is shown is out of date: it is from ${clock(data.at)}.`}
        </p>
      )}
      {data !== null && !data.value.log && <p class="status">This gateway keeps no decision log, so there is nothing to show.</p>}
      {data !== null && data.value.log && (
        <div class={failure === null ? "" : "stale"}>
          <p class="muted">
            {matched.length === 0
              ? `None of the newest ${rows.length.toString()} decisions of ${route} in the last ${span} involve ${pick}.`
              : `${matched.length.toString()} of the newest ${rows.length.toString()} decisions of ${route} in the last ${span} involve ${pick}.`}
            {" "}A track took part when it served the request or was attempted.
          </p>
          {rows.length >= READ_LIMIT && (
            <p role="status" class="notice">
              This covers only the newest {READ_LIMIT.toString()} decisions of the route, the most the gateway returns, so older ones are not here.{" "}
              <a href={wider}>Search the Decisions view for the route and window</a>
            </p>
          )}
          {matched.length > 0 && <DecisionsTable decisions={matched} zone="local" open={(request) => `#${serialiseDecisions({ ...DEFAULT_DECISIONS, request })}`} note={(d) => failuresOf(d, by, pick)} />}
        </div>
      )}
    </section>
  );
}

function Controls(props: { query: FlowQuery; data: FlowData | null; onChange: (patch: Partial<FlowQuery>) => void; onRefresh: () => void }) {
  const { query, data, onChange } = props;
  const routes = data?.routes ?? [];
  // A route in the link that has no traffic is still named, so the choice in force is never hidden.
  const named = query.route !== "" && !routes.some((r) => r.group === query.route);
  // "Busiest" is only the first pick: the busiest route differs from window to window, so a change of window or key keeps the
  // route being looked at instead of swapping the picture for another route. A change of grouping needs no pin: the route
  // totals do not depend on it, and pinning would change the read's key and read again for nothing.
  // Only a name the fragment would accept is pinned, so what is written to the address is always something it reads back.
  const pin: Partial<FlowQuery> = query.route === "" && data !== null && NAME.test(data.route) ? { route: data.route } : {};
  return (
    <div class="query-bar flow-bar">
      <label>
        Route{" "}
        <select value={query.route} onChange={(e) => { onChange({ route: parseFlow(`route=${encodeURIComponent(e.currentTarget.value)}`).route }); }}>
          <option value="">busiest</option>
          {named && <option value={query.route}>{query.route}</option>}
          {routes.map((r) => <option key={r.group} value={r.group}>{r.group} ({r.requests.toString()})</option>)}
        </select>
      </label>
      <label>
        Show{" "}
        <select value={query.perspective} onChange={(e) => { onChange({ perspective: parseFlow(`perspective=${e.currentTarget.value}`).perspective }); }}>
          {PERSPECTIVES.map((p) => <option key={p} value={p}>{PERSPECTIVE_LABELS[p]}</option>)}
        </select>
      </label>
      <label>
        Group by{" "}
        <select value={query.by} onChange={(e) => { onChange({ by: parseFlow(`by=${e.currentTarget.value}`).by }); }}>
          {GROUPINGS.map((g) => <option key={g} value={g}>{GROUPING_LABELS[g]}</option>)}
        </select>
      </label>
      <label>
        Last{" "}
        <select value={query.window} onChange={(e) => { onChange({ ...pin, window: parseFlow(`window=${e.currentTarget.value}`).window }); }}>
          {FLOW_WINDOWS.map((w) => <option key={w} value={w}>{w}</option>)}
        </select>
      </label>
      <label>
        Key{" "}
        <input type="search" value={query.key} maxLength={64} placeholder="any" onChange={(e) => { onChange({ ...pin, key: parseFlow(`key=${encodeURIComponent(e.currentTarget.value.trim())}`).key }); }} />
      </label>
      <button type="button" onClick={props.onRefresh}>Refresh</button>
    </div>
  );
}

/**
 * The Flow view: one route's traffic drawn as tracks from a switch, from `/admin/v1/stats` as it is (a route grouping, then
 * that route grouped by target). Nothing is requested that another view does not already read, and no name from the gateway
 * or the fragment is ever rendered as markup.
 */
export function FlowView(props: { client: Client; onRefused: () => void; up: boolean }) {
  const { client } = props;
  const [query, change] = useFlowQuery();
  const [showAll, setShowAll] = useState(false);
  // How the table is ordered is a reading preference: it lives here and not in the address, and it changes no request.
  const [sort, setSort] = useState<Sort | null>(null);
  // Endpoint and Provider are drawn from the same read, so the key follows what is asked of the gateway, not the grouping, and a
  // selected track changes nothing the statistics are asked.
  const read = useRefreshed<FlowData>((signal) => loadFlow(client, query, signal), JSON.stringify({ ...query, by: readGrouping(query.by), pick: "" }), REFRESH_MS["1m"], props.onRefused);
  const { data, failure } = read;
  const flow = data?.value ?? null;
  // What the figures on the page are grouped by: what was read, until the read for the chosen grouping lands.
  const drawnBy: Grouping = flow === null ? query.by : flow.grouping === "target" ? "target" : query.by === "target" ? "endpoint" : query.by;
  const noun = NOUNS[drawnBy];
  const groups = flow === null ? [] : flowGroups(flow.targets, drawnBy);
  const layout = flow === null ? null : layoutFlow(flow.requests, groups, query.perspective, showAll);
  const longer = FLOW_WINDOWS.filter((w) => FLOW_WINDOWS.indexOf(w) > FLOW_WINDOWS.indexOf(query.window));
  // The figures on the page belong to the window and key they were read for, which is not the query's until the new read lands.
  const pending = flow !== null && (flow.window !== query.window || flow.key !== query.key || flow.grouping !== readGrouping(query.by));
  // A selection is kept only while it names a track of the figures shown (whatever the perspective): one that does not is
  // dropped, no decisions are read for it, and the page says so.
  const picking = query.pick !== "" && flow !== null && flow.route !== "" && !pending;
  // A pick names a track, or under the Provider grouping an endpoint listed under its provider.
  const picked = picking && groups.some((g) => g.group === query.pick || (drawnBy === "provider" && (g.members ?? []).some((m) => m.group === query.pick)));
  // The name of a pick that was dropped from the address for naming nothing, kept to say so until dismissed.
  const [dropped, setDropped] = useState("");
  useEffect(() => {
    if (picking && !picked) {
      setDropped(query.pick);
      change({ pick: "" });
    }
  }, [picking, picked, query.pick]);
  const choose = (id: string) => { setDropped(""); change({ pick: id === query.pick ? "" : id }); };

  return (
    <section class="flow-view">
      <Controls query={query} data={flow} onChange={change} onRefresh={read.refreshNow} />
      {data === null && failure === null && <p class="status">Loading…</p>}
      {failure !== null && (
        <p role="alert" class="error">
          {failure.message}
          {data !== null && ` What is shown is out of date: it is from ${clock(data.at)}.`}
        </p>
      )}
      {flow !== null && data !== null && flow.route === "" && (
        <div class="status">
          <p>
            {props.up
              ? "Nothing has gone through the gateway yet. Open Models and use Connect a tool to send a request."
              : `No request went through any route in the last ${query.window}.`}
          </p>
          {longer.length > 0 && (
            <p>
              Look further back:{" "}
              {longer.map((w) => (
                <button key={w} type="button" onClick={() => { change({ window: w }); }}>{w}</button>
              ))}
            </p>
          )}
        </div>
      )}
      {flow !== null && data !== null && layout !== null && flow.route !== "" && (
        <div class={failure === null && !pending ? "" : "stale"}>
          {pending && <p class="muted">Reading the last {query.window}…</p>}
          {flow.fellBack && (
            <p role="status" class="notice">Route {query.route} had no requests in the last {flow.window}, so {flow.route}, the busiest, is shown.</p>
          )}
          <p class="muted">
            {flow.route} · last {flow.window} · {layout.trunk.toString()} {layout.unit} · read at {clock(data.at)}
            {flow.key !== "" && ` · key ${flow.key}`}
          </p>
          {flow.truncated && (
            <p role="status" class="notice">These figures cover the newest decisions only: the gateway summarises at most 50,000 per read.</p>
          )}
          {layout.perspective === "failures" && (
            <p class="muted">In Failures the trunk counts attempts, not requests: a request that fails over makes more than one.</p>
          )}
          {layout.perspective === "traffic" && layout.silent > 0 && (
            <p class="muted">
              {layout.silent.toString()} {layout.silent === 1 ? noun.one : noun.many} took part but answered nothing, so
              {layout.silent === 1 ? " it has" : " they have"} no track here.{" "}
              <button type="button" onClick={() => { change({ perspective: "failures" }); }}>Show Failures</button>
            </p>
          )}
          {layout.tracks.length === 0 ? (
            <p class="status">No target answered a request on this route in the last {query.window}.</p>
          ) : (
            <>
              <Diagram layout={layout} route={flow.route} window={flow.window} by={drawnBy} pick={picked ? query.pick : ""} onPick={choose} />
              <Table layout={layout} by={drawnBy} sort={sort} onSort={(key) => { setSort((current) => pressed(current, key)); }} onSetSort={setSort} onResetSort={() => { setSort(null); }} pick={picked ? query.pick : ""} onPick={choose} />
              {(layout.hidden > 0 || showAll) && layout.all.length > 12 && (
                <p class="muted">
                  <button type="button" onClick={() => { setShowAll(!showAll); }}>
                    {showAll ? "Show the widest 12" : `Show all ${layout.all.length.toString()} ${noun.many}`}
                  </button>
                </p>
              )}
            </>
          )}
          {dropped !== "" && (
            <p role="status" class="notice">
              {dropped} is not one of these figures, so no decisions are shown for it.{" "}
              <button type="button" onClick={() => { setDropped(""); }}>Dismiss</button>
            </p>
          )}
          {picked && (
            <Behind client={client} route={flow.route} key_={flow.key} window={flow.window} by={drawnBy} pick={query.pick} onClear={() => { change({ pick: "" }); }} onRefused={props.onRefused} />
          )}
        </div>
      )}
    </section>
  );
}

export { DEFAULT_FLOW };
