//! Gateway configuration: providers, targets and routes from one TOML file, with API keys read
//! from the environment.

mod actors;
mod discovered;
pub mod patch;
mod pools;
mod profiles;
mod schema;
#[cfg(test)]
mod tests;
mod validate;
pub mod write;

use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};

pub use discovered::DiscoveryState;
pub use pools::{LeftOut, PoolReport};
use schema::RawConfig;
pub use schema::{
    ClassifierMode, ClassifyTrigger, DiscoverSpec, Endpoint, FallbackClass, FallbackOn, ModelAlias,
    OverBudget, PickerMode, PoolSpec, Price, PriceTier, Rates, RouteSpec, SelectorSpec, TailSpec,
    TokenRange, When,
};
use validate::invalid;
pub use validate::{CREDENTIAL_HEADERS, QUOTA_SOURCES, parse_price_source};

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("cannot read {path}: {source}")]
    Read {
        path: String,
        source: std::io::Error,
    },
    #[error("invalid config: {0}")]
    Parse(String),
    #[error("environment variable {var} (providers.{provider}.api_key_env) is not set")]
    MissingKey { provider: String, var: String },
    #[error("invalid config: {0}")]
    Invalid(String),
}

/// The `/metrics` endpoint (ADR 0016). Needs a restart to change.
#[derive(Clone, Debug, Default)]
pub struct MetricsConfig {
    pub enabled: bool,
    /// A separate address to serve on; `None` serves on the main listener.
    pub listen: Option<SocketAddr>,
    /// SHA-256 of the credential that reads `/metrics` on the main listener.
    pub credential_sha256: Option<[u8; 32]>,
    pub key_labels: bool,
    pub key_label_limit: usize,
}

#[derive(Clone, Debug)]
pub struct Config {
    pub listen: SocketAddr,
    /// How long to wait for in-flight requests after SIGINT/SIGTERM (0 to 3600 seconds).
    pub shutdown_grace_secs: u64,
    /// How often to check the config file for changes and reload; 0 turns polling off (SIGHUP
    /// still works). Needs a restart to change.
    pub reload_poll_secs: u64,
    /// Days to keep routing decisions (0 = forever). Needs a restart to change.
    pub decision_retention_days: u64,
    /// Seconds between reads of each provider's quota source (1 to 3600).
    pub quota_poll_secs: u64,
    /// Seconds after which a quota snapshot counts as unknown (at least `quota_poll_secs`).
    pub quota_stale_secs: u64,
    pub providers: BTreeMap<String, Provider>,
    pub targets: BTreeMap<String, Vec<Endpoint>>,
    /// Optional class label per target (`private`, `public`, `paid`, or your own).
    pub target_classes: BTreeMap<String, String>,
    /// Soft labels per target (only targets that declare some); they decide pool membership and
    /// nothing else (ADR 0021).
    pub target_strengths: BTreeMap<String, Vec<String>>,
    /// The quality (0 to 1) each target declares; targets that declare none are absent.
    pub target_quality: BTreeMap<String, f64>,
    /// How each pool route resolved when this configuration loaded.
    pub pools: BTreeMap<String, PoolReport>,
    /// The `[discovery]` section.
    pub discovery: DiscoverySettings,
    /// What became of the generated targets file at this load (ADR 0022).
    pub discovery_state: DiscoveryState,
    /// Names of the targets that came from the generated file (`auto-*`).
    pub generated_targets: std::collections::BTreeSet<String>,
    pub routes: BTreeMap<String, RouteSpec>,
    /// Virtual keys by id. Empty means the gateway is open and unbudgeted.
    pub keys: BTreeMap<String, KeyConfig>,
    /// Key profiles by id, as defined; the keys above are already resolved against them.
    pub profiles: BTreeMap<String, ProfileConfig>,
    /// Actors by id (`add-actors`, ADR 0037): named owners of keys. Labels for attribution; they grant nothing.
    pub actors: BTreeMap<String, ActorConfig>,
    pub ledger: Option<PathBuf>,
    pub budget: BudgetConfig,
    pub health: HealthConfig,
    pub overrides: OverridesConfig,
    pub metrics: MetricsConfig,
    /// The admin API's listener and credentials (ADR 0027).
    pub admin: AdminConfig,
    /// Routing rules, first match wins.
    pub select: Vec<SelectorSpec>,
    /// `[aliases.<id>]`: other names for a route or target (ADR 0033), validated even when off.
    pub aliases: BTreeMap<String, ModelAlias>,
    /// Whether aliases are resolved and listed (`model_aliases`, on by default).
    pub model_aliases: bool,
}

