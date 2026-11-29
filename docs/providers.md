# Provider notes

Findings from running the gateway against real providers. Mock tests cover behavior; these notes
cover what real services need.

## OpenCode Go (verified 2026-10-07)

Base URL `https://opencode.ai/zen/go/v1`, OpenAI Chat Completions, bearer key.

```toml
[providers.opencode]
base_url = "https://opencode.ai/zen/go/v1"
api_key_env = "OPENCODE_API_KEY"
headers = { "x-opencode-session" = "humpyard", "user-agent" = "humpyard/0.1" }
```

- **`x-opencode-session` is required** (HTTP 400 without it). The provider wants a stable id per
  conversation for routing and prompt caching; the gateway can only send a static value today
  (`headers`), so all conversations share one id. A per-conversation value is a follow-up.
- **Some models depend on account settings.** `deepseek-v4-*` returned "requires Global regions"
  until the workspace privacy setting is changed. `qwen3.5-plus` was unavailable.
- **Some models need another protocol.** `minimax-m2.7` answers "does not support this protocol"
  on the OpenAI endpoint (it needs an Anthropic-format backend, which the gateway does not
  configure yet).
- Models that worked: `glm-5.3-flash`, `glm-5.2`, `kimi-k2.6`, and the free
  `longcat-2.5-preview-free`.
- **Reasoning models spend `max_tokens` on reasoning.** With a tiny `max_tokens` the visible
  content can be empty; use a few hundred tokens in tests.

## When the usual models are gone

`humpyard init` and `humpyard up` prefer a short list of models for each built-in provider. Preset ids go stale within weeks
(OpenRouter and NVIDIA did), so when none of the preferred ids for a slot is listed, the command ranks what the provider does
list and tries up to four, in order, with the same one-request check. The first that answers is written, and the output says
the choice came from the live list.

- **What is ranked:** chat models only (ids naming embedding, guard, safety, rerank, speech, image, vision or OCR models are
  skipped, as are ids with unusual characters); for OpenRouter only `:free` models; larger stated context first; then, by the
  size in the id, smaller for `fast` and larger for `deep`; then a short list of well-known families; then the id, so the
  order is the same every time.
- **What it cannot do:** judge quality. A model that answers one word may still be poor at real work. Check what was chosen with
  `humpyard models check` and change it in the file.
- **When nothing answers:** nothing is written, and the output lists each model tried and why it failed.

## What was verified end to end

Against real models, with a dead first endpoint to force failover:

- Chat Completions, Anthropic Messages and Responses, buffered and streaming (event shapes
  complete for all three).
- Failover from a refused connection to the working endpoint on every call, with
  `x-humpyard-target` and `x-humpyard-provider` set.
- A tool call and a tool-result round trip.
- `stage_router`: a failing tool result escalated to the capable target; clean turns stayed on
  the efficient one. A clean test pass clears the capable hold early (Switchyard behavior).
- `llm_classifier` in `capability` mode with a real judge: an easy question stayed on the efficient
  target, a hard one went to the capable target.

## Budgets, usage and shutdown against a real provider (verified 2026-10-08)

Same provider (OpenCode Go; `glm-5.3-flash` as the efficient tier, `kimi-k2.6` as the capable tier,
the free `longcat-2.5-preview-free` as the free tier), a throwaway gateway key with a 1,500-token
daily limit and another with a 400-token `free_only` limit, at 50% restricted.

- **Usage matches the provider exactly.** Buffered, streamed (the final usage chunk the client sees
  equals the ledger row), Anthropic-format and Responses-format calls all recorded the provider's
  prompt and completion tokens, and the key's running total matched the sum of the calls (738
  tokens after five calls). The first run exposed a real bug: reasoning tokens (a subset of the
  completion tokens) were being added again, doubling reasoning-heavy calls; fixed in PR #32.
- **Cost is right.** A `kimi-k2.6` call of 53 input and 120 output tokens at $1 and $4 per million
  came to 533 micro-USD; cached-prompt tokens bill at the input price unless `cached_input` is set.
- **States progress as designed.** Healthy: a failing tool turn escalated to the capable tier.
  Past 50% (restricted): identical failing turns were served by the efficient tier, because the
  capable tier's price is above the ceiling. Past the limit: HTTP 402 in the chat, Anthropic and
  Responses shapes, with no upstream call (the ledger row count did not move). The last call
  crossed the limit (1,633 of 1,500 tokens): the documented overshoot.
