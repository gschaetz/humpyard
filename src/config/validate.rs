//! Cross-field validation of a parsed configuration: references, duplicates, budgets, headers.

use std::collections::BTreeMap;

use std::net::SocketAddr;

use super::schema::{
    Endpoint, RawAdmin, RawConfig, RawKey, RawMetrics, RawProvider, RouteSpec, TailSpec,
};
use super::{
    AdminConfig, AdminCredential, AdminScope, ConfigError, KeyConfig, Limits, MetricsConfig,
};

/// Parses `sha256:<64 hex>` (the prefix is optional).
pub(super) fn parse_hash(id: &str, text: &str) -> Result<[u8; 32], ConfigError> {
    parse_hash_at(&format!("keys.{id}.sha256"), text)
}

/// Like [`parse_hash`], naming the config field in the error.
pub(super) fn parse_hash_at(field: &str, text: &str) -> Result<[u8; 32], ConfigError> {
    let hex_part = text.strip_prefix("sha256:").unwrap_or(text);
    let bytes = hex::decode(hex_part)
        .ok()
        .and_then(|b| <[u8; 32]>::try_from(b).ok());
    bytes.ok_or_else(|| {
        invalid(format!(
            "{field} must be `sha256:` followed by 64 hex digits"
        ))
    })
}

/// Checks the `[metrics]` block and parses its credential.
pub(super) fn metrics(
    raw: &RawMetrics,
    main_listen: SocketAddr,
    keys: &BTreeMap<String, RawKey>,
) -> Result<MetricsConfig, ConfigError> {
    if !(1..=1000).contains(&raw.key_label_limit) {
        return Err(invalid("metrics.key_label_limit must be 1 to 1000"));
    }
    let credential = raw
        .bearer_sha256
        .as_deref()
        .map(|text| parse_hash_at("metrics.bearer_sha256", text))
        .transpose()?;
    if raw.enabled {
        if raw.listen == Some(main_listen) {
            return Err(invalid(
                "metrics.listen must differ from listen; leave it out to serve /metrics on the main listener",
            ));
        }
        if raw.listen.is_none() && credential.is_none() {
            return Err(invalid(
                "metrics on the main listener need metrics.bearer_sha256 (a credential only /metrics accepts); \
                 or set metrics.listen to a separate address",
            ));
        }
    }
    if let Some(hash) = credential {
        for (id, key) in keys {
            if parse_hash(id, &key.sha256)? == hash {
                return Err(invalid(format!(
                    "metrics.bearer_sha256 must not be the key `{id}`; the metrics credential is separate from every virtual key"
                )));
            }
        }
    }
    Ok(MetricsConfig {
        enabled: raw.enabled,
        listen: raw.listen,
        credential_sha256: credential,
        key_labels: raw.key_labels,
        key_label_limit: raw.key_label_limit,
    })
}

/// Builds a key from its raw settings, checking the hash and the rate and concurrency limits. `actors` has already
/// been checked, so the key's actor exists.
pub(super) fn key(
    id: &str,
    key: RawKey,
    actors: &BTreeMap<String, super::ActorConfig>,
) -> Result<KeyConfig, ConfigError> {
    let owner = super::actors::owner_of(actors, key.actor.as_deref());
    Ok(KeyConfig {
        sha256: parse_hash(id, &key.sha256)?,
        allowed_routes: key.allowed_routes,
        over_budget: key.over_budget.unwrap_or_default(),
        profile: key.profile,
        actor: key.actor,
        owner,
        max_request_usd: key.max_request_usd,
        max_requests_per_minute: key_limit(
            &format!("keys.{id}"),
            "max_requests_per_minute",
            key.max_requests_per_minute.as_ref(),
            MAX_REQUESTS_PER_MINUTE,
        )?,
        max_concurrent: key_limit(
            &format!("keys.{id}"),
            "max_concurrent",
            key.max_concurrent.as_ref(),
            u32::MAX.into(),
        )?,
        read_config: key.read_config,
        manage_overrides: key.manage_overrides,
        limits: Limits {
            daily_usd: key.daily_usd,
            monthly_usd: key.monthly_usd,
            daily_tokens: key.daily_tokens,
            monthly_tokens: key.monthly_tokens,
        },
    })
}

/// The most a key may be admitted per minute; the limiter keeps one timestamp per admission.
pub(super) const MAX_REQUESTS_PER_MINUTE: i64 = 100_000;

/// Checks an optional rate or concurrency limit of `owner` (`keys.<id>` or `profiles.<id>`): a positive
/// integer, at most `max`.
pub(super) fn key_limit(
    owner: &str,
    field: &str,
    value: Option<&toml::Value>,
    max: i64,
) -> Result<Option<u32>, ConfigError> {
    let Some(v) = value else { return Ok(None) };
    v.as_integer()
        .and_then(|n| u32::try_from(n).ok())
        .filter(|n| (1..=max).contains(&i64::from(*n)))
        .map(Some)
        .ok_or_else(|| {
            invalid(format!(
                "{owner}.{field} must be a whole number from 1 to {max}"
            ))
        })
}

