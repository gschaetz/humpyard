# The admin GUI: `humpyard ui`

`humpyard ui` serves a web page for looking at a running gateway. It is a client of the
[admin API](api.md), like [`ctl`](ctl.md), and it runs as its own process: the gateway itself serves no web
page and gains no setting. The page is built into the `humpyard` binary and the container image, so there is
nothing else to install.

The first screen is the **query view**: a query bar, a chart of one metric over time (or as a ranking), and a table
of the groups it covers, drawn from `GET /admin/v1/stats`, `GET /admin/v1/stats/series` and `GET /admin/v1/health`. It
only reads. Five more views sit beside it, **Decisions**, **Quota**, **Flow**, **Overrides** and **Config** (below), chosen from the navigation on the left and by a `view` parameter in the
address, so a view can be bookmarked ([ADR 0041](adr/0041-gui-views-are-chosen-by-the-url-fragment-and-each-reads-only-its-own-parameters.md)).
More views follow as separate changes ([ADR 0032](adr/0032-the-admin-gui-runs-as-its-own-process-from-the-same-binary.md),
[ADR 0035](adr/0035-the-admin-apis-time-series-are-read-from-the-decision-log-at-query-time.md)).

## Under `humpyard up`: the first-run screens

When the page is served by [`humpyard up`](single-machine.md) it has three more things, none of which exist under
`humpyard ui`:

- **Connect a tool**: copy-paste settings for Claude Code, Codex, any OpenAI-compatible tool and curl, with the gateway's
  live address and route names filled in and a placeholder where a key goes (a single-machine gateway has no client keys).
  The copy button copies exactly the text shown.
- **An empty state with a test request.** While the gateway has answered nothing the page says so, and *Send a test
  request* sends one small fixed prompt through the gateway and shows which target answered and how fast, or the step that
  failed in words. After the first answered call the page shows the query view instead.