/// Endpoint circuit-breaker settings. A `failure_threshold` of 0 disables health tracking.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HealthConfig {
    pub failure_threshold: u32,
    pub cooldown_secs: u64,
    pub max_cooldown_secs: u64,
    /// The longest an endpoint is cooled because of a retry time its error stated.
    pub max_retry_after_secs: u64,
    /// Skip a target whose endpoints are all cooling down when another target remains (ADR 0018).
    pub skip_cold_targets: bool,
}

/// Runtime-override limits: every override expires, by default after `default_secs` and never later than
/// `max_secs`. Needs a reload to change.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OverridesConfig {
    pub default_secs: u64,
    pub max_secs: u64,
}

impl From<&schema::RawHealth> for HealthConfig {
    fn from(raw: &schema::RawHealth) -> Self {
        Self {
            failure_threshold: raw.failure_threshold,
            cooldown_secs: raw.cooldown_secs,
            max_cooldown_secs: raw.max_cooldown_secs,
            max_retry_after_secs: raw.max_retry_after_secs,
            skip_cold_targets: raw.skip_cold_targets,
        }
    }
}

impl From<&schema::RawOverrides> for OverridesConfig {
    fn from(raw: &schema::RawOverrides) -> Self {
        Self {
            default_secs: raw.default_secs,
            max_secs: raw.max_secs,
        }
    }
}

/// What an admin credential may do on `/admin/v1` (ADR 0027). A closed set: a later scope adds a name.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum AdminScope {
    /// Read configuration, health, quota, decisions and statistics across all keys.
    Read,
    /// Create and remove runtime overrides.
    Overrides,
    /// Revoke other admin credentials.
    Credentials,
    /// Ask for a patch to the configuration file (`add-config-patch`, ADR 0034). Independent of `Read`.
    Config,
    /// Replace the configuration file (`add-config-direct-write`, ADR 0042). Independent of every other scope,
    /// and of no use unless `[admin] allow_config_writes` is on.
    ConfigWrite,
}

impl AdminScope {
    /// Every scope, in the order they are documented.
    pub const ALL: [AdminScope; 5] = [
        Self::Read,
        Self::Overrides,
        Self::Credentials,
        Self::Config,
        Self::ConfigWrite,
    ];

    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Read => "read",
            Self::Overrides => "overrides",
            Self::Credentials => "credentials",
            Self::Config => "config",
            Self::ConfigWrite => "config_write",
        }
    }

    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|scope| scope.as_str() == text)
    }
}

/// A named admin credential: the hash of its secret, what it may do, and when it stops working.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AdminCredential {
    pub sha256: [u8; 32],
    pub scopes: std::collections::BTreeSet<AdminScope>,
    /// Unix milliseconds after which the credential is refused; `None` never expires.
    pub expires_ms: Option<i64>,
}

impl AdminCredential {
    /// The expiry as `YYYY-MM-DDTHH:MM:SSZ` (UTC), or `None` when the credential never expires.
    #[must_use]
    pub fn expires_utc(&self) -> Option<String> {
        let nanos = i128::from(self.expires_ms?).saturating_mul(1_000_000);
        let at = time::OffsetDateTime::from_unix_timestamp_nanos(nanos).ok()?;
        Some(format!(
            "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
            at.year(),
            u8::from(at.month()),
            at.day(),
            at.hour(),
            at.minute(),
            at.second()
        ))
    }
}

/// The `[admin]` section. With no credentials the admin API is off.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct AdminConfig {
    pub listen: Option<SocketAddr>,
    /// Whether `POST /admin/v1/config/write` may replace the configuration file (ADR 0042). Off by default.
    pub allow_config_writes: bool,
    pub credentials: BTreeMap<String, AdminCredential>,
}

