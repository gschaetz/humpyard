<div align="center">

<img src="docs/assets/humpyard-badge-512.png" alt="humpyard" width="128" height="128">

# humpyard

**A gateway that sorts each LLM request onto the right model.**

One small Rust binary in front of your providers: it speaks OpenAI Chat, OpenAI Responses and
Anthropic Messages, routes by what each request *is*, fails over between providers, and tells you
what it decided and why.

[![ci](https://github.com/gschaetz/humpyard/actions/workflows/ci.yml/badge.svg)](https://github.com/gschaetz/humpyard/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/gschaetz/humpyard?include_prereleases)](https://github.com/gschaetz/humpyard/releases)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![discord](https://img.shields.io/badge/chat-Discord-5865F2?logo=discord&logoColor=white)](https://discord.gg/qfTGr7KTfq)

### [📖 Read the documentation at humpyard.dev](https://humpyard.dev)

### [💬 Join the humpyard Discord](https://discord.gg/qfTGr7KTfq)

Ask a question, share your setup, tell us what to build next.

### [⭐ Star humpyard on GitHub](https://github.com/gschaetz/humpyard)

If humpyard saves you time or money, a star helps other people find it.

</div>

> **Status: pre-alpha.** It runs real traffic (Claude Code, Codex, OpenClaw) but expect rough edges.
> Early users shape what comes next: tell us what you run it with on [Discord](https://discord.gg/qfTGr7KTfq).

<p align="center"><a href="https://humpyard.dev/demo/"><img src="docs/assets/demo.gif" alt="The humpyard demo: one model name, requests routed by what they are, and the cost compared" width="760"></a></p>

<p align="center"><sub>No API keys needed: <a href="https://humpyard.dev/demo/">run the demo yourself</a>. It uses a mock provider; the routing, the ledger and the cost math are real.</sub></p>

*Why the name:* a hump yard is the railroad yard where cars are classified and sent down the right
track, one by one. That is the job here, with requests and models.

<p align="center"><img src="docs/assets/humpyard-flow.svg" alt="An animation of one route: requests enter on a trunk, pass a switch and fan out to six model tracks, each as wide as its share. A provider rejects its key, its track turns hatched red, and the other tracks widen as requests fail over. Then it recovers." width="760"></p>

<p align="center"><sub>The same picture is the <b>Flow</b> view of the admin page, drawn from your own gateway's statistics. The figures here are illustrative.</sub></p>

## Why humpyard

Agent tools such as Claude Code and Codex send a stream of very different requests: a one-line
question, a 60,000-token tool loop, a sub-agent doing narrow work. Sending all of it to one model is
slow or expensive. humpyard is the **routing and policy layer** in front of your providers.

- **Content-aware routing.** Rules pick the pool from the key, headers, agent metadata, prompt size,
  tools and images. Clients can narrow, never widen, what a key may reach.
- **Explainable and measured.** Ask what a request *would* do before sending it, then see what it
  *did*: every decision, fallback and refusal is recorded, with latency and cost per route.
- **Resilient.** Ordered provider pools, per-endpoint circuit breakers, and control over which
  failures may fall through to the next pool.
- **Easy to run.** A static binary or a small container, a SQLite ledger with virtual keys and
  budgets, hot config reload, and money handled as integers that fail closed.

## Why not LiteLLM or OpenRouter?

They are good tools with far more providers, and humpyard is pre-alpha. Pick humpyard when:

- **You want to write the routing policy.** Rules decide which request goes to which model (by key,
  headers, prompt size, tools, images), with a dry run and a record of why. A hosted router decides for
  you; LiteLLM's auto router scores the prompt text into tiers.
- **You want tiers backed by pools that change.** A route is a stable name such as `fast` or `deep`, with
  a pool of models behind it. `humpyard models sync` keeps free pools current from each provider's own
  model list, so you stop hand-editing them ([discovery](docs/discovery.md); you schedule the sync).
- **Private requests must stay private.** A request marked private is refused, not sent to a public provider.
- **You want one static binary**, with no Python service or database.

The full comparison, including where the others win: [humpyard.dev/compare](https://humpyard.dev/compare/).

## Quick start

**On one machine**, the fastest way is one command. Download a binary from the
[releases](https://github.com/gschaetz/humpyard/releases) (or build it yourself, see below), then:

```sh
export GROQ_API_KEY=...        # optional: you can paste the key into the page instead
humpyard up
```

Groq's free tier rejects the large requests Claude Code sends, so a first agent turn can fail there even though the gateway is fine. For Claude Code use another provider (`NVIDIA_API_KEY` or `OPENROUTER_API_KEY`); Groq is fine for small requests and the demo. Building it yourself: `cd ui && npm ci --ignore-scripts && npm run build && cd ..`, then `cargo build --release --features ui`. A plain `cargo build --release` has no admin page and serves a placeholder.

It writes a first config if you have none, starts the gateway and the admin GUI together, and opens the GUI already
signed in, with copy-paste settings for Claude Code, Codex and others. Everything listens on `127.0.0.1`. Details and the
one file where a key may be saved: [On one machine](https://humpyard.dev/single-machine/).

For a server, a container or a shared machine, write the config with `humpyard init`. It checks your provider's models live and sends a test request.

```sh
export GROQ_API_KEY=...        # your key; init reads it from the environment and never stores it
humpyard init --provider groq && humpyard serve --config config.toml
```

Or by hand with the container:

```sh
curl -fsSLO https://raw.githubusercontent.com/gschaetz/humpyard/main/examples/quickstart.toml
export GROQ_API_KEY=...        # your key; the config reads it from the environment

docker run -d -p 127.0.0.1:8080:8080 -e GROQ_API_KEY \
  -v "$PWD/quickstart.toml:/etc/humpyard/config.toml:ro" ghcr.io/gschaetz/humpyard:0.48.0

curl localhost:8080/v1/chat/completions -H 'content-type: application/json' \
  -d '{"model":"fast","messages":[{"role":"user","content":"hi"}]}'
```

[`quickstart.toml`](examples/quickstart.toml) is one provider and one model (any OpenAI-compatible
endpoint works), published on `127.0.0.1` only. It has no virtual keys, so keep it local until you add
some. No keys and no network? [Try the demo](https://humpyard.dev/demo/) first.

No Docker? Download a binary from the [releases](https://github.com/gschaetz/humpyard/releases)
(check it against `SHA256SUMS`; on macOS a browser-downloaded binary may need
`xattr -d com.apple.quarantine humpyard`), or `cargo build --release` (serve works, but it has no admin page), then
`humpyard serve --config quickstart.toml`. That config listens on all interfaces because it is meant
for the container, so set `listen = "127.0.0.1:8080"` if the machine is on a shared network. A fuller
starting config, with failover across two providers, is in [examples/config.toml](examples/config.toml).

## Where to find what you need

| I want to... | Go to |
|---|---|
| install and run it (binary, container, macOS service) | [Deployment](https://humpyard.dev/deployment/) |
| write a config: providers, targets, routes, keys | [Configuration](https://humpyard.dev/configuration/) · [Examples](https://humpyard.dev/examples/) |
| point Claude Code, Codex or OpenClaw at it | [Clients](https://humpyard.dev/clients/) |
| route one `auto` model to the right pool | [Auto routing recipe](https://humpyard.dev/routing/#auto-routing-recipe) |
| understand failover, selectors and health | [Routing](https://humpyard.dev/routing/) |
| set budgets, read the usage and decision log, see stats | [Keys, budgets and the ledger](https://humpyard.dev/budgets/) |
| call the API and its endpoints | [API and endpoints](https://humpyard.dev/api/) |
| look at a running gateway from the command line (status, stats, decisions, explain) | [`humpyard ctl`](https://humpyard.dev/ctl/) |
| move from LiteLLM | [Migrating from LiteLLM](https://humpyard.dev/migrating-from-litellm/) |
| move from ModelRelay | [Moving from ModelRelay](https://humpyard.dev/migrating-from-modelrelay/) |
| understand the design and why | [Architecture](https://humpyard.dev/architecture/) · [Decision records](https://humpyard.dev/adr/) |
| see what has shipped and what is next | [Roadmap](https://humpyard.dev/roadmap/) |

## Community

Questions, feedback and show-and-tell are welcome on [Discord](https://discord.gg/qfTGr7KTfq). Bugs and feature
requests belong in [GitHub issues](https://github.com/gschaetz/humpyard/issues), so they stay
searchable. Please never paste API keys or full configs in chat. The [roadmap](https://humpyard.dev/roadmap/) says where
routing is going and lists [where help is wanted](https://humpyard.dev/roadmap/#help-wanted).

## Contributing

Specs live in [`openspec/`](openspec/) and decisions in [`docs/adr/`](docs/adr/); the rules that must
keep holding, and what enforces them, are in [Invariants](https://humpyard.dev/invariants/).
Contributions need a DCO sign-off: see [CONTRIBUTING.md](CONTRIBUTING.md).
Locally: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`.

## License

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).

humpyard is an independent project. It is built on [NVIDIA NeMo Switchyard](https://github.com/NVIDIA-NeMo/Switchyard)
(Apache-2.0) and is not affiliated with or endorsed by NVIDIA. NVIDIA and NeMo are trademarks of
NVIDIA Corporation.
