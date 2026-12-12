import { useEffect, useState } from "preact/hooks";
import { ApiError, type Client, type NewOverride, type Override, type OverridePreview } from "./api/client";
import { readConfig, type ConfigModel } from "./config-model";

type Kind = NewOverride["kind"];

const KINDS: readonly { kind: Kind; label: string; subject: string }[] = [
  { kind: "disable_target", label: "Take a target out of every route", subject: "Target" },
  { kind: "drain_provider", label: "Stop trying a provider", subject: "Provider" },
  { kind: "pin_route", label: "Cut a route to one target", subject: "Target" },
];

/** How long an override lasts, in seconds; the gateway's own maximum still applies and a refusal is shown. */
const DURATIONS: readonly { secs: number; label: string }[] = [
  { secs: 1800, label: "30 minutes" },
  { secs: 3600, label: "1 hour" },
  { secs: 14400, label: "4 hours" },
  { secs: 43200, label: "12 hours" },
  { secs: 86400, label: "24 hours" },
];
const DEFAULT_SECS = 14400;

/** What the form knows about the preview: none yet, on its way, in hand for exactly this form, or failed. */
type Preview =
  | { status: "idle" }
  | { status: "loading"; key: string }
  | { status: "ready"; key: string; data: OverridePreview }
  | { status: "failed"; key: string; message: string };

function messageOf(failure: unknown, fallback: string): string {
  return failure instanceof ApiError ? failure.message : fallback;
}

function names(values: readonly string[]): string {
  return values.join(", ");
}

/** The preview in words: the routes it would leave empty first, as a warning, then those that only lose targets. */
function PreviewText(props: { preview: OverridePreview }) {
  const { preview } = props;
  const routes = preview.routes;
  const empty = routes.filter((r) => r.empty);
  const thinned = routes.filter((r) => !r.empty);
  return (
    <div class="override-preview">
      {empty.length > 0 && (
        <div role="alert" class="error">
          <strong>
            {empty.length === 1 ? "This route would be left with no target" : `These ${empty.length.toString()} routes would be left with no target`} and would answer 503 until this
            override ends:
          </strong>
          <ul>
            {empty.map((r) => (
              <li key={r.route}>
                <strong>{r.route}</strong> would answer 503 ({r.before.toString()} {r.before === 1 ? "target" : "targets"} now, removing {names(r.removed)})
              </li>
            ))}
          </ul>
        </div>
      )}
      {thinned.length > 0 && (
        <>
          <p>{empty.length > 0 ? "These routes lose targets but keep some:" : "These routes lose targets but keep some, so they keep answering:"}</p>
          <ul>
            {thinned.map((r) => (
              <li key={r.route}>
                <strong>{r.route}</strong>: {r.before.toString()} → {r.after.toString()} targets (removes {names(r.removed)})
              </li>
            ))}
          </ul>
        </>
      )}
      {routes.length === 0 && <p>This override would not change any route.</p>}
      <p class="muted">{preview.note}</p>
    </div>
  );
}

/**
 * Making an override. The gateway's preview is read for every complete choice and discarded when the choice changes, so
 * nothing can be made on the strength of a preview of something else. A route the preview says would be left with no target
 * keeps Create disabled until the reader says they understand; with no preview (it failed, or is on its way) it stays
 * disabled and the page does not guess. The reason is required here although a preview does not need it.
 */
