# Proposal

## Why

Overrides are the gateway's quick, expiring operator action: take a target out, drain a provider, cut a route to a target. They are the right response to an incident (a dead provider key, a retired model), and the admin page can now show them (`add-ui-overrides-view`), but making or ending one still means `curl` or `humpyard ctl`. They also fail closed: an override that leaves a route with no target makes that route answer 503 until it ends. So acting from the page is only as safe as what it shows before you confirm, and the gateway offers no way to ask "what would this do" without doing it.

## What Changes

- **Gateway: a preview.** `POST /admin/v1/overrides/preview`, with the `read` scope, takes the body `POST /admin/v1/overrides` takes and answers what the override would do without storing it: for each route it would change, how many targets the route has now and would have after, and which routes would be left with **no target**. It validates as create does (kind, a subject in the loaded configuration, a pin's route and target) and counts the overrides already in force, so two harmless overrides that together empty a route are caught. It uses the same code the planner uses to take targets out of a plan, so it cannot disagree with it.
- **Page: make and end overrides.** When the signed-in credential has the `overrides` scope (the page reads it from `whoami`), the Overrides view offers *Add an override* (kind, subject from the loaded configuration, a required reason, a duration) and *End now* on each override in force. With a read-only credential the view is as it is today, with one line saying a credential with the `overrides` scope is needed.
- **Confirm shows the consequence.** Choosing an override shows its preview at once. If it would leave routes with no target, the page lists them in plain words ("`fast-thinker-public` would answer 503 until this ends") and the create button stays disabled until the reader ticks a box naming them; otherwise creating needs one press. Ending an override, which only restores service, takes a single confirming press.
- **A separate ops credential.** The page is not given more authority by default: acting needs a credential with `read` and `overrides` (for example `gary-ops`, with an expiry), signed in on purpose. Overrides are recorded as made by `admin:<id>`, so the log names which credential acted.

Out of scope, with reasons:

- **Revoking client keys or admin credentials** (the `credentials` scope) and **editing configuration** (the `config` scope): separate changes with their own confirm designs.
- **Extending an override.** There is no endpoint for it; end it and make another.
- **A preview that accounts for each request's own capabilities, key ceilings and policy.** Those are decided per request; the preview says "no target left in the route's pool" and says so.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-api`: an override preview, read-only.
- `admin-gui`: making and ending overrides from the Overrides view, with a preview before confirming.

## Impact

- Code: `src/server/overrides.rs` (the preview handler, sharing the create validation and the planner's removal rule), `src/server/admin.rs` (its route and scope), `docs/openapi/admin-v1.json`, `tests/` (preview and its limits), and in the page `ui/src/api/client.ts`, a new `ui/src/override-form.tsx`, `overrides-view.tsx`, and tests. Needs a release to ship.
- Docs: `docs/api.md`, `docs/routing.md` (runtime overrides), `docs/admin-gui.md`, `docs/threat-model.md` (an override from the page), `docs/architecture.md`.
- Deployment: an ops credential in the cluster configuration and 1Password, added by a separate cluster change.
