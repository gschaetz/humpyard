# admin-gui Specification

## Purpose
TBD - created by archiving change add-admin-gui-delivery. Update Purpose after archive.

## Requirements

### Requirement: The gateway serves no GUI
The gateway SHALL NOT serve the admin GUI under any configuration: `/admin/ui/` and any other GUI path SHALL be answered as an unknown path is. The GUI is served only by the `humpyard ui` command.

#### Scenario: A gateway with the admin API on
- **WHEN** a gateway with `[admin]` credentials configured is asked for `/admin/ui/`
- **THEN** the answer is 404, as for any unknown path

### Requirement: Only embedded files are served
`humpyard ui` SHALL serve the GUI from files embedded in the binary, looked up by exact path, and SHALL NOT read the filesystem to answer a request. A path with no file extension that matches no file SHALL be answered with the GUI's `index.html` so client-side routes load; any other unknown path SHALL be answered with 404.

#### Scenario: A traversal attempt
- **WHEN** a request is made for `/../../etc/passwd` in any encoding
- **THEN** the answer is 404 and no file outside the embedded set is read

#### Scenario: A client-side route
- **WHEN** a request is made for `/models` and no such file exists
- **THEN** the answer is the GUI's `index.html` with status 200

#### Scenario: A missing asset
- **WHEN** a request is made for `/assets/nope.js`
- **THEN** the answer is 404

### Requirement: Responses carry restrictive headers
Every response SHALL carry a Content-Security-Policy that allows scripts, styles and connections only from the page's own origin and forbids framing (`default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`, `base-uri 'none'`), `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. `index.html` SHALL be sent with `Cache-Control: no-cache`; files whose names carry a content hash SHALL be sent as immutable.

#### Scenario: The policy on the page
- **WHEN** the GUI's page is requested
- **THEN** the response has a Content-Security-Policy with no `unsafe-inline` and no `unsafe-eval`

#### Scenario: Caching
- **WHEN** a hashed asset and `index.html` are requested
- **THEN** the asset is cacheable as immutable and `index.html` is `no-cache`

### Requirement: The files grant nothing and every data call is authorised by the admin API
The GUI's files SHALL need no credential and SHALL contain no data from the gateway. Every call to `/admin/v1` SHALL carry an admin credential (the user's, or the one `humpyard ui` was given) and be authorised by the admin API exactly as for any other client.

#### Scenario: The page without a credential
- **WHEN** the GUI's page is requested with no credential
- **THEN** the page is served

#### Scenario: Data without a credential
- **WHEN** `/admin/v1/config` is requested through `humpyard ui` started without `--credential-env`, with no credential
- **THEN** the answer is 401 as from the gateway

### Requirement: The GUI talks only to the admin API of its own origin and keeps its credential for the session
The GUI SHALL send requests only to `/admin/v1` on the origin it was loaded from, and, when `humpyard ui` holds the admin credential and asks for its access token, one request to `/ui/session` on that origin with the token in the body (never in a URL). When it is served by `humpyard up`, it MAY also send requests to `/local` on that origin, and only for the first-run screens; it finds out whether it is served by `up` with one probe of `/local/connect`. When the user supplies a credential, the GUI SHALL keep it for the browser session only (not in `localStorage`, a cookie or any storage that outlives the session), and SHALL hold no configuration or data of its own beyond what it displays.

#### Scenario: The access token
- **WHEN** the service answers a data request with `ui_token_required`
- **THEN** the GUI asks for the token, sends it once in a request body to `/ui/session`, does not store it, and asks the data request again

#### Scenario: Credential lifetime
- **WHEN** the browser session ends
- **THEN** nothing the GUI stored lets a new session act as the user

#### Scenario: Served by humpyard ui
- **WHEN** the GUI is served by `humpyard ui`
- **THEN** its one probe of `/local/connect` is answered as not found, it sends no other request to `/local`, and it shows none of the first-run screens

### Requirement: Every string from the API is rendered as text
The GUI SHALL render every string it receives from the API, including model names, session ids, key ids and provider error text, as text and never as markup, and its source SHALL NOT use APIs that insert raw HTML.

#### Scenario: A hostile model name
- **WHEN** a decision's requested model is `<img src=x onerror=alert(1)>`
- **THEN** the GUI shows that exact text and creates no element from it

### Requirement: The GUI checks the contract version of the gateway it talks to
On load the GUI SHALL read the admin API's contract version from `/admin/v1/openapi.json` and, when it is not one the GUI was built for, SHALL say so before showing any data, naming both versions, and SHALL still show the data.

#### Scenario: A newer gateway
- **WHEN** the gateway's contract version is not in the GUI's supported set
- **THEN** the GUI shows a notice naming the gateway's version and its own, and does not hide the data

### Requirement: The query view shows how targets are doing
The GUI SHALL provide a query view made of a query bar, a chart of the chosen metric and a table of targets, using only `/admin/v1/stats`, `/admin/v1/stats/series` and `/admin/v1/health`, and the table SHALL still be able to show, for the chosen window, each target's requests, answered calls, failure and fallback rates, response-signal rates over observed calls, tokens, cost, latency percentiles and endpoint health.

#### Scenario: A target with unobserved calls
- **WHEN** a target has no calls whose response signals are known in the window
- **THEN** the view shows no signal rate for it and does not show 0%

#### Scenario: The gateway is unreachable
- **WHEN** a request to the admin API fails
- **THEN** the view shows the error and does not keep showing the last numbers as current

#### Scenario: A gateway without the series endpoint
- **WHEN** the gateway answers 404 for `/admin/v1/stats/series` because it is older than the GUI
- **THEN** the table still shows, the chart says the gateway cannot draw a series, and the version warning is shown as before

### Requirement: The query bar chooses what is shown
The query bar SHALL offer a window, a grouping (route, target or endpoint), a metric (failure rate, fallback rate, p90 latency or requests) and optional route and target filters, SHALL query again when any of them changes, and SHALL start from a 24-hour window grouped by target on failure rate.

#### Scenario: Changing the window
- **WHEN** the window changes from 24 hours to 7 days
- **THEN** the chart and the table are both read again for 7 days, and the interval is chosen so the chart has a bounded number of buckets

#### Scenario: A filter that matches nothing
- **WHEN** a target filter matches no target in the window
- **THEN** the view says nothing matched and shows no chart and no rows, not an error

### Requirement: The chart shows the metric over time and as a ranking
The chart SHALL draw one line per top group for the chosen metric across the window's buckets, SHALL offer the same metric as a ranked bar view, SHALL leave a gap, not a zero, where a bucket has no value, SHALL tell the person when the series is truncated, SHALL identify each series by more than colour, and SHALL filter the table to a series when that series is chosen.

#### Scenario: A bucket with no calls
- **WHEN** a group has no calls in a bucket
- **THEN** the line has a gap there and the hover text for that point says there were no calls

#### Scenario: Choosing a series
- **WHEN** the person chooses one series in the chart or its legend
- **THEN** the table shows only that group, and choosing it again shows all groups

#### Scenario: A truncated series
- **WHEN** the answer says the row cap cut the oldest requests off
- **THEN** the chart marks the time before the earliest covered point as not shown, instead of drawing it as quiet

### Requirement: The table leads with four figures and puts problems first
Each row of the table SHALL show the group's endpoint health (for target and endpoint groupings, which have it), its requests with failure rate, its fallback rate and its latency, SHALL keep tokens, cost, answered calls and response-signal rates in an expandable detail row, and SHALL by default order groups whose endpoints are all cooling down first, then those with any endpoint not healthy, then by failure rate, then by fallback rate, then by requests, with groups that had no calls last, ranking each rate by the lower end of its 95% confidence interval over the attempts or requests behind it, so a rate on few calls ranks below the same rate on many, and showing the raw rate.

#### Scenario: A failing target outranks a busy one
- **WHEN** one target has a 30% failure rate on 10 requests and another has 1% on 10,000
- **THEN** the first is listed above the second

#### Scenario: A lone failure does not outrank a well-sampled one
- **WHEN** one target has failed its only attempt (100%) and another has failed 30 of 100 attempts (30%)
- **THEN** the second is listed above the first, and both rows show their raw failure rate

#### Scenario: An unrated target
- **WHEN** a target has endpoints but no calls in the window
- **THEN** it is listed after every target that had calls, with no rate shown

