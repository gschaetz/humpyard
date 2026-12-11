# Proposal

## Why

The admin page shows how the gateway is behaving (statistics, decisions, quota, where traffic goes, overrides) but not what it is configured with. To answer "which version of the config is running", "did my last change load", "where did this target come from", "is that provider's key set" or "why is a target not in this route's pool", the operator reads the config file, the Ansible output or `humpyard ctl`. The gateway already serves all of it, secrets omitted, at `GET /admin/v1/config` with the `read` scope the page holds: the config fingerprint and load time, the settings, each provider, each target with where it came from (`file`, `generated` by discovery, or `override`), each route with its resolved pool and the targets **left out with the reason**, the keys and profiles with their limits, the actors and the admin credentials.

The configuration is rendered by Ansible into a read-only ConfigMap, so this change is read-only too: it shows what the running gateway loaded, and does not edit it (ADR 0025).

## What Changes

- A new **Config** view in the admin page (`#view=config`, a tab beside the others), reading only `GET /admin/v1/config`.
- **Loaded**: the config fingerprint and when it was loaded, the settings that matter at a glance (listen address, whether a ledger is configured, decision retention, the reload poll, discovery on or off with its state and how many targets it generated), and whether the admin API may write the config file (`allow_config_writes`). If the fingerprint changes while the page is open, it says the gateway reloaded its configuration and when.
- **Providers**: each provider's base URL, whether an API key is set (never the key), timeout and retries, the names of its extra headers (never their values), and its price and quota sources.
- **Targets**: every target with its class, strengths, quality, endpoints (`provider/model`) and **where it came from** (`file`, `generated`, `override`: an override is currently removing it), with a count per source, a text filter and a source filter.
- **Routes**: each route's type and pool; opening a route shows its resolved members and the targets **left out, each with the reason**.
- **Keys, profiles, actors and admin credentials**: each key's id and what it may do (routes, budget behaviour, limits, rate and concurrency, profile, actor, owner, whether it may read the config); profiles and actors as listed; admin credentials by id, scopes and expiry. Never a secret: the API omits them and the page shows only what it returns.
- **Overrides view wording** (folded in from review): the empty state's last sentence is shortened to say that overrides are kept in the ledger, so a gateway without one never has any, in place of the longer "cannot be told apart" wording.

**No gateway, API or configuration change.** UI only.

Out of scope, with reasons:

- **Editing the configuration, patches and the direct write.** They need the `config` scope, a diff-and-confirm design and a decision about the ConfigMap; a separate change (ADR 0025, ADR 0034, ADR 0042).
- **Comparing the running configuration with the repository.** It needs access to the repository, which the gateway and the page do not have; the fingerprint shown is what to compare with.
- **A "why isn't this target getting traffic" view across requests.** Eligibility is also decided per request; this view shows only a route's resolved pool and what it leaves out.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-gui`: a new Config view; and the Overrides view's empty-state wording.

## Impact

- Code: `ui/src/views.ts` and `app.tsx` (the view and its tab), a new `ui/src/config-view.tsx` (with small section components), `ui/src/config-query.ts` (the fragment), `ui/src/config-model.ts` (a tolerant reading of the response), `ui/src/api/client.ts` (the full configuration read), `ui/src/overrides-view.tsx` (one sentence) and their tests. Needs a release to ship (the page is embedded in the binary).
- Docs: `docs/admin-gui.md` (a new section, the view list and a threat model check), `docs/architecture.md`.
- Gateway: none. It reads `GET /admin/v1/config`, which exists and needs `read`.