- **A write-only key form**: for each configured provider, a field for its key with *Use for this run only* (the default)
  and *Save on this machine* as separate choices. The field is emptied the moment the key is sent. The page shows only
  whether a provider has a key and whether it comes from your environment, the saved file or this run. It never shows a key
  back. See [Keys](single-machine.md#keys) and [ADR 0039](adr/0039-a-local-key-file-is-read-only-by-up-and-never-shown-again.md).

Under `up` the query view also starts with the savings comparison chosen, at the configuration's dearest priced endpoint,
so the first thing it says is what the traffic would have cost there. Choose *none* in the query bar to turn it off. A
configuration with no priced endpoint has nothing to compare with and shows no strip. These screens use a few routes
under `/local` on the page's own address, behind the same host, cross-site and session checks as everything else; they
are answered only by `up`.

## The query view

**The query bar** chooses what is shown: a window (1 hour, 6 hours, 24 hours, 7 days or 30 days), a grouping (route,
target or endpoint), a metric (failure rate, fallback rate, p90 latency or requests), optional route and target
filters (applied when you press Enter or leave the field), whether to draw the metric over time or as a ranking, whether
times are written in your local time or in UTC, and how often to refresh. It starts from 24 hours, by target, on failure
rate, in local time, refreshing every minute. Changing any of them except the time zone reads again at once; the time
zone only rewrites the times on the page.

**Compare with** (shown when the gateway's configuration has an endpoint with a price and no tiers, or the gateway lists
built-in reference prices, which is every gateway after 0.34) prices the same
traffic at an endpoint or a built-in reference you pick, and a strip above the chart says it in words: at that endpoint, with its prices, the
traffic would have cost X, it cost Y, and that is Z less (or more) and a share of the baseline. It uses the
[baseline cost](api.md#what-the-traffic-would-have-cost) of the admin statistics, so it is an **estimate**: the tokens the
calls used, priced at the baseline, saying nothing about whether that model would have answered as well, with the calls
that reported no usage left out and counted. Pick the model you would really have used for everything; "more" is shown
plainly when the baseline would have been cheaper. The choice is kept in the address as `baseline=provider/model` and is
read only when it is exactly one of the endpoints or references offered. A reference is labelled as built in, with the day its price was written, and the strip says so. A gateway older than the page, which does not
know the comparison, gets a notice and the view as before.

**The chart** draws one line per group (the eight busiest) across the window. Each bucket is as wide as the window
needs (a minute for an hour, 15 minutes for 24 hours, two hours for 7 days). A bucket in which a group had no calls is
a **gap**, not a zero, and its hover text says so; hovering any point gives its time (to the minute, with the zone's name), value and request count, so a
spike on three requests is not mistaken for a trend. **Times** are in your browser's time zone unless you choose UTC;
the note under the chart names the zone in use (`America/Chicago`, or `UTC`). The gateway still cuts buckets on
whole hours of UTC, so in a zone with a half-hour or 45-minute offset a tick can fall on the half hour; the time shown is
the true local time of that bucket. When the clocks go back, the repeated hour appears twice and the zone's name in the
hover text (CDT, then CST) tells the two apart. The last bucket is still filling and is drawn dashed. If the
gateway read only the newest 50,000 decisions of the window, the part of the chart before the earliest one it counted is
shaded and labelled, because there it does not know and a quiet line would be wrong. Series are told apart by marker
shape and a label at the end of the line as well as by colour. Clicking a series in the legend (or a bar in the
ranking) **filters the table to that group**; clicking it again shows all.

**The ranking** shows the same metric as bars, one per group, from the window's totals, **longest first** (ties by name),
so the group at the top is the one with the most of what you chose: the most requests, the slowest, the highest failure
rate. A group with nothing to measure shows "no value", no bar, and comes last. A rate or latency that rests on fewer than
20 calls says how many (`100% · 1 call`), so one failed call is not mistaken for a trend. The table below keeps its own
order, problems first, which answers a different question; sort its columns to compare.

**The table** leads with four figures: health (for targets and endpoints; a route has no endpoint state of its own),
requests, failure rate, fallback rate and p90 latency. The arrow at the left of a row opens the rest: answered calls,
tokens, average cost, p50 and p99, and the four response-signal rates (a dash where no call was observed, never 0%).
By default the groups that need attention come first:

1. groups whose endpoints are all cooling down;
2. then groups with any endpoint that is not healthy;
3. then by failure rate, then fallback rate, then requests, then name;
4. groups that had no calls last.

A rate is ranked by the **lower end of its 95% confidence interval**, so a rate on few calls ranks below the same rate
on many: one failed call out of one does not outrank thirty out of a hundred. The cells show the raw rates, and
clicking a column header sorts by them; "Default order" returns to the list above.

**The address is the query.** The choices are kept in the part of the page address after `#`, so a view can be
bookmarked and sent to a colleague, who sees the same query once they have signed in. The fragment never reaches a
server and holds no credential or token. It is read against fixed lists: an unknown window, grouping, metric, time zone
choice (`local` or `utc`, written only when it is `utc`) or refresh period is replaced by the default, and a filter is
only ever shown as text. A link opened with `zone=utc` shows UTC whatever the reader's own zone is.

**Refreshing.** The view re-reads the chart, the table and the health together on the chosen period (off, 30 seconds, 1
minute or 5 minutes) and shows "Updated hh:mm:ss". It reads only while the page is visible, and once more when you
return to a page whose data is older than the period. It never starts a request while the previous one is running. After
a failure it waits the period, then twice that, up to five minutes, and returns to the period after a success; the
earlier numbers stay on screen but are dimmed and marked out of date with the time they are from. A gateway that is
busy with another statistics read ([heavy reads](api.md#heavy-reads)) says so, and is not asked again before its
`Retry-After`. If the gateway refuses the credential, refreshing stops and the sign-in is shown. With the period off,
nothing is read until you change the query or press "Refresh now".

**Limits.** At most eight series are drawn (the table and the filters reach every group). A window longer than the
50,000 newest decisions shows the shaded region above. Each open page that is visible refreshes on its own, so many
open pages add up on the gateway; the statistics reads are limited to one at a time per surface and shared for ten
seconds, so they cannot slow the requests the gateway serves, but a busy answer is possible. Figures can be up to ten
seconds old.

**An older gateway.** `humpyard ui` can run at a different version from its gateway. A gateway without the series
endpoint answers 404; the page then shows the table and a note that the gateway cannot draw a series, with the
version warning as before.

## The Decisions view

`#view=decisions` lists the newest decisions of **every key** from `GET /admin/v1/decisions`: when, route, key, outcome,
status and the target that served it. Each row opens (`#view=decisions&request=<id>`) to show every attempt in order (target,
provider, model, class, outcome, milliseconds), the provider's scrubbed failure message for each failed attempt, the request
facts (stream, estimated prompt tokens, tools, images), and the quality signals set on the answer. It is routing facts only: a
decision never holds a prompt or a response, and the page offers no way to fetch, copy or export content.

The filters are route (from the configuration), outcome, key, and time (the last hour, day or week). They are sent to the
gateway, which filters before it limits, so a filter is never applied to a list the page holds. The list asks for 50 rows and
**Show more** goes to 200 and then 500, the most the gateway returns; the filters reach older decisions. The filters, the
opened decision and the time zone are in the address (`route`, `outcome`, `key`, `since`, `request`, `limit`, `zone`); each is
read against a fixed list or a pattern of letters, digits and `. _ : -`, and a value that does not match is dropped.

A gateway with no ledger keeps no decision log and answers 404; the view says so instead of showing an empty list. Under
`humpyard up` there is always a ledger, so an empty list means nothing has gone through yet. The list refreshes once a minute
while the page is visible; an opened decision does not move under you.

## The Quota view

`#view=quota` shows, for each provider that names a `quota_source`, each usage window's percent used (a bar and a number), the
provider's status text, when it resets, and how old the reading is, from `GET /admin/v1/quota`. A reading the gateway could
not take is shown as unknown with the reason, never as a number; a percent the gateway clamped is marked; and the latest poll
error is shown beside a fresh reading. With no quota source the view says how to add one ([Provider quota](routing.md#provider-quota)).

Refresh re-reads the **gateway's** latest snapshot, not the provider: the gateway re-reads each provider on its own schedule (the
`poll_secs` the API returns, 60 s by default, set by `quota_poll_secs`), so a refresh inside that interval shows the same numbers with
an older age. The view says so, with the real interval, shows the time of its own read ("Read here at 12:02:44") and, for each
provider, when the snapshot was taken from the provider ("polled at …", in your chosen zone). A refresh that worked advances the
first; a new poll by the gateway advances the second and restarts the age.

## The Flow view

`#view=flow` draws one route the way the logo does: the requests come in on a trunk, pass the switch, and fan out into a
track for each target. A track's width is its share of the trunk, so a target carrying most of the traffic is a thick track
and a rare one is a thin line (never thinner than a visible line). It reads the same statistics as the Models view,
`GET /admin/v1/stats`, twice and one after the other: the routes (for the picker and the trunk), then the chosen route grouped
by target. Nothing new is asked of the gateway.

The **Show** control picks what the widths mean:

- **Traffic** (the default): a track is the requests that target *answered*, in one colour. What the route received and no
  target answered is its own grey track, so the tracks add up to the trunk. A target that took part but answered nothing has
  no track here; the view counts them and offers **Show Failures**.
- **Failures**: a track is the attempts that *reached* the target, split into the part that succeeded and a hatched red part
  that failed, with the failure rate written beside it. The trunk now counts attempts, not requests, because a request that
  fails over makes more than one, and the view says so. A failed part ends at a cross. It is not joined to the target that
  answered next, because the statistics count attempts per target and do not record which target followed which.

**Group by** picks what a track is: a **Target** (the default), an **Endpoint** (`provider/model`) or a **Provider**. A
provider is its endpoints summed in the page, by the part of each endpoint's name before the first `/`, from the same statistics
the Endpoint grouping reads, so switching between those two asks the gateway for nothing new. Only the requests answered,
the attempts and the failures are added; a group's request count is never summed, because it counts a request once per group it
touched. A provider's track merges models that may behave differently, so the table lists its endpoints under its row. By
provider, a dead key is one red track instead of a dozen thin ones. (A provider id that itself contained a `/` would be
grouped by the part before it; none does today.)

The route is the busiest in the window until you choose one, and then it stays: changing the window or the key keeps the route you
are looking at (the busiest route differs from window to window, so otherwise a longer window would swap the picture for a
different route). The **Key** filter narrows the figures to one client key, and the window is the last hour, day or week. The
figures are named for the window and key they were read for; while a newer read is on its way the page says so and keeps the
earlier figures, dimmed, under their own label. The widest 12 targets are drawn and the rest are summed into one "N other targets" track (**Show
all** draws every target). A table under the drawing lists every drawn track (answered, share, attempts, failures, failure
rate) so nothing is carried by colour or width alone; on a phone the drawing's labels give way to that table. The route, key,
window and perspective are in the address (`route`, `key`, `window`, `perspective`); each is read against a fixed list or the
name pattern and a value that does not match is dropped, and a route with no traffic is replaced by the busiest, with a note.

A track can be **selected**, to see why it looks the way it does: press its name in the table (a real button, so the keyboard
and a screen reader reach it) or click the track in the drawing (the drawing is an image to assistive technology, so the table
is the keyboard route). Below the flow the page then lists the newest decisions of the route, key and window it is showing in
which that target, endpoint or provider took part, meaning it served the request or was attempted, with a link to each
decision's detail in the Decisions view. Under each decision the page also writes out the selected track's failed attempts, one line
each: the attempt's outcome and the provider's own scrubbed message, as text ("upstream_error: 404: the requested model does not
exist"), so why a track fails is on the page; a decision the track served without failing shows none. The gateway cannot filter decisions
by track, so the page reads the newest 500 decisions of the route (the most one read returns) and keeps the ones the track took
part in; it says "N of the newest M", and when the read hit that limit it says the list covers only the newest decisions and
links to the Decisions view for a wider search. Nothing is read until a track is selected, and selecting makes no further
statistics read. The selection is in the address (`pick`: a name, an endpoint with its `/`), is cleared when the route,
grouping, window or key changes, and a `pick` that names no track of the figures is removed from the address as soon as the
figures are in, with a note saying which name was dropped until you dismiss it. Under the **Provider** grouping each endpoint listed
under its provider can be selected too (a `pick` with a `/` is an endpoint there, one without a provider), so you can look at one
endpoint of a provider without leaving the grouping; this reads a provider id as never containing a `/`, which none does today.
The summed "N other" track cannot be selected.

Each track also shows its **p90** time to answer, in its label and in a column of the table, written as the Models table writes a
duration (`2,100 ms`). It is the gateway's own p90 over the answer calls of that target or endpoint *on the route and in the window
being shown*, so a target two routes share shows each its own; a track that never answered shows a dash and not zero. For a
**Provider** the gateway cannot give one: a percentile of several endpoints together cannot be computed from their own
percentiles, so the page shows the highest p90 among the provider's endpoints and words it "at most" (the provider's real p90 is
no higher), and the table lists each endpoint's own below it. The summed "N other" track is worded the same way. The statistics
already carry the figure, so it asks the gateway for nothing new.

The table's headers sort its rows by any column (names A to Z, figures largest first; press again to reverse). The sort orders the
table only: the drawing keeps its own order and its own choice of which tracks are drawn, the endpoints of a provider stay under
it, and a sort is not kept in the address and asks the gateway for nothing. On a phone the table is a list without headers, so a **Sort by**
control above it (a select of the same columns and *Drawing order*, and a button that reverses the direction, worded for the column) does
the headers' job. It is the same sort, not a second one: the headers and the control always agree, and it is shown at phone width only.

The figures cover the newest decisions only when the gateway reports `truncated`, and the view says so. Widths change smoothly
when a refresh moves them, unless your system asks for reduced motion. It refreshes once a minute while the page is visible.

Every view needs only a `read` credential, uses the same refresh rules as the query view, and fits a phone width.

## The Overrides view

`#view=overrides` lists the [runtime overrides](routing.md#runtime-overrides) in force, from `GET /admin/v1/overrides` with the `read`
scope the page already holds. With only that scope it reads; with a credential that also has the `overrides` scope it can make and end
overrides too (below). Each row says in words what the override does (`disable_target` takes the target out of every route,
`drain_provider` stops every endpoint of the provider being tried, `pin_route` cuts the route to the target, with the kind as the API writes it
beneath), its subject and, for a pin, its route, the reason, who made it (`admin:<id>` or a client key id), when, and when it ends as a time and
as the time left. The time left is worked out from the expiry and the time of the read, so it is never an old figure from the API. An override
that names something a reload removed is marked as doing nothing.

A line above the list says what an override can cause: it only removes, it expires, and it **fails closed**, so overrides that leave a route with
no target make that route answer 503 until they end. When the list is empty the view says nothing is in force and every target is eligible apart
from endpoint health, and that overrides are kept in the ledger, so a gateway without one never has any. The overrides list answers an empty
list either way, so this view does not claim to know which case it is; the Config view says whether a ledger is configured. Overrides live on one gateway instance, so with several replicas the view shows the
one it reached.

**Include the last 30 days of ended overrides** adds `history=true` to the read and lists the ended ones (status `expired` or `revoked`, with
when it ended) under their own heading, apart from those in force. The switch and the time zone are in the address (`history=1`, `zone=utc`),
read against fixed values, and a value that does not match is dropped. It refreshes once a minute while the page is visible, under the same
rules as the other views, and fits a phone width.

### Making and ending overrides

The page offers to make or end an override only when the signed-in credential has the `overrides` scope, as `whoami` reports it; with a
read-only credential the view says so and shows no control. That is a convenience, not the control: the gateway checks the scope on every
call. The intended setup is two named credentials, your everyday one with `read` and a separate **ops** credential with `read` and
`overrides` and an expiry (for example `humpyard keygen gary-ops --admin --scopes read,overrides --expires 2027-01-01T00:00:00Z`), which you
sign in with when you mean to act. An override it makes is recorded as made by `admin:gary-ops`, so the log says which credential acted.

**Add an override** offers three kinds (take a target out of every route, stop trying a provider, cut a route to one target), with the names to
choose from taken from the loaded configuration, a required reason and a duration of 30 minutes to 24 hours (the gateway's own maximum still
applies and a refusal is shown in its words). As soon as the choice is complete the page asks the gateway for a **preview** of it and shows the
result before anything can be made: each route the override would change, with its targets before and after. A route that would be left with
**no target** is named in red as answering 503 until the override ends, and **Make the override stays disabled until you tick that you
understand**; when no route would be left empty, making it needs only the reason. If the preview cannot be read, nothing can be made and the page
says why; it never estimates the effect itself. Any change to the choice or the duration discards the preview and reads another, and clears the
tick, so an old preview cannot be confirmed for something else. The preview counts a route's targets, not an individual request's capabilities or
key limits, and says so.

**End** on an override in force asks once ("End override 14 (...)?") and ends it only when confirmed; Cancel sends nothing. Ending only restores
service, so it needs no preview. The list refreshes after either action.

## The navigation

The views are chosen from a menu on the left, in two groups: **Observe** (Models, Decisions, Quota, Flow) and **Route** (Overrides, and Config with
its four pages listed under it). The current view or page is marked, and a group, and Config's list of pages, can be folded; each says whether it
is expanded. **Hide navigation** in the header removes the menu so the content takes the width. On a narrow screen the menu is a drawer opened by
**Menu**; choosing an item, pressing Escape or pressing Menu again closes it and returns focus to the button. Whether the menu is folded is kept
only for the visit, so a reload shows it as it starts. Choosing an item sets the address fragment as the old tabs did (`#view=flow`,
`#view=config&page=routing`), so every view and page can be linked.

## The Config view

The view has four pages, chosen from the navigation and kept in the address (`#view=config&page=routing`, and the other values
`overview`, `providers` and `access`; any other value opens the Overview). **Overview** has what was loaded and warnings: a provider that targets
use and that has no key set, and a route whose pool is empty. **Routing** lists the routes and shows the one selected beside the list (its pool or its own list of targets, what it leaves out, and the edit controls); the route is kept in the address (`&route=fast`), and a name the gateway did not list selects nothing. The targets table below narrows to the selected route's targets, with a box to show every target, and keeps its filter by name and source. **Providers**
lists each provider with the targets that use it. **Access** has keys, profiles, actors and admin credentials. Changing page reads nothing again
and keeps the draft.

`#view=config` shows what the running gateway loaded, from `GET /admin/v1/config` with the `read` scope the page already holds. With a
credential that also holds the `config` scope it can draft a few edits to the configuration, check that they load and export them as TOML
([below](#editing-the-configuration-from-the-page)); with `read` alone it only reads. The API omits every secret and the page shows only the fields it reads, so a provider's API key is
"set" or "not set" and never shown, and extra headers are shown by name only.

- **Loaded:** the configuration's fingerprint and when it was loaded, the listen address, whether a ledger is configured, how long decisions are
  kept, the reload poll, whether discovery is on (with its state and how many targets it generated), and whether the admin API may write the
  config file (`allow_config_writes`). If a refresh returns a different fingerprint than the page first read, it says the gateway reloaded its
  configuration and when. Compare the fingerprint with the one for the configuration you meant to deploy.
- **Providers:** base URL, whether a key is set, timeout and retries, extra header names, and the price and quota sources.
- **Targets:** class, strengths, quality and endpoints, and **where each came from**: the file, discovery (generated), or **removed by an
  override** (an override is taking it out right now; the word links to the Overrides view). It counts the targets per source, and filters by
  name (a substring) and by source; both are in the address (`q`, `source`) and applied in the page, never sent to the gateway.
- **Routes:** each route's type and source. Selecting one (a list on the Routing page) shows its **resolved pool**, one target to a line in columns with the provider and model each goes to, and the targets **left out, each with the reason** the
  gateway gives, which is where to look when a target you expect is not getting traffic from a route. A route with no resolved pool lists the
  targets it names itself.
- **Keys, profiles, actors and admin credentials:** each key's routes, budget behaviour and limits, rate and concurrency, profile, actor, owner
  and whether it may read the configuration; profiles and actors as listed; admin credentials by id, scopes and expiry. The selector rules are
  counted, not shown: they are matched in order and are read in the file.

### Editing the configuration from the page

A credential holding `config` (the page reads its scopes from `whoami`) sees edit controls for a small set of routing edits, and only for what
the configuration *file* holds:

- a route that lists its own `targets`: **add** a target (chosen from the loaded targets) or **remove** one;
- a target: set its **strengths** (the tags that put it into pool routes; 1 to 32 lowercase letters, digits, `-` or `_`, at most 8) and its
  **quality** (0 to 1, empty clears it), or **remove it from the file**.

A target discovery added, a target an override is removing, and a pool route (whose members follow the targets' strengths) show no control and say
why. Providers, keys, profiles, budgets and the rest stay read-only here.

**The draft and its bar.** Each choice becomes a line in the draft, in words. While the draft has a line, one bar is shown at the top of every Config
page (its first row stays in view while you scroll) with the number of changes, what the check says, **Export** and **Discard the draft**; the lines
themselves, each with **Drop**, are on the Routing page. With an empty draft there is no bar.

**The page checks the draft for you.** There is no Check button. Once the draft has stayed the same for a moment (700 ms) the page sends it, with the
fingerprint it read, to `POST /admin/v1/config/patch` (the same request as before: it writes nothing) and the bar says whether the result loads, or shows
the gateway's refusal in its own words (an edit that does not fit the file, a file that would not load, for example a route left with no target). It
shows no diff. The checks are bounded: one at a time, never closer than two seconds apart, none while the browser tab is hidden, none for an empty
draft or one over 64 edits, and after a refusal none until the draft changes. An answer that comes back for an older draft is never shown, and a
stale fingerprint says so, reads the configuration again and checks the draft against the new one. A failure that is not about the draft (the network,
a stale fingerprint) offers **Check again**.

**A refusal is explained beside its cause.** The gateway's message is shown as it is. When it names something your draft touches, the bar adds a line
from the draft, for example "free-fast is still listed in route cheap, and the draft removes it from the file", for every such route and not only the
first the gateway named, and the line of the draft behind it is marked "causes the refusal". Where one step mends it, the line has a button ("Remove
free-fast from route cheap") that adds that removal to the draft. The explanation and the refusal are below the bar's first row and scroll with the page.

**Removing a target from the file** says before you choose it which routes list the target ("free-fast is listed in routes auto, cheap; removing it from
the file also removes it from those routes"), and choosing it also adds its removal from each route that lists its own targets, as lines marked "because
it is removed from the file". Pool routes follow strengths and are only named. Undoing the removal takes those lines back with it; a route removal you
chose yourself stays.

A choice is also shown where it was made, so the draft is not the only place to look. In a route's list a target that will be removed is
struck through and labelled "will be removed", one that will be added is listed after the others as "will be added", and each has an **Undo**
button. Undo only edits the draft in the page. A target's **Edit** summary counts its pending changes ("Edit alpha, 2
pending"), lists them in words with Undo, and a target to be removed from the file is labelled in its row. A line under the section heading
(a polite live region, so a screen reader announces it) names the last choice and how many changes the draft holds.

**Export** appears in the bar when the check of the current draft says it loads and changes the file: the changes as TOML, one block per section (a
route's whole `targets` list, a target's `strengths` and `quality`) and a comment for each key or section to delete, with **Copy** and **Download**
(`humpyard-config-changes.toml`). It is the change to make in your configuration source, the file or whatever renders it; the gateway's own file is not
changed, and the page never calls `POST /admin/v1/config/write` (the endpoint, its `config_write` scope and `allow_config_writes` stay for other
callers). Section names are always quoted keys and every name and value is an escaped string or a number, so a name cannot add a key or a section when
the text is pasted. `read` and `config` are enough; on a deployment whose file is a read-only ConfigMap this is how a change is made: draft and export
here, change it where the file is made.

Each section of a page is open. It refreshes once a minute while the page is visible, under the same rules as
the other views, takes its times in the zone chosen (`zone=utc` in the address), and fits a phone width. A response of an unexpected shape, or
from an older gateway that lacks a field, shows a dash for what is missing and never breaks the page.

## Run it

The gateway needs an admin credential with the `read` scope (see [the admin API](api.md)). Then point the
command at the gateway:

```sh
humpyard ui --url https://gateway.example
# humpyard ui: the admin GUI is at http://127.0.0.1:8787
```

Open that address in a browser and paste the admin credential into the page. It is kept in the browser's
`sessionStorage` for that tab only (never `localStorage` or a cookie) and sent as a header on each request.

To keep the credential out of the browser, let the command hold it:

```sh
export HUMPYARD_ADMIN_KEY=...                  # read from the environment only, never an argument
humpyard ui --url https://gateway.example --credential-env HUMPYARD_ADMIN_KEY
# access token (shown once; the page asks for it): ...
```

The page asks for the access token the command printed, which it exchanges for a cookie that is `HttpOnly`
and `SameSite=Strict`. Anyone who can reach the port acts with the credential, so the token is required in this
mode and a new one is made on every start.

| Mode | Where the credential is | Use it when |
|---|---|---|
| Browser-held (default) | pasted into the page, kept for the tab | several people share a host, or each person has a credential of their own |
| `--credential-env` | the command's environment, never the browser | one operator on their own machine |

In the shared-credential mode every action is recorded as that one `admin:<id>`, so a team that needs to tell
people apart should use the browser-held mode with one credential per person.

## Options

| Option | Meaning |
|---|---|
| `--url` | the gateway whose `/admin/v1` is forwarded (required): `https://gateway.example` or `http://127.0.0.1:8080` |
| `--listen` | where to serve the GUI, default `127.0.0.1:8787` |
| `--credential-env NAME` | read the admin credential from this environment variable and add it to every forwarded request |
| `--allow-host HOST` | a host name this service answers to besides loopback (repeatable), like `ui.internal:8787`; required to listen on a non-loopback address |
| `--allow-remote-with-credential` | allow `--credential-env` with a `--listen` address that is not loopback |
| `--allow-insecure-upstream` | with `--credential-env`: allow a plain `http://` gateway on another machine |

The command refuses to start on a mistake that would expose the credential: a non-loopback `--listen` with
no `--allow-host`, `--credential-env` with a non-loopback `--listen` unless you say so, and `--credential-env`
with a plain `http://` gateway on another machine unless you say so. The address the credential is sent to
is printed at start, and it is sent nowhere else.

## What it forwards, and what it refuses

`humpyard ui` serves its own embedded files by exact path and forwards **only** `/admin/v1/*` to `--url`.
Paths are checked before they are matched: a dot segment (`..`, `%2e%2e`, `..%2f`) is refused, not resolved.
Redirects from the gateway are returned, not followed, and time and size are bounded.

A web page on another site can try to reach a service on `127.0.0.1` (for example by pointing its own name at
your loopback address). So a request is answered only when:

- its `Host` is a loopback address or one named with `--allow-host`;
- it is not marked `Sec-Fetch-Site: cross-site`;
- a request that changes something (not `GET` or `HEAD`) does not carry an `Origin` that is not its own.

Every response carries a `Content-Security-Policy` with `default-src 'self'` and no inline script or style, so
the page loads nothing from anywhere else, plus `X-Content-Type-Options: nosniff` and
`Referrer-Policy: no-referrer`. Every string from the API (model names, session ids, provider errors) is shown
as text; some of them are chosen by whoever holds a client key.

## Where to run it

- **On your machine.** `humpyard ui --url ...` and open `http://127.0.0.1:8787`. Nothing else to configure.
- **Beside a gateway on a VM.** Run it on the VM and reach it through an SSH tunnel
  (`ssh -L 8787:127.0.0.1:8787 host`), which keeps it on loopback. If it must be reached by name, set
  `--listen` and `--allow-host` and put TLS in front of it (the page and the access token cross the network).
- **Docker.** The image has the GUI in it (from 0.29.0). Run it a second time with a different command:

    ```sh
    docker run -d --name humpyard-ui -p 127.0.0.1:8787:8787 \
      ghcr.io/gschaetz/humpyard:0.48.0 \
      ui --url https://gateway.example --listen 0.0.0.0:8787 --allow-host localhost:8787
    ```

    Inside the container `--listen` has to be non-loopback for the published port to work, which is why
    `--allow-host` is required; the `-p 127.0.0.1:` prefix keeps it off the network.
- **Kubernetes.** A second container (or Deployment) running the same image with the `ui` command, reached
  through `kubectl port-forward` or an ingress with TLS. Give it `--url` of the gateway's service. Do not set
  `--credential-env` on something others can reach.

## TLS and the credential

The admin credential crosses the network in a header, so an admin API that is not on loopback needs TLS (the
gateway speaks plain HTTP; see the [threat model](threat-model.md)). With `--credential-env` the command
requires `https://` for a gateway on another machine for this reason.

## Version skew

The page reads `info.version` from `/admin/v1/openapi.json` and compares it with the contract it was built
for. If they differ it shows a warning and still shows data, so a `humpyard ui` that is a release behind or
ahead of its gateway keeps working.

## Building from source

A plain `cargo build` or `cargo install humpyard` builds **without** the GUI: `humpyard ui` then serves a
placeholder page that says so. Release binaries and the container image are built with it. To build it
yourself:

```sh
cd ui && npm ci --ignore-scripts && npm run build && cd ..
cargo build --release --features ui
```

With the `ui` feature on and `ui/dist` missing, the build fails rather than ship a placeholder. The release
workflow and the container image run `scripts/smoke-ui.sh` on the finished binary, which fails when the page
is the placeholder.

## Threat model check

The threat model for this change is in its [design](https://github.com/gschaetz/humpyard/blob/main/openspec/changes/add-admin-gui-delivery/design.md)
and was checked against what was built. Every mitigation is in the code and each has a test that fails without
it:

| Threat | Where it is held |
|---|---|
| DNS rebinding to loopback | the Host rule and the refusal to listen publicly without `--allow-host` (`tests/ui.rs`) |
| Another local user using the injected credential | the per-run access token and cookie (`tests/ui.rs`); use the browser-held mode on a shared host |
| The credential sent to the wrong party, or in clear text | `--url` only, printed at start; `https` required off loopback (`tests/ui.rs`) |
| A path that leaves `/admin/v1` | normalisation before matching (`src/ui/path.rs`, `tests/ui.rs`) |
| Cross-site requests (CSRF) | `Sec-Fetch-Site`, `Origin` and `SameSite=Strict` (`tests/ui.rs`) |
| Script injection from a string a client key chose | text-only rendering, a lint rule against raw HTML, a hostile-string component test, the CSP |
| Credential theft from the browser | `sessionStorage` only, CSP, no third-party script; `--credential-env` keeps it out entirely |
| The credential in logs, arguments or responses | environment variable only; a gateway that echoes it is not passed on (`tests/ui.rs`) |
| Framing by another site | `frame-ancestors 'none'` (`tests/ui.rs`) |
| A read-only credential acting | the admin API checks the scope on every call; the page only hides controls |
| A flood or an oversized answer | time and size bounds (`tests/ui.rs`) |
| A release without the GUI | the `ui` feature fails the build; the smoke test rejects the placeholder |
| A malicious dependency | pinned dependencies, a committed lockfile, `npm ci --ignore-scripts` and `npm audit` in CI |

### The query view

The threat model of `add-gui-query-view` was checked against what was built; each row is held by a test:

| Threat | Where it is held |
|---|---|
| A huge window, tiny interval or many groups exhausts the gateway | parameters bounded and refused before any read (`tests/admin_reads.rs`), the 50,000-row cap, the heavy-read gate and shared result (`tests/heavy_reads.rs`), the series in the isolation test's load (`tests/isolation.rs`) |
| A credential without `read` reads the series; a client key reads cross-key aggregates | the route table scope and the 404 on `/v1/stats/series` (`tests/admin_reads.rs`) |
| A parameter reaches SQL unescaped | bound parameters, integers parsed from windows and intervals, unknown parameters refused (hostile values in `tests/admin_reads.rs`) |
| A group name injects script through the chart, legend, tooltip or ranking | text nodes only, the raw-HTML lint rule, hostile-name tests in `chart.test.tsx`, `bars.test.tsx` and `query-view.test.tsx` |
| A crafted or shared link | fixed lists and text-only filters, nothing credential-like read or written (`query.test.ts`, `query-view.test.tsx`) |
| A truncated or quiet series read as "quiet" | `truncated` and `covered_since_ms`, the shaded region, gaps for null buckets (`chart.test.tsx`, `series.rs` tests) |
| The chart weakens the policy | classes and attributes only; `check-dist` in the `ui` job; the header test in `tests/ui.rs` |
| Open or many tabs refresh forever and load the gateway | `refresh.ts` tests with fake timers for each rule; the series and the statistics asked one after the other because the gate allows one heavy read at a time (a test fails if they overlap) |
| Stale numbers look current; a refused credential is retried forever | out-of-date marking with the time, late answers dropped, refresh stops on 401 or 403 (`refresh.test.ts`, `query-view.test.tsx`) |

### The Decisions and Quota views

The threat model of `add-ui-decisions-and-quota-views` was checked against what was built; each row is held by a test:

| Threat | Mitigation | Test |
|---|---|---|
| A crafted link injects text or markup through a filter, a request id or the view name | every value is read against a fixed list or a pattern and dropped otherwise; strings are rendered as text | `decisions-query.test.ts`, `views.test.ts`, `decisions-view.test.tsx` (hostile values; markup in a message) |
| The Quota page implies the provider was re-read, or a stale snapshot looks like a refresh that did nothing | worded "Refresh re-reads the gateway's snapshot, not the provider", the interval is the API's `poll_secs`, and the page's read time is shown apart from the snapshot's | `quota-view.test.tsx` (`how and when the quota numbers were read`) |
| A provider's error text carries script or a lure | rendered as text; the gateway scrubs and clips it | `decisions-view.test.tsx`, `quota-view.test.tsx` |
| Content leaves the page | the API has none and only documented fields are rendered; no copy or export | `decisions-view.test.tsx` (`shows only documented fields`) |
| A link for one view changes another | each view reads only its own parameters | `views.test.ts`, `app.test.tsx` |
| The credential reaches the address | it stays in memory; nothing in these views reads it | `decisions-query.test.ts` (`never holds a credential`) |
| A `read` credential does more than read | the views make `GET` reads only; the scope check stays on the server | the client has no write call for them |
| Many tabs refresh a heavy read | the same rules as the query view, a cap of 500 rows, an opened decision does not refresh | `use-refreshed.ts` over `refresh.ts`; `decisions-view.test.tsx` |
| A gateway with no ledger looks like "nothing happened" | a 404 is shown as "no decision log" | `decisions-view.test.tsx` |
| The filter list falls behind the gateway's outcomes | a test fails when an outcome in `src/error.rs` is missing from the list | `tests/ui_outcomes.rs` |

### The Config view

The threat model of `add-ui-config-view` was checked against what was built; each row is held by a test:

| Threat | Mitigation | Test |
|---|---|---|
| A name or value from the gateway contains markup | every string is a text node; no raw HTML anywhere (the lint rule) | `config-view.test.tsx` (`shows every string from the gateway as text`) |
| A secret is shown | only fields the page names are read (`config-model.ts`), a provider's key is a yes or no, headers are names; a response carrying a key in an unexpected field shows nothing of it | `config-model.test.ts` (`never carries a field it does not read`), `config-view.test.tsx` (providers, keys) |
| A crafted link sets the filter to inject markup or a very long string | `q` is read against a pattern of at most 64 characters, `source` and `zone` against fixed values; the filter is never sent to the gateway | `config-query.test.ts`, `config-view.test.tsx` (`filters by source and by text`, `drops a hostile or over-long filter`) |
| The page reads or writes more than it should | one read of the configuration; no write exists in the view and every other client method fails the test | `config-view.test.tsx` |
| A response of an unexpected shape breaks the page or shows a wrong value | every field is read as optional and typed; a wrong type is absent | `config-model.test.ts`, `config-view.test.tsx` (`an unexpected shape`) |
| A page left open loads the gateway | the shared refresh rules: a hidden page reads nothing, no overlap, back off, stop on refusal | `config-view.test.tsx`, `refresh.test.ts` |
| A reload goes unnoticed and the reader acts on a stale picture | a changed fingerprint is stated | `config-view.test.tsx` (`says the gateway reloaded`) |

### Editing from the Config view

The threat model of `add-ui-config-edit` was checked against what was built; each row is held by a test:

| Threat | Mitigation | Test |
|---|---|---|
| A read-only credential changes the configuration | the controls need `config`; the page never writes; the gateway checks the scope again | `config-edit.test.tsx` (`who sees the edit controls`, `export`) |
| The page writes the gateway's file | the page has no call to the write endpoint; Export only shows text | `config-edit.test.tsx` (`never writes`) |
| An edit is checked or exported against a configuration the reader did not see | check sends the viewed fingerprint; a stale answer or a changed fingerprint sets the check aside and Export is not offered | `config-edit.test.tsx` (`on a stale fingerprint`, `when a refresh shows another fingerprint`) |
| An exported name breaks out of its string and adds a key or section when pasted | quoted section keys and escaped strings | `config-export.test.ts`, `config-edit.test.tsx` (`writes a hostile name`) |
| A name or message is rendered as markup | every string is a text node | `config-edit.test.tsx` |
| A mistaken edit breaks routing | Check reports the gateway's refusal of a file that would not load, and Export is offered only for a check that passed | `config-edit.test.tsx` (`shows a refusal`) |

### The Overrides view

The threat model of `add-ui-overrides-view` was checked against what was built; each row is held by a test:

| Threat | Mitigation | Test |
|---|---|---|
| An override's reason, subject or `created_by` contains markup | every string is a text node | `overrides-view.test.tsx` (`shows every string from the gateway as text`), `overrides-actions.test.tsx` (`shows every name from the gateway as text`) |
| A stolen browser session with the everyday credential changes the gateway | that credential has only `read`: the page shows no control for it and the gateway refuses a write with 403 | `overrides-actions.test.tsx` (`shows no way to make or end an override to a credential that can only read`), `tests/admin_overrides_preview.rs` (`it_needs_the_read_scope_and_no_more`) |
| A route is taken down with no warning | the preview is the gateway's; a route left with no target is named and Make stays disabled until it is ticked; a failed preview disables Make and is never estimated | `overrides-actions.test.tsx` (`names a route that would be left with no target`, `does not offer to make it when the preview cannot be read`) |
| A stale preview is confirmed after the choice changed | any change discards the preview and the tick; Make is enabled only for a preview of the current choice | `overrides-actions.test.tsx` (`discards a preview when the choice changes`, `asks again, with the new duration`) |
| The preview disagrees with what the planner then does | it runs the planner's own removal rule over the planner's route targets, and a test compares the two after the override is made | `tests/admin_overrides_preview.rs` (`the_preview_agrees_with_the_planner_once_the_override_is_made`) |
| A page makes or ends more than it was asked | one POST to make, one DELETE of that id to end, nothing on Cancel; every read stays a GET with no body | `overrides-actions.test.tsx`, `client.test.ts` (`the override writes`) |
| A crafted link sets the history switch or zone to inject a parameter | read against fixed values and dropped otherwise; the `history` parameter sent to the gateway is chosen by the page | `overrides-query.test.ts`, `overrides-view.test.tsx` (`drops a hostile history value`), `client.test.ts` |
| The view reads or writes more than it should | one read of the list, and no write method for overrides exists in the client; every other client method fails the test | `overrides-view.test.tsx` (`reads only the overrides`) |
| A page left open loads the gateway | the shared refresh rules: a hidden page reads nothing, no overlap, back off, stop on refusal | `overrides-view.test.tsx` (`makes no request while the page is hidden`, `returns to sign-in`), `refresh.test.ts` |
| A time left is shown for an override that has ended | computed from `expires_ms` and the time of the read, never from `expires_in_secs` | `overrides-view.test.tsx` (`writes the time left from the expiry`, `the time left`) |
| The page implies an override is harmless, or claims a state it cannot see | the fails-closed line is shown with any list and with the empty state; the empty state says an empty list cannot tell a ledger-less gateway from nothing in force | `overrides-view.test.tsx` |

### The Flow view

The threat model of `add-ui-flow-view` was checked against what was built; each row is held by a test:

| Threat | Mitigation | Test |
|---|---|---|
| A crafted link sets the route or key to inject a parameter or markup | each value is read against the name pattern or a fixed list and dropped otherwise, sent URL-encoded, and shown as text | `flow-query.test.ts`, `flow-view.test.tsx` (`drops a hostile route and key`) |
| A route, target or key name from the gateway contains markup | text nodes and SVG `<text>` only; no raw HTML anywhere in the view (the lint rule) | `flow-view.test.tsx` (`renders a route, target or key name ... as text`) |
| A link for one view changes another, or the view reads another view's data | the view reads only its own parameters and only the statistics | `views.test.ts`, `flow-view.test.tsx` (every other read fails the test) |
| The credential reaches the address | unchanged: it stays in memory and nothing here reads it | `views.test.ts` |
| A page left open loads the ledger | the same refresh rules as the other views, the two reads one after the other so the heavy-read gate is held once, the statistics' own 50,000-decision cap | `flow-view.test.tsx` (hidden page, sequential reads, refusal), `refresh.test.ts` |
| The drawing implies what the data does not say | no link from a failed part to another track; the unit (requests or attempts) is stated per perspective; `truncated` is stated | `flow-layout.test.ts`, `flow-view.test.tsx` |
| A reader who cannot see colour or width misses a failing target | the failed part is hatched and carries its percentage, and every track is a row of text | `flow-view.test.tsx` (the table rows and the hatched, labelled part) |
| A very large pool makes the drawing unreadable | at most 12 tracks plus a summed one; showing all is the user's choice | `flow-layout.test.ts`, `flow-view.test.tsx` |
| A crafted link sets `by` to something else | read against a fixed list, dropped otherwise; the grouping sent to the gateway is chosen by the page, never copied from the address | `flow-query.test.ts`, `flow-data.test.ts` |
| A provider's sum misleads (a request counted twice, an endpoint lost) | only answers, attempts and failures are summed, never the request counts; the endpoints are listed under the provider and add up to it | `flow-group.test.ts`, `flow-view.test.tsx` (`lists a provider's endpoints under its row, adding up to it`) |
| A provider or endpoint name from the gateway contains markup | text nodes only, as for targets | `flow-view.test.tsx` (`shows a provider or endpoint name from the gateway as text`) |
| The new control makes the page read more | Endpoint and Provider share one read; Target is the read the view already made | `flow-view.test.tsx` (`makes no new read when switching between Endpoint and Provider`) |
| A crafted link sets `pick` to markup or a very long string | read against the name pattern (segments of the name pattern joined by `/`, at most four) and dropped otherwise; shown only as text | `flow-query.test.ts`, `flow-drilldown.test.tsx` (hostile names) |
| A failed attempt's message contains markup, or the note shows another track's failure | the message is a text node; an attempt is listed only when it is on the picked track, by the rule that also picks the decisions | `decision-rows.test.tsx`, `flow-decisions.test.ts` (`failuresOf`), `flow-drilldown.test.tsx` (hostile message, two tracks) |
| An endpoint pick is read as a provider, or one that is not under the provider is accepted | one function decides what a pick names from the grouping and the `/`; a pick that is neither a track nor a member is dropped and reads nothing | `flow-decisions.test.ts` (`pickKind`), `flow-drilldown.test.tsx` (`an endpoint under its provider`) |
| A crafted link makes the page read the ledger on load | a `pick` that names no track on the page makes no read; a matching one reads once, at the API's own cap, behind the refresh rules | `flow-drilldown.test.tsx` (no pick, no read; unknown pick, no read; hidden page) |
| A provider's failure message or a key or route in a decision contains markup | rendered as text by the shared rows | `flow-drilldown.test.tsx` (`renders a hostile key or route from a decision as text`) |
| The list is read as complete when it is not | it states matched out of read, and that it covers only the newest decisions when the limit was hit; the page never says none exist | `flow-drilldown.test.tsx` (`what the list says it covers`) |
| A selection stays on a picture it was not made in | cleared when the route, grouping, window or key changes | `flow-drilldown.test.tsx` (`a selection does not outlive what it was made in`) |
| A provider's p90 is read as the gateway's own figure | worded "at most" (the largest of its endpoints' p90s, never a sum or average); each endpoint's own p90 is listed under it | `flow-group.test.ts`, `flow-layout.test.ts`, `flow-latency.test.tsx` |
| A track with no answers shows `0 ms` and looks fast | a null p90 shows a dash and no label figure | `flow-latency.test.tsx` (`shows no p90 where a track never answered`) |
| The new column makes the page read more | no new request: the figure comes from groups already read | `flow-latency.test.tsx` (`sorts by p90 without touching ... the reads`) |
| The phone sort control and the headers disagree, or two sort controls are announced at once | one `sort` state read and written by both; the phone control is `display: none` above the phone breakpoint | `flow-sort-phone.test.tsx` (`agrees with the header buttons both ways`, `where the control is shown`) |
| A sort misleads by reordering a capped list | the table holds every drawn row (the cap is applied before it), the drawing is unchanged and says so | `flow-drilldown.test.tsx` (`sorting the table`), `flow-sort.test.ts` |

**Not closed:** the admin API has no per-credential rate limit, so a stolen or shared `read` credential can read as fast
as it likes (bounded cost per call only), and many visible pages add up on the gateway. It is recorded as a gap in the
[threat model](threat-model.md).

Accepted residual risks: malware running as your user can read the environment and the browser regardless;
the browser-held credential is a long-lived secret typed into a form with no second factor (sign-in through an
identity provider is the real fix, [ADR 0027](adr/0027-admin-authority-is-granted-by-configuration-to-named-scoped-principals.md));
and there is no browser-level end-to-end test yet.