/// The longest admin credential id; ids appear in audit rows and in URLs.
const MAX_ADMIN_ID: usize = 64;

/// Checks the `[admin]` block and parses its credentials (ADR 0027). A secret may never be reused as another
/// kind of credential, so a leaked client key or metrics credential cannot open the admin API.
pub(super) fn admin(
    raw: &RawAdmin,
    main_listen: SocketAddr,
    metrics: &MetricsConfig,
    keys: &BTreeMap<String, RawKey>,
) -> Result<AdminConfig, ConfigError> {
    if raw.credentials.is_empty() {
        if raw.allow_config_writes {
            return Err(invalid(
                "admin.allow_config_writes needs at least one [admin.credentials.<id>] with the `config_write` scope",
            ));
        }
        if raw.listen.is_some() {
            return Err(invalid(
                "admin.listen needs at least one [admin.credentials.<id>]; without one the admin API is off",
            ));
        }
        return Ok(AdminConfig::default());
    }
    if raw.listen == Some(main_listen) {
        return Err(invalid(
            "admin.listen must differ from listen; leave it out to serve /admin/v1 on the main listener",
        ));
    }
    if raw.listen.is_some() && raw.listen == metrics.listen {
        return Err(invalid("admin.listen must differ from metrics.listen"));
    }
    let mut client_hashes = Vec::new();
    for (id, key) in keys {
        client_hashes.push((id.as_str(), parse_hash(id, &key.sha256)?));
    }
    let mut credentials: BTreeMap<String, AdminCredential> = BTreeMap::new();
    for (id, credential) in &raw.credentials {
        let field = format!("admin.credentials.{id}");
        if id.is_empty()
            || id.len() > MAX_ADMIN_ID
            || !id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        {
            return Err(invalid(format!(
                "{field}: an id is 1 to {MAX_ADMIN_ID} letters, digits, `-`, `_` or `.`"
            )));
        }
        let sha256 = parse_hash_at(&format!("{field}.sha256"), &credential.sha256)?;
        let mut scopes = std::collections::BTreeSet::new();
        for name in &credential.scopes {
            let scope = AdminScope::parse(name).ok_or_else(|| {
                invalid(format!(
                    "{field}.scopes: unknown scope `{name}`; the scopes are `read`, `overrides`, `credentials`, `config` and `config_write`"
                ))
            })?;
            if !scopes.insert(scope) {
                return Err(invalid(format!("{field}.scopes lists `{name}` twice")));
            }
        }
        if scopes.is_empty() {
            return Err(invalid(format!("{field}.scopes needs at least one scope")));
        }
        if let Some((other, _)) = client_hashes.iter().find(|(_, hash)| *hash == sha256) {
            return Err(invalid(format!(
                "{field} must not be the key `{other}`; an admin credential is separate from every virtual key"
            )));
        }
        if metrics.credential_sha256 == Some(sha256) {
            return Err(invalid(format!(
                "{field} must not be the metrics credential; each credential has one purpose"
            )));
        }
        if let Some((other, _)) = credentials.iter().find(|(_, c)| c.sha256 == sha256) {
            return Err(invalid(format!(
                "{field} has the same hash as admin credential `{other}`"
            )));
        }
        let expires_ms = credential
            .expires
            .as_ref()
            .map(|at| expiry_ms(&field, at))
            .transpose()?;
        credentials.insert(
            id.clone(),
            AdminCredential {
                sha256,
                scopes,
                expires_ms,
            },
        );
    }
    Ok(AdminConfig {
        listen: raw.listen,
        allow_config_writes: raw.allow_config_writes,
        credentials,
    })
}

/// A TOML datetime as Unix milliseconds. It needs a date, a time and an offset, so a credential never
/// expires at a moment that depends on the server's time zone.
fn expiry_ms(field: &str, at: &toml::value::Datetime) -> Result<i64, ConfigError> {
    let bad = || {
        invalid(format!(
            "{field}.expires must be a full UTC or offset datetime such as 2027-01-01T00:00:00Z"
        ))
    };
    let (Some(date), Some(clock), Some(offset)) = (at.date, at.time, at.offset) else {
        return Err(bad());
    };
    let date = time::Month::try_from(date.month)
        .ok()
        .and_then(|month| {
            time::Date::from_calendar_date(i32::from(date.year), month, date.day).ok()
        })
        .ok_or_else(bad)?;
    let clock = time::Time::from_hms_nano(
        clock.hour,
        clock.minute,
        clock.second.unwrap_or(0),
        clock.nanosecond.unwrap_or(0),
    )
    .map_err(|_| bad())?;
    let offset = match offset {
        toml::value::Offset::Z => time::UtcOffset::UTC,
        toml::value::Offset::Custom { minutes } => {
            time::UtcOffset::from_whole_seconds(i32::from(minutes) * 60).map_err(|_| bad())?
        }
    };
    let nanos = time::PrimitiveDateTime::new(date, clock)
        .assume_offset(offset)
        .unix_timestamp_nanos();
    i64::try_from(nanos.div_euclid(1_000_000)).map_err(|_| bad())
}

