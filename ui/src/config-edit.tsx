import { useState } from "preact/hooks";
import { ApiError, type Client, type ConfigPatch, type ConfigWrite } from "./api/client";
import type { ConfigModel, Route, Target } from "./config-model";
import { describe, MAX_EDITS, parseQuality, parseStrengths, pendingForTarget, toEdits, type Intent } from "./config-edit-model";

/** What the page may do with the configuration, from the scopes of the credential signed in and what the gateway loaded. */
export interface EditRights {
  /** May draft and review (`config`). */
  edit: boolean;
  /** May apply: `config_write` and a gateway that allows writes. */
  write: boolean;
  /** Why not, in words, for the review's closing line. */
  whyNoWrite: string;
}

export function rightsFor(scopes: readonly string[], allowConfigWrites: boolean | null): EditRights {
  const edit = scopes.includes("config");
  const hasScope = scopes.includes("config_write");
  const write = edit && hasScope && allowConfigWrites === true;
  const whyNoWrite =
    allowConfigWrites !== true
      ? "This gateway does not allow the configuration file to be written from the page (allow_config_writes is off), so nothing can be applied here. The diff above is what to change in the configuration file or the pipeline that renders it."
      : "Applying needs a credential with the config_write scope; this one has not got it. The diff above is what to change in the configuration file.";
  return { edit, write, whyNoWrite };
}

/** A route whose targets the file lists itself: the only kind this page adds targets to or removes them from. */
export function listsOwnTargets(route: Route): boolean {
  return route.source === "file" && route.members === null && route.targets.length > 0;
}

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

/** The edit controls of one target that is in the file: strengths, quality, and removing it. */
export function TargetEditor(props: { target: Target; draft: readonly Intent[]; onAdd: (i: Intent) => void; onDrop: (i: Intent) => void }) {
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
      <p class="config-edit-row">
        <button type="button" onClick={() => { props.onAdd({ kind: "remove_definition", target: t.name }); }}>Remove {t.name} from the file</button>
      </p>
      {problem !== null && <p role="alert" class="error">{problem}</p>}
    </details>
  );
}

interface Review { key: string; base: string; patch: ConfigPatch }

/**
 * The draft, its review and its apply. Nothing is sent while the draft is made. Review sends the draft's edits with the
 * fingerprint the page read to the patch endpoint and shows what comes back, the gateway's diff and nothing the page worked out.
 * A review stands only for the draft and the fingerprint it was made for; Apply is offered only for one that stands, and only
 * when `rights.write` holds.
 */
export function DraftPanel(props: {
  client: Client;
  model: ConfigModel;
  rights: EditRights;
  draft: readonly Intent[];
  setDraft: (draft: Intent[]) => void;
  refreshNow: () => void;
  onRefused: () => void;
}) {
  const { client, model, rights, draft } = props;
  const fingerprint = model.loaded.fingerprint;
  const edits = toEdits(draft, model);
  const key = JSON.stringify(edits);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [applied, setApplied] = useState<ConfigWrite | null>(null);
  const [ticked, setTicked] = useState(false);

  const standing = review !== null && review.key === key && review.base === fingerprint;
  const setAside = review !== null && !standing;

  const fail = (e: unknown): void => {
    if (e instanceof ApiError && e.status === 401) { props.onRefused(); return; }
    if (e instanceof ApiError && e.code === "stale_fingerprint") {
      setFailure(`${e.message} The configuration changed since this page read it${e.currentFingerprint === null ? "" : ` (it is now ${e.currentFingerprint})`}; refresh, then review again.`);
      props.refreshNow();
    } else {
      setFailure(e instanceof Error ? e.message : "The request failed.");
    }
    setReview(null);
  };

  const doReview = async () => {
    setBusy(true); setFailure(null); setApplied(null); setTicked(false);
    try {
      const patch = await client.patchConfig(fingerprint, edits);
      setReview({ key, base: fingerprint, patch });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const doApply = async () => {
    if (review === null || !standing) return;
    setBusy(true); setFailure(null);
    try {
      const done = await client.writeConfig(review.base, edits);
      setApplied(done);
      setReview(null); setTicked(false);
      props.setDraft([]);
      props.refreshNow();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const changeDraft = (next: Intent[]) => { props.setDraft(next); setApplied(null); setFailure(null); };

  return (
    <section class="config-draft" aria-label="Draft changes">
      <h3>Draft changes</h3>
      {draft.length === 0 ? (
        <p class="muted">Nothing is drafted. Choose a change below; nothing is sent until you press Review.</p>
      ) : (
        <>
          <ul>
            {draft.map((d, i) => (
              <li key={`${describe(d)}-${i.toString()}`}>
                {describe(d)}{" "}
                <button type="button" onClick={() => { changeDraft(draft.filter((x) => x !== d)); }}>Drop</button>
              </li>
            ))}
          </ul>
          <p class="config-edit-row">
            <button type="button" disabled={busy || edits.length === 0 || edits.length > MAX_EDITS} onClick={() => { void doReview(); }}>{busy && review === null ? "Reviewing…" : "Review"}</button>
            <button type="button" disabled={busy} onClick={() => { changeDraft([]); }}>Discard the draft</button>
          </p>
          {edits.length === 0 && <p class="muted">These lines leave the file as it is.</p>}
          {edits.length > MAX_EDITS && <p role="alert" class="error">A request carries at most {MAX_EDITS.toString()} edits; drop some lines.</p>}
        </>
      )}
      {failure !== null && <p role="alert" class="error">{failure}</p>}
      {setAside && <p role="status" class="notice">The draft or the configuration changed since that review, so it was set aside. Review again.</p>}
      {applied !== null && (
        <p role="status" class="notice">
          {!applied.changed ? "Nothing needed writing: the edits left the file as it was." : applied.reloaded ? `Written and reloaded. ${applied.reload ?? ""}` : `Written, but the reload did not take effect: ${applied.reload ?? "no message"}`}
        </p>
      )}
      {standing && (
        <div class="config-review">
          {!review.patch.changed ? (
            <p>This draft changes nothing in the file.</p>
          ) : (
            <>
              <p>The gateway checked this against the file it has loaded, and the result loads. The file would go from <code>{review.base}</code> to <code>{review.patch.fingerprint}</code>:</p>
              <pre class="config-diff">{review.patch.diff}</pre>
              <p class="muted">Key hashes, credential hashes and header values are shown as &lt;redacted&gt; by the gateway, so this is for review and not for patch(1).</p>
              {rights.write ? (
                <p class="config-edit-row">
                  <label>
                    <input type="checkbox" checked={ticked} onChange={(e) => { setTicked(e.currentTarget.checked); }} />{" "}
                    The file will be replaced and the gateway will reload
                  </label>
                  <button type="button" disabled={!ticked || busy} onClick={() => { void doApply(); }}>{busy ? "Applying…" : "Apply"}</button>
                </p>
              ) : (
                <p class="muted">{rights.whyNoWrite}</p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