#### Scenario: Grouping by route
- **WHEN** the grouping is route
- **THEN** the table shows no health column, because a route has no endpoint state of its own, and orders by failure rate

#### Scenario: Sorting by a column
- **WHEN** the person sorts by another column
- **THEN** the rows follow that column, and the default order can be restored

### Requirement: The query is kept in the URL fragment and is treated as untrusted
The GUI SHALL keep the chosen query, time zone choice and refresh period in the URL fragment so a view can be bookmarked and shared, SHALL contain no credential or token in it, and SHALL accept only values from its fixed lists for the window, grouping, metric, time zone choice and refresh period, treating any other value as the default, and showing a filter value only as text.

#### Scenario: A shared link
- **WHEN** a link with a 7-day window, endpoint grouping and a target filter is opened
- **THEN** the query bar and the data show that query once the person has signed in

#### Scenario: A hostile fragment
- **WHEN** the fragment holds `window=<script>alert(1)</script>&metric=../x&refresh=1ms&zone=../x`
- **THEN** the view uses the defaults for all four and creates no element from the fragment

#### Scenario: A shared time zone choice
- **WHEN** a link with `zone=utc` is opened in a browser whose zone is not UTC
- **THEN** the times are shown in UTC

### Requirement: The view refreshes itself without hammering the gateway
The query view SHALL refresh its chart and table on a period chosen in the query bar (off, 30 seconds, 1 minute or 5 minutes, starting at 1 minute), SHALL refresh only while the page is visible, SHALL NOT start a refresh while the previous one is still running, SHALL show when the data was last updated, SHALL wait longer between attempts after a failure, and SHALL stop and return to sign-in when the gateway refuses the credential.

#### Scenario: A hidden tab
- **WHEN** the page is hidden for ten minutes with a 1-minute period
- **THEN** no request is made while it is hidden, and one refresh runs when it becomes visible again if the data is older than the period

#### Scenario: A slow gateway
- **WHEN** a refresh has not answered when the next period arrives
- **THEN** no second request is started, and the next one is scheduled after the first ends

#### Scenario: The gateway fails
- **WHEN** a refresh fails
- **THEN** the view shows the error, marks the numbers on screen as out of date with the time they are from, and retries after longer waits that never exceed five minutes, going back to the chosen period after a success

#### Scenario: The gateway is busy
- **WHEN** a refresh is answered 503 `admin_busy` with a `Retry-After`
- **THEN** the view says the gateway is busy, keeps the earlier numbers marked with their time, and makes its next attempt no sooner than the `Retry-After`

#### Scenario: The credential is refused
- **WHEN** a refresh is answered 401 or 403
- **THEN** refreshing stops and the sign-in is shown, instead of repeating a request that will be refused

#### Scenario: Changing the query
- **WHEN** the window, grouping, metric, a filter or the refresh period changes while a refresh is running
- **THEN** the running request's answer is discarded, the new query is read at once, and the period starts again from then

#### Scenario: The period is off
- **WHEN** the refresh period is off
- **THEN** nothing is read until the query changes or the person asks, and the view shows the time its data is from

### Requirement: The chart is drawn within the strict policy
The chart SHALL be drawn by the GUI's own code as SVG whose appearance comes from the stylesheet, SHALL NOT use inline `style` attributes, inline scripts or a library that injects style or script elements, and SHALL leave the Content-Security-Policy unchanged.

#### Scenario: The policy still holds
- **WHEN** the built page is checked
- **THEN** it has no inline script or style, and the response headers are exactly those of every other response

### Requirement: Times can be shown in the viewer's time zone
The query bar SHALL offer `Local` (the time zone of the browser) and `UTC` for the times the chart shows, SHALL start at `Local`, and SHALL apply the choice to the axis ticks, the hover text of a point and the axis note, which SHALL name the zone in use. The choice SHALL change only how times are written; the data, the buckets and the requests to the gateway SHALL be the same in both.

#### Scenario: Local time
- **WHEN** the browser's zone is US Central and a point's bucket starts at 18:00 UTC
- **THEN** its hover text and axis tick show 12:00 (or 13:00 in daylight saving time) and the axis note names that zone

#### Scenario: UTC
- **WHEN** the person chooses `UTC`
- **THEN** the same point is written as 18:00 and the axis note says UTC, and the same data is shown

#### Scenario: A zone with a half-hour offset
- **WHEN** the browser's zone is 5 hours 30 minutes ahead of UTC
- **THEN** the ticks and hover text are the true local times of the buckets, written to the minute

#### Scenario: Changing the zone does not read again
- **WHEN** the person switches between `Local` and `UTC`
- **THEN** the chart is redrawn from the data already read and no request is made to the gateway

### Requirement: The ranking is ordered by its metric
The ranked bar view SHALL order its bars by the chosen metric's value, highest first, with groups that have no value last and ties by group name. A bar for a rate or a latency whose group had fewer than 20 calls in the window SHALL show the number of calls (under the requests metric the value is that number). The table's order SHALL NOT change.

#### Scenario: Requests
- **WHEN** the metric is requests
- **THEN** the group with the most requests is the first bar and each following bar is no longer than the one above it

#### Scenario: Latency
- **WHEN** the metric is p90 latency
- **THEN** the slowest group is the first bar, whatever the health of any group

#### Scenario: A rate from few calls
- **WHEN** a group has a 100% failure rate from one call
- **THEN** its bar is placed by that value and is labelled with the one call it stands on

#### Scenario: Requests need no count beside them
- **WHEN** the metric is requests and a group has one request
- **THEN** its bar shows the value 1 and no separate call count

#### Scenario: No value
- **WHEN** a group has no value for the metric
- **THEN** it is listed after every group that has one and says it has no value, not zero

#### Scenario: The table does not follow
- **WHEN** the ranking is shown
- **THEN** the table below it keeps its problems-first order and column sorting

### Requirement: The query bar can compare the traffic with a baseline endpoint
The query bar SHALL offer `Compare with`: none, which is the start, or one of the priced endpoints without tiers named in the effective configuration, as `provider/model`, and SHALL read the statistics again when the choice changes.

#### Scenario: Choosing a baseline
- **WHEN** the person chooses an endpoint under Compare with
- **THEN** the statistics are read again with that baseline

#### Scenario: Endpoints without a usable price
- **WHEN** an endpoint has no price, or a tiered price
- **THEN** it is not offered

### Requirement: The baseline choice is kept in the fragment and treated as untrusted
The choice SHALL be kept in the URL fragment as `baseline` and SHALL be read only when it is exactly one of the offered endpoints, and otherwise as none.

#### Scenario: A shared link
- **WHEN** a link holding an offered baseline is opened
- **THEN** the query bar and the figure show that baseline once the person has signed in

#### Scenario: A hostile or unknown value
- **WHEN** the fragment holds `baseline=<script>alert(1)</script>` or an endpoint the configuration does not offer
- **THEN** the view uses no baseline and creates no element from the fragment

### Requirement: Nothing to compare with shows no choice
When the configuration cannot be read, or has no priced endpoint without tiers, the view SHALL NOT show the choice and SHALL work as it does without it.

#### Scenario: Nothing to offer
- **WHEN** the configuration has no priced, untiered endpoint, or it cannot be read
- **THEN** there is no Compare with choice and nothing else changes

### Requirement: The view says what the traffic would have cost
With a baseline chosen, the view SHALL show above the chart, in words, the baseline endpoint and its prices, what the traffic would have cost there, what it cost, and the difference with its share of the baseline cost, and SHALL show nothing of the kind without a baseline. Every string in it SHALL be rendered as text.

#### Scenario: A saving
- **WHEN** the answer's summary says 0.018 US dollars at the baseline and 0.012 actually
- **THEN** the strip says the traffic would have cost about $0.018 at that endpoint, cost about $0.012, and was $0.006 less, 31%

#### Scenario: Nothing priced
- **WHEN** the summary has no priced calls
- **THEN** the strip says there were no calls with known usage in the window and shows no share

#### Scenario: Hostile text
- **WHEN** the endpoint name or the statement holds markup
- **THEN** it is shown as text and creates no element

### Requirement: The figure says what it is
The strip SHALL show the number of calls left out and the statement that the figures are an estimate, and SHALL say the traffic cost more, with the amount, when the baseline would have been cheaper.