- **Free-only keys continue on free targets**, and a route with no free target gets 402.
- **Graceful shutdown in the middle of a real stream.** After SIGTERM new connections were
  refused, the running stream finished (192 events plus `[DONE]`), the gateway exited after it
  completed, and the ledger row had full usage with outcome `ok`.
- **Restart recovery.** After a restart both keys' spend was rebuilt from the ledger (1,633 and 910
  tokens) and the exhausted key still got 402.

## Failover against real network failures (verified 2026-10-08)

A target whose first endpoint fails for real, ahead of a working OpenCode Go endpoint:

| first endpoint | result | time |
|---|---|---|
| connect timeout (non-routable address, 3 s limit) | failed over, served by OpenCode | 3.6 s |
| DNS failure (`.invalid` name) | failed over, served by OpenCode | 0.8 s |
| a real server answering **404** (public test service) | **no failover**: the 404 passed straight to the client | 0.2 s |
| the only endpoint times out | client got 504 `upstream timed out` | 3.0 s |

- The log names each failed endpoint and why ("trying next ... provider=blackhole ... timed out").
- The ledger holds only the call that served, attributed to the serving endpoint; failed attempts
  carry no usage and are not recorded.
- A real 404 not failing over is the intended rule (other 4xx would fail identically elsewhere),
  now seen against a real server, not just a mock.
- **Real 429 and 5xx responses could not be produced safely** (provoking OpenCode Go's own limits
  would burn quota, and public status services answer only their exact paths, while the gateway
  appends `/chat/completions`). 429/5xx failover is covered by the mock-provider tests in
  `tests/pool.rs`.
- A non-JSON upstream body (an HTML 404 page) showed up raw in the client error and the log;
  fixed by `readable-upstream-errors`: it now reads `upstream returned 404 Not Found`.

**Safety rule when testing failover:** the gateway sends each provider's API key to that
provider's URL. Give any endpoint you do not control (a public test service, a black hole) its own
dummy `api_key_env`, never the key of a real provider.

## Grace-period cut with a real stream (verified 2026-10-08)

A long streamed answer from OpenCode Go (glm-5.3-flash), `shutdown_grace_secs = 2`, SIGTERM sent
6 s in (about 36 KB already delivered):

- The log shows "shutdown requested; draining", then "grace period over; cancelling", exactly 2 s
  later; the gateway exited cleanly right after.
- The client's stream ended 2.0 s after the signal with an error event
  (`upstream unreachable: gateway is shutting down`) followed by `data: [DONE]`, not a dropped
  connection.
- The ledger recorded the request with outcome `cancelled`.
- **Found:** that row had zero tokens and zero cost, because a cut stream never reaches the
  provider's final usage chunk, although the provider generated (and may bill) the delivered
  text. Fixed by `estimate-unreported-stream-usage`: such rows now carry an output-only estimate
  (marked `usage_missing`); the input side of a cut stream is still not counted.

## Providers that reject unknown request fields

(found 2026-10-23, Codex CLI 0.163.0 through a pool whose first usable target was Google AI)

Some OpenAI-compatible endpoints answer HTTP 400 to a field they do not know instead of ignoring it. Google AI
(`https://generativelanguage.googleapis.com/v1beta/openai`) rejects `store` and `prompt_cache_key`, which a
Responses client such as Codex sends and the translation copies into the chat request:

```text
Unknown name "prompt_cache_key": Cannot find field.
Unknown name "store": Cannot find field.
```

