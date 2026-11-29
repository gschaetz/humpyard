import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Client, Health, Series, Stats } from "./api/client";
import { Bars } from "./bars";
import { BaselineStrip } from "./baseline-strip";
import { effectiveBaseline, isUnknownBaseline, offeredBaselines, type Offered } from "./baseline";
import { LineChart } from "./chart";
import { timeZoneId } from "./chart-data";
import { clock } from "./format";
import { buildRows, type ModelRow } from "./models";
import { QueryBar, type View } from "./query-bar";
import { INTERVALS, REFRESH_MS, parseQuery, serialiseQuery, type Query } from "./query";
import { Refresher, type Failure } from "./refresh";
import { Table } from "./table";

/** What one read brings back; `series` is null when the gateway has no series endpoint. */
interface Data {
  series: Series | null;
  stats: Stats;
  health: Health;
  /** The gateway refused `baseline` as unknown (it predates the parameter), so the read was made without it. */
  baselineIgnored: boolean;
}

/** The most series asked for: also what the chart can tell apart. */
const SERIES_LIMIT = 8;

/** The query in the URL fragment, and a way to change it. Nothing else is kept anywhere. */
function useFragmentQuery(): [Query, (change: Partial<Query>) => void] {
  const [query, setQuery] = useState(() => parseQuery(window.location.hash));
  useEffect(() => {
    const onHash = () => { setQuery(parseQuery(window.location.hash)); };
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("hashchange", onHash); };
  }, []);
  const change = (patch: Partial<Query>) => {
    setQuery((current) => {
      const next = { ...current, ...patch };
      window.history.replaceState(null, "", `#${serialiseQuery(next)}`);
      return next;
    });
  };
  return [query, change];
}

/**
 * The query view: a query bar, the chosen metric over time (or as a ranking), and a table of the groups, from
 * `/admin/v1/stats`, `/admin/v1/stats/series` and `/admin/v1/health` only. It reads again when the query changes and, on
 * the chosen period, while the page is visible. Every name in it came from the gateway's configuration or from clients
 * and is rendered as text. After a failed refresh the earlier numbers stay, marked out of date with the time they are from;
 * nothing is left looking current.
 */
