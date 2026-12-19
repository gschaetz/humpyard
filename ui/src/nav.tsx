import { useEffect, useRef, useState } from "preact/hooks";
import { PAGES, parseConfig, serialiseConfig, DEFAULT_CONFIG, type ConfigPage } from "./config-query";
import { go, VIEW_LABELS, type ViewName } from "./views";

export const PAGE_LABELS: Readonly<Record<ConfigPage, string>> = { overview: "Overview", routing: "Routing", providers: "Providers", access: "Access" };

/** The Config page the fragment names, kept up to date as the fragment changes. */
export function useConfigPage(): ConfigPage {
  const [page, setPage] = useState<ConfigPage>(() => parseConfig(window.location.hash).page);
  useEffect(() => {
    const onHash = () => { setPage(parseConfig(window.location.hash).page); };
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("hashchange", onHash); };
  }, []);
  return page;
}

const OBSERVE: readonly ViewName[] = ["models", "decisions", "quota", "flow"];

/**
 * The left-hand navigation: the views in two groups, with Config's pages under Config. Whether it is collapsed (wide screens) or
 * open as a drawer (narrow ones) is held by the shell and only in memory. Choosing an item changes the fragment, as the tabs did,
 * so every view and page can be linked.
 */
export function Nav(props: { view: ViewName; page: ConfigPage; openView: (view: ViewName) => void; drawerOpen: boolean; closeDrawer: () => void }) {
  const [observe, setObserve] = useState(true);
  const [route, setRoute] = useState(true);
  const [pages, setPages] = useState(true);
  const choose = (then: () => void) => { then(); props.closeDrawer(); };
  const item = (view: ViewName) => (
    <li key={view}>
      <button type="button" class={view === props.view ? "nav-item current" : "nav-item"} aria-current={view === props.view && view !== "config" ? "page" : undefined} onClick={() => { choose(() => { props.openView(view); }); }}>
        {VIEW_LABELS[view]}
      </button>
    </li>
  );
  return (
    <nav id="side-nav" class="sidenav" aria-label="Views">
      <button type="button" class="nav-group" aria-expanded={observe} onClick={() => { setObserve(!observe); }}>Observe</button>
      {observe && <ul>{OBSERVE.map(item)}</ul>}
      <button type="button" class="nav-group" aria-expanded={route} onClick={() => { setRoute(!route); }}>Route</button>
      {route && (
        <ul>
          {item("overrides")}
          <li>
            <div class="nav-row">
              <button type="button" class={props.view === "config" ? "nav-item current" : "nav-item"} onClick={() => { choose(() => { props.openView("config"); }); }}>
                {VIEW_LABELS.config}
              </button>
              <button type="button" class="nav-twisty" aria-label="Config pages" aria-expanded={pages} onClick={() => { setPages(!pages); }}>{pages ? "−" : "+"}</button>
            </div>
            {pages && (
              <ul class="nav-pages">
                {PAGES.map((p) => (
                  <li key={p}>
                    <button type="button" class={props.view === "config" && props.page === p ? "nav-item current" : "nav-item"} aria-current={props.view === "config" && props.page === p ? "page" : undefined} onClick={() => { choose(() => { go(serialiseConfig({ ...DEFAULT_CONFIG, page: p })); }); }}>
                      {PAGE_LABELS[p]}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        </ul>
      )}
    </nav>
  );
}

/** The drawer's open state and the focus and Escape handling that go with it. */
export function useDrawer(): { open: boolean; setOpen: (open: boolean) => void; button: { current: HTMLButtonElement | null } } {
  const [open, setOpenState] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    if (!next) button.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); };
  });
  return { open, setOpen, button };
}