#### Scenario: The baseline would have been cheaper
- **WHEN** the actual cost is above the baseline cost
- **THEN** the strip says the traffic cost more than it would have at the baseline, with the amount

#### Scenario: Calls left out
- **WHEN** some answered calls reported no usage
- **THEN** the strip says how many were left out of both costs

### Requirement: A gateway that does not know baseline is not an error
When the gateway refuses `baseline` as an unknown parameter, the view SHALL show a notice that the gateway is older than the page, ignore the baseline, and show the table and chart as before.

#### Scenario: An older gateway
- **WHEN** the gateway answers 400 for the `baseline` parameter
- **THEN** a notice says so and the table and chart are shown without the strip

### Requirement: A first-run home helps a new user connect a tool
When served by `humpyard up`, the GUI SHALL open on a home screen with a *Connect a tool* panel offering copy-paste settings for each client the documentation covers, filled with the gateway's live loopback address and no secret, and the route names the configuration offers. The text SHALL be rendered as text and the copy action SHALL copy exactly what is shown.

#### Scenario: Settings for Claude Code
- **WHEN** the user opens the panel for Claude Code
- **THEN** it shows the base-URL and model settings with the live address and a placeholder in place of a key

#### Scenario: Copy is exact
- **WHEN** the user presses copy
- **THEN** the clipboard holds the text shown, and nothing else

### Requirement: An empty gateway says what to do and can prove itself
When the gateway has answered no request, the GUI SHALL show an empty state that says so in words, names the next step and offers *Send a test request*, and SHALL show the result of the test (the target that answered and its latency, or the failing step) beside it. The query view and the savings strip SHALL appear, with the strip first, as soon as there is at least one answered call.

#### Scenario: Before any traffic
- **WHEN** the gateway has answered no request
- **THEN** the empty state and the test button are shown instead of an empty chart

#### Scenario: After the first call
- **WHEN** one request has been answered
- **THEN** the query view is shown, with the savings strip above the chart when a comparison is possible

### Requirement: Provider keys are entered in a write-only form
The GUI SHALL offer, for each configured provider, a form to add, replace or remove a key, SHALL offer *use for this run only* and *save on this machine* as separate choices with the second not preselected, SHALL clear the field as soon as the key is sent, and SHALL NOT display, store or log a key. It SHALL show only whether a provider has a key and where it comes from. The form SHALL be absent when key entry is disabled.

#### Scenario: Not saved by default
- **WHEN** the form is opened
- **THEN** *use for this run only* is chosen and *save on this machine* is not

#### Scenario: The field is cleared
- **WHEN** a key is sent
- **THEN** the field is empty at once, whatever the answer, and no page text shows the key

#### Scenario: Key entry disabled
- **WHEN** the local surface says key entry is disabled
- **THEN** no key form is shown and the page says why

### Requirement: The comparison offers the built-in references
`Compare with` SHALL offer, after the priced endpoints of the effective configuration, the built-in references the gateway lists, each shown with its label and date. Choosing one SHALL read the statistics again with that baseline, and the strip SHALL say the price is a built-in reference and when it was written. A gateway that lists no references (it predates them) SHALL offer none and SHALL not be an error.

#### Scenario: A free-tier configuration
- **WHEN** no endpoint of the configuration has a price
- **THEN** the references are still offered, and choosing one shows the savings strip

#### Scenario: Choosing a reference
- **WHEN** the person chooses a reference
- **THEN** the statistics are read again with it, and the strip names it as a built-in reference with its date

#### Scenario: An older gateway
- **WHEN** the gateway does not list references
- **THEN** only the configured endpoints are offered, as before

### Requirement: A reference in the fragment is read only when offered
A `baseline` in the URL fragment that names a reference SHALL be honoured only when it is exactly one the gateway listed, and otherwise treated as none.

#### Scenario: A hostile reference name
- **WHEN** a link carries `baseline=reference/<script>`
- **THEN** it is read as none and nothing from the link is rendered as markup

### Requirement: The page has views chosen by the fragment
The page SHALL offer the Models view (the existing query view), a Decisions view, a Quota view and a Flow view, and SHALL keep the chosen view in a `view` parameter of the URL fragment. The parameter is read against a fixed list: an unknown or missing value SHALL open the Models view. Each view SHALL read only its own parameters and ignore the rest. Switching views SHALL NOT call the API for another view's data, and the credential SHALL never be written to the fragment.

#### Scenario: A link opens a view
- **WHEN** the page is opened with `#view=quota`
- **THEN** the Quota view is shown and no decisions are requested

#### Scenario: An unknown view is the default
- **WHEN** the fragment says `view=anything-else`
- **THEN** the Models view opens

#### Scenario: Another view's parameters are ignored
- **WHEN** the Quota view is opened with `route=fast&outcome=ok` in the fragment
- **THEN** it shows the same as without them

#### Scenario: The Flow view is a view like the others
- **WHEN** the page is opened with `#view=flow`
- **THEN** the Flow view is shown, and no decisions and no quota are requested