export function QueryView(props: { client: Client; onRefused: () => void; preferBaseline?: boolean }) {
  const { client } = props;
  const [query, change] = useFragmentQuery();
  const [view, setView] = useState<View>("lines");
  const [data, setData] = useState<{ data: Data; at: number } | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [loading, setLoading] = useState(true);
  // The endpoints a baseline can be, from the configuration; none until it is read, and none when it cannot be.
  const [offered, setOffered] = useState<Offered[]>([]);
  // Whether the configuration has been read (or has failed to be): a link that names a baseline waits for this before its
  // first read, so the statistics are not read once without the baseline and again with it.
  const [configRead, setConfigRead] = useState(false);

  // The reader always sees the latest query without being rebuilt for it.
  const current = useRef(query);
  current.current = query;
  const baseline = effectiveBaseline(query.baseline, offered);
  const baselineNow = useRef(baseline);
  baselineNow.current = baseline;
  const onRefused = useRef(props.onRefused);
  onRefused.current = props.onRefused;

  const refresher = useMemo(
    () =>
      new Refresher<Data>({
        load: async (signal) => {
          const q = current.current;
          const filters = { route: q.route === "" ? undefined : q.route, target: q.target === "" ? undefined : q.target };
          // The series and the statistics are both heavy reads and the gateway allows one at a time on this surface,
          // so they are asked one after the other (a parallel pair would have the second refused as busy). Health is a
          // light read and goes with the first.
          const [series, health] = await Promise.all([
            client.series({ window: q.window, interval: INTERVALS[q.window], groupBy: q.group, limit: SERIES_LIMIT, ...filters }, { signal }),
            client.health({ signal }),
          ]);
          const ask = baselineNow.current;
          let baselineIgnored = false;
          let stats: Stats;
          try {
            stats = await client.stats({ window: q.window, groupBy: q.group, ...filters, baseline: ask === "" ? undefined : ask }, { signal });
          } catch (failure) {
            // A gateway older than this page refuses `baseline`: read again without it and say so.
            if (ask === "" || !isUnknownBaseline(failure)) throw failure;
            baselineIgnored = true;
            stats = await client.stats({ window: q.window, groupBy: q.group, ...filters }, { signal });
          }
          return { series, stats, health, baselineIgnored };
        },
        onData: (next, at) => {
          setData({ data: next, at });
          setFailure(null);
        },
        onFailure: setFailure,
        onRefused: () => { onRefused.current(); },
        onRunning: setLoading,
      }),
    [client],
  );

  // A change of anything that is asked of the gateway reads again at once and starts the period over.
  const asked = [query.window, query.group, query.metric, query.route, query.target, query.refresh, baseline].join("|");
  // A page that picks the comparison for the person waits for the configuration before its first read too.
  const ready = (query.baseline === "" && props.preferBaseline !== true) || configRead;
  useEffect(() => {
    if (!ready) return;
    refresher.setPeriod(REFRESH_MS[current.current.refresh]);
    refresher.restart();
  }, [refresher, asked, ready]);
  useEffect(() => {
    const onVisibility = () => { refresher.visibilityChanged(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      refresher.stop();
    };
  }, [refresher]);

  // The configuration changes only with a reload, so it is read when the view starts and on a manual refresh; a failed
  // read leaves no choice to offer and nothing else different.
  const loadOffered = useCallback(() => {
    client.config().then(
      (config) => {
        setOffered(offeredBaselines(config));
        setConfigRead(true);
      },
      () => {
        setOffered([]);
        setConfigRead(true);
      },
    );
  }, [client]);
  useEffect(() => {
    loadOffered();
  }, [loadOffered]);
  // Under `humpyard up` the comparison is chosen once, when the configuration is first read: the dearest endpoint with a price above zero (else the first built-in reference),
  // which is what the same traffic would have cost on the model a person would otherwise have sent everything to. Choosing
  // "none" afterwards sticks, because this runs only once.
  const defaulted = useRef(false);
  useEffect(() => {
    if (props.preferBaseline !== true || defaulted.current || !configRead) return;
    defaulted.current = true;
    // A free endpoint (a price of zero) is no comparison: it would show nothing saved against itself.
    const first = offered.find((o) => o.input > 0 || o.output > 0);
    if (query.baseline === "" && first !== undefined) change({ baseline: first.name });
  }, [props.preferBaseline, configRead, offered]);

  const rows = useMemo(() => {
    if (data === null) return [];
    let built = buildRows(data.data.stats, data.data.health, query.group);
    if (query.route !== "" || query.target !== "") built = built.filter((r) => r.stats !== null);
    return built;
  }, [data, query.group, query.route, query.target]);
  const shown: ModelRow[] = query.focus === "" ? rows : rows.filter((r) => r.group === query.focus);
  const filtered = query.route !== "" || query.target !== "";

  return (
    <section class="models">
      <QueryBar
        query={query}
        view={view}
        onQuery={change}
        onView={setView}
        onRefreshNow={() => {
          loadOffered();
          refresher.restart();
        }}
        offered={offered}
        baseline={baseline}
      />
      <Status data={data} failure={failure} loading={loading} period={query.refresh} />
      {data !== null && (
        <div class={failure === null ? "" : "stale"}>
          {data.data.stats.truncated && (
            <p role="status" class="notice">The statistics were cut short; the figures below may be incomplete.</p>
          )}
          {data.data.baselineIgnored && (
            <p role="status" class="notice">
              This gateway is older than this page and does not know the baseline comparison, so it is not shown. The table
              and chart are current.
            </p>
          )}
          {baseline !== "" && !data.data.baselineIgnored && <BaselineStrip stats={data.data.stats} />}
          {rows.length === 0 ? (
            <p class="status">{filtered ? "Nothing matched this query." : "No targets."}</p>
          ) : (
            <>
              {view === "bars" ? (
                <Bars rows={shown} metric={query.metric} focus={query.focus} onFocus={(focus) => { change({ focus }); }} />
              ) : data.data.series === null ? (
                <p role="status" class="notice">
                  This gateway cannot draw a series: it is older than this page. The table below is current.
                </p>
              ) : (
                <LineChart series={data.data.series} metric={query.metric} focus={query.focus} timeZone={timeZoneId(query.zone)} onFocus={(focus) => { change({ focus }); }} />
              )}
              <Table rows={shown} group={query.group} />
            </>
          )}
        </div>
      )}
    </section>
  );
}

function Status(props: { data: { at: number } | null; failure: Failure | null; loading: boolean; period: Query["refresh"] }) {
  const { data, failure } = props;
  if (data === null && failure === null) return <p class="status">Loading…</p>;
  return (
    <div class="refresh-status">
      {failure !== null && (
        <p role="alert" class="error">
          {failure.message}
          {data !== null && ` The numbers below are out of date: they are from ${clock(data.at)}.`}
        </p>
      )}
      {data !== null && failure === null && (
        <p class="muted" aria-live="off">
          Updated {clock(data.at)}
          {props.period === "off" ? " · not refreshing" : ` · every ${props.period}`}
          {props.loading ? " · updating…" : ""}
        </p>
      )}
    </div>
  );
}
