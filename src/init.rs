//! `humpyard init`: a guided first config.
//!
//! The user names providers; each key is read only from the environment variable the config will use, and its
//! value is never printed, logged or written. For every provider whose key is set, the model list is fetched and
//! each chosen model must answer one small request before it is written, so a retired model can never reach the
//! file (the same "the provider must say it exists" rule as discovery, ADR 0022). The file is loaded with the
//! normal parser before it is written, never overwrites an existing file, and listens on loopback unless the
//! user asks otherwise, in which case a virtual key with a token budget is created and shown once. Only the
//! `init` command (`main`) may use this module, so `serve` can never fetch it.

use std::collections::BTreeSet;
use std::fmt::Write as _;
use std::io::{BufRead, Write};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::config::Config;
use crate::discover::{CatalogueEntry, fetch_provider_catalogue, fetch_provider_models};

const CONFIRM_TIMEOUT: Duration = Duration::from_secs(45);
const DEFAULT_LISTEN: &str = "127.0.0.1:8080";
/// What a key made for a non-loopback listener may use in a day, so an exposed gateway is bounded from the start.
const SHARED_DAILY_TOKENS: u64 = 2_000_000;

/// A provider the command knows how to configure. The model lists are preferences, checked live, so a
/// retired id degrades to a message and never to a broken file.
pub struct Preset {
    pub name: &'static str,
    pub base_url: &'static str,
    pub key_env: &'static str,
    pub fast: &'static [&'static str],
    pub deep: &'static [&'static str],
}

pub const PRESETS: [Preset; 3] = [
    Preset {
        name: "groq",
        base_url: "https://api.groq.com/openai/v1",
        key_env: "GROQ_API_KEY",
        fast: &["openai/gpt-oss-20b"],
        deep: &["openai/gpt-oss-120b"],
    },
    Preset {
        name: "openrouter",
        base_url: "https://openrouter.ai/api/v1",
        key_env: "OPENROUTER_API_KEY",
        // OpenRouter's free list changes often; these were listed with tool support on 2026-11-27.
        fast: &[
            "nvidia/nemotron-3.5-lightning:free",
            "google/gemma-4-26b-a4b-it:free",
        ],
        deep: &[
            "nvidia/nemotron-3-ultra-550b-a55b:free",
            "google/gemma-4-31b-it:free",
        ],
    },
    Preset {
        name: "nvidia",
        base_url: "https://integrate.api.nvidia.com/v1",
        key_env: "NVIDIA_API_KEY",
        // NVIDIA's catalogue changes often; the newer ids were in its public list on 2026-11-28.
        fast: &[
            "openai/gpt-oss-20b",
            "nvidia/nemotron-3.5-lightning-30b-a3b",
            "z-ai/glm-5.3-flash",
        ],
        deep: &[
            "openai/gpt-oss-120b",
            "nvidia/nemotron-3-super-120b-a12b",
            "nvidia/nemotron-3-ultra-550b-a55b",
            "moonshotai/kimi-k3.1-pro",
        ],
    },
];

#[must_use]
pub fn preset(name: &str) -> Option<&'static Preset> {
    PRESETS.iter().find(|p| p.name == name)
}

/// One provider as it will be written.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pick {
    pub name: String,
    pub base_url: String,
    pub key_env: String,
    pub fast: Option<String>,
    pub deep: Option<String>,
}

/// What the user asked for.
pub struct InitOptions {
    /// Preset names.
    pub providers: Vec<String>,
    /// `NAME,BASE_URL,KEY_ENV,MODEL` for an OpenAI-compatible endpoint that is not a preset.
    pub custom: Vec<String>,
    pub out: PathBuf,
    pub listen: String,
    /// Skip the in-process test request.
    pub no_proof: bool,
}

/// The first preferred model the provider lists.
#[must_use]
pub fn first_listed(listed: &BTreeSet<String>, preferred: &[&str]) -> Option<String> {
    preferred
        .iter()
        .find(|m| listed.contains(**m))
        .map(|m| (*m).to_string())
}

/// The most models tried for one slot when none of the preferred ones is listed: it bounds the time and the burst against a
/// free tier.
const MAX_TRIES: usize = 4;

/// Ids that name something other than a chat model, matched on whole words of the id (or a longer word starting with
/// one of the longer markers, as in `embedding`).
const NON_CHAT_MARKERS: [&str; 16] = [
    "embed",
    "guard",
    "safety",
    "rerank",
    "whisper",
    "tts",
    "image",
    "vl",
    "ocr",
    "moderation",
    "reward",
    "audio",
    "video",
    "clip",
    "parse",
    "translate",
];