### Requirement: The Decisions view lists recent decisions and filters them
The Decisions view SHALL list the newest decisions of every key from the admin API, each row showing the time (in the viewer's chosen time zone), route, key, outcome, status and the serving target. It SHALL offer filters for route (from the routes the gateway lists), outcome (from a fixed list of known outcomes), key (a key id) and time (the last hour, day or week), and SHALL pass them to the API, never filter a longer list itself. It SHALL ask for 50 rows and offer to show more up to the API's limit of 500. The filters SHALL be kept in the fragment and read against fixed lists or a conservative pattern; a value that does not match SHALL be dropped. Failures to load SHALL be shown in words with a retry.

#### Scenario: A filter narrows the list
- **WHEN** the outcome filter is set to `rate_limited`
- **THEN** the request carries `outcome=rate_limited` and only those rows are shown

#### Scenario: A hostile fragment value is dropped
- **WHEN** the fragment carries a route or key containing quotes, angle brackets or more than 64 characters
- **THEN** that filter is ignored and the request does not carry it

#### Scenario: More rows on request
- **WHEN** the person asks to show more
- **THEN** the view asks for a larger limit (never above 500) and keeps the filters

### Requirement: A decision opens to show why each endpoint was tried
Opening a decision SHALL show its attempts in order (target, provider, model, class, outcome, milliseconds), the provider's scrubbed message for each failed attempt, the request facts the API gives (stream, estimated prompt tokens, tools, images) and any response signals. A decision SHALL be addressable by its request id in the fragment, read against a pattern of letters, digits, `-` and `_`, and a request id that matches no decision SHALL say so. Every string from the API SHALL be rendered as text.

#### Scenario: A failover is explained
- **WHEN** a decision has a failed first attempt and a served second attempt
- **THEN** both attempts are shown in order with the class and the provider's message for the first

#### Scenario: An unknown request id
- **WHEN** the fragment names a request id the gateway has no decision for
- **THEN** the view says no decision was found for it, and shows no other decision

#### Scenario: Provider text is not markup
- **WHEN** a failure message contains `<img onerror=...>`
- **THEN** it appears as the literal characters

### Requirement: No prompt or response content is shown
The Decisions view SHALL show only what the API returns and the API returns routing facts, never prompts or responses. The view SHALL NOT offer to fetch, copy or export content, and SHALL NOT put a request id, key or message in a place other than the page and the fragment (not a log, a title or a link to another site).

#### Scenario: Only routing facts appear
- **WHEN** a decision is opened
- **THEN** the page shows no field other than those the API documents for a decision

### Requirement: The Quota view shows each provider's windows and how old they are
The Quota view SHALL show, for each provider that names a quota source, each window's name, percent used (as a bar and a number), status text and reset time, and the age of the data; a provider whose data is unknown SHALL show the reason, not a number. A percent the gateway clamped SHALL be marked. When no provider names a quota source the view SHALL say so and how to add one. A last poll error SHALL be shown beside a fresh snapshot.

#### Scenario: A fresh snapshot
- **WHEN** a provider has windows at 40% and 85%
- **THEN** both are shown with their percent, status and reset time, and the age of the snapshot

#### Scenario: Unknown data is not a guess
- **WHEN** a provider's quota is unknown because it was never polled
- **THEN** the view shows the reason and no percent

#### Scenario: No quota source
- **WHEN** the gateway has no provider with a quota source
- **THEN** the view says quota is not configured and where to configure it

### Requirement: The views work with a read credential and refresh gently
Both views SHALL need only the `read` scope. They SHALL refresh on the same interval and visibility rules as the Models view (paused while the page is hidden, no overlapping requests). A refused credential SHALL return to the sign-in as elsewhere.

#### Scenario: A hidden page does not poll
- **WHEN** the page is hidden
- **THEN** neither view makes requests until it is visible again

### Requirement: The views say what to do when empty
When there are no decisions the view SHALL say whether the cause is no traffic yet or no ledger (a gateway with no ledger keeps no decision log) and what to do about it; under `humpyard up` it SHALL point to the connect panel. When a filter excludes everything it SHALL say so and offer to clear the filters.

#### Scenario: No traffic yet under up
- **WHEN** `humpyard up` is serving and no request has gone through
- **THEN** the Decisions view says nothing has gone through yet and points to the connect settings

#### Scenario: A filter that matches nothing
- **WHEN** the filters match no decision
- **THEN** the view says nothing matched and offers to clear the filters

### Requirement: The views fit a phone
Both views SHALL be usable at a width of 360 CSS pixels without horizontal scrolling of the page: the rows reflow, and the attempts of a decision stack.

#### Scenario: A narrow screen
- **WHEN** the page is 360 pixels wide
- **THEN** the decision list and the quota windows are readable and the page does not scroll sideways

### Requirement: The Flow view draws a route's targets as tracks from one switch
The Flow view SHALL draw one route at a time as a trunk, a switch and one track per target, endpoint or provider (by its grouping, default target), taken from the administrative statistics (`route`, `key`, `window` and `group_by=target` or `group_by=endpoint`) and needing only the `read` scope. It SHALL let the user choose the route, which until one is chosen is the route with the most requests in the window, a key to narrow to, and a window of 1 hour, 24 hours or 7 days. Changing the window, the key or the grouping SHALL keep the route being shown, so a different window never swaps the picture for another route. It SHALL name the route, the window and the time the figures were read, and SHALL NOT call any endpoint the Models view does not already use.

#### Scenario: A route's flow
- **WHEN** the Flow view is opened and the route `fast-thinker-public` has traffic in the window
- **THEN** the trunk is labelled with that route and its request count, and each target that took part has a track labelled with its name

#### Scenario: A key narrows the flow
- **WHEN** a key is chosen
- **THEN** the figures count only that key's requests, and choosing no key counts all keys

#### Scenario: A longer window keeps the route
- **WHEN** the busiest route at 24 hours is `deep-thinker-public`, the busiest at 7 days is `fast-thinker-paid`, and the user changes the window from 24 hours to 7 days
- **THEN** the view still shows `deep-thinker-public`, now over 7 days, with every target it showed before

#### Scenario: A route name the address would not read back
- **WHEN** the route shown has a name that does not match the address's name pattern and the window is changed
- **THEN** the route is not written to the address

#### Scenario: A grouping keeps the route
- **WHEN** the busiest route is shown and the user changes the grouping
- **THEN** the same route stays on the page

### Requirement: A perspective chooses what a track's width and colour mean
The Flow view SHALL offer two perspectives. In **Traffic** a track's width SHALL be the requests that target answered, in one neutral colour, and the requests the route received that no target answered SHALL be drawn as a separate track marked as unanswered. In **Failures** a track's width SHALL be the attempts that reached the target, divided into the attempts that succeeded and the attempts that did not, and the failed part SHALL be distinguished by a pattern as well as a colour and SHALL carry its failure rate as text. A failing target's failed part SHALL end at a mark; the view SHALL NOT draw a link from it to the target that answered next, because the statistics do not say which target followed which.

#### Scenario: A target that answers nothing
- **WHEN** a target received 5 attempts in the window and all 5 failed
- **THEN** in Failures its track is entirely the failed part, labelled 100%, and in Traffic it has no width

#### Scenario: Requests nothing answered
- **WHEN** the route received 100 requests and its targets answered 90 of them
- **THEN** Traffic shows a track of 10 requests marked unanswered

#### Scenario: No link to a successor
- **WHEN** a target's attempts failed over to another target
- **THEN** its failed part ends at a mark and no line joins it to the target that answered

### Requirement: A long pool is shortened and can be shown in full
The Flow view SHALL draw at most the 12 widest targets of the chosen perspective and SHALL sum the rest into one track named with how many targets it holds, with a control that shows every target. A target with a non-zero measure SHALL always have a visible width, however small its share.

#### Scenario: A pool of twenty-two
- **WHEN** the route has 22 targets with traffic
- **THEN** 12 tracks and one "10 others" track are drawn, and the control shows all 22

### Requirement: Every track is also written as text
The Flow view SHALL show a table with one row per drawn track giving the target, endpoint or provider (by its grouping), requests answered, share, attempts, failures and failure rate, and SHALL give the drawing an accessible name that states the route, the window, the grouping and the perspective. In the Provider grouping the table SHALL also list the endpoints of each drawn provider under its row. No fact SHALL be carried only by colour or width, and nothing SHALL appear only on hover.

#### Scenario: The table matches the drawing
- **WHEN** the Flow view shows a route
- **THEN** each track has a row in the table with the same figures, and the failed part of a track is stated as a number in its row

#### Scenario: A provider's endpoints are listed
- **WHEN** the Provider grouping shows `kilocode` with three endpoints
- **THEN** the table has a row for `kilocode` and, under it, a row for each of the three endpoints with its own figures

### Requirement: The Flow view refreshes gently and moves smoothly
The Flow view SHALL refresh on the same interval and visibility rules as the other views (paused while the page is hidden, no overlapping requests, back-off on failure, a refused credential returning to the sign-in) and SHALL make its two reads one after the other. When a refresh changes the figures, track widths SHALL change smoothly, except when the user's setting asks for reduced motion, and the first drawing SHALL NOT animate. Nothing SHALL stream or animate individual requests.

#### Scenario: A hidden page does not poll
- **WHEN** the page is hidden
- **THEN** the Flow view makes no requests until it is visible again

#### Scenario: Reduced motion
- **WHEN** the user's system asks for reduced motion
- **THEN** widths change without a transition

### Requirement: The Flow view's parameters are untrusted
The Flow view's `route`, `key`, `window`, `perspective` and `by` parameters SHALL be read against a conservative name pattern (letters, digits and `. _ : -`, at most 64 characters) or a fixed list, and a value that does not match SHALL be dropped, not repaired. A route that is not among the route choices SHALL fall back to the default route and the view SHALL say so. Names from the fragment and from the gateway SHALL be shown as text, never as markup.

#### Scenario: A hostile route name
- **WHEN** the fragment says `route=<img src=x onerror=alert(1)>`
- **THEN** the value is dropped, no request carries it, and nothing in the page is markup built from it

#### Scenario: A route that does not exist
- **WHEN** the fragment names a route the gateway has no traffic for in the window
- **THEN** the view shows the default route and says the named one had no traffic

#### Scenario: An unknown grouping
- **WHEN** the fragment says `by=anything-else`
- **THEN** the value is dropped and the Target grouping is used

### Requirement: The Flow view says when there is nothing to draw or the figures are partial
When the chosen route has no traffic in the window the view SHALL say so and offer a longer window. When the statistics were summarized from only the newest decisions (the gateway reports `truncated`) the view SHALL say that the figures cover the newest decisions only. It SHALL point to the connect settings under `humpyard up` when nothing has gone through, as the other views do.

#### Scenario: A quiet route
- **WHEN** the route has no requests in the last hour
- **THEN** the view says so and offers 24 hours and 7 days

#### Scenario: Truncated statistics
- **WHEN** the statistics report `truncated`
- **THEN** the view states that the figures cover the newest decisions only

### Requirement: The Flow view fits a phone
The Flow view SHALL be usable at a width of 360 CSS pixels without the page scrolling sideways: the drawing scales to the width and the table below it reflows.

#### Scenario: A narrow screen
- **WHEN** the page is 360 pixels wide
- **THEN** the controls, the drawing and the table are readable and the page does not scroll sideways

### Requirement: The Flow view names the read its figures came from
The Flow view SHALL label its figures with the window and key they were read for. While a read for a newer window or key is outstanding it SHALL keep showing the earlier figures under their own label, say which window it is reading, and mark the figures as the earlier ones; it SHALL NOT label them with the new window.

#### Scenario: A slow read for a longer window
- **WHEN** the window is changed to 7 days and that read has not returned
- **THEN** the figures on the page are still labelled as the 24 hour figures, the page says it is reading the last 7 days, and no figure is labelled 7 days until the read returns

### Requirement: The Flow view can group its tracks by target, endpoint or provider
The Flow view SHALL offer a grouping of Target (the default), Endpoint (`provider/model`) and Provider, kept in the `by` parameter of the fragment. Target SHALL read the statistics grouped by target; Endpoint and Provider SHALL read them grouped by endpoint. Provider SHALL sum the endpoint groups by the part of the name before the first `/`, summing the requests answered, the attempts and the failures, and SHALL NOT sum the groups' request counts. The drawing, the track cap, the perspectives and the failed part SHALL work the same for every grouping, and the words the view uses for a track SHALL follow the grouping. Switching between Endpoint and Provider SHALL NOT make a new read.

#### Scenario: A dead provider is one track
- **WHEN** every attempt on 17 `kilocode/...` endpoints failed and the Provider grouping is chosen in Failures
- **THEN** one `kilocode` track is drawn, entirely the failed part, with those attempts summed, and the Target grouping still draws 17 tracks

#### Scenario: Requests are not summed
- **WHEN** one request tried two endpoints of the same provider
- **THEN** the provider's attempts count both, and no figure in the view counts that request twice

#### Scenario: Switching between endpoint and provider
- **WHEN** the user changes the grouping from Endpoint to Provider
- **THEN** the view redraws from the figures it already holds and makes no request

#### Scenario: Words follow the grouping
- **WHEN** the Provider grouping is chosen and two providers took part but answered nothing
- **THEN** the note says two providers did, not two targets

### Requirement: A Flow track can be selected to show the decisions behind it
The Flow view SHALL let the user select one drawn track, by clicking it in the drawing and by a button in its table row (the drawing is an image to assistive technology, so the button is the way for a keyboard or a screen reader), and SHALL keep the selection in the address as `pick`. While a track is selected the view SHALL show below the flow the most recent decisions of the route, key and window being shown in which the picked target, endpoint or provider took part, meaning it served the request or was attempted. Each decision SHALL link to the same detail the Decisions view opens, and the selection SHALL be clearable.

#### Scenario: Selecting a failing provider
- **WHEN** the Provider grouping shows `kilocode` as a mostly failed track and the user selects it
- **THEN** the decisions in which a `kilocode` endpoint was attempted are listed under the flow, newest first, each with its outcome, and a failed attempt's provider message can be reached from its detail

#### Scenario: Nothing is read until a track is selected
- **WHEN** the Flow view is opened or refreshed with no track selected
- **THEN** no decisions are read

#### Scenario: Selecting by keyboard
- **WHEN** the user tabs to a track's button in the table and presses Enter or Space
- **THEN** the track is selected exactly as by a click on it in the drawing

#### Scenario: Clearing the selection
- **WHEN** the user clears the selection
- **THEN** the decisions are no longer shown and `pick` leaves the address

#### Scenario: The summed "N others" track
- **WHEN** a track stands for several names that did not fit
- **THEN** it has no button to select it

### Requirement: Selecting a track reads only what the Decisions view reads
Selecting a track SHALL need only the `read` scope and SHALL make no request other than the decisions read the Decisions view already makes, and only while a track is selected.

#### Scenario: One read, and only the decisions
- **WHEN** a track is selected
- **THEN** the view makes one decisions read and no other new request, and the statistics reads are not repeated because of it

### Requirement: A selection does not outlive what it was made in
The Flow view SHALL clear the selected track when the route, the grouping, the window or the key changes, and SHALL drop a `pick` that names no track of the figures shown, saying so.

#### Scenario: A change clears the selection
- **WHEN** a track is selected and the user changes the window
- **THEN** no track is selected and the decisions are not shown

#### Scenario: A pick that names nothing
- **WHEN** the address holds a `pick` that matches no track in the figures
- **THEN** it is dropped, no decisions are read, and the page says the track was not found

### Requirement: The decisions behind a track say how much they cover
The list SHALL state how many decisions it shows, and when the read returned its row limit it SHALL say the list covers only the newest decisions of the route, so that a track with older decisions beyond the limit is not presented as complete. The page SHALL NOT filter a list it did not fully read and present the result as every matching decision.

#### Scenario: The read hit its limit
- **WHEN** the read returned its row limit and fewer rows match the track
- **THEN** the list says it covers only the newest decisions of the route and offers the Decisions view with the route, key and window set for a wider search

#### Scenario: Nothing matched
- **WHEN** no decision read involves the track
- **THEN** the page says none of the newest decisions of the route did, and does not say none exist

### Requirement: The Flow table can be sorted without changing the drawing
The Flow view's table SHALL let the user sort its rows by any column, by a header that is a button operable by keyboard and that states its sort direction to assistive technology. Sorting SHALL change only the order of the table's rows: the drawing's tracks, their order and the choice of which tracks are drawn SHALL NOT change. In the Provider grouping the providers SHALL be sorted and each provider's endpoints SHALL stay directly beneath it. The sort SHALL NOT be kept in the address.

#### Scenario: Sorting by failure rate
- **WHEN** the user sorts the table by the failure rate, highest first
- **THEN** the rows are in that order and the drawing is unchanged

#### Scenario: Sorting providers keeps their endpoints with them
- **WHEN** the Provider grouping is shown and the table is sorted by attempts
- **THEN** the providers are in that order and each one's endpoint rows follow it

#### Scenario: The sort is not a link
- **WHEN** the table is sorted and the address is read
- **THEN** it holds no sort parameter

### Requirement: The Flow view shows how long a track takes to answer
The Flow view SHALL show each track's p90 time to answer, taken from the statistics group the track is drawn from, in its label and in a sortable column of its table, in both perspectives, written as the Models table writes a duration. A track with no answer calls SHALL show no figure and SHALL NOT show zero. The figure SHALL NOT change what a track's width means and SHALL NOT need any request the view does not already make.

#### Scenario: A target's p90
- **WHEN** a target's group has a p90 of 2,100 ms
- **THEN** its label and its table row show 2,100 ms

#### Scenario: A track that never answered
- **WHEN** a target took part but answered nothing, so its p90 is null
- **THEN** its row shows a dash and its label shows no p90

#### Scenario: Sorting by p90
- **WHEN** the table is sorted by the p90 column
- **THEN** the rows are in that order, a row without a figure is last in either direction, and the drawing is unchanged

### Requirement: A provider's p90 is stated as an upper bound
In the Provider grouping the view SHALL NOT present a figure for a provider as the gateway's p90 for it, because a percentile of several endpoints together cannot be computed from their own percentiles. It SHALL show the highest p90 among the provider's endpoints, worded as "at most", and the table SHALL list each endpoint's own p90 under the provider. The summed "N others" track SHALL be worded the same way.

#### Scenario: A provider with two endpoints
- **WHEN** a provider's endpoints have p90 of 900 ms and 3,000 ms
- **THEN** the provider shows "at most 3,000 ms" and its endpoint rows show 900 ms and 3,000 ms

#### Scenario: A provider whose endpoints never answered
- **WHEN** none of a provider's endpoints has a p90
- **THEN** the provider shows no figure

### Requirement: The Quota view says how and when its numbers were read
The Quota view SHALL state how often the gateway re-reads each provider's usage, from the `poll_secs` the API returns, and that Refresh re-reads the gateway's latest snapshot and not the provider. It SHALL show the time of its own read and, for each provider, the time its snapshot was taken from the provider, so that a snapshot not yet replaced is not mistaken for a refresh that did nothing.

#### Scenario: Refresh within the poll interval
- **WHEN** the reader presses Refresh before the gateway has polled again
- **THEN** the numbers and the snapshot time are unchanged, the page's own read time and the snapshot's age have advanced, and the page says the gateway re-reads the provider every `poll_secs` seconds

#### Scenario: A new snapshot
- **WHEN** the gateway has polled since the last read
- **THEN** the snapshot time is the new poll's time and the age restarts

### Requirement: The decisions behind a Flow track show why each attempt failed
Under each decision listed for a selected Flow track, the view SHALL write out the track's failed attempts in that decision: each attempt's outcome and the provider's message when it has one, as text. A decision in which the track did not fail SHALL show none. A message from the gateway SHALL NOT be rendered as markup.

#### Scenario: A retired model
- **WHEN** a decision lists an attempt on the selected endpoint that failed with the message "404: the requested model does not exist"
- **THEN** the list shows that outcome and message under the decision without opening it

#### Scenario: A track that served without failing
- **WHEN** the selected track served a decision and no attempt on it failed
- **THEN** no failure is written under that decision

#### Scenario: A hostile message
- **WHEN** a failed attempt's message contains markup
- **THEN** it is shown as text

### Requirement: A selection that names nothing leaves the address
When the figures are in and a `pick` in the address names no track of them, the Flow view SHALL remove it from the address, SHALL read no decisions for it, and SHALL say which name was dropped until the reader dismisses the note.

#### Scenario: A stale link
- **WHEN** the address holds `pick=ghost` and no track is named `ghost`
- **THEN** the address no longer holds `pick`, no decisions are read, and the page says `ghost` is not one of these figures

### Requirement: An endpoint can be selected under its provider
In the Provider grouping the Flow view SHALL let the reader select an endpoint listed under its provider, by a button in its table row. The decisions shown are those in which that endpoint, as `provider/model`, was attempted. In this grouping a `pick` containing a `/` SHALL be an endpoint and one without a provider.

#### Scenario: One endpoint of a provider
- **WHEN** the Provider grouping lists `kilocode/scaledown/toolcall` under `kilocode` and the reader selects it
- **THEN** the decisions listed are those in which `kilocode/scaledown/toolcall` was attempted, and the provider's other endpoints are not included

#### Scenario: Selecting the provider still selects all its endpoints
- **WHEN** the reader selects `kilocode`
- **THEN** the decisions listed are those in which any `kilocode` endpoint was attempted

### Requirement: The Overrides view lists the runtime overrides in force
The admin page SHALL have an Overrides view, chosen by the address like the other views, that lists the runtime overrides in force from `GET /admin/v1/overrides`, needing only the `read` scope. Each override SHALL show what it does in words, its subject and, for a route pin, its route, its reason, who made it, when it was made, and when it expires as a time and as the time left. An override that names something a reload removed SHALL be marked stale and said to do nothing. Every string from the gateway SHALL be shown as text.

#### Scenario: A provider drained
- **WHEN** an override of kind `drain_provider` for `kilocode` made by `admin:gary` expires in three hours
- **THEN** the view shows that every endpoint of `kilocode` is not being tried, the reason, `admin:gary`, when it was made and that it ends in about three hours

#### Scenario: A route pinned
- **WHEN** an override of kind `pin_route` for target `deep` on route `fast` is in force
- **THEN** the view shows the route and the target and says the route is cut to that target

#### Scenario: A stale override
- **WHEN** an override is marked stale
- **THEN** the view says it names something no longer configured and does nothing

#### Scenario: A hostile reason
- **WHEN** an override's reason contains markup
- **THEN** it is shown as text

### Requirement: The Overrides view says what an override can cause
The Overrides view SHALL state that an override only removes, expires, and fails closed, so that an override which leaves a route with no target makes that route answer 503 until it expires or is removed. When no override is in force it SHALL say so and that every target is eligible apart from endpoint health, and SHALL say briefly that overrides are kept in the ledger, so a gateway without one never has any. It SHALL NOT claim to know whether a ledger is configured, which the overrides list does not say.

#### Scenario: Nothing in force
- **WHEN** the list is empty
- **THEN** the view says no override is in force and that every target is eligible apart from health

#### Scenario: An empty list cannot tell why it is empty
- **WHEN** the list is empty
- **THEN** the view also says overrides are kept in the ledger, so a gateway without one never has any, and does not say which case this is

### Requirement: The Overrides view can show what ended
The Overrides view SHALL have a history switch, kept in the address, that adds the overrides that ended in the last 30 days, each with how it ended and when, apart from the ones in force. The switch off SHALL show only the ones in force.

#### Scenario: History on
- **WHEN** the history switch is turned on and an override ended yesterday
- **THEN** it is listed with its status and its end time, below or marked apart from the ones in force

#### Scenario: History off
- **WHEN** the switch is off
- **THEN** no ended override is listed and the read does not ask for history

### Requirement: The Overrides view's parameters are untrusted and its read is polite
The Overrides view's address parameters (the history switch and the time zone) SHALL be read against fixed lists and a value that does not match SHALL be dropped. It SHALL refresh under the same rules as the other views (visible page only, no overlapping reads, back off after a failure, stop on a refused credential) and SHALL NOT read any endpoint other than the overrides list.

#### Scenario: A hidden page
- **WHEN** the page is hidden
- **THEN** the view makes no request

#### Scenario: A refused credential
- **WHEN** the gateway refuses the credential
- **THEN** the view stops reading and the page returns to sign-in

### Requirement: The Config view shows what the running gateway loaded
The admin page SHALL have a Config view, chosen by the address like the other views, that reads `GET /admin/v1/config` with only the `read` scope. It SHALL show the configuration's fingerprint and when it was loaded, the listen address, whether a ledger is configured, the decision retention, the reload poll, whether discovery is on with its state and how many targets it generated, and whether the admin API may write the configuration file. When the fingerprint changes while the page is open it SHALL say that the gateway reloaded its configuration and when.

#### Scenario: What is running
- **WHEN** the Config view is opened
- **THEN** it shows the fingerprint and the load time, and whether a ledger is configured and config writes are allowed

#### Scenario: A reload while the page is open
- **WHEN** a refresh returns a different fingerprint than the page first read
- **THEN** the view says the gateway reloaded its configuration and shows the new load time

### Requirement: The Config view shows providers, targets and where each came from
The Config view SHALL list each provider with its base URL, whether an API key is set, its timeout and retries, the names (never the values) of its extra headers, and its price and quota sources, and SHALL list each target with its class, strengths, quality, endpoints and where it came from: `file`, `generated` or `override` (an override is currently removing it). It SHALL count the targets by source and let the reader filter by source and by a text filter on the name. It SHALL NOT show, and SHALL NOT ask for, any secret.

#### Scenario: Where a target came from
- **WHEN** discovery generated a target and an override is removing another
- **THEN** the first is shown as generated and the second as override, and the counts per source add up to the number of targets

#### Scenario: A provider's key
- **WHEN** a provider has an API key configured
- **THEN** the view says a key is set and never shows it

#### Scenario: Filtering targets
- **WHEN** the reader filters by source `generated` and the text `kilocode`
- **THEN** only generated targets whose name contains `kilocode` are listed, and the filter is in the address

### Requirement: The Config view shows each route's pool and what it leaves out
The Config view SHALL list each route with its type and source and let the reader open it to see its resolved pool members and the targets left out of the pool, each with the reason the gateway gives.

#### Scenario: A target left out
- **WHEN** a route's pool leaves out a target with the reason "below the route's minimum context window"
- **THEN** opening the route shows that target and that reason

### Requirement: The Config view shows keys, profiles, actors and admin credentials without secrets
The Config view SHALL list each client key by id with the routes it may use, its budget behaviour and limits, its rate and concurrency limits, its profile, actor and owner and whether it may read the configuration; each profile and actor as the API gives them; and each admin credential by id, scopes and expiry. It SHALL show only what the API returns, which omits every secret, and every string from the gateway SHALL be shown as text.

#### Scenario: A key's limits
- **WHEN** a key has a daily budget and a rate limit
- **THEN** the view shows them beside its id and the routes it may use, and shows no key value

#### Scenario: A hostile name
- **WHEN** a provider, target, route or key name contains markup
- **THEN** it is shown as text

### Requirement: The Config view's parameters are untrusted and its read is polite
The Config view's address parameters (the source filter, the text filter and the time zone) SHALL be read against fixed lists and a conservative pattern, and a value that does not match SHALL be dropped. The text filter SHALL be applied in the page and never sent to the gateway. The view SHALL refresh under the same rules as the other views, SHALL read no endpoint other than the configuration, and SHALL never change it.

#### Scenario: A hostile filter
- **WHEN** the address holds a text filter with markup or more than 64 characters
- **THEN** it is dropped and the full lists are shown

#### Scenario: Nothing is written
- **WHEN** the Config view is used
- **THEN** no request other than the configuration read is made

### Requirement: The Flow table can be sorted on a phone
At a phone-width screen, where the Flow table's header row is hidden, the Flow view SHALL offer a Sort by control above the table that gives the same choices as the headers (each column, and the drawing's own order) and a way to reverse the direction, worded for the column. It SHALL set the same sort the header buttons set, so the two always agree; sorting SHALL change only the order of the table's rows, as for the headers, and SHALL NOT change the drawing, the address or the reads. The control SHALL NOT be shown at wider screens, where the headers are.

