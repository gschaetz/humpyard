# Proposal

## Why

`humpyard init` and `up` choose each provider's models from a hard-coded list of preferred ids and check them against the
provider's live list. The ids go stale within weeks: on 2026-11-27 all three OpenRouter free ids and the NVIDIA ids were gone,
and a new user's first run ended in "no provider is usable". The check is right (it never writes a model that does not
answer) but the preferences are the weak part. When none of the preferred ids is listed, the command should choose from what
the provider does list, and still confirm each choice with a real request.

## What Changes

- When none of a preset's preferred models is listed for a slot (`fast` or `deep`), `init` and `up` rank the provider's
  listed models and try the best few, writing only one that answers a real request, as they do today.
- Ranking uses only what the list gives: models that are not chat models (embeddings, safety, vision-only, speech, rerank,
  image) are left out; for OpenRouter only `:free` models are considered (the free-tier promise); a larger context window is
  preferred when the list states one; `fast` prefers smaller models by the size in the id and `deep` larger ones; a short
  list of known families breaks ties.
- At most four candidates per slot are tried, so a run stays quick and a provider is not hit with a long burst of requests.
- A listed id is written to the file only if it matches a conservative pattern (letters, digits and `. _ - : / @ +`, at most
  128 characters), since it comes from a network answer and goes into a configuration file.
- The output says when a model was chosen from the live list rather than from the preferences, so a person knows why it is
  not the usual one.
- **Out of this change:** a quality ranking of models, removing the preferred lists (they stay, and still win), choosing for
  `--custom` providers (they name their own model), changing routing or `models sync`, and any change to the config format.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `cli`: `init` chooses from the provider's live list when no preferred model is listed, and says so.
- `single-machine-up`: the first configuration that `up` writes does the same.

## Impact

- **Code:** `init.rs` (the choice and its ranking, the printed note) and `discover.rs` (a catalogue read that keeps the context
  length where the list gives it; the existing id-only read stays for the other callers). No new module.
- **Network:** the same `GET {base}/models` and the same one-request check, at most four checks per slot.
- **Docs:** `docs/deployment.md` (init), `docs/single-machine.md`, `docs/providers.md`.
- **Dependencies:** none.
