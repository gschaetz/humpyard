# Proposal

## Why

The admin page navigates with a row of tabs and the Config view is one long page that mirrors the configuration file's tables: the load details, providers, the draft, every target, every route, keys, profiles, actors and admin credentials, one under the other. A reader looking for "what does route `fast` resolve to" or "is this provider's key set" scrolls past the rest, and the editor's controls are far from the thing they change. The editor also ends in a review of the gateway's unified diff of the rendered file and an Apply that is off on the deployments most likely to run in production (a read-only ConfigMap, `allow_config_writes` off). In a GUI that diff is a text artifact, and for a file rendered by Ansible it is a diff of the output, not of the source the reader keeps in git. What a reader wants to take away is the change, in a form they can put into their own configuration.

## What Changes

- **The Config view becomes four pages**, chosen by a sub-menu and kept in the URL fragment so each can be linked: **Overview** (what was loaded, the settings that matter, and warnings), **Routing** (a route and its targets together: the resolved pool, what it leaves out, each target's strengths, quality and endpoints, and the edit controls), **Providers** (each provider, whether its key is set, and the targets that use it) and **Access** (keys, profiles, actors, admin credentials). Today's content is moved, not removed.
- **The views move to a left-hand navigation that can be collapsed**, grouped by task: *Observe* (Models, Decisions, Quota, Flow) and *Route* (Overrides, and Config with its four pages listed under it). On a narrow screen it is a drawer behind a menu button. The Config pages are therefore chosen from this navigation, not from tabs inside the page.
- **The draft follows the reader across pages** and is summarised in one bar on every page (how many changes, Check, Export, Discard), with the lines in full on the Routing page.
- **Review and Apply are replaced by Check and Export.** *Check* sends the draft to the existing patch endpoint with the fingerprint the page read and says whether the result loads, or shows the gateway's refusal in its own words; it shows no diff. *Export* is offered for a current check and shows the change as TOML to put into the reader's configuration, with Copy and Download. The page no longer calls the write endpoint. **BREAKING** for the page only: a deployment that allows writes can no longer apply from the page (the endpoint, the scope and `allow_config_writes` are unchanged).
- UI only: no gateway, API, configuration or schema change.

Out of scope: new views (a Playground, request logs, keys management), new kinds of edit (adding a provider, target or route), and any change to what the gateway stores. These are separate changes; this one makes the place they would go.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: the admin page is navigated from a collapsible left-hand menu, the Config view is four pages, and the editor checks and exports instead of reviewing a diff and applying.

## Impact

- Code: `ui/src/app.tsx` and a new navigation component (the left-hand menu replaces the top tabs), `ui/src/config-view.tsx` (split into pages), new page modules, `config-query.ts` (a `page` and a `route` parameter), `config-edit.tsx` (the draft bar, Check, Export), a new `config-export.ts` (TOML for typed edits), `styles.css`, tests. Needs a release to ship, because the page is embedded in the binary.
- Docs: `docs/admin-gui.md` (the navigation, the pages, what Export gives), `docs/threat-model.md` (the export row), `docs/architecture.md` ("Last updated"), `docs/performance.md`, `docs/roadmap.md` when released.
- The OpenAPI contract is unchanged; `writeConfig` stays in the client for anyone who calls it, but the page no longer does.