pub(super) fn invalid(message: impl Into<String>) -> ConfigError {
    ConfigError::Invalid(message.into())
}

/// The protocol an endpoint speaks upstream. The fields a request default may name belong to it (ADR 0038): an
/// Anthropic body has no effort field and does not take the other sampling fields, so a native Anthropic upstream will
/// declare its own list rather than inherit this one.
#[derive(Clone, Copy)]
enum UpstreamProtocol {
    OpenAiChat,
}

/// Every endpoint is OpenAI-compatible today.
fn upstream_protocol(_endpoint: &Endpoint) -> UpstreamProtocol {
    UpstreamProtocol::OpenAiChat
}

/// The names `request_defaults` accepts for the `OpenAI` chat protocol, in the order the refusal lists them.
const OPENAI_CHAT_DEFAULTS: [&str; 7] = [
    "reasoning_effort",
    "temperature",
    "top_p",
    "top_k",
    "min_p",
    "presence_penalty",
    "frequency_penalty",
];

/// Why `value` is not a valid default for `name` on an `OpenAI` chat endpoint, or `None` when it is.
fn openai_chat_default_problem(name: &str, value: &serde_json::Value) -> Option<String> {
    let in_range = |low: f64, high: f64| match value.as_f64() {
        Some(n) if (low..=high).contains(&n) => None,
        Some(_) => Some(format!("must be from {low} to {high}")),
        None => Some(format!("must be a number from {low} to {high}")),
    };
    match name {
        "reasoning_effort" => match value.as_str() {
            Some(text) if !text.is_empty() => None,
            _ => Some("must be a non-empty string".to_string()),
        },
        "temperature" => in_range(0.0, 2.0),
        "top_p" | "min_p" => in_range(0.0, 1.0),
        "presence_penalty" | "frequency_penalty" => in_range(-2.0, 2.0),
        "top_k" => match value.as_u64() {
            Some(n) if n >= 1 => None,
            _ => Some("must be a whole number of at least 1".to_string()),
        },
        _ => Some(format!(
            "is not a field that can be defaulted; the allowed fields are {}",
            OPENAI_CHAT_DEFAULTS.join(", ")
        )),
    }
}

/// Refuses an endpoint's `request_defaults` that names a field its protocol does not allow, or gives one a value of
/// the wrong type or outside its range. The message names the target, the endpoint and the field.
fn validate_request_defaults(target: &str, endpoint: &Endpoint) -> Result<(), ConfigError> {
    for (name, value) in &endpoint.request_defaults {
        let problem = match upstream_protocol(endpoint) {
            UpstreamProtocol::OpenAiChat => openai_chat_default_problem(name, value),
        };
        if let Some(problem) = problem {
            return Err(invalid(format!(
                "target `{target}`: endpoint {}/{} request_defaults.{name} {problem}",
                endpoint.provider, endpoint.model
            )));
        }
    }
    Ok(())
}

/// A key definition must carry only a hash; any field that looks like the key itself is an error
/// that names the key id.
pub(super) fn reject_plaintext_keys(text: &str) -> Result<(), ConfigError> {
    let Ok(table) = text.parse::<toml::Table>() else {
        return Ok(()); // the typed parse reports the syntax error
    };
    if let Some(credentials) = table
        .get("admin")
        .and_then(toml::Value::as_table)
        .and_then(|admin| admin.get("credentials"))
        .and_then(toml::Value::as_table)
    {
        for (id, credential) in credentials {
            let Some(fields) = credential.as_table() else {
                continue;
            };
            for field in ["key", "api_key", "secret", "token", "plaintext", "password"] {
                if fields.contains_key(field) {
                    return Err(invalid(format!(
                        "admin.credentials.{id}: plaintext secrets are not allowed; set `sha256` to the hash printed by `keygen`"
                    )));
                }
            }
        }
    }
    let Some(keys) = table.get("keys").and_then(toml::Value::as_table) else {
        return Ok(());
    };
    for (id, key) in keys {
        let Some(fields) = key.as_table() else {
            continue;
        };
        for field in ["key", "api_key", "secret", "token", "plaintext"] {
            if fields.contains_key(field) {
                return Err(invalid(format!(
                    "keys.{id}: plaintext keys are not allowed; set `sha256` to the hash printed by `keygen`"
                )));
            }
        }
    }
    Ok(())
}

