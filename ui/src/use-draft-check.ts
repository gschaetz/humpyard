import { useEffect, useRef, useState } from "preact/hooks";
import { ApiError, type Client, type ConfigEdit, type ConfigPatch } from "./api/client";
import { MAX_EDITS } from "./config-edit-model";

/** How long the draft must stay unchanged before it is sent, and the least time between two requests. Tests shorten them. */
export const timing = { pauseMs: 700, minIntervalMs: 2000 };

export type CheckState =
  /** Nothing to send: no edits, or more than the gateway takes. */
  | { kind: "idle" }
  /** The draft changed and has not been sent yet (the pause, the interval, or a hidden page). */
  | { kind: "waiting" }
  | { kind: "checking" }
  | { kind: "loads"; patch: ConfigPatch }
  /** The gateway or the network refused. `aboutDraft` is true when the gateway said the draft would not load. */
  | { kind: "refused"; message: string; aboutDraft: boolean };

interface Result { key: string; state: Extract<CheckState, { kind: "loads" | "refused" }> }

/**
 * Checks the draft by itself: one `POST /config/patch` with the edits and the fingerprint the page read, sent after the draft has
 * not changed for a short while. At most one request is in flight, two are never closer than the interval, none is sent while the
 * page is hidden, and after a refusal nothing more is sent until the draft or the fingerprint changes or the reader asks again.
 * A result belongs to the draft and fingerprint it was made for and is shown only for that key, so an answer that comes back for
 * an older draft is never shown as the result. The request writes nothing (ADR 0034).
 */
export function useDraftCheck(args: { client: Client; fingerprint: string; edits: readonly ConfigEdit[]; onRefused: () => void; refreshNow: () => void }): { state: CheckState; key: string; checkAgain: () => void } {
  const { client, fingerprint, edits } = args;
  const key = `${fingerprint}|${JSON.stringify(edits)}`;
  const sendable = edits.length > 0 && edits.length <= MAX_EDITS && fingerprint !== "";
  const [result, setResult] = useState<Result | null>(null);
  const [inFlight, setInFlight] = useState<string | null>(null);
  const [hidden, setHidden] = useState(typeof document !== "undefined" && document.hidden);
  // Bumped when a request ends or the reader asks again, so the effect looks at the current draft once more.
  const [tick, setTick] = useState(0);
  const lastSent = useRef(Number.NEGATIVE_INFINITY);
  const flying = useRef(false);
  const mounted = useRef(true);
  const latest = useRef(args);
  latest.current = args;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const on = () => { setHidden(document.hidden); };
    document.addEventListener("visibilitychange", on);
    return () => { document.removeEventListener("visibilitychange", on); };
  }, []);

  useEffect(() => {
    if (!sendable || hidden || flying.current || result?.key === key) return;
    const wait = Math.max(timing.pauseMs, lastSent.current + timing.minIntervalMs - Date.now());
    const sentKey = key;
    const timer = setTimeout(() => {
      if (flying.current) return;
      flying.current = true;
      lastSent.current = Date.now();
      setInFlight(sentKey);
      const done = (state: Result["state"]) => {
        flying.current = false;
        if (!mounted.current) return;
        setResult({ key: sentKey, state });
        setInFlight(null);
        setTick((t) => t + 1);
      };
      client.patchConfig(fingerprint, edits as ConfigEdit[]).then(
        (patch) => { done({ kind: "loads", patch }); },
        (e: unknown) => {
          if (e instanceof ApiError && e.status === 401) { flying.current = false; if (mounted.current) setInFlight(null); latest.current.onRefused(); return; }
          if (e instanceof ApiError && e.code === "stale_fingerprint") {
            done({ kind: "refused", aboutDraft: false, message: `${e.message} The configuration changed since this page read it${e.currentFingerprint === null ? "" : ` (it is now ${e.currentFingerprint})`}; the page reads it again.` });
            latest.current.refreshNow();
            return;
          }
          const about = e instanceof ApiError && e.status >= 400 && e.status < 500 && ![403, 408, 409, 429].includes(e.status);
          done({ kind: "refused", aboutDraft: about, message: e instanceof Error ? e.message : "The request failed." });
        },
      );
    }, wait);
    return () => { clearTimeout(timer); };
    // The draft, the fingerprint, the page being hidden and a finished request are the reasons to look again.
  }, [key, sendable, hidden, tick, result?.key]);

  let state: CheckState;
  if (!sendable) state = { kind: "idle" };
  else if (result?.key === key) state = result.state;
  else if (inFlight === key) state = { kind: "checking" };
  else state = { kind: "waiting" };
  return { state, key, checkAgain: () => { setResult(null); setTick((t) => t + 1); } };
}