/// Families that break ties between otherwise equal candidates; the order is only a convenience.
const FAMILIES: [&str; 9] = [
    "gpt-oss", "nemotron", "gemma", "llama", "qwen", "glm", "kimi", "deepseek", "mistral",
];

/// An id safe to print, to put in a URL path and to write: letters, digits and `. _ : / -`, at most 128 characters.
#[must_use]
pub fn plausible_model_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && !id.starts_with(['-', '.', '/'])
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | ':' | '/' | '-'))
}

fn words(id: &str) -> impl Iterator<Item = String> + '_ {
    id.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_ascii_lowercase)
}

fn looks_like_chat_model(id: &str) -> bool {
    !words(id).any(|w| {
        NON_CHAT_MARKERS
            .iter()
            .any(|m| w == *m || (m.len() >= 4 && w.starts_with(m)))
    })
}

/// The size a model's id states, in billions of parameters (`26b`; a word such as `a4b` or `1.5b` is not read).
fn stated_size(id: &str) -> Option<u64> {
    words(id).find_map(|w| w.strip_suffix('b').and_then(|n| n.parse::<u64>().ok()))
}

fn family_rank(id: &str) -> usize {
    let lower = id.to_ascii_lowercase();
    FAMILIES
        .iter()
        .position(|f| lower.contains(f))
        .unwrap_or(FAMILIES.len())
}

/// Candidates for a slot from the provider's live list, best first, never more than a plausible id. Chat models only; for
/// `OpenRouter` only `:free` ids; larger stated context first, then the size in the id (smaller first for `fast`, larger for
/// `deep`, none stated last), then family, then id, so the order is the same on every run. This only decides what is tried
/// first: each candidate must still answer a real request before it is written.
#[must_use]
pub fn rank_candidates(catalogue: &[CatalogueEntry], provider: &str, deep: bool) -> Vec<String> {
    let mut entries: Vec<&CatalogueEntry> = catalogue
        .iter()
        .filter(|e| plausible_model_id(&e.id) && looks_like_chat_model(&e.id))
        .filter(|e| provider != "openrouter" || e.id.ends_with(":free"))
        .collect();
    entries.sort_by(|a, b| {
        let size = |e: &CatalogueEntry| stated_size(&e.id);
        let by_size = match (size(a), size(b)) {
            (Some(x), Some(y)) if deep => y.cmp(&x),
            (Some(x), Some(y)) => x.cmp(&y),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => std::cmp::Ordering::Equal,
        };
        b.context_length
            .unwrap_or(0)
            .cmp(&a.context_length.unwrap_or(0))
            .then(by_size)
            .then(family_rank(&a.id).cmp(&family_rank(&b.id)))
            .then(a.id.cmp(&b.id))
    });
    let mut seen = BTreeSet::new();
    entries
        .into_iter()
        .filter(|e| seen.insert(e.id.as_str()))
        .map(|e| e.id.clone())
        .collect()
}

/// Whether a `listen` address stays on this machine.
pub fn is_loopback(listen: &str) -> Result<bool, String> {
    listen
        .parse::<SocketAddr>()
        .map(|a| a.ip().is_loopback())
        .map_err(|e| format!("`--listen {listen}` is not an address like 127.0.0.1:8080: {e}"))
}