pub(super) fn validate(raw: &RawConfig) -> Result<(), ConfigError> {
    if raw.shutdown_grace_secs > 3600 {
        return Err(invalid("shutdown_grace_secs must be between 0 and 3600"));
    }
    if raw.reload_poll_secs > 3600 {
        return Err(invalid("reload_poll_secs must be between 0 and 3600"));
    }
    if !(1..=3600).contains(&raw.quota_poll_secs) {
        return Err(invalid("quota_poll_secs must be between 1 and 3600"));
    }
    if raw.quota_stale_secs < raw.quota_poll_secs || raw.quota_stale_secs > 86_400 {
        return Err(invalid(
            "quota_stale_secs must be at least quota_poll_secs and at most 86400",
        ));
    }
    if !(1..=604_800).contains(&raw.overrides.max_secs) {
        return Err(invalid(
            "overrides.max_secs must be between 1 and 604800 (seven days)",
        ));
    }
    if !(1..=raw.overrides.max_secs).contains(&raw.overrides.default_secs) {
        return Err(invalid(
            "overrides.default_secs must be at least 1 and not above overrides.max_secs",
        ));
    }
    if raw.decision_retention_days > 3650 {
        return Err(invalid(
            "decision_retention_days must be between 0 and 3650",
        ));
    }
    if raw.providers.is_empty() {
        return Err(invalid("at least one provider is required"));
    }
    if raw.targets.is_empty() {
        return Err(invalid("at least one target is required"));
    }
    for (name, provider) in &raw.providers {
        validate_provider_name(name)?;
        validate_headers(name, &provider.headers)?;
        validate_request_adaptation(name, provider)?;
        if let Some(source) = &provider.quota_source {
            validate_quota_source(name, source, &provider.base_url)?;
        }
        if let Some(spec) = &provider.price_source
            && parse_price_source(spec).is_none()
        {
            return Err(invalid(format!(
                "providers.{name}.price_source: `{spec}` is not a known price source; the available source is `models-dev:<provider id>`"
            )));
        }
    }
    validate_budgets(raw)?;
    validate_health(raw)?;
    validate_selectors(raw)?;
    validate_classes(raw)?;
    for (id, target) in &raw.targets {
        if target.endpoints.is_empty() {
            return Err(invalid(format!("target `{id}` has no endpoints")));
        }
        for endpoint in &target.endpoints {
            if endpoint.context_window == Some(0) {
                return Err(invalid(format!(
                    "target `{id}`: context_window must be at least 1 token"
                )));
            }
            if let (Some(cap), Some(window)) =
                (endpoint.max_request_tokens, endpoint.context_window)
                && cap > window
            {
                return Err(invalid(format!(
                    "target `{id}`: endpoint {}/{} max_request_tokens ({cap}) is more than its context_window ({window})",
                    endpoint.provider, endpoint.model
                )));
            }
            if !raw.providers.contains_key(&endpoint.provider) {
                return Err(invalid(format!(
                    "target `{id}` names unknown provider `{}`",
                    endpoint.provider
                )));
            }
            validate_request_defaults(id, endpoint)?;
        }
    }
    for (id, route) in &raw.routes {
        if raw.targets.contains_key(id) {
            return Err(invalid(format!(
                "`{id}` is defined as both a route and a target"
            )));
        }
        for name in route.target_refs() {
            if !raw.targets.contains_key(name) {
                return Err(invalid(format!(
                    "route `{id}` names unknown target `{name}`"
                )));
            }
        }
        validate_route(id, route)?;
        validate_strict(id, route, raw)?;
    }
    validate_aliases(raw)
}

/// An alias id: 1 to 64 lowercase letters, digits, `.`, `_` or `-`.
fn valid_alias_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id.bytes().all(|b| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-')
        })
}

/// `[aliases.<id>]` (ADR 0033): a well-formed id that collides with nothing, naming a route or
/// target (never another alias), with bounded labels. Checked whether or not `model_aliases` is on,
/// so switching it on later cannot fail a reload.
fn validate_aliases(raw: &RawConfig) -> Result<(), ConfigError> {
    for (id, alias) in &raw.aliases {
        if !valid_alias_id(id) {
            return Err(invalid(format!(
                "aliases.{id}: an alias id is 1 to 64 lowercase letters, digits, `.`, `_` or `-`"
            )));
        }
        if raw.routes.contains_key(id) || raw.targets.contains_key(id) {
            return Err(invalid(format!(
                "aliases.{id}: `{id}` is already a route or target name"
            )));
        }
        if !raw.routes.contains_key(&alias.model) && !raw.targets.contains_key(&alias.model) {
            let mut known: Vec<&str> = raw
                .routes
                .keys()
                .chain(raw.targets.keys())
                .map(String::as_str)
                .collect();
            known.sort_unstable();
            return Err(invalid(format!(
                "aliases.{id}.model names unknown route or target `{}`; the names that exist are {}",
                alias.model,
                known.join(", ")
            )));
        }
        for (field, text, max) in [
            ("display_name", &alias.display_name, 64),
            ("description", &alias.description, 256),
        ] {
            if let Some(text) = text
                && (text.chars().count() > max || text.chars().any(char::is_control))
            {
                return Err(invalid(format!(
                    "aliases.{id}.{field} must be at most {max} characters with no control characters"
                )));
            }
        }
    }
    Ok(())
}