#### Scenario: Sorting by failure rate on a phone
- **WHEN** the reader chooses Failure rate in the Sort by control
- **THEN** the rows are in order of failure rate with the highest first, the drawing is unchanged, and the address has no sort in it

#### Scenario: Reversing the direction
- **WHEN** the reader presses the direction button after choosing Failure rate
- **THEN** the rows are in order with the lowest first, and the button says so

#### Scenario: Back to the drawing's order
- **WHEN** the reader chooses Drawing order
- **THEN** the table is in the drawing's order and no column is marked sorted

#### Scenario: The header and the control agree
- **WHEN** the table is sorted by a header press and then the Sort by control is read
- **THEN** it shows that same column, and the reverse also holds

#### Scenario: Not shown on a wide screen
- **WHEN** the screen is wider than a phone
- **THEN** the Sort by control is not shown and the headers are

### Requirement: Overrides can be made and ended from the Overrides view with the overrides scope
When the signed-in credential holds the `overrides` scope, as `GET /admin/v1/whoami` reports, the Overrides view SHALL offer a way to add an override (a kind, a subject chosen from the loaded configuration, a required reason and a duration) and a way to end each override in force. When it does not hold that scope the view SHALL offer neither and SHALL say that a credential with the `overrides` scope is needed. The page SHALL send nothing the gateway would not accept from that credential, and every refusal SHALL be shown in the gateway's own words.