impl AdminConfig {
    #[must_use]
    pub fn enabled(&self) -> bool {
        !self.credentials.is_empty()
    }
}

#[derive(Clone, Debug)]
pub struct KeyConfig {
    pub sha256: [u8; 32],
    pub allowed_routes: Option<Vec<String>>,
    pub over_budget: OverBudget,
    pub limits: Limits,
    /// The most one request may cost in US dollars; targets certain to exceed it are removed.
    pub max_request_usd: Option<f64>,
    /// Requests admitted in any 60 seconds; `None` means no limit.
    pub max_requests_per_minute: Option<u32>,
    /// Requests in flight at once; `None` means no limit.
    pub max_concurrent: Option<u32>,
    /// May read the effective configuration (`GET /v1/config`).
    pub read_config: bool,
    /// May create and remove runtime overrides (`/v1/overrides`).
    pub manage_overrides: bool,
    /// The profile the settings above were resolved against, if the key names one.
    pub profile: Option<String>,
    /// The actor that owns this key, if it names one (attribution only).
    pub actor: Option<String>,
    /// The person the key's usage rolls up to: the actor's owner for an agent, the actor itself for a human.
    pub owner: Option<String>,
}

/// Whether an actor is a person or an agent. It is a label: it changes no key's authority (ADR 0037).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ActorKind {
    Human,
    Agent,
}

impl ActorKind {
    /// The name used in the configuration file and in the admin API.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Human => "human",
            Self::Agent => "agent",
        }
    }
}

/// A named owner of keys as defined in `[actors.<id>]`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ActorConfig {
    pub kind: ActorKind,
    pub display_name: Option<String>,
    /// For an agent, the human it acts for; always `None` for a human.
    pub owner: Option<String>,
}

/// A key profile as defined (ADR 0025): the bounds its keys inherit and may only narrow. `None` bounds nothing.
#[derive(Clone, Debug, PartialEq)]
pub struct ProfileConfig {
    pub allowed_routes: Option<Vec<String>>,
    pub over_budget: Option<OverBudget>,
    pub limits: Limits,
    pub max_request_usd: Option<f64>,
    pub max_requests_per_minute: Option<u32>,
    pub max_concurrent: Option<u32>,
}

/// Per-period limits; `None` means unlimited.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Limits {
    pub daily_usd: Option<f64>,
    pub monthly_usd: Option<f64>,
    pub daily_tokens: Option<u64>,
    pub monthly_tokens: Option<u64>,
}