/// Headers that carry credentials: a rule can neither match on them nor leak them into routing.
pub const CREDENTIAL_HEADERS: [&str; 5] = [
    "authorization",
    "x-api-key",
    "cookie",
    "set-cookie",
    "proxy-authorization",
];

/// A class label: 1 to 32 lowercase letters, digits, `-` or `_`.
fn valid_class(class: &str) -> bool {
    !class.is_empty()
        && class.len() <= 32
        && class
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
}

pub(super) fn validate_classes(raw: &RawConfig) -> Result<(), ConfigError> {
    for (id, target) in &raw.targets {
        if let Some(class) = &target.class
            && !valid_class(class)
        {
            return Err(invalid(format!(
                "target `{id}`: class `{class}` must be 1 to 32 lowercase letters, digits, - or _ (for example private, public, paid)"
            )));
        }
    }
    Ok(())
}

/// A strict route (`allowed_classes`, ADR 0017) fails closed at load: every class is a valid
/// label, every target it mentions has a class (an unclassed target would be excluded silently),
/// and at least one target is allowed, so the route can serve.
fn validate_strict(id: &str, route: &RouteSpec, raw: &RawConfig) -> Result<(), ConfigError> {
    let Some(allowed) = route.allowed_classes() else {
        return Ok(());
    };
    if allowed.is_empty() {
        return Err(invalid(format!(
            "route `{id}`: allowed_classes must list at least one class"
        )));
    }
    if let Some(bad) = allowed.iter().find(|c| !valid_class(c)) {
        return Err(invalid(format!(
            "route `{id}`: allowed class `{bad}` must be 1 to 32 lowercase letters, digits, - or _"
        )));
    }
    if let Some(tail) = route.tail() {
        for name in &tail.targets {
            let class = raw.targets.get(name).and_then(|t| t.class.as_deref());
            if !class.is_some_and(|c| allowed.iter().any(|a| a == c)) {
                return Err(invalid(format!(
                    "route `{id}`: `then` target `{name}` is not of an allowed class ({}); a tail the route forbids could never be reached",
                    allowed.join(", ")
                )));
            }
        }
    }
    let mut any_allowed = false;
    for name in route.target_refs() {
        match raw.targets.get(name).and_then(|t| t.class.as_deref()) {
            None => {
                return Err(invalid(format!(
                    "route `{id}` sets allowed_classes but target `{name}` has no class; give it one so the route cannot silently drop or use it"
                )));
            }
            Some(class) => any_allowed |= allowed.iter().any(|a| a == class),
        }
    }
    if !any_allowed {
        return Err(invalid(format!(
            "route `{id}`: none of its targets has an allowed class ({}), so it could never serve",
            allowed.join(", ")
        )));
    }
    Ok(())
}

pub(super) fn validate_selectors(raw: &RawConfig) -> Result<(), ConfigError> {
    let mut names = std::collections::BTreeSet::new();
    let mut catch_all_seen: Option<String> = None;
    for (index, rule) in raw.select.iter().enumerate() {
        let label = rule
            .name
            .clone()
            .unwrap_or_else(|| format!("select[{index}]"));
        if !names.insert(label.clone()) {
            return Err(invalid(format!("selector name `{label}` is used twice")));
        }
        if !raw.routes.contains_key(&rule.route) && !raw.targets.contains_key(&rule.route) {
            return Err(invalid(format!(
                "selector `{label}` names unknown route `{}`",
                rule.route
            )));
        }
        if let Some(earlier) = &catch_all_seen {
            return Err(invalid(format!(
                "selector `{label}` can never match: the catch-all `{earlier}` before it matches everything"
            )));
        }
        if let Some(range) = rule.when.prompt_tokens {
            match (range.min, range.max) {
                (None, None) => {
                    return Err(invalid(format!(
                        "selector `{label}`: prompt_tokens needs a `min` or a `max`"
                    )));
                }
                (Some(min), Some(max)) if min > max => {
                    return Err(invalid(format!(
                        "selector `{label}`: prompt_tokens min {min} is above max {max}"
                    )));
                }
                _ => {}
            }
        }
        for name in rule.when.header.keys() {
            let lower = name.to_ascii_lowercase();
            if CREDENTIAL_HEADERS.contains(&lower.as_str()) {
                return Err(invalid(format!(
                    "selector `{label}` cannot match the credential header `{name}`"
                )));
            }
            if http::HeaderName::from_bytes(name.as_bytes()).is_err() {
                return Err(invalid(format!(
                    "selector `{label}` has an invalid header name `{name}`"
                )));
            }
        }
        for name in rule.when.tag.keys() {
            if name.is_empty()
                || !name
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            {
                return Err(invalid(format!(
                    "selector `{label}` has an invalid tag name `{name}` (letters, digits, - and _)"
                )));
            }
        }
        if rule.when.is_catch_all() {
            catch_all_seen = Some(label);
        }
    }
    Ok(())
}