A 400 is a client error, which used to end the request. On a `fastest` or pool route it now moves on to the next
member (class `rejected`, [Routing](routing.md#choosing-what-falls-through)), but it still costs a round trip each
time a strict member is tried first. List the fields on the provider
and the gateway removes them from every request sent there; other providers still receive them (some use
`prompt_cache_key` to route to a warm cache, and cached tokens are priced):

```toml
[providers.googleai]
base_url = "https://generativelanguage.googleapis.com/v1beta/openai"
api_key_env = "GOOGLE_AI_KEY"
drop_fields = ["store", "prompt_cache_key"]
```

Checked by replaying the captured request straight to Gemini 3.6 Flash: both fields present, 400; either one
alone, 400; both removed, 200 with a tool call. Add only fields a provider rejects: removing `stream_options`,
for example, would stop that provider reporting usage. Google also wraps its errors in an array, which the
gateway reads, so the message names the field.

## A model's own request settings

Some models need request settings that most clients never send. A thinking model served by Ollama thinks unless told not
to, so a plain prompt can spend its whole output limit on thinking and come back empty. List the settings on the endpoint
that serves the model and every client gets them:

```toml
[targets.local]
class = "private"
endpoints = [{ provider = "lab", model = "qwen3.5:35b-a3b", request_defaults = { reasoning_effort = "none", temperature = 0.7, top_p = 0.8 } }]
```

- **A default fills; it never replaces.** A field is added only when the request does not carry it, so a client that asks
  for `temperature = 0.2` or `reasoning_effort = "high"` keeps it. A value of `0` sent by the client is the client's.
- **It follows the endpoint, not the route.** After a failover the next endpoint is sent its own defaults, or none. This
  is why the setting is not on the provider (a provider can serve several models) or the route (a route can fall through
  to another model).
- **The same for every client.** Defaults are added after the request is translated, so a request that arrived in the
  Anthropic format gets them too.
- **Allowed fields:** `reasoning_effort`, `temperature`, `top_p`, `top_k`, `min_p`, `presence_penalty`, `frequency_penalty`.
  `max_tokens` is not one of them: the gateway budgets and estimates on it. A name outside the list, a wrong type or a value
  out of range fails `check-config` and a reload, and the previous configuration keeps serving.

What a Claude Code request can and cannot say: Claude Code speaks the Anthropic format, and its `thinking` object (turning
extended thinking on, with a budget) is not carried to an OpenAI-compatible endpoint. Only its `output_config.effort`
becomes `reasoning_effort`, and when it sends one that wins over the default. So an endpoint defaulted to
`reasoning_effort = "none"` stays without thinking for a Claude Code session that asks for thinking only through
`thinking`. That is a limit of the translation, not of this setting, and a native Anthropic upstream (see the roadmap)
passes `thinking` through. Each protocol will have its own list of allowed fields.

Measured on a thinking model served by Ollama (`qwen3.5:35b-a3b`), 87 small coding and tool tasks:

- With the endpoint declaring `request_defaults = { reasoning_effort = "none", temperature = 0.7, top_p = 0.8 }` and the
  client sending none of those fields, 86 of 87 passed, every request was answered and ended normally, the longest reply
  was 331 tokens, and the median took 1.2 seconds. Without `reasoning_effort`, a trivial prompt ran to the 8,000-token
  limit with an empty reply after 109 seconds.
- `reasoning_effort = "none"` took effect through Ollama's OpenAI-style endpoint. Adding `temperature = 0.7, top_p = 0.8`
  to a client that sent only `reasoning_effort` raised the passes from 79 to 85 of the same 87.
- `top_k` did **not** take effect there: with `top_k = 1` and `temperature = 2`, four identical calls gave four different
  answers. Ollama's OpenAI-style endpoint does not read `top_k`; a model's own `top_k` (set in its Modelfile) still
  applies, and another provider may honor it. `min_p`, `presence_penalty` and `frequency_penalty` were not measured.

## Gemini 3.x wants a thought signature on replayed tool calls

(found 2026-10-23, Codex CLI 0.163.0, after `drop_fields` fixed the first request)

Gemini 3.x's OpenAI-compatible endpoint returns a signature with each tool call,
`tool_calls[].extra_content.google.thought_signature`, and answers HTTP 400 to the next turn when a replayed
function call lacks it: `Function call is missing a thought_signature in functionCall parts`. The first request of
a Codex session passed and the second, carrying the tool result, failed. Checked by replaying a captured request
straight to Gemini 3.6 Flash:

| second turn sends | result |
|---|---|
| no `extra_content` | 400 |
| the signature Gemini returned | 200 |
| `skip_thought_signature_validator` | 200 |

The gateway cannot carry the real signature (the translation has no place for provider data on a tool call, and a
Responses client has nowhere to hold it), so set Google's documented placeholder, which skips the validation; it may cost a
little quality on later turns:

```toml
[providers.googleai]
base_url = "https://generativelanguage.googleapis.com/v1beta/openai"
api_key_env = "GOOGLE_AI_KEY"
drop_fields = ["store", "prompt_cache_key"]
tool_call_extra_content = { google = { thought_signature = "skip_thought_signature_validator" } }
```

The table is added as `extra_content` to every replayed assistant tool call sent to that provider, and nothing
else changes; providers without the setting are untouched.

## Not yet verified

A real provider's own 429 or 5xx, Responses `previous_response_id`, and long-running streams near the
provider timeout.
