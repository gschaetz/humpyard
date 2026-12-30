# Proposal

## Why

Walking the Config editor on the local stack showed that the flow asks the reader to do the system's work. They remove a target from the file, press Check, and read `route auto names unknown target free-fast`; the message names the first route that fails and not the second, nothing before Check said which routes still list the target, and the Check button, the draft, the error and Export are separate steps on a page that has moved on. A reader who wants "change this, give me the file" has to find the cause of each refusal by hand. The gateway's validation is right; the page makes the reader ask for it, decode it and clean up after themselves.

## What Changes

- **The draft is checked by the page without a button.** After the reader stops changing the draft, the page sends it to the existing patch endpoint (one request at a time, never faster than a fixed interval, none for an empty draft or one over the edit limit) and shows the result in the draft bar: *checking*, *loads*, or *does not load* with the gateway's words. A refusal stops further automatic checks until the draft changes, and the page offers one *Check again* for a refusal that was not about the draft (a stale fingerprint, a network failure). The Check button is removed.
- **A refusal is shown beside its cause.** The gateway's message stays as it is. When it names a target or route the draft touches, the page adds a line from the draft ("`free-fast` is still listed in route `cheap`"), and the line in the draft that caused it is marked.
- **Removing a target from the file takes it out of the routes that list it.** The line says which routes still list the target before it is chosen; choosing it adds a removal from each route that lists the target by itself, as lines in the draft that are undone together with it. Pool routes follow strengths, so they are only named. The result is announced in the status line.
- **One Changes bar on every page** with the count, the check's state, **Export** (offered whenever the check is current: it opens the TOML with Copy and Download in place), and Discard. It stays in view while the page scrolls. An empty draft shows no bar and one line saying where to start.
- UI only: no gateway, API, configuration or schema change. The gateway sees the same patch request it does today, more often and never from a button the reader pressed for it.

Out of scope: a database or staged state (ADR 0025 and 0034 stand; the draft stays in memory), new kinds of edit (adding a provider, target or route), returning the patched file from the gateway, and a diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: the draft is checked by the page itself and its result and Export are in one bar on every page; a refusal is explained beside its cause; removing a target from the file takes it out of the routes that list it.

## Impact

- Code: `ui/src/config-edit.tsx` (the bar, the automatic check, the refusal explanation), `ui/src/config-edit-model.ts` (a removal that carries its route removals; the lines a refusal names), a small hook for the debounced single-flight check, `ui/src/config-view.tsx` (the bar's place and the removal's notice), `ui/src/styles.css`, tests. Needs a release to ship, because the page is embedded in the binary.
- The gateway receives more patch requests than before. They run on the serving runtime, so the design bounds them and carries a measurement (ADR 0036).
- Docs: `docs/admin-gui.md` (the flow), `docs/threat-model.md` (the request-rate row), `docs/performance.md`, `docs/architecture.md` ("Last updated"), `docs/roadmap.md` when released.