/// One day: far beyond any useful cooldown, small enough that doubling can never overflow.
const MAX_COOLDOWN_SECS: u64 = 86_400;

/// Settings for model discovery (ADR 0022): the provider opt-ins and the `[discovery]` section. Runs before
/// the generated targets are merged, so a hand-written target named like a generated one is caught here
/// instead of silently disabling the generated file.
pub(super) fn discovery(raw: &RawConfig) -> Result<(), ConfigError> {
    for (name, provider) in &raw.providers {
        let Some(spec) = &provider.discover else {
            continue;
        };
        if provider.price_source.is_none() {
            return Err(invalid(format!(
                "providers.{name}.discover needs `price_source` (it names the models.dev provider discovery reads)"
            )));
        }
        super::pools::validate_strengths(&format!("providers.{name}.discover"), &spec.strengths)?;
    }
    let settings = &raw.discovery;
    if settings.enabled && settings.file.is_none() {
        return Err(invalid(
            "discovery.enabled needs `file`: the generated targets file `serve` reads and `models sync` writes",
        ));
    }
    if settings.class.trim().is_empty() || settings.class.len() > 32 {
        return Err(invalid("discovery.class must be 1 to 32 characters"));
    }
    if settings.max_added_per_run == 0 {
        return Err(invalid("discovery.max_added_per_run must be at least 1"));
    }
    if !(0.0..=1.0).contains(&settings.max_removed_fraction) {
        return Err(invalid(
            "discovery.max_removed_fraction must be between 0 and 1",
        ));
    }
    for id in &settings.exclude {
        let provider = id.split_once('/').map(|(provider, _)| provider);
        if !provider.is_some_and(|p| raw.providers.contains_key(p)) {
            return Err(invalid(format!(
                "discovery.exclude: `{id}` must be `<provider>/<model>` with a configured provider"
            )));
        }
    }
    if settings.file.is_some() {
        let prefix = super::discovered::PREFIX;
        if let Some(name) = raw.targets.keys().find(|n| n.starts_with(prefix)) {
            return Err(invalid(format!(
                "target `{name}`: names starting with `{prefix}` are reserved for generated targets when [discovery] file is set"
            )));
        }
    }
    Ok(())
}

pub(super) fn validate_health(raw: &RawConfig) -> Result<(), ConfigError> {
    let health = &raw.health;
    if health.failure_threshold == 0 {
        return Ok(()); // disabled: the cooldowns are unused
    }
    if health.cooldown_secs == 0 || health.cooldown_secs > MAX_COOLDOWN_SECS {
        return Err(invalid("health.cooldown_secs must be between 1 and 86400"));
    }
    if health.max_cooldown_secs < health.cooldown_secs
        || health.max_cooldown_secs > MAX_COOLDOWN_SECS
    {
        return Err(invalid(
            "health.max_cooldown_secs must be between cooldown_secs and 86400",
        ));
    }
    if health.max_retry_after_secs == 0 || health.max_retry_after_secs > MAX_COOLDOWN_SECS {
        return Err(invalid(
            "health.max_retry_after_secs must be between 1 and 86400",
        ));
    }
    Ok(())
}

