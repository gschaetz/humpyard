import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Refresher, type Failure } from "./refresh";

export interface Refreshed<T> {
  data: { value: T; at: number } | null;
  failure: Failure | null;
  loading: boolean;
  /** Reads again now and starts the period over. */
  refreshNow: () => void;
}

/**
 * One read that repeats on a period under the rules of the query view (visible only, no overlap, back off, stop on refusal),
 * for a view whose data is a single request. `load` is read through a ref, so it always sees the latest filters; a change of
 * `key` (the filters, as text) reads again at once and drops the request in flight. With `periodMs` of 0 nothing repeats.
 */
export function useRefreshed<T>(
  load: (signal: AbortSignal) => Promise<T>,
  key: string,
  periodMs: number,
  onRefused: () => void,
  paused = false,
): Refreshed<T> {
  const [data, setData] = useState<{ value: T; at: number } | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(load);
  latest.current = load;
  const refused = useRef(onRefused);
  refused.current = onRefused;

  const refresher = useMemo(
    () =>
      new Refresher<T>({
        load: (signal) => latest.current(signal),
        onData: (value, at) => {
          setData({ value, at });
          setFailure(null);
        },
        onFailure: setFailure,
        onRefused: () => { refused.current(); },
        onRunning: setLoading,
      }),
    [],
  );

  useEffect(() => {
    // An opened decision does not move under the reader: while paused nothing is read until the key changes.
    refresher.setPeriod(paused ? 0 : periodMs);
    refresher.restart();
  }, [refresher, key, periodMs, paused]);
  useEffect(() => {
    const onVisibility = () => { refresher.visibilityChanged(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      refresher.stop();
    };
  }, [refresher]);

  return { data, failure, loading, refreshNow: () => { refresher.restart(); } };
}
