# Proposal

## Why

Runtime overrides are the gateway's quick, expiring operator actions: take a target out of rotation, drain a provider, cut a route to one target. They are the right response to an incident like a dead provider key, and they fail closed, so an override that leaves a route with no target makes that route answer 503 until it expires. Today the only way to see which are in force, who set them and when they end is `humpyard ctl` or `curl`. The admin page, which already shows decisions, quota and where traffic goes, shows none of it, so someone looking at a red Flow view cannot tell that the cause is an override.

This change adds the read half only: an Overrides view. Creating and ending overrides from the page needs an admin credential with the `overrides` scope (the page's credential is `read`) and is a separate, security-sensitive change.

## What Changes

- A new **Overrides** view in the admin page (`#view=overrides`, a tab beside the others), reading `GET /admin/v1/overrides` with the `read` scope the page already has.
- It lists each override in force: what it does in words (take a target out, drain a provider, cut a route to a target), its subject and, for a pin, its route; the reason; who made it (`admin:<id>` or a client key id); when it was made; when it expires, as a time and as time left; and whether it is **stale** (it names something a reload removed, so it does nothing).
- A **history** switch adds the overrides that ended in the last 30 days (`?history=true`), each with how it ended (its status) and when.
- It says in one line what an override does and does not do (only removes, expires, and **fails closed**: disabling a route's only target makes the route answer 503), so an operator reading the list knows what a row can cause.
- An empty list says no override is in force and what that means (every target is eligible, apart from health), and that a gateway without a `[ledger]` cannot hold overrides and so always lists none: the list endpoint answers an empty list in both cases, so the page cannot tell them apart and says so.
- The view refreshes under the same rules as the others (visible page only, no overlap, back off, stop on refusal) and takes its times in the zone chosen on the other views.

**No gateway, API or configuration change.** UI only.

Out of scope, with reasons:

- **Creating, ending or extending an override from the page.** It needs the `overrides` scope on the page's credential and a confirmation design for an action that can take a route down. A separate change.
- **Revoking client keys or admin credentials.** Those are stored with overrides but are not overrides and are not listed by this endpoint; they need the `credentials` scope.
- **Linking an override to the decisions or targets it affected.** The decisions already list the overrides that took a target out of a plan; a link from here is a possible follow-up.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: a new Overrides view.

## Impact

- Code: `ui/src/views.ts` and `app.tsx` (the new view and its tab), a new `ui/src/overrides-view.tsx`, `ui/src/overrides-query.ts` (the fragment), `ui/src/api/client.ts` (an `overrides` read and its type from the generated schema), and their tests. Needs a release to ship (the page is embedded in the binary).
- Docs: `docs/admin-gui.md` (a new section and the view list and threat model check), `docs/architecture.md`.
- Gateway: none. It reads `GET /admin/v1/overrides`, which exists and needs `read`.
