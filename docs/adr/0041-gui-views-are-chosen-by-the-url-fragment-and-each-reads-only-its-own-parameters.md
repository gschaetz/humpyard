# 0041. The GUI's views are chosen by the URL fragment and each reads only its own parameters

- Status: accepted
- Date: 2026-11-29
- Supersedes: none
- Change: `openspec/changes/add-ui-decisions-and-quota-views`

## Context

The admin page was one screen. More views are planned (decisions, quota, then overrides and configuration review), and each
needs a way to be chosen, bookmarked and shared. The page is served by a process that serves embedded files by exact path and
forwards only `/admin/v1/*` (ADR 0032), so a path per view would need server support and a rule for unknown paths. The query
already travels in the URL fragment, which a server never sees and which is untrusted input, read against fixed lists. ADR
0025 says the page holds no state of its own.

## Decision

A view is chosen by a `view` parameter in the URL fragment, read against a fixed list; an unknown or missing value opens the
default (Models). Each view owns its parameters and ignores every other key, so a link made for one view can never change what
another shows. Every value is read against a fixed list or a conservative pattern and dropped otherwise. The credential is
never written to the fragment. A new view adds a name to the list and a parser for its own parameters; it adds no route, no
server code and no client-side router.

## Consequences

- A view can be bookmarked and shared, and a link works after a reload, with no server state.
- Views cannot interfere through the fragment, which keeps each view's threat model local.
- There are no deep paths and no browser-history granularity beyond the fragment; accepted for an admin tool.
- The fragment grows with views; each view keeps its parameters few and optional.
- A write view (overrides) still needs its own threat model: this decision covers choosing and addressing views, not acting.
