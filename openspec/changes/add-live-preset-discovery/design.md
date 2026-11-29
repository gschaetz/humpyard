# Design

## Context

`init::check_provider` fetches the provider's model ids (`discover::fetch_provider_models`, ids only), picks the first preferred
id that is listed (`first_listed`), and confirms each choice with one chat request (`confirm_model`); a slot with no listed
preference ends as "none of the usual models is available". Preferences are hard-coded in `PRESETS` and went stale (see
proposal.md). `up` runs the same code (`first_config`). A model list can also carry more than ids: OpenRouter's states
`context_length` and the parameters each model supports; NVIDIA's and Groq's give ids and little else. ADR 0004 and 0039 keep
keys out of what is printed.

## Goals / Non-Goals

**Goals:**
- A first run still ends with a working config when the preferred ids are gone.
- Nothing is written that did not answer a real request, and nothing from the network is written unsanitised.
- The choice is explained in the output.

**Non-Goals:**
- Judging model quality. Ranking is a convenience to try sensible candidates first; the confirmation request is the gate.
- Replacing the preferred lists, which still win, or touching `models sync` and `--custom`.

## Decisions

**1. Fallback only, after the preferences.** The order is: a listed preferred id, then the ranked list. A configuration that
works today is written exactly as before. Alternative: rank always and drop the preferences, which changes today's output for
no gain.

**2. Rank with a small pure function over the catalogue.** Input: ids and, where stated, the context length. Steps: drop ids that
look like non-chat models (a fixed list of markers such as `embed`, `guard`, `safety`, `rerank`, `whisper`, `tts`, `image`, `vl`,
`ocr`); for OpenRouter keep `:free` ids; sort by stated context length (larger first), then for `fast` by the size in the
id (a number followed by `b`, smaller first) and for `deep` larger first, then by a short list of families, then by id so the
result is deterministic. Alternatives: ask a model to choose (a network call and a non-deterministic first run); sort by name
(arbitrary). The function is easy to test with a fixed list.

**3. Try at most four per slot, in order, and stop at the first that answers.** Four bounds the time (each check has the
existing timeout) and the burst against a free tier that rate-limits. The output lists each tried model and why it failed.

**4. A catalogue read next to the id read.** `discover.rs` gains a read that returns id plus optional `context_length`; the
id-only read stays and the other callers are untouched. Unknown or oddly typed fields are ignored.

**5. A conservative id pattern before anything is written.** The id goes into a TOML string through `toml_string`, which
escapes, but an id is also printed and later used in a URL path and a header; the pattern keeps both clean. Ids that do not
match are skipped, not repaired.

**6. The note names the reason.** `qwen/x chosen from the live list (preferred models are not listed)` is printed beside the
existing "(answered)" line, so a person knows why the config differs from the docs.

## Threat model

Assets: the provider key (sent only to the provider's own base URL, as today), the written configuration, and the
operator's time and free-tier quota. Actors: the provider (its list is untrusted data), a network attacker on the path
(redirects are already refused, TLS applies), and the person running the command. Boundaries: the provider's model list into the
ranking and into a configuration file; the confirmation request out to the provider.

| Threat | Mitigation | Proof |
|---|---|---|
| A hostile list injects text into the written config (quotes, newlines, control characters) | Ids must match the conservative pattern and are escaped when written; others are skipped | test: a hostile id is never in the output file, and the rest of the list still works |
| A very large or malformed list | The existing 16 MB and timeout limits; unknown fields ignored; ids over 128 characters skipped | existing fetch tests plus a case for an oversized id |
| A provider steers the choice to a model of its choosing | Possible by design (it is the provider's own list); the model must answer a real request, only four are tried, and the output names the choice | test: only an answering model is written; at most four requests per slot |
| The key leaks into the printed attempts | Attempt lines print provider, model and the failure class, never the request or key; the page redacts as before | existing redaction test and a case with the key in a provider message |
| A burst of requests exhausts a free tier | At most four per slot, one after another | test counting requests |
| Gap: the ranking can pick a poor model that happens to answer | Not preventable without judging quality; the output says it was chosen from the list and the preferred lists still win when listed | stated in docs/providers.md |

## Risks / Trade-offs

- [A model that answers one word is poor at real work] → the output says it was chosen from the live list, and `humpyard models
  check` and the docs show how to change it.
- [The family list goes stale] → it only breaks ties; ranking works without it.
- [Name heuristics misjudge a model] → the confirmation request and the four-try bound cap the damage.

## Migration Plan

Additive and local: no format, API or data change. Rollback is a revert.