fn toml_string(text: &str) -> String {
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if c.is_control() => out.push(' '),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Claude Code sends `metadata` on every request and some providers refuse the field (Groq answers 400 "`metadata` is not
/// supported with this model"), so a first config drops it: nothing downstream uses it.
const DROP_METADATA: &str = "drop_fields = [\"metadata\"]";

/// The configuration text. `key` is the hash of a virtual key for a gateway that is not loopback-only.
#[must_use]
pub fn render(picks: &[Pick], listen: &str, key_hash: Option<&str>) -> String {
    let mut out = String::from(
        "# Written by `humpyard init`. Clients ask for the model `fast` or `deep`.\n\
         # Keys are read from the environment variables named below; none is stored here.\n",
    );
    let _ = writeln!(out, "listen = {}\n", toml_string(listen));
    if key_hash.is_some() {
        out.push_str("[ledger]\npath = \"humpyard.db\"\n\n");
    }
    for p in picks {
        let _ = writeln!(
            out,
            "[providers.{}]\nbase_url = {}\napi_key_env = {}\n{DROP_METADATA}\n",
            p.name,
            toml_string(&p.base_url),
            toml_string(&p.key_env)
        );
    }
    for (target, pick_of) in [
        ("fast", (|p: &Pick| p.fast.clone()) as fn(&Pick) -> _),
        ("deep", |p: &Pick| p.deep.clone()),
    ] {
        let endpoints: Vec<String> = picks
            .iter()
            .filter_map(|p| {
                pick_of(p).map(|m| {
                    format!(
                        "{{ provider = {}, model = {} }}",
                        toml_string(&p.name),
                        toml_string(&m)
                    )
                })
            })
            .collect();
        if !endpoints.is_empty() {
            let _ = writeln!(
                out,
                "[targets.{target}]\nendpoints = [{}]\n",
                endpoints.join(", ")
            );
        }
    }
    if let Some(hash) = key_hash {
        let _ = writeln!(
            out,
            "[keys.default]\nsha256 = {}\ndaily_tokens = {SHARED_DAILY_TOKENS}\nover_budget = \"block\"",
            toml_string(hash)
        );
    }
    out
}

/// Parses `NAME,BASE_URL,KEY_ENV,MODEL`.
pub fn parse_custom(text: &str) -> Result<Pick, String> {
    let parts: Vec<&str> = text.split(',').map(str::trim).collect();
    let [name, base_url, key_env, model] = parts[..] else {
        return Err(format!(
            "`--custom {text}` must be NAME,BASE_URL,KEY_ENV,MODEL"
        ));
    };
    let name_ok = !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !name_ok || base_url.is_empty() || key_env.is_empty() || model.is_empty() {
        return Err(format!(
            "`--custom {text}`: the name may use letters, digits, - and _, and no part may be empty"
        ));
    }
    Ok(Pick {
        name: name.to_string(),
        base_url: base_url.to_string(),
        key_env: key_env.to_string(),
        fast: Some(model.to_string()),
        deep: None,
    })
}

/// Asks which presets to use, from a list, on a terminal.
fn ask_providers(input: &mut dyn BufRead, out: &mut dyn Write) -> Result<Vec<String>, String> {
    let _ = writeln!(out, "Which providers do you have a key for?");
    for (i, p) in PRESETS.iter().enumerate() {
        let _ = writeln!(out, "  {}) {:<11} key in ${}", i + 1, p.name, p.key_env);
    }
    let _ = write!(out, "Numbers or names, separated by commas: ");
    let _ = out.flush();
    let mut line = String::new();
    input
        .read_line(&mut line)
        .map_err(|e| format!("cannot read your answer: {e}"))?;
    let mut chosen = Vec::new();
    for word in line.split(',').map(str::trim).filter(|w| !w.is_empty()) {
        let name = word
            .parse::<usize>()
            .ok()
            .and_then(|n| n.checked_sub(1))
            .and_then(|i| PRESETS.get(i))
            .map(|p| p.name)
            .or_else(|| preset(word).map(|p| p.name))
            .ok_or_else(|| format!("`{word}` is not one of the listed providers"))?;
        chosen.push(name.to_string());
    }
    Ok(chosen)
}

/// Whether a provider accepts a key: it lists its models with it and, when a model is named, answers one small
/// request for it. The message never contains the key.
pub(crate) async fn check_key(
    base_url: &str,
    key: &str,
    model: Option<&str>,
) -> Result<(), String> {
    fetch_provider_models(base_url, key)
        .await
        .map_err(|e| e.to_string())?;
    if let Some(model) = model {
        confirm_model(base_url, key, model)
            .await
            .map_err(|why| format!("it lists models, but {model} {why}"))?;
    }
    Ok(())
}

/// One small request to the model; `Ok` when the provider answers it.
async fn confirm_model(base_url: &str, key: &str, model: &str) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(CONFIRM_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())?;
    let url = format!("{}/chat/completions", base_url.trim_end_matches('/'));
    let body = serde_json::json!({
        "model": model,
        "max_tokens": 64,
        "messages": [{"role": "user", "content": "Reply with the single word: ok"}],
    });
    let response = client
        .post(&url)
        .bearer_auth(key)
        .json(&body)
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "did not answer within 45 s".to_string()
            } else {
                "could not be reached".to_string()
            }
        })?;
    let status = response.status();
    if status.is_success() {
        Ok(())
    } else {
        Err(format!("answered {status}"))
    }
}

/// The preferred fast and deep models of a preset.
type Prefs = (&'static [&'static str], &'static [&'static str]);

/// A provider to check, with the preferences to choose its models by (none for a custom endpoint).
struct Candidate {
    pick: Pick,
    prefs: Option<Prefs>,
}

