# Proposal

## Why

The admin page can now show everything the running gateway loaded (`add-ui-config-view`) and act on overrides (`add-override-actions`), but changing the configuration still means editing a file by hand or calling `POST /admin/v1/config/patch` with `curl`. The gateway already validates an edit the way a reload does and returns a diff (the patch endpoint, ADR 0034), and can optionally write it (ADR 0042). The page can put a form on top of those, so a routing change is tried, reviewed as a diff and, where the deployment allows, applied without leaving the page.

On this deployment the gateway's configuration is a read-only ConfigMap that Ansible renders, so a write is refused and the next apply would overwrite it. The page must therefore be useful where it cannot write: reviewing the validated diff is the primary result, and applying is offered only where the gateway says it can.

## What Changes

- **Edit from the Config view.** A credential holding the `config` scope (read from `whoami`) sees edit controls in the Config view for the settings people actually tune while routing, and only for what lives in the configuration file (not discovered targets, not overrides):
  - a route that lists its own `targets`: add a target to the list or remove one;
  - a target: set its `strengths` (the tags that put it into pool routes) and its declared `quality`, or clear the quality;
  - a target: remove it.
  Everything else in the view stays read-only; providers, keys, profiles, budgets and the rest are not editable from the page in this change.
- **A draft, not a live edit.** Each choice adds a line to a draft ("Add `fast-b` to route `fast`", "Set `fast-b` quality to 0.8"), shown in words, with a way to drop any line or discard the draft. Nothing is sent while drafting.
- **Review is the gateway's.** *Review* sends the draft to `POST /admin/v1/config/patch` with the fingerprint the view read, and shows the unified diff and the fingerprint the file would have, exactly as the gateway returns them (key hashes, credential hashes and header values are already `<redacted>` in it). A draft the gateway refuses (an edit that does not fit, or a file that would not load, for example a route left with no target) shows the gateway's message and nothing else. A draft that changes nothing says so.
- **Apply only where it can be applied.** *Apply* appears only when the gateway reports `allow_config_writes` and the credential holds `config_write`. It asks for one confirming tick that says what will happen (the file is replaced and the gateway reloads), then calls `POST /admin/v1/config/write` with the same edits and fingerprint, and reports whether the reload took effect in the gateway's words. Otherwise the page says plainly that this gateway does not allow writes from the page and that the diff is what to change in the file or its pipeline. The page never calls the write endpoint unless both conditions hold.
- **Stale drafts are caught.** If the gateway reports a different fingerprint than the draft was reviewed against (it reloaded, or someone else edited), the page says so and discards the review; it never applies an edit against a configuration it did not show.

Out of scope, with reasons:

- **Other sections** (providers, profiles, aliases, budgets, health, the `overrides` section, keys) and **adding targets or routes**: each needs its own form and its own confirm design; a generic path editor was considered and declined as too easy to misuse.
- **Reordering a route's targets**: order matters for some route types; adding and removing first, reordering when there is a clear need.
- **Copying the edits as JSON or TOML**: asked and declined for now; the diff is on the page.
- **Pool routes' membership**: a pool route (`pool = "strength"`) has no list to edit; its members follow the targets' strengths, which this change can set. The page says so on such a route.
- **Granting the page write authority by default**: it acts only with the credential signed in (ADR 0027). No new credential is needed to review: the `gary` credential already holds `read` and `config`. Apply needs `config_write`, which no deployed credential holds, and the cluster config does not allow writes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: editing a route's targets and a target's strengths and quality from the Config view, with a draft, a review that is the gateway's validated diff, and an apply offered only where writes are allowed.

## Impact

- Code: UI only. In the page `ui/src/api/client.ts` (`patchConfig`, `writeConfig`, typed from the generated schema, which already has both paths), a new `ui/src/config-edit.tsx` (draft, review, apply), small edits to `ui/src/config-view.tsx` and `ui/src/config-model.ts`, and tests. No gateway, API, configuration or schema change. Needs a release to ship, because the page is embedded in the binary.
- Docs: `docs/admin-gui.md` (editing from the page, what applies where, the threat rows), `docs/threat-model.md`, `docs/architecture.md`, `docs/roadmap.md`.
- Deployment: none. To change the live gateway's routing, the diff the page shows is made in the cluster repository, as today.