#### Scenario: A read-only credential
- **WHEN** the credential holds only `read`
- **THEN** the view has no add or end control and says a credential with the `overrides` scope is needed

#### Scenario: An ops credential
- **WHEN** the credential holds `read` and `overrides`
- **THEN** the view offers to add an override and to end each one in force

#### Scenario: A refusal
- **WHEN** the gateway refuses to create an override
- **THEN** the page shows its message and no override appears

### Requirement: The page previews an override before it is made and names the routes it would take down
After the reader has chosen an override the page SHALL show its preview from the gateway before it can be confirmed: for each route it changes, the targets the route has before and after. If the preview names routes that would be left with no target, the page SHALL list each in plain words as answering 503 until the override ends, and the create control SHALL stay disabled until the reader has ticked a box naming those routes. When no route would be left empty, creating SHALL need one press. A preview that cannot be had SHALL NOT be replaced by a guess: the create control stays disabled and the page says why.

#### Scenario: A route would be left empty
- **WHEN** the preview names `fast-thinker-public` as left with no target
- **THEN** the page says it would answer 503 until the override ends, and Create is disabled until the reader ticks that they understand

#### Scenario: Nothing would be left empty
- **WHEN** the preview names no route as left with no target
- **THEN** it lists the routes that lose targets and keeps some, and Create is enabled