impl Limits {
    pub fn is_empty(&self) -> bool {
        *self == Limits::default()
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BudgetConfig {
    pub restricted_at: f64,
    pub restricted_max_output_price: Option<f64>,
}

#[derive(Clone)]
pub struct Provider {
    pub base_url: String,
    pub api_key: String,
    pub timeout_secs: u64,
    pub max_retries: u32,
    pub headers: BTreeMap<String, String>,
    /// Request fields removed from every request sent to this provider.
    pub drop_fields: Vec<String>,
    /// Added as `extra_content` to every replayed assistant tool call sent to this provider that has none.
    pub tool_call_extra_content: Option<serde_json::Value>,
    /// A price source for `humpyard prices` (for example `models-dev:opencode-go`), if any.
    pub price_source: Option<String>,
    /// Where to read this provider's usage windows while serving (for example `opencode-go`).
    pub quota_source: Option<String>,
    /// Opted in to model discovery (ADR 0022).
    pub discover: Option<DiscoverSpec>,
}

/// The `[discovery]` section: where `humpyard models sync` writes and `serve` reads, and the limits on a run.
#[derive(Clone, Debug, PartialEq)]
pub struct DiscoverySettings {
    /// The master switch (default false).
    pub enabled: bool,
    pub file: Option<PathBuf>,
    pub class: String,
    pub max_added_per_run: u32,
    pub max_removed_fraction: f64,
    pub exclude: Vec<String>,
}

impl std::fmt::Debug for Provider {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Provider")
            .field("base_url", &self.base_url)
            .field("api_key", &"<redacted>")
            .field("timeout_secs", &self.timeout_secs)
            .field("max_retries", &self.max_retries)
            .field("header_names", &self.headers.keys().collect::<Vec<_>>())
            .field("drop_fields", &self.drop_fields)
            .field("tool_call_extra_content", &self.tool_call_extra_content)
            .field("price_source", &self.price_source)
            .field("quota_source", &self.quota_source)
            .field("discover", &self.discover)
            .finish()
    }
}

/// Reads a file's text, if it can be read (the generated targets file).
type FileReader<'a> = &'a dyn Fn(&Path) -> Option<String>;

/// The providers with their keys resolved from the environment.
fn build_providers(
    raw: BTreeMap<String, schema::RawProvider>,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<BTreeMap<String, Provider>, ConfigError> {
    let mut providers = BTreeMap::new();
    for (name, p) in raw {
        let api_key = env(&p.api_key_env)
            .filter(|key| !key.is_empty())
            .ok_or_else(|| ConfigError::MissingKey {
                provider: name.clone(),
                var: p.api_key_env.clone(),
            })?;
        providers.insert(
            name,
            Provider {
                base_url: p.base_url.trim_end_matches('/').to_string(),
                api_key,
                timeout_secs: p.timeout_secs,
                max_retries: p.max_retries,
                headers: p.headers,
                drop_fields: p.drop_fields,
                tool_call_extra_content: p.tool_call_extra_content,
                price_source: p.price_source,
                quota_source: p.quota_source,
                discover: p.discover,
            },
        );
    }
    Ok(providers)
}

impl Config {
    pub fn load(path: &Path) -> Result<Self, ConfigError> {
        let text = std::fs::read_to_string(path).map_err(|source| ConfigError::Read {
            path: path.display().to_string(),
            source,
        })?;
        Self::from_toml_with(&text, |name| std::env::var(name).ok(), &|file| {
            std::fs::read_to_string(file).ok()
        })
    }

    /// `env` looks up environment variables so tests do not touch the process environment. The generated
    /// targets file (if `[discovery] file` names one) is not read; use [`Config::from_toml_with`] for that.
    pub fn from_toml(
        text: &str,
        env: impl Fn(&str) -> Option<String>,
    ) -> Result<Self, ConfigError> {
        Self::from_toml_with(text, env, &|_| None)
    }

    /// Like [`Config::from_toml`], also reading the generated targets file through `read` and merging it
    /// (ADR 0022). That file can never be the reason a configuration fails to load: if merging it makes
    /// the configuration invalid, it is dropped and the main configuration loads alone.
    pub fn from_toml_with(
        text: &str,
        env: impl Fn(&str) -> Option<String>,
        read: FileReader<'_>,
    ) -> Result<Self, ConfigError> {
        match Self::assemble(text, &env, Some(read)) {
            Ok(config) => Ok(config),
            Err(first) => {
                let mut alone = Self::assemble(text, &env, None)?;
                alone.discovery_state = DiscoveryState::Ignored(format!(
                    "merging it made the configuration invalid: {first}"
                ));
                Ok(alone)
            }
        }
    }

    fn assemble(
        text: &str,
        env: &dyn Fn(&str) -> Option<String>,
        read: Option<FileReader<'_>>,
    ) -> Result<Self, ConfigError> {
        validate::reject_plaintext_keys(text)?;
        let mut raw: RawConfig = toml::from_str(text).map_err(|e| {
            let message = e.to_string();
            if message.contains("unknown field `api_key`") {
                ConfigError::Parse(
                    "inline `api_key` is not allowed; set `api_key_env` to an environment variable name"
                        .into(),
                )
            } else {
                ConfigError::Parse(message)
            }
        })?;
        // Generated targets are merged first so pools (by strength) see them (ADR 0022); strengths are
        // checked and pool routes get their targets before the rest is validated, so a pool is validated
        // like a hand-written route (ADR 0021).
        validate::discovery(&raw)?;
        let (generated_targets, discovery_state) = match read {
            Some(read) => discovered::load(&mut raw, read),
            None => (std::collections::BTreeSet::new(), DiscoveryState::Off),
        };
        let pools = pools::resolve(&mut raw)?;
        let profiles = profiles::resolve(&mut raw)?;
        let actors = actors::resolve(&raw)?;
        validate::validate(&raw)?;

        let providers = build_providers(raw.providers, env)?;
        let metrics = validate::metrics(&raw.metrics, raw.listen, &raw.keys)?;
        let admin = validate::admin(&raw.admin, raw.listen, &metrics, &raw.keys)?;
        Ok(Self {
            listen: raw.listen,
            shutdown_grace_secs: raw.shutdown_grace_secs,
            reload_poll_secs: raw.reload_poll_secs,
            quota_poll_secs: raw.quota_poll_secs,
            quota_stale_secs: raw.quota_stale_secs,
            decision_retention_days: raw.decision_retention_days,
            providers,
            target_classes: raw
                .targets
                .iter()
                .filter_map(|(id, t)| Some((id.clone(), t.class.clone()?)))
                .collect(),
            target_strengths: raw
                .targets
                .iter()
                .filter(|(_, t)| !t.strengths.is_empty())
                .map(|(id, t)| (id.clone(), t.strengths.clone()))
                .collect(),
            target_quality: raw
                .targets
                .iter()
                .filter_map(|(id, t)| Some((id.clone(), t.quality?)))
                .collect(),
            pools,
            discovery: DiscoverySettings {
                enabled: raw.discovery.enabled,
                file: raw.discovery.file,
                class: raw.discovery.class,
                max_added_per_run: raw.discovery.max_added_per_run,
                max_removed_fraction: raw.discovery.max_removed_fraction,
                exclude: raw.discovery.exclude,
            },
            discovery_state,
            generated_targets,
            targets: raw
                .targets
                .into_iter()
                .map(|(id, t)| (id, t.endpoints))
                .collect(),
            routes: raw.routes,
            keys: raw
                .keys
                .into_iter()
                .map(|(id, key)| {
                    let key = validate::key(&id, key, &actors)?;
                    Ok((id, key))
                })
                .collect::<Result<_, ConfigError>>()?,
            profiles,
            actors,
            overrides: OverridesConfig::from(&raw.overrides),
            metrics,
            admin,
            ledger: raw.ledger.map(|l| l.path),
            select: raw.select,
            aliases: raw.aliases,
            model_aliases: raw.model_aliases,
            health: HealthConfig::from(&raw.health),
            budget: BudgetConfig {
                restricted_at: raw.budget.restricted_at,
                restricted_max_output_price: raw.budget.restricted_max_output_price,
            },
        })
    }

    /// Whether any endpoint declares a context window or a per-request cap, so the gateway must
    /// estimate prompt sizes even when no selector rule needs it (ADR 0019).
    pub fn declares_context_windows(&self) -> bool {
        self.targets.values().flatten().any(|endpoint| {
            endpoint.context_window.is_some() || endpoint.max_request_tokens.is_some()
        })
    }

    /// The real route or target a requested name stands for: an alias resolves to its target and
    /// anything else comes back unchanged. With `model_aliases` off every name comes back unchanged
    /// (ADR 0033).
    pub fn resolve_model<'a>(&'a self, requested: &'a str) -> &'a str {
        if !self.model_aliases {
            return requested;
        }
        self.aliases
            .get(requested)
            .map_or(requested, |alias| alias.model.as_str())
    }

    /// The aliases clients may request and `/v1/models` lists (none when `model_aliases` is off).
    pub fn listed_aliases(&self) -> impl Iterator<Item = (&str, &ModelAlias)> {
        self.aliases
            .iter()
            .filter(|_| self.model_aliases)
            .map(|(id, alias)| (id.as_str(), alias))
    }

    /// Route and target names clients may request, routes first.
    pub fn model_names(&self) -> Vec<&str> {
        self.routes
            .keys()
            .chain(self.targets.keys())
            .map(String::as_str)
            .collect()
    }
}
