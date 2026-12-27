import { useState } from "preact/hooks";
import type { Client } from "./api/client";
import type { ConfigModel, Route, Target } from "./config-model";
import { toToml } from "./config-export";
import { useDraftCheck } from "./use-draft-check";
import { describe, explainRefusal, listsOwnTargets, MAX_EDITS, parseQuality, parseStrengths, pendingForTarget, toEdits, type Intent } from "./config-edit-model";

/** What the page may do with the configuration, from the scopes of the credential signed in. Checking a draft needs `config`; nothing is written. */
export interface EditRights {
  /** May draft, check and export (`config`). */
  edit: boolean;
}

export function rightsFor(scopes: readonly string[]): EditRights {
  return { edit: scopes.includes("config") };
}

export { listsOwnTargets };

/** Why a target or route cannot be edited here, or null when it can. */
export function whyNotEditableTarget(t: Target): string | null {
  if (t.source === "file") return null;
  return t.source === "generated" ? "Added by discovery, so it is not in the file." : "An override is removing it right now.";
}

/** Add a target to a route that lists its own, from the targets the configuration has and the route does not list. */
export function AddTarget(props: { route: Route; model: ConfigModel; onAdd: (i: Intent) => void }) {
  const [choice, setChoice] = useState("");
  const options = props.model.targets.map((t) => t.name).filter((n) => !props.route.targets.includes(n));
  if (options.length === 0) return null;
  const label = `Add a target to route ${props.route.name}`;
  return (
    <p class="config-edit-row">
      <label>
        {label}{" "}
        <select value={choice} onChange={(e) => { setChoice(e.currentTarget.value); }}>
          <option value="">choose a target</option>
          {options.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <button type="button" disabled={choice === ""} onClick={() => { props.onAdd({ kind: "add_target", route: props.route.name, target: choice }); setChoice(""); }}>Add to the draft</button>
    </p>
  );
}

const names = (list: readonly string[]) => list.join(", ");

/** Which routes include a target, said before the reader chooses to remove it from the file. */
export function listedText(target: string, listedIn: { own: readonly string[]; pool: readonly string[] }): string {
  const parts: string[] = [];
  if (listedIn.own.length > 0) parts.push(`${target} is listed in ${listedIn.own.length === 1 ? "route" : "routes"} ${names(listedIn.own)}; removing it from the file also removes it from ${listedIn.own.length === 1 ? "that route" : "those routes"}.`);
  if (listedIn.pool.length > 0) parts.push(`${listedIn.pool.length === 1 ? "Pool route" : "Pool routes"} ${names(listedIn.pool)} follow${listedIn.pool.length === 1 ? "s" : ""} strengths and lose${listedIn.pool.length === 1 ? "s" : ""} it with the file.`);
  return parts.length === 0 ? `No route includes ${target}.` : parts.join(" ");
}

/** The edit controls of one target that is in the file: strengths, quality, and removing it. */
export function TargetEditor(props: { target: Target; draft: readonly Intent[]; listedIn: { own: string[]; pool: string[] }; onAdd: (i: Intent) => void; onDrop: (i: Intent) => void }) {
  const t = props.target;
  const pending = pendingForTarget(props.draft, t.name);
  const [strengths, setStrengths] = useState(t.strengths.join(", "));
  const [quality, setQuality] = useState(t.quality === null ? "" : t.quality.toString());
  const [problem, setProblem] = useState<string | null>(null);
  const setS = () => {
    const r = parseStrengths(strengths);
    if (!r.ok) { setProblem(r.why); return; }
    setProblem(null);
    props.onAdd({ kind: "strengths", target: t.name, strengths: r.strengths });
  };
  const setQ = () => {
    const r = parseQuality(quality);
    if (!r.ok) { setProblem(r.why); return; }
    setProblem(null);
    props.onAdd({ kind: "quality", target: t.name, quality: r.quality });
  };
  return (
    <details class="config-target-edit">
      <summary>Edit {t.name}{pending.length > 0 && `, ${pending.length.toString()} pending`}</summary>
      {pending.length > 0 && (
        <ul class="config-pending">
          {pending.map((i) => (
            <li key={describe(i)}>Pending: {describe(i)} <button type="button" onClick={() => { props.onDrop(i); }} aria-label={`Undo: ${describe(i)}`}>Undo</button></li>
          ))}
        </ul>
      )}
      <p class="config-edit-row">
        <label>Strengths of {t.name} <input type="text" value={strengths} maxLength={300} onInput={(e) => { setStrengths(e.currentTarget.value); }} onChange={(e) => { setStrengths(e.currentTarget.value); }} /></label>
        <button type="button" onClick={setS}>Set strengths</button>
      </p>
      <p class="config-edit-row">
        <label>Quality of {t.name} <input type="text" inputMode="decimal" value={quality} maxLength={12} placeholder="none" onInput={(e) => { setQuality(e.currentTarget.value); }} onChange={(e) => { setQuality(e.currentTarget.value); }} /></label>
        <button type="button" onClick={setQ}>Set quality</button>
      </p>
      <p class="muted config-listed-in">{listedText(t.name, props.listedIn)}</p>
      <p class="config-edit-row">
        <button type="button" onClick={() => { props.onAdd({ kind: "remove_definition", target: t.name }); }}>Remove {t.name} from the file</button>
      </p>
      {problem !== null && <p role="alert" class="error">{problem}</p>}
    </details>
  );
}

/** The name the exported text is downloaded as: fixed, so nothing from the gateway chooses it. */
export const EXPORT_FILE = "humpyard-config-changes.toml";

/**
 * The draft, its check and its export. Nothing is sent while the reader is choosing; once the draft has stayed the same for a
 * moment it is sent, once, with the fingerprint the page read, to the patch endpoint, which says whether the result loads or
 * refuses it in its own words (`useDraftCheck`; it shows no diff). A result stands only for the draft and fingerprint it was made
 * for, and Export is offered only for one that stands. The page never writes the gateway's file. On a page other than Routing
 * the draft is a bar (the count and the buttons) and on Routing it also lists its lines.
 */
export function DraftPanel(props: {
  client: Client;
  model: ConfigModel;
  draft: readonly Intent[];
  setDraft: (draft: Intent[]) => void;
  refreshNow: () => void;
  onRefused: () => void;
  /** The bar only, without the lines. */
  compact: boolean;
}) {
  const { model, draft } = props;
  const fingerprint = model.loaded.fingerprint;
  const edits = toEdits(draft, model);
  const { state, checkAgain } = useDraftCheck({ client: props.client, fingerprint, edits, onRefused: props.onRefused, refreshNow: props.refreshNow });
  const [copied, setCopied] = useState<string | null>(null);

  const changeDraft = (next: Intent[]) => { props.setDraft(next); setCopied(null); };
  const text = state.kind === "loads" && state.patch.changed ? toToml(edits, fingerprint) : "";
  const why = state.kind === "refused" && state.aboutDraft ? explainRefusal(state.message, draft, model) : { lines: [], causes: [] };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copied.");
    } catch {
      setCopied("The browser would not copy it; select the text and copy it.");
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = EXPORT_FILE;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section class="config-draft" aria-label="Draft changes">
      <h3>Draft changes</h3>
      {draft.length === 0 ? (
        <p class="muted">Nothing is drafted. Choose a change on the Routing page; the page checks it for you once you stop.</p>
      ) : (
        <>
          {props.compact ? (
            <p>{draft.length.toString()} {draft.length === 1 ? "change" : "changes"} in the draft; the lines are on the Routing page.</p>
          ) : (
            <ul>
              {draft.map((d, i) => (
                <li key={`${describe(d)}-${i.toString()}`} class={why.causes.includes(d) ? "config-cause" : undefined}>
                  {describe(d)}{why.causes.includes(d) && <> <span class="config-mark">causes the refusal</span></>}{" "}
                  <button type="button" onClick={() => { changeDraft(draft.filter((x) => x !== d)); }}>Drop</button>
                </li>
              ))}
            </ul>
          )}
          <p class="config-edit-row">
            <button type="button" onClick={() => { changeDraft([]); }}>Discard the draft</button>
            {state.kind === "refused" && !state.aboutDraft && <button type="button" onClick={checkAgain}>Check again</button>}
          </p>
          {state.kind === "idle" && edits.length === 0 && <p class="muted">These lines leave the file as it is.</p>}
          {edits.length > MAX_EDITS && <p role="alert" class="error">A request carries at most {MAX_EDITS.toString()} edits; drop some lines.</p>}
        </>
      )}
      <p role="status" class="muted config-check-state">{state.kind === "waiting" || state.kind === "checking" ? "Checking…" : ""}</p>
      {state.kind === "refused" && (
        <div role="alert" class="error">
          <p>{state.message}</p>
          {why.lines.map((l) => <p key={l}>{l}</p>)}
        </div>
      )}
      {state.kind === "loads" && (
        <div class="config-review">
          {!state.patch.changed ? (
            <p>This draft changes nothing in the file.</p>
          ) : (
            <>
              <p>The gateway checked this against the file it has loaded, and the result loads.</p>
              <p>These are the changes to make in your configuration source (the file, or what renders it). The gateway's own file has not been changed.</p>
              <pre class="config-diff" aria-label="Changes as TOML">{text}</pre>
              <p class="config-edit-row">
                <button type="button" onClick={() => { void copy(); }}>Copy</button>
                <button type="button" onClick={download}>Download</button>
                {copied !== null && <span role="status" class="muted">{copied}</span>}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