#### Scenario: The preview cannot be had
- **WHEN** the preview request fails
- **THEN** the page shows the failure, does not offer to create, and does not estimate the effect itself

#### Scenario: The override is changed after the preview
- **WHEN** the reader changes the kind, subject or route after seeing a preview
- **THEN** the old preview is discarded and the new one is read before Create can be used

### Requirement: Ending an override asks for one confirming press
Each override in force SHALL have an End control that asks for one confirming press naming the override, and SHALL then end it through the gateway and refresh the list.

#### Scenario: Ending one
- **WHEN** the reader presses End on an override and confirms
- **THEN** the gateway is asked to remove that override, the list refreshes without it, and the history lists it as revoked

#### Scenario: Not confirming
- **WHEN** the reader presses End and then cancels
- **THEN** nothing is sent

### Requirement: The Config view offers edits only to a credential with the config scope, and only for what the file holds
When the signed-in credential holds the `config` scope, as `GET /admin/v1/whoami` reports, the Config view SHALL offer to add a target to, or remove a target from, the `targets` list of a route that lists its own targets; to set a target's `strengths` and its `quality` (or clear the quality); and to remove a target. It SHALL offer these only for a route or target that comes from the configuration file: a generated target, a target an override is removing, and a pool route (which has no list) SHALL show no such control, and a pool route SHALL say its members follow the targets' strengths. A credential without the `config` scope SHALL see the view as it is today with one line saying the `config` scope is needed. Everything else in the view SHALL stay read-only.

#### Scenario: A read-only credential
- **WHEN** the credential holds only `read`
- **THEN** the Config view has no edit control and says a credential with the `config` scope is needed

#### Scenario: A credential with the config scope
- **WHEN** the credential holds `read` and `config`
- **THEN** a file route offers add and remove for its targets, and a file target offers strengths, quality and remove

#### Scenario: Not in the file
- **WHEN** a target is generated by discovery or a pool route has no list of its own
- **THEN** it shows no edit control and the page says why

### Requirement: A choice in the Config view's editor is visible where it was made
When a choice is added to the draft, the control it was made with SHALL show it. A target in a route's list that the draft removes SHALL stay in the list marked as to be removed, and a target the draft adds SHALL appear in the list marked as to be added, each with a way to undo it. A target the draft changes SHALL show its pending strengths, quality or removal from the file in words, and each SHALL have a way to undo it. Making a choice SHALL also be announced beside the controls in a polite live region, with the number of lines now in the draft. Undoing SHALL take the line out of the draft and nothing else, and SHALL send nothing to the gateway.

#### Scenario: Removing a target from a route
- **WHEN** the reader presses Remove next to a target in a route's list
- **THEN** the target stays in the list marked as to be removed with an Undo, and the draft has one line

#### Scenario: Undoing
- **WHEN** the reader presses Undo on that target
- **THEN** it is shown as it was, with its Remove, and the draft no longer has the line

#### Scenario: Adding a target
- **WHEN** the reader adds a target to a route
- **THEN** the target appears in the route's list marked as to be added with an Undo

#### Scenario: A pending change to a target
- **WHEN** the reader sets a target's quality
- **THEN** the target's edit area says the quality will be that value, with an Undo, and the row is marked

#### Scenario: Announced where it happened
- **WHEN** a choice is added
- **THEN** a status line beside the controls says what was added and how many lines the draft holds

### Requirement: The views are chosen from a left-hand navigation that can be collapsed
The page SHALL choose its views from a navigation on the left, grouped by task: Observe (Models, Decisions, Quota, Flow) and Route (Overrides, and Config with its pages listed under it). The current view and page SHALL be marked as current. The reader SHALL be able to collapse and expand the navigation and each group that has children, and the controls SHALL say whether they are expanded. On a narrow screen the navigation SHALL be a drawer opened by a menu button and closed again by choosing a view, by the reader, or by Escape. The collapsed state SHALL be kept only in memory for the visit. Every control SHALL be reachable and operable with the keyboard. Choosing a view SHALL change the address fragment as it does today, so every view and page can be linked.

#### Scenario: Choosing a view
- **WHEN** the reader chooses Flow
- **THEN** the Flow view opens, it is marked as current, and the address names it

#### Scenario: Config's pages
- **WHEN** the reader expands Config
- **THEN** its four pages are listed beneath it and choosing one opens it

#### Scenario: Collapsing
- **WHEN** the reader collapses the navigation
- **THEN** the content takes the width and the control says the navigation is collapsed, and a reload shows it expanded again

#### Scenario: A narrow screen
- **WHEN** the screen is narrow
- **THEN** the navigation is closed behind a menu button, opens as a drawer, and closes when a view is chosen or Escape is pressed

### Requirement: The Config view is four pages chosen by the address
The Config view SHALL present its content as four pages: Overview (the fingerprint and load time, the settings that matter, and warnings), Routing (each route with its resolved pool, what it leaves out, and its targets with their source, class, strengths, quality and endpoints, with the edit controls), Providers (each provider with whether a key is set and the targets that use it) and Access (keys, profiles, actors and admin credentials). The navigation SHALL list them under Config. The page, and on Routing the selected route, SHALL be kept in the address fragment so a page can be linked; a value that is not one of the pages, or a route the gateway did not list, SHALL be ignored and the default shown. Every string from the gateway SHALL be shown as text. Moving between pages SHALL NOT discard the draft, and SHALL NOT read the configuration again.