/// The providers the user asked for, as candidates.
fn candidates(names: &[String], custom: &[String]) -> Result<Vec<Candidate>, String> {
    let mut out = Vec::new();
    for name in names {
        let p = preset(name).ok_or_else(|| {
            let known: Vec<&str> = PRESETS.iter().map(|p| p.name).collect();
            format!(
                "`{name}` is not a built-in provider ({}); use --custom for another",
                known.join(", ")
            )
        })?;
        out.push(Candidate {
            pick: Pick {
                name: p.name.into(),
                base_url: p.base_url.into(),
                key_env: p.key_env.into(),
                fast: None,
                deep: None,
            },
            prefs: Some((p.fast, p.deep)),
        });
    }
    for text in custom {
        out.push(Candidate {
            pick: parse_custom(text)?,
            prefs: None,
        });
    }
    let mut seen = BTreeSet::new();
    if let Some(dup) = out.iter().find(|c| !seen.insert(c.pick.name.clone())) {
        return Err(format!("provider `{}` is listed twice", dup.pick.name));
    }
    Ok(out)
}

/// The result of checking one provider.
struct Checked {
    pick: Pick,
    /// Whether the key was present and the choices were confirmed live.
    live: bool,
}

/// A model the provider listed as preferred: kept when it answers, left out with the reason when it does not.
async fn confirm_listed(
    provider: &str,
    base_url: &str,
    key: &str,
    label: &str,
    model: String,
    out: &mut dyn Write,
) -> Option<String> {
    match confirm_model(base_url, key, &model).await {
        Ok(()) => {
            let _ = writeln!(out, "  {provider}: {label} = {model} (answered)");
            Some(model)
        }
        Err(why) => {
            let _ = writeln!(out, "  {provider}: {label} {model} left out, {why}");
            None
        }
    }
}

/// What the live-list choice remembers and reports to: models that already failed (they are not asked again for the other
/// slot) and where the lines go.
struct Tried<'a> {
    failed: &'a mut BTreeSet<String>,
    out: &'a mut dyn Write,
}

/// None of the preferred models is listed: try the ranked ones from the live list, in order, at most [`MAX_TRIES`], and keep the
/// first that answers. Each attempt is printed with why it failed; the key is never part of a line.
async fn choose_from_list(
    provider: &str,
    base_url: &str,
    key: &str,
    label: &str,
    ranked: Vec<String>,
    tried: &mut Tried<'_>,
) -> Option<String> {
    let mut attempts = 0;
    for model in ranked {
        if tried.failed.contains(&model) {
            continue;
        }
        if attempts == MAX_TRIES {
            break;
        }
        attempts += 1;
        match confirm_model(base_url, key, &model).await {
            Ok(()) => {
                let _ = writeln!(
                    tried.out,
                    "  {provider}: {label} = {model} (answered; chosen from the live list because the preferred models are not listed)"
                );
                return Some(model);
            }
            Err(why) => {
                let _ = writeln!(
                    tried.out,
                    "  {provider}: {label} {model} tried from the live list, {why}"
                );
                tried.failed.insert(model);
            }
        }
    }
    None
}

/// Why a provider ended with no usable model, and what the list holds.
fn explain_nothing_usable(provider: &str, listed: &BTreeSet<String>, out: &mut dyn Write) {
    if provider == "openrouter" && !listed.iter().any(|m| m.ends_with(":free")) {
        let _ = writeln!(
            out,
            "  openrouter: your account lists no free models. OpenRouter hides them until free endpoints are allowed at \
             https://openrouter.ai/settings/privacy"
        );
    }
    let sample: Vec<&str> = listed.iter().map(String::as_str).take(12).collect();
    let _ = writeln!(
        out,
        "  {provider}: none of the usual models is available and none from its list answered; it lists, for example: {}",
        sample.join(", ")
    );
}