pub(super) fn validate_budgets(raw: &RawConfig) -> Result<(), ConfigError> {
    let finite_non_negative = |v: f64| v.is_finite() && v >= 0.0;
    if !(0.0..=1.0).contains(&raw.budget.restricted_at) {
        return Err(invalid("budget.restricted_at must be between 0 and 1"));
    }
    if raw
        .budget
        .restricted_max_output_price
        .is_some_and(|p| !finite_non_negative(p))
    {
        return Err(invalid(
            "budget.restricted_max_output_price must not be negative",
        ));
    }
    for (id, target) in &raw.targets {
        for endpoint in &target.endpoints {
            if let Some(price) = &endpoint.price {
                let tier_rates = price
                    .tiers
                    .iter()
                    .flat_map(|t| [Some(t.input), Some(t.output), t.cached_input]);
                let valid = [Some(price.input), Some(price.output), price.cached_input]
                    .into_iter()
                    .chain(tier_rates)
                    .flatten()
                    .all(finite_non_negative);
                if !valid {
                    return Err(invalid(format!(
                        "target `{id}`: endpoint prices must not be negative"
                    )));
                }
                let mut previous = 0;
                for tier in &price.tiers {
                    if tier.above_tokens <= previous {
                        return Err(invalid(format!(
                            "target `{id}`: price tiers need `above_tokens` above 0 and in increasing order"
                        )));
                    }
                    previous = tier.above_tokens;
                }
            }
        }
    }
    let mut hashes: Vec<[u8; 32]> = Vec::new();
    let mut has_limits = false;
    let mut has_usd = false;
    for (id, key) in &raw.keys {
        for (field, value) in [
            ("daily_usd", key.daily_usd),
            ("monthly_usd", key.monthly_usd),
        ] {
            if let Some(v) = value {
                if !finite_non_negative(v) {
                    return Err(invalid(format!("keys.{id}.{field} must not be negative")));
                }
                has_usd = true;
            }
        }
        if let Some(v) = key.max_request_usd {
            if !(v.is_finite() && v > 0.0) {
                return Err(invalid(format!(
                    "keys.{id}.max_request_usd must be a positive number of dollars"
                )));
            }
            has_usd = true;
        }
        has_limits |= key.daily_usd.is_some()
            || key.monthly_usd.is_some()
            || key.daily_tokens.is_some()
            || key.monthly_tokens.is_some();
        let hash = parse_hash(id, &key.sha256)?;
        if hashes.contains(&hash) {
            return Err(invalid(format!("keys.{id}: duplicate key hash")));
        }
        hashes.push(hash);
        for route in key.allowed_routes.iter().flatten() {
            if !raw.targets.contains_key(route) && !raw.routes.contains_key(route) {
                return Err(invalid(format!(
                    "keys.{id}.allowed_routes names unknown route or target `{route}`"
                )));
            }
        }
    }
    if has_limits && raw.ledger.is_none() {
        return Err(invalid(
            "budgets need a ledger: add a `[ledger]` section with a `path`",
        ));
    }
    if has_usd {
        for (id, target) in &raw.targets {
            for endpoint in &target.endpoints {
                if endpoint.price.is_none() {
                    return Err(invalid(format!(
                        "target `{id}`: endpoint {}/{} needs a `price` because a key has a USD budget or a per-request ceiling (use 0 for free)",
                        endpoint.provider, endpoint.model
                    )));
                }
            }
        }
    }
    Ok(())
}

/// The quota sources the gateway can poll while serving.
pub const QUOTA_SOURCES: [&str; 1] = ["opencode-go"];

/// A quota source must be known, and its provider must be reachable over https (plain http only
/// to a loopback host, so tests can serve a fixture): the provider's key goes with every poll.
fn validate_quota_source(provider: &str, source: &str, base_url: &str) -> Result<(), ConfigError> {
    if !QUOTA_SOURCES.contains(&source) {
        return Err(invalid(format!(
            "providers.{provider}.quota_source: `{source}` is not a known quota source; the available source is `opencode-go`"
        )));
    }
    let parsed = reqwest::Url::parse(base_url)
        .map_err(|e| invalid(format!("providers.{provider}.base_url is not a URL: {e}")))?;
    let loopback = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if parsed.scheme() == "https" || (parsed.scheme() == "http" && loopback) {
        Ok(())
    } else {
        Err(invalid(format!(
            "providers.{provider}: a quota_source needs an https base_url, because the provider's key is sent with every poll"
        )))
    }
}

/// The kinds of price source `humpyard prices` can read.
const PRICE_SOURCE_KINDS: [&str; 1] = ["models-dev"];

/// Splits a price source such as `models-dev:opencode-go` into its kind and the source's own
/// provider id; `None` when the kind is unknown or the id is empty.
pub fn parse_price_source(spec: &str) -> Option<(&str, &str)> {
    spec.split_once(':')
        .filter(|(kind, id)| PRICE_SOURCE_KINDS.contains(kind) && !id.is_empty())
}

/// A provider may not be named `reference`, so `reference/<name>` always means a built-in reference price (ADR 0040).
fn validate_provider_name(name: &str) -> Result<(), ConfigError> {
    if name == "reference" {
        return Err(invalid(
            "providers.reference: `reference` is reserved for the built-in reference prices (`baseline=reference/<name>`); name the provider something else",
        ));
    }
    Ok(())
}

/// Headers must be valid HTTP and must not carry credentials: keys come from `api_key_env`.
/// The provider settings that change the request sent to it: `drop_fields` and `tool_call_extra_content`.
fn validate_request_adaptation(name: &str, provider: &RawProvider) -> Result<(), ConfigError> {
    if provider
        .tool_call_extra_content
        .as_ref()
        .is_some_and(|content| !content.is_object())
    {
        return Err(invalid(format!(
            "providers.{name}.tool_call_extra_content: must be a table"
        )));
    }
    if provider.drop_fields.iter().any(String::is_empty) {
        return Err(invalid(format!(
            "providers.{name}.drop_fields: a field name must not be empty"
        )));
    }
    Ok(())
}

