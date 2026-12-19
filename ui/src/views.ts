/**
 * Which view the page shows, kept in the URL fragment as `view=<name>` (ADR 0041). The fragment is untrusted input, so the
 * name is read against a fixed list and anything else is the Models view. Each view reads only its own parameters
 * (`query.ts`, `decisions-query.ts`, `flow-query.ts`, `overrides-query.ts`, `config-query.ts`), so a link made for one view can never change what another shows. Nothing here holds a
 * credential, and none is ever written to the fragment.
 */
import { useEffect, useState } from "preact/hooks";

export const VIEWS = ["models", "decisions", "quota", "flow", "overrides", "config"] as const;
export type ViewName = (typeof VIEWS)[number];

export const VIEW_LABELS: Record<ViewName, string> = { models: "Models", decisions: "Decisions", quota: "Quota", flow: "Flow", overrides: "Overrides", config: "Config" };

/** The view a fragment names (with or without its leading `#`); an unknown or missing name is the Models view. */
export function parseView(fragment: string): ViewName {
  const params = new URLSearchParams(fragment.startsWith("#") ? fragment.slice(1) : fragment);
  const name = params.get("view");
  return VIEWS.find((view) => view === name) ?? "models";
}

/** The fragment for opening a view, without the leading `#`. The Models view is the default and needs no parameter. */
export function viewFragment(view: ViewName): string {
  return view === "models" ? "" : `view=${view}`;
}

/**
 * Sets the fragment without adding a history entry and tells whoever reads it (the views, the navigation): `replaceState` raises
 * no `hashchange` of its own. `fragment` has no leading `#`.
 */
export function go(fragment: string): void {
  window.history.replaceState(null, "", `#${fragment}`);
  window.dispatchEvent(new Event("hashchange"));
}

/** The view in the fragment, and a way to open another. Opening a view starts it from its own defaults. */
export function useView(): [ViewName, (view: ViewName) => void] {
  const [view, setView] = useState<ViewName>(() => parseView(window.location.hash));
  useEffect(() => {
    const onHash = () => { setView(parseView(window.location.hash)); };
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("hashchange", onHash); };
  }, []);
  const open = (next: ViewName) => {
    go(viewFragment(next));
    setView(next);
  };
  return [view, open];
}