async fn check_provider(
    mut pick: Pick,
    prefs: Option<Prefs>,
    key: Option<String>,
    out: &mut dyn Write,
) -> Option<Checked> {
    let Some(key) = key else {
        let _ = writeln!(
            out,
            "  {}: ${} is not set, so its models were not checked; export it before `serve`",
            pick.name, pick.key_env
        );
        if let Some((fast, deep)) = prefs {
            pick.fast = fast.first().map(|m| (*m).to_string());
            pick.deep = deep.first().map(|m| (*m).to_string());
        }
        return Some(Checked { pick, live: false });
    };
    let catalogue = match fetch_provider_catalogue(&pick.base_url, &key).await {
        Ok(catalogue) => catalogue,
        Err(e) => {
            let _ = writeln!(out, "  {}: skipped, {e}", pick.name);
            return None;
        }
    };
    let listed: BTreeSet<String> = catalogue.iter().map(|e| e.id.clone()).collect();
    let mut failed = BTreeSet::new();
    if let Some((fast, deep)) = prefs {
        for (label, preferred, slot) in [
            ("fast", fast, &mut pick.fast),
            ("deep", deep, &mut pick.deep),
        ] {
            *slot = if let Some(model) = first_listed(&listed, preferred) {
                confirm_listed(&pick.name, &pick.base_url, &key, label, model, out).await
            } else {
                let ranked = rank_candidates(&catalogue, &pick.name, label == "deep");
                let mut tried = Tried {
                    failed: &mut failed,
                    out: &mut *out,
                };
                choose_from_list(&pick.name, &pick.base_url, &key, label, ranked, &mut tried).await
            };
        }
    } else {
        if pick.fast.as_ref().is_some_and(|m| !listed.contains(m)) {
            let _ = writeln!(
                out,
                "  {}: {} is not in its model list",
                pick.name,
                pick.fast.clone().unwrap_or_default()
            );
            pick.fast = None;
        }
        if let Some(model) = pick.fast.take() {
            pick.fast = confirm_listed(&pick.name, &pick.base_url, &key, "fast", model, out).await;
        }
    }
    if pick.fast.is_none() && pick.deep.is_none() {
        explain_nothing_usable(&pick.name, &listed, out);
        return None;
    }
    Some(Checked { pick, live: true })
}

/// Sends one request through the written setup, in process on a loopback port, and says what happened.
async fn prove(
    picks: &[Pick],
    env: &dyn Fn(&str) -> Option<String>,
    out: &mut dyn Write,
) -> Result<(), String> {
    let text = render(picks, "127.0.0.1:0", None);
    let config = Config::from_toml(&text, env).map_err(|e| e.to_string())?;
    let app = crate::server::router(config).await?;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| e.to_string())?;
    let addr = listener.local_addr().map_err(|e| e.to_string())?;
    let server = tokio::spawn(async move { axum::serve(listener, app).await });
    let started = Instant::now();
    let model = if picks.iter().any(|p| p.fast.is_some()) {
        "fast"
    } else {
        "deep"
    };
    let response = reqwest::Client::new()
        .post(format!("http://{addr}/v1/chat/completions"))
        .json(&serde_json::json!({
            "model": model,
            "max_tokens": 200,
            "messages": [{"role": "user", "content": "In one short sentence, say hello."}],
        }))
        .timeout(Duration::from_secs(90))
        .send()
        .await;
    server.abort();
    let response = response.map_err(|e| format!("the test request failed: {e}"))?;
    let status = response.status();
    let target = response
        .headers()
        .get("x-humpyard-target")
        .and_then(|v| v.to_str().ok())
        .unwrap_or(model)
        .to_string();
    let body: Value = response.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(format!("the test request answered {status}"));
    }
    let reply = body["choices"][0]["message"]["content"]
        .as_str()
        .unwrap_or("")
        .trim();
    let _ = writeln!(
        out,
        "\nTest request to `{model}`: served by target `{target}` in {} ms.\nReply: {reply}",
        started.elapsed().as_millis()
    );
    Ok(())
}

fn snippets(listen: &str, file: &std::path::Path, out: &mut dyn Write) {
    let url = format!("http://{listen}");
    let _ = writeln!(
        out,
        "\nRun it:\n  humpyard serve --config {}\n\n\
         Use it:\n  curl {url}/v1/chat/completions -H 'content-type: application/json' \\\n    \
         -d '{{\"model\":\"fast\",\"messages\":[{{\"role\":\"user\",\"content\":\"hi\"}}]}}'\n  \
         Claude Code: ANTHROPIC_BASE_URL={url} (ask for the models `fast` or `deep`)\n  \
         OpenAI clients: base URL {url}/v1",
        file.display()
    );
}