pub(super) fn validate_headers(
    provider: &str,
    headers: &BTreeMap<String, String>,
) -> Result<(), ConfigError> {
    const AUTH_HEADERS: [&str; 3] = ["authorization", "x-api-key", "proxy-authorization"];
    for (name, value) in headers {
        if http::HeaderName::from_bytes(name.as_bytes()).is_err()
            || http::HeaderValue::from_str(value).is_err()
        {
            return Err(invalid(format!(
                "providers.{provider}.headers: `{name}` is not a valid HTTP header"
            )));
        }
        if AUTH_HEADERS.contains(&name.to_ascii_lowercase().as_str()) {
            return Err(invalid(format!(
                "providers.{provider}.headers: `{name}` would override authentication; use `api_key_env`"
            )));
        }
    }
    Ok(())
}

/// A pool route's tail: only on a pool, at least one target, none of them a pool member or listed twice.
fn validate_tail(
    id: &str,
    tail: &TailSpec,
    members: &[String],
    is_pool: bool,
) -> Result<(), ConfigError> {
    if !is_pool {
        return Err(invalid(format!(
            "route `{id}`: `then` is only for a pool route (one with `pool = {{ ... }}`)"
        )));
    }
    if tail.targets.is_empty() {
        return Err(invalid(format!(
            "route `{id}`: `then.targets` must not be empty"
        )));
    }
    if tail.on.as_ref().is_some_and(Vec::is_empty) {
        return Err(invalid(format!(
            "route `{id}`: `then.on` must list at least one class, or be left out for overflow"
        )));
    }
    for (index, name) in tail.targets.iter().enumerate() {
        if members.contains(name) {
            return Err(invalid(format!(
                "route `{id}`: `then` target `{name}` is also a pool member"
            )));
        }
        if tail.targets[..index].contains(name) {
            return Err(invalid(format!(
                "route `{id}`: `then` target `{name}` is listed twice"
            )));
        }
    }
    Ok(())
}

pub(super) fn validate_route(id: &str, route: &RouteSpec) -> Result<(), ConfigError> {
    let non_empty = |label: &str, list: &[String]| {
        if list.is_empty() {
            Err(invalid(format!(
                "route `{id}`: `{label}` must not be empty"
            )))
        } else {
            Ok(())
        }
    };
    match route {
        RouteSpec::Passthrough { targets, .. } => non_empty("targets", targets),
        RouteSpec::Fastest {
            targets,
            pool,
            then,
            explore,
            min_samples,
            max_age_secs,
            quality_weight,
            latency_target_ms,
            unknown_quality,
            ..
        } => {
            non_empty("targets", targets)?;
            if let Some(tail) = then {
                validate_tail(id, tail, targets, pool.is_some())?;
            }
            if !(0.0..=1.0).contains(quality_weight) || !(0.0..=1.0).contains(unknown_quality) {
                return Err(invalid(format!(
                    "route `{id}`: `quality_weight` and `unknown_quality` must be between 0 and 1"
                )));
            }
            if *latency_target_ms == 0 {
                return Err(invalid(format!(
                    "route `{id}`: `latency_target_ms` must be at least 1"
                )));
            }
            if !(0.0..=1.0).contains(explore) {
                return Err(invalid(format!(
                    "route `{id}`: `explore` must be between 0 and 1"
                )));
            }
            if *min_samples == 0 || *max_age_secs == 0 {
                return Err(invalid(format!(
                    "route `{id}`: `min_samples` and `max_age_secs` must be at least 1"
                )));
            }
            Ok(())
        }
        RouteSpec::Random {
            targets, weights, ..
        } => {
            non_empty("targets", targets)?;
            match weights {
                Some(w) if w.len() != targets.len() => Err(invalid(format!(
                    "route `{id}`: `weights` must have one entry per target"
                ))),
                _ => Ok(()),
            }
        }
        RouteSpec::StageRouter {
            efficient,
            capable,
            confidence_threshold,
            ..
        } => {
            non_empty("efficient", efficient)?;
            non_empty("capable", capable)?;
            if !(0.0..=1.0).contains(confidence_threshold) {
                return Err(invalid(format!(
                    "route `{id}`: `confidence_threshold` must be between 0 and 1"
                )));
            }
            Ok(())
        }
        RouteSpec::LlmClassifier {
            efficient,
            capable,
            judge,
            base_threshold,
            threshold_step,
            confirmations,
            ..
        } => {
            non_empty("efficient", efficient)?;
            non_empty("capable", capable)?;
            non_empty("judge", judge)?;
            if !(0.0..=1.0).contains(base_threshold) || *threshold_step < 0.0 {
                return Err(invalid(format!(
                    "route `{id}`: `base_threshold` must be between 0 and 1 and `threshold_step` must not be negative"
                )));
            }
            if *confirmations == 0 {
                return Err(invalid(format!(
                    "route `{id}`: `confirmations` must be at least 1"
                )));
            }
            Ok(())
        }
    }
}