export function OverrideForm(props: { client: Client; onMade: (made: Override) => void; onRefused: () => void }) {
  const { client } = props;
  const [config, setConfig] = useState<ConfigModel | null>(null);
  const [configFailure, setConfigFailure] = useState("");
  const [kind, setKind] = useState<Kind>("disable_target");
  const [route, setRoute] = useState("");
  const [subject, setSubject] = useState("");
  const [reason, setReason] = useState("");
  const [secs, setSecs] = useState(DEFAULT_SECS);
  const [preview, setPreview] = useState<Preview>({ status: "idle" });
  const [understood, setUnderstood] = useState(false);
  const [making, setMaking] = useState(false);
  const [refusal, setRefusal] = useState("");

  // The names to choose from are the loaded configuration's, read once, so a typo cannot reach the gateway.
  useEffect(() => {
    const controller = new AbortController();
    client.configuration({ signal: controller.signal }).then(
      (raw) => { setConfig(readConfig(raw)); },
      (failure: unknown) => { if (!controller.signal.aborted) setConfigFailure(messageOf(failure, "The configuration could not be read.")); },
    );
    return () => { controller.abort(); };
  }, [client]);

  const pin = kind === "pin_route";
  const complete = subject !== "" && (!pin || route !== "");
  const key = JSON.stringify({ kind, subject, route: pin ? route : "", secs });

  useEffect(() => {
    setUnderstood(false);
    setRefusal("");
    if (!complete) {
      setPreview({ status: "idle" });
      return undefined;
    }
    const controller = new AbortController();
    setPreview({ status: "loading", key });
    client.previewOverride({ kind, subject, route: pin ? route : undefined, expires_in_secs: secs }, { signal: controller.signal }).then(
      (data) => { setPreview({ status: "ready", key, data }); },
      (failure: unknown) => {
        if (controller.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 401) props.onRefused();
        setPreview({ status: "failed", key, message: messageOf(failure, "The preview could not be read.") });
      },
    );
    return () => { controller.abort(); };
  }, [key]);

  const subjects: string[] =
    config === null
      ? []
      : kind === "disable_target"
        ? config.targets.map((t) => t.name)
        : kind === "drain_provider"
          ? config.providers.map((p) => p.name)
          : (() => {
              const r = config.routes.find((x) => x.name === route);
              return r === undefined ? [] : (r.members ?? r.targets);
            })();
  const emptied = preview.status === "ready" && preview.key === key ? preview.data.leaves_empty : [];
  const current = preview.status === "ready" && preview.key === key;
  const canMake = current && reason.trim() !== "" && (emptied.length === 0 || understood) && !making;

  const chooseKind = (next: Kind) => { setKind(next); setSubject(""); setRoute(""); };

  const make = () => {
    setMaking(true);
    setRefusal("");
    client.createOverride({ kind, subject, route: pin ? route : undefined, reason: reason.trim(), expires_in_secs: secs }).then(
      (made) => {
        setMaking(false);
        setReason("");
        setSubject("");
        setRoute("");
        props.onMade(made);
      },
      (failure: unknown) => {
        setMaking(false);
        if (failure instanceof ApiError && failure.status === 401) props.onRefused();
        setRefusal(messageOf(failure, "The override could not be made."));
      },
    );
  };

  return (
    <form class="override-form" onSubmit={(e) => { e.preventDefault(); if (canMake) make(); }}>
      <h3>Add an override</h3>
      {configFailure !== "" && <p role="alert" class="error">{configFailure}</p>}
      <div class="query-bar override-fields">
        <label>
          What to do{" "}
          <select value={kind} onChange={(e) => { chooseKind(KINDS.find((k) => k.kind === e.currentTarget.value)?.kind ?? "disable_target"); }}>
            {KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
          </select>
        </label>
        {pin && (
          <label>
            Route{" "}
            <select value={route} onChange={(e) => { setRoute(e.currentTarget.value); setSubject(""); }}>
              <option value="">choose a route</option>
              {(config?.routes ?? []).map((r) => <option key={r.name} value={r.name}>{r.name}</option>)}
            </select>
          </label>
        )}
        <label>
          {KINDS.find((k) => k.kind === kind)?.subject ?? "Subject"}{" "}
          <select value={subject} onChange={(e) => { setSubject(e.currentTarget.value); }} disabled={pin && route === ""}>
            <option value="">choose one</option>
            {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>
          For{" "}
          <select value={secs.toString()} onChange={(e) => { setSecs(DURATIONS.find((d) => d.secs.toString() === e.currentTarget.value)?.secs ?? DEFAULT_SECS); }}>
            {DURATIONS.map((d) => <option key={d.secs} value={d.secs.toString()}>{d.label}</option>)}
          </select>
        </label>
      </div>
      <label class="override-reason">
        Reason (kept with the override, so it can be explained later){" "}
        <input type="text" value={reason} maxLength={200} placeholder="for example: key rejected, waiting on a new one" onInput={(e) => { setReason(e.currentTarget.value); }} />
      </label>
      {preview.status === "loading" && <p class="status">Reading what this would do…</p>}
      {preview.status === "failed" && (
        <p role="alert" class="error">The preview could not be read, so this cannot be made: {preview.message}</p>
      )}
      {preview.status === "ready" && preview.key === key && <PreviewText preview={preview.data} />}
      {emptied.length > 0 && (
        <label class="override-ack">
          <input type="checkbox" checked={understood} onChange={(e) => { setUnderstood(e.currentTarget.checked); }} />{" "}
          I understand {names(emptied)} will answer 503 until this ends
        </label>
      )}
      {refusal !== "" && <p role="alert" class="error">{refusal}</p>}
      <button type="submit" disabled={!canMake}>{making ? "Making it…" : "Make the override"}</button>
    </form>
  );
}
