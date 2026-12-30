import { useState } from "preact/hooks";
import type { Client } from "./api/client";
import type { ConfigModel, Route, Target } from "./config-model";
import { toToml } from "./config-export";
import { useDraftCheck, type CheckState } from "./use-draft-check";
import { describe, explainRefusal, listsOwnTargets, MAX_EDITS, parseQuality, parseStrengths, pendingForTarget, toEdits, type Intent, type RefusalLine } from "./config-edit-model";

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

/** What the page knows about the draft: its edits, whether they were checked and what the gateway said, and the lines a refusal is about. */
export interface DraftFlow {
  edits: ReturnType<typeof toEdits>;
  fingerprint: string;
  state: CheckState;
  checkAgain: () => void;
  /** Sentences added to a refusal from the draft, and the draft's lines they are about. */
  why: { lines: RefusalLine[]; causes: Intent[] };
}

/**
 * The draft's check (`useDraftCheck`): nothing is sent while the reader is choosing; once the draft has stayed the same for a
 * moment it is sent, once, with the fingerprint the page read, to the patch endpoint, which says whether the result loads or
 * refuses it in its own words. It shows no diff. A result stands only for the draft and fingerprint it was made for, and Export
 * is offered only for one that stands. The page never writes the gateway's file.
 */
export function useDraftFlow(args: { client: Client; model: ConfigModel | null; draft: readonly Intent[]; refreshNow: () => void; onRefused: () => void }): DraftFlow {
  const { model, draft } = args;
  const fingerprint = model?.loaded.fingerprint ?? "";
  const edits = model === null ? [] : toEdits(draft, model);
  const { state, checkAgain } = useDraftCheck({ client: args.client, fingerprint, edits, onRefused: args.onRefused, refreshNow: args.refreshNow });
  const why = model !== null && state.kind === "refused" && state.aboutDraft ? explainRefusal(state.message, draft, model) : { lines: [], causes: [] };
  return { edits, fingerprint, state, checkAgain, why };
}

/** What the check says, in a few words, for the bar's status line. */
function statusText(flow: DraftFlow): string {
  const { state, edits } = flow;
  switch (state.kind) {
    case "idle": return edits.length === 0 ? "These lines leave the file as it is." : "";
    case "waiting":
    case "checking": return "Checking…";
    case "loads": return state.patch.changed ? "The gateway checked this against the file it has loaded, and the result loads." : "This draft changes nothing in the file.";
    case "refused": return state.aboutDraft ? "The gateway would not load this." : "The draft could not be checked.";
  }
}

/**
 * The draft's bar, the same on every Config page and kept in view while the page scrolls: how many changes, what the check
 * says, Export when the check is current, and Discard. Export opens the changes as TOML in the bar with Copy and Download. With
 * an empty draft there is no bar.
 */
export function DraftBar(props: { draft: readonly Intent[]; flow: DraftFlow; onDiscard: () => void; onAdd: (i: Intent) => void }) {
  const { draft, flow } = props;
  const { state, edits, fingerprint, why } = flow;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  if (draft.length === 0) return null;

  const exportable = state.kind === "loads" && state.patch.changed;
  const text = exportable ? toToml(edits, fingerprint) : "";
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

  const showExport = exportable && open;
  const body = edits.length > MAX_EDITS || state.kind === "refused" || showExport;
  return (
    <>
      <section class="config-bar" aria-label="Draft changes">
        <p class="config-bar-row">
          <strong>{draft.length.toString()} {draft.length === 1 ? "change" : "changes"}</strong>
          <span role="status" class="config-check-state">{statusText(flow)}</span>
          {exportable && <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); setCopied(null); }}>{open ? "Hide export" : "Export"}</button>}
          {state.kind === "refused" && !state.aboutDraft && <button type="button" onClick={flow.checkAgain}>Check again</button>}
          <button type="button" onClick={() => { setOpen(false); setCopied(null); props.onDiscard(); }}>Discard the draft</button>
        </p>
      </section>
      {body && (
        <section class="config-bar-body" aria-label="Draft check details">
          {edits.length > MAX_EDITS && <p role="alert" class="error">A request carries at most {MAX_EDITS.toString()} edits; drop some lines.</p>}
          {state.kind === "refused" && (
            <div role="alert" class="error">
              <p>{state.message}</p>
              {why.lines.map((l) => (
                <p key={l.text}>
                  {l.text}
                  {l.fix !== null && <> <button type="button" onClick={() => { if (l.fix !== null) props.onAdd(l.fix.intent); }}>{l.fix.label}</button></>}
                </p>
              ))}
            </div>
          )}
          {showExport && (
            <div class="config-review">
              <p>These are the changes to make in your configuration source (the file, or what renders it). The gateway's own file has not been changed.</p>
              <pre class="config-diff" aria-label="Changes as TOML">{text}</pre>
              <p class="config-edit-row">
                <button type="button" onClick={() => { void copy(); }}>Copy</button>
                <button type="button" onClick={download}>Download</button>
                {copied !== null && <span role="status" class="muted">{copied}</span>}
              </p>
            </div>
          )}
        </section>
      )}
    </>
  );
}

/** The draft's lines in words, each with Drop, on the Routing page; a line a refusal is about is marked. With an empty draft, where to start. */
export function DraftLines(props: { draft: readonly Intent[]; causes: readonly Intent[]; onDrop: (line: Intent) => void }) {
  if (props.draft.length === 0) return <p class="muted">Nothing is drafted. Choose a change below; the page checks it for you once you stop.</p>;
  return (
    <section class="config-draft" aria-label="Draft lines">
      <h3>Draft changes</h3>
      <ul>
        {props.draft.map((d, i) => (
          <li key={`${describe(d)}-${i.toString()}`} class={props.causes.includes(d) ? "config-cause" : undefined}>
            {describe(d)}{props.causes.includes(d) && <> <span class="config-mark">causes the refusal</span></>}{" "}
            <button type="button" onClick={() => { props.onDrop(d); }}>Drop</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