/// Runs the command. `env` reads the environment (injected for tests); `input` is the terminal when the
/// providers are to be asked for. Progress and status messages go to `progress`. If `options.out` is `-`,
/// the rendered configuration is written to `config` instead of creating a file on disk.
pub async fn run(
    options: InitOptions,
    env: &dyn Fn(&str) -> Option<String>,
    input: Option<&mut dyn BufRead>,
    progress: &mut dyn Write,
    config: &mut dyn Write,
) -> Result<(), String> {
    let is_stdout = options.out == std::path::Path::new("-");
    if !is_stdout && options.out.exists() {
        return Err(format!(
            "{} already exists; init never overwrites a file (choose another --out)",
            options.out.display()
        ));
    }
    let exposed = !is_loopback(&options.listen)?;
    let mut names = options.providers.clone();
    if names.is_empty() && options.custom.is_empty() {
        let input = input.ok_or(
            "name the providers with --provider NAME (groq, openrouter, nvidia) or --custom, or run this in a terminal",
        )?;
        names = ask_providers(input, progress)?;
    }
    if names.is_empty() && options.custom.is_empty() {
        return Err("no provider chosen".into());
    }
    let todo = candidates(&names, &options.custom)?;

    let _ = writeln!(progress, "Checking providers:");
    let mut checked = Vec::new();
    for Candidate { pick, prefs } in todo {
        let key = env(&pick.key_env).filter(|k| !k.is_empty());
        if let Some(c) = check_provider(pick, prefs, key, progress).await {
            checked.push(c);
        }
    }
    if checked.is_empty() {
        return Err("no provider is usable; nothing was written".into());
    }
    let picks: Vec<Pick> = checked.iter().map(|c| c.pick.clone()).collect();

    let key_hash = if exposed {
        let (key, hash) =
            crate::auth::generate_key().map_err(|e| format!("cannot gather randomness: {e}"))?;
        let _ = writeln!(
            progress,
            "\n{} is reachable from other machines, so a key with a daily token budget was made.\n\
             Key (shown once; store it securely): {key}",
            options.listen
        );
        Some(hash)
    } else {
        None
    };

    let text = render(&picks, &options.listen, key_hash.as_deref());
    let key_names: BTreeSet<String> = picks.iter().map(|p| p.key_env.clone()).collect();
    let loading_env = |name: &str| {
        if key_names.contains(name) {
            Some("placeholder".to_string())
        } else {
            env(name)
        }
    };
    Config::from_toml(&text, loading_env).map_err(|e| format!("the config would not load: {e}"))?;

    if is_stdout {
        config
            .write_all(text.as_bytes())
            .map_err(|e| format!("cannot write to stdout: {e}"))?;
    } else {
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&options.out)
            .map_err(|e| format!("cannot create {}: {e}", options.out.display()))?;
        file.write_all(text.as_bytes())
            .map_err(|e| format!("cannot write {}: {e}", options.out.display()))?;
        let _ = writeln!(progress, "\nWrote {}", options.out.display());
    }

    let live: Vec<Pick> = checked
        .iter()
        .filter(|c| c.live)
        .map(|c| c.pick.clone())
        .collect();
    if options.no_proof || live.is_empty() {
        if live.is_empty() {
            let _ = writeln!(
                progress,
                "No test request was sent because no key was set; set one and run `humpyard check-config`."
            );
        }
    } else if let Err(e) = prove(&live, env, progress).await {
        if is_stdout {
            let _ = writeln!(progress, "\nThe test request failed: {e}");
        } else {
            let _ = writeln!(
                progress,
                "\nThe file was written, but the test request failed: {e}"
            );
        }
    }
    if !is_stdout {
        snippets(&options.listen, &options.out, progress);
    }
    Ok(())
}