#### Scenario: Linking to a page
- **WHEN** the address names the Routing page and a route the gateway lists
- **THEN** that page opens with that route selected

#### Scenario: An unknown page or route
- **WHEN** the address names a page that does not exist, or a route the gateway did not list
- **THEN** the Overview opens, or no route is selected, and nothing is repaired or sent

#### Scenario: The draft survives a page change
- **WHEN** the reader drafts a change on Routing and opens Providers
- **THEN** the draft is unchanged and one bar on every page says how many changes it holds

### Requirement: Overview warns about what would not work
The Overview SHALL list, from what the gateway reported, each provider that has no key set and a target uses, and each route whose resolved pool is empty, naming each. When there is none it SHALL say so.

#### Scenario: A provider without a key
- **WHEN** a provider that targets use has no key set
- **THEN** the Overview names the provider and the targets

### Requirement: Export gives the change as TOML for the reader's own configuration
For a current successful check, the page SHALL offer *Export* in the draft's bar: the draft's changes as TOML text, one block per route or target changed, each naming the section and showing the values to set (a route's whole `targets` list, a target's `strengths` and `quality`) and, for what the draft removes, saying in a comment which key or section to delete. Every name and value in it SHALL be written as a TOML string or number that cannot change the meaning of the text, so a name from the gateway cannot add a key, a section or a line. The page SHALL offer to copy it and to download it as a text file with a name the page chooses, and SHALL say that it is a change to make in the reader's configuration source and that the gateway's file has not been changed. The page SHALL NOT call the configuration write endpoint.

#### Scenario: A route's targets changed
- **WHEN** the draft adds `gamma` to route `fast` and the check is current
- **THEN** the export has a `[routes."fast"]` block with the whole `targets` list including `gamma`

#### Scenario: A removal
- **WHEN** the draft removes target `alpha` from the file
- **THEN** the export says in a comment to delete the `[targets."alpha"]` section

#### Scenario: A hostile name
- **WHEN** a route or target name contains quotes, newlines or brackets
- **THEN** the exported text quotes and escapes it, and shows it as text on the page

#### Scenario: Nothing is applied
- **WHEN** the reader exports
- **THEN** no write request is sent and the gateway's file is unchanged

#### Scenario: No export for a stale or refused check
- **WHEN** the draft changed since the last result, or the last result was a refusal
- **THEN** Export is not offered

### Requirement: Edits are collected in a draft in words, and the page checks it by itself
Each choice SHALL add a line to a draft shown in plain words, naming the route or target and the change. The reader SHALL be able to drop any line or discard the draft. While the reader is choosing, the page SHALL send nothing; once the draft has not changed for a short while, the page SHALL send it to the gateway to be checked (the same request the Check button sent), and SHALL keep the draft only in memory for the visit. A draft of more than 64 edits, or one whose lines leave the file as it is, SHALL not be sent. The page SHALL send the draft only to the gateway the page is signed in to.

#### Scenario: Building a draft
- **WHEN** the reader adds `fast-b` to route `fast` and sets `fast-b` quality to 0.8 within a moment
- **THEN** the draft lists both in words and, after the reader stops, one check is sent for both

#### Scenario: Dropping a line
- **WHEN** the reader drops one line
- **THEN** it is gone from the draft and the draft is checked again

#### Scenario: Nothing to check
- **WHEN** the draft is empty or its lines leave the file as it is
- **THEN** no request is sent and the bar says so

### Requirement: The page says whether the draft loads, and shows no diff
The page SHALL send the draft's edits and the fingerprint the view read to `POST /admin/v1/config/patch` and SHALL say in the Changes bar whether the result loads, is being checked, or does not load, showing the gateway's refusal (an edit that does not fit the file, a file that would not load, a stale fingerprint) in its own words. It SHALL NOT show a diff. Changing the draft, or the gateway's fingerprint changing, SHALL make the previous result stale and start a new check, so that only a result for the current draft can be exported. A stale fingerprint SHALL say so, read the configuration again and keep the draft. After a refusal the page SHALL NOT check again until the draft changes, except when the reader asks to check again.

#### Scenario: A change that loads
- **WHEN** the reader's draft removes a target no route needs
- **THEN** the bar says it loads and offers Export

#### Scenario: A change that would not load
- **WHEN** the gateway answers that a route names an unknown target
- **THEN** the bar shows that message, offers no Export, and sends no further request until the draft changes or the reader asks to check again

#### Scenario: The draft changes while a check is running
- **WHEN** the reader adds a line while a check is in flight
- **THEN** the answer for the older draft is not shown as the result, and the current draft is checked next

### Requirement: A refusal is shown beside its cause
When the gateway's refusal names a target or a route that the draft touches, the page SHALL keep the gateway's message unchanged and add a line from the draft saying which line of the draft and which route or target are involved, and SHALL mark the line of the draft that caused it. Where one step mends it, a route that still lists a target the draft removes from the file, the page SHALL offer a button that adds that removal from the route to the draft. A name in the message that the draft does not touch SHALL add nothing. Names SHALL be matched against the draft's own names and shown as text.

#### Scenario: A removed target a route still lists
- **WHEN** the draft removes target `free-fast` from the file but not from route `cheap`, and the gateway answers that route `cheap` names unknown target `free-fast`
- **THEN** the bar shows the gateway's message and a line saying `free-fast` is still listed in route `cheap`, and the line that removes it is marked

#### Scenario: Mending it in one step
- **WHEN** the reader presses the button offered for route `cheap`
- **THEN** the draft gains the removal of `free-fast` from route `cheap`, the draft is checked again, and the explanation no longer names `cheap`

#### Scenario: A name the draft does not touch
- **WHEN** the gateway's message names a target the draft does not mention
- **THEN** the bar shows the message and no added line

### Requirement: Removing a target from the file takes it out of the routes that list it
Before the reader chooses to remove a target from the file, the page SHALL say which routes list it. Choosing it SHALL add the removal of the target from each route that lists its own targets, as lines of the draft that are undone together with the removal; a pool route, which follows strengths, SHALL only be named. The page SHALL announce what was added. Undoing the removal SHALL undo those lines and nothing else, and SHALL send nothing apart from the next automatic check.

#### Scenario: Which routes list it
- **WHEN** the reader opens a target's edit area and routes `cheap` and `auto` list it
- **THEN** the area says the target is listed in `cheap` and `auto` before the removal is chosen

#### Scenario: Removing it
- **WHEN** the reader removes the target from the file
- **THEN** the draft holds the removal and one removal from each of `cheap` and `auto`, and a status line says so

#### Scenario: Undoing it
- **WHEN** the reader undoes the removal
- **THEN** the routes' removals go with it, and a removal of the same target from a route that the reader chose separately stays

### Requirement: The draft's check, export and discard are one bar on every page
While the draft holds a line, one bar SHALL be shown on every Config page. Its first row, holding the number of changes, the state of the check, Export when the check is current, and Discard, SHALL stay in view while the page scrolls. A refusal with its explanation, and the exported TOML with Copy and Download, SHALL be shown below that row and scroll with the page, so that a long refusal does not cover the page. With an empty draft there SHALL be no bar, and the Routing page SHALL say where to start.

#### Scenario: The bar on another page
- **WHEN** the reader drafts a change on Routing and opens Access
- **THEN** the bar shows the same count and state there, and Export works there

#### Scenario: An empty draft
- **WHEN** nothing is drafted
- **THEN** no bar is shown

### Requirement: Automatic checks are bounded
The page SHALL have at most one check in flight, SHALL wait for the draft to be unchanged for a short while before sending, SHALL NOT send more than one check in any fixed interval however fast the draft changes, SHALL stop checking when the credential is refused, and SHALL send nothing while the page is hidden.

#### Scenario: A burst of choices
- **WHEN** the reader makes ten choices in a few seconds
- **THEN** the gateway receives one check for the last draft, not ten

#### Scenario: A hidden page
- **WHEN** the browser tab is hidden with an unchecked draft
- **THEN** no request is sent until it is shown again