#[must_use]
pub fn default_listen() -> &'static str {
    DEFAULT_LISTEN
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pick(name: &str, fast: Option<&str>, deep: Option<&str>) -> Pick {
        Pick {
            name: name.into(),
            base_url: format!("https://{name}.example/v1"),
            key_env: format!("{}_API_KEY", name.to_uppercase()),
            fast: fast.map(Into::into),
            deep: deep.map(Into::into),
        }
    }

    #[test]
    fn the_first_listed_preference_wins() {
        let listed: BTreeSet<String> = ["b", "c"].iter().map(|s| (*s).to_string()).collect();
        assert_eq!(first_listed(&listed, &["a", "c", "b"]), Some("c".into()));
        assert_eq!(first_listed(&listed, &["a"]), None);
    }

    #[test]
    fn loopback_detection() {
        assert!(is_loopback("127.0.0.1:8080").unwrap_or(false));
        assert!(is_loopback("[::1]:8080").unwrap_or(false));
        assert!(!is_loopback("0.0.0.0:8080").unwrap_or(true));
        assert!(is_loopback("localhost").is_err());
    }

    #[test]
    fn rendering_loads_and_names_only_variables() {
        let picks = vec![
            pick("alpha", Some("m1"), Some("m2")),
            pick("beta", Some("m3"), None),
        ];
        let text = render(&picks, "127.0.0.1:8080", None);
        assert!(text.contains("api_key_env = \"ALPHA_API_KEY\""));
        assert!(text.contains("[targets.fast]"));
        assert!(text.contains("[targets.deep]"));
        assert!(!text.contains("[keys."));
        assert_eq!(
            text.matches("drop_fields = [\"metadata\"]").count(),
            2,
            "every provider drops `metadata`"
        );
        let config = Config::from_toml(&text, |_| Some("placeholder".into()));
        assert!(config.is_ok(), "{config:?}");
    }

    #[test]
    fn no_deep_target_when_nothing_is_deep() {
        let text = render(&[pick("alpha", Some("m1"), None)], "127.0.0.1:8080", None);
        assert!(!text.contains("[targets.deep]"));
    }

    #[test]
    fn a_shared_listener_gets_a_budgeted_key_and_a_ledger() {
        let text = render(
            &[pick("alpha", Some("m1"), None)],
            "0.0.0.0:8080",
            Some("sha256:00"),
        );
        assert!(text.contains("[ledger]"));
        assert!(text.contains("daily_tokens = 2000000"));
        assert!(text.contains("over_budget = \"block\""));
    }

    #[test]
    fn custom_endpoints_are_parsed_strictly() {
        let p = parse_custom("local,http://127.0.0.1:11434/v1,LOCAL_KEY,llama3");
        assert_eq!(
            p,
            Ok(Pick {
                name: "local".into(),
                base_url: "http://127.0.0.1:11434/v1".into(),
                key_env: "LOCAL_KEY".into(),
                fast: Some("llama3".into()),
                deep: None,
            })
        );
        assert!(parse_custom("only,three,parts").is_err());
        assert!(parse_custom("bad name,u,K,m").is_err());
    }

    fn entry(id: &str, context: Option<u64>) -> CatalogueEntry {
        CatalogueEntry {
            id: id.into(),
            context_length: context,
        }
    }

    #[test]
    fn ranking_drops_non_chat_models_and_hostile_ids() {
        let long = "a".repeat(129);
        let catalogue = [
            entry("acme/chat-8b", None),
            entry("acme/embed-v2", None),
            entry("acme/text-embedding-3", None),
            entry("acme/guard-1b", None),
            entry("acme/riva-translate-4b-instruct", None),
            entry("acme/model-vl-7b", None),
            entry("bad\"id", None),
            entry("new\nline", None),
            entry(&long, None),
            entry("", None),
        ];
        assert_eq!(
            rank_candidates(&catalogue, "acme", false),
            vec!["acme/chat-8b"]
        );
    }

    #[test]
    fn only_free_models_are_ranked_for_openrouter() {
        let catalogue = [entry("a/paid-8b", Some(9)), entry("b/free-8b:free", None)];
        assert_eq!(
            rank_candidates(&catalogue, "openrouter", false),
            vec!["b/free-8b:free"]
        );
        assert_eq!(rank_candidates(&catalogue, "nvidia", false).len(), 2);
    }

    #[test]
    fn larger_context_comes_first_then_size_by_slot() {
        let catalogue = [
            entry("x/m-70b", Some(8_000)),
            entry("x/m-8b", Some(8_000)),
            entry("x/m-30b", Some(8_000)),
            entry("x/long-8b", Some(128_000)),
        ];
        assert_eq!(
            rank_candidates(&catalogue, "x", false),
            vec!["x/long-8b", "x/m-8b", "x/m-30b", "x/m-70b"]
        );
        assert_eq!(
            rank_candidates(&catalogue, "x", true),
            vec!["x/long-8b", "x/m-70b", "x/m-30b", "x/m-8b"]
        );
    }

    #[test]
    fn families_break_ties_and_the_order_is_deterministic() {
        let one = [
            entry("z/zeta", None),
            entry("q/qwen-x", None),
            entry("a/alpha", None),
        ];
        let two = [
            entry("a/alpha", None),
            entry("z/zeta", None),
            entry("q/qwen-x", None),
        ];
        let ranked = rank_candidates(&one, "x", false);
        assert_eq!(ranked, vec!["q/qwen-x", "a/alpha", "z/zeta"]);
        assert_eq!(ranked, rank_candidates(&two, "x", false));
        assert_eq!(
            rank_candidates(&[entry("dup", None), entry("dup", None)], "x", false),
            vec!["dup"]
        );
    }

    use axum::routing::{get, post};
    use std::sync::{Arc, Mutex};

    /// A provider listing `ids` (each with a context length) that answers chat only for `working` and records what was asked.
    async fn mock(ids: &[(&str, u64)], working: &[&str]) -> (String, Arc<Mutex<Vec<String>>>) {
        let data: Vec<Value> = ids
            .iter()
            .map(|(id, c)| serde_json::json!({"id": id, "context_length": c}))
            .collect();
        let asked = Arc::new(Mutex::new(Vec::new()));
        let log = asked.clone();
        let working: Vec<String> = working.iter().map(|m| (*m).to_string()).collect();
        let app = axum::Router::new()
            .route(
                "/models",
                get(move || async move { axum::Json(serde_json::json!({ "data": data })) }),
            )
            .route(
                "/chat/completions",
                post(move |axum::Json(body): axum::Json<Value>| async move {
                    let model = body["model"].as_str().unwrap_or_default().to_string();
                    let ok = working.contains(&model);
                    if let Ok(mut log) = log.lock() {
                        log.push(model);
                    }
                    if ok {
                        axum::Json(serde_json::json!({"choices": []})).into_response()
                    } else {
                        axum::http::StatusCode::NOT_FOUND.into_response()
                    }
                }),
            );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .unwrap_or_else(|e| panic!("{e}"));
        let addr = listener.local_addr().unwrap_or_else(|e| panic!("{e}"));
        tokio::spawn(async move { axum::serve(listener, app).await });
        (format!("http://{addr}"), asked)
    }

    use axum::response::IntoResponse;

    async fn check(base: &str, name: &str, prefs: Prefs) -> (Option<Checked>, String) {
        let mut out = Vec::new();
        let mut p = pick(name, None, None);
        p.base_url = base.into();
        let checked =
            check_provider(p, Some(prefs), Some("secret-key-value".into()), &mut out).await;
        (checked, String::from_utf8(out).unwrap_or_default())
    }

    #[tokio::test]
    async fn a_listed_preference_wins_over_the_list() {
        let (base, asked) = mock(&[("pref", 1), ("big-8b", 99_000)], &["pref", "big-8b"]).await;
        let (checked, out) = check(&base, "acme", (&["pref"], &["pref"])).await;
        let checked = checked.unwrap_or_else(|| panic!("{out}"));
        assert_eq!(checked.pick.fast.as_deref(), Some("pref"));
        assert!(!out.contains("live list"), "{out}");
        assert!(
            asked
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .iter()
                .all(|m| m == "pref")
        );
    }

    #[tokio::test]
    async fn a_listed_model_that_answers_is_chosen_when_the_preferences_are_gone() {
        let (base, _) = mock(
            &[("old", 1), ("fresh-8b", 32_000), ("fresh-70b", 32_000)],
            &["fresh-8b", "fresh-70b"],
        )
        .await;
        let (checked, out) = check(&base, "acme", (&["gone"], &["gone"])).await;
        let checked = checked.unwrap_or_else(|| panic!("{out}"));
        assert_eq!(checked.pick.fast.as_deref(), Some("fresh-8b"), "{out}");
        assert_eq!(checked.pick.deep.as_deref(), Some("fresh-70b"), "{out}");
        assert!(out.contains("chosen from the live list"), "{out}");
        assert!(!out.contains("secret-key-value"));
    }

    #[tokio::test]
    async fn four_failures_leave_a_slot_empty_and_each_slot_makes_at_most_four_requests() {
        let ids: Vec<(String, u64)> = (0..9).map(|i| (format!("m{i}"), 9 - i)).collect();
        let listed: Vec<(&str, u64)> = ids.iter().map(|(m, c)| (m.as_str(), *c)).collect();
        let (base, asked) = mock(&listed, &[]).await;
        let (checked, out) = check(&base, "acme", (&["gone"], &[])).await;
        assert!(checked.is_none(), "{out}");
        let asked = asked
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone();
        assert_eq!(
            asked,
            vec!["m0", "m1", "m2", "m3", "m4", "m5", "m6", "m7"],
            "{out}"
        );
        assert_eq!(out.matches("fast m").count(), 4, "{out}");
        assert_eq!(out.matches("deep m").count(), 4, "{out}");
        assert!(!out.contains("secret-key-value"));
    }

    #[tokio::test]
    async fn only_an_answering_model_is_written() {
        let (base, _) = mock(&[("a-8b", 5), ("b-8b", 4)], &["b-8b"]).await;
        let (checked, out) = check(&base, "acme", (&["gone"], &[])).await;
        assert_eq!(
            checked
                .unwrap_or_else(|| panic!("{out}"))
                .pick
                .fast
                .as_deref(),
            Some("b-8b")
        );
        assert!(out.contains("a-8b tried from the live list"), "{out}");
    }

    #[tokio::test]
    async fn the_openrouter_hint_fires_only_when_no_free_model_is_listed() {
        let (base, _) = mock(&[("x/paid", 1)], &[]).await;
        let (_, out) = check(&base, "openrouter", (&["gone"], &["gone"])).await;
        assert!(out.contains("lists no free models"), "{out}");
        let (base, _) = mock(&[("x/free:free", 1)], &[]).await;
        let (_, out) = check(&base, "openrouter", (&["gone"], &["gone"])).await;
        assert!(!out.contains("lists no free models"), "{out}");
        assert!(
            out.contains("x/free:free tried from the live list"),
            "{out}"
        );
    }
}
