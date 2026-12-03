//! Configuration tests: parsing, validation, budgets, keys and headers.

use super::*;

const VALID: &str = r#"
listen = "127.0.0.1:8080"

[providers.groq]
base_url = "https://api.example.com/v1/"
api_key_env = "GROQ_KEY"

[providers.local]
base_url = "http://localhost:11434/v1"
api_key_env = "LOCAL_KEY"
timeout_secs = 30

[targets.fast]
endpoints = [
  { provider = "groq", model = "llama-3.3-70b" },
  { provider = "local", model = "llama3.3" },
]

[targets.smart]
endpoints = [{ provider = "groq", model = "big-model" }]

[routes.auto]
type = "stage_router"
efficient = ["fast"]
capable = ["smart"]
"#;

fn env(name: &str) -> Option<String> {
    matches!(name, "GROQ_KEY" | "LOCAL_KEY").then(|| format!("secret-{name}"))
}

fn err(text: &str) -> String {
    Config::from_toml(text, env).unwrap_err().to_string()
}

#[test]
fn valid_config_loads() {
    let config = Config::from_toml(VALID, env).unwrap();
    assert_eq!(
        config.providers["groq"].base_url,
        "https://api.example.com/v1"
    );
    assert_eq!(config.providers["groq"].api_key, "secret-GROQ_KEY");
    assert_eq!(config.providers["groq"].timeout_secs, 120);
    assert_eq!(config.providers["groq"].max_retries, 1);
    assert_eq!(config.providers["local"].timeout_secs, 30);
    assert_eq!(config.targets["fast"].len(), 2);
    assert_eq!(config.targets["fast"][1].model, "llama3.3");
    assert!(matches!(
        config.routes["auto"],
        RouteSpec::StageRouter {
            mode: PickerMode::EfficientFirst,
            ..
        }
    ));
    assert_eq!(config.model_names(), ["auto", "fast", "smart"]);
}

#[test]
fn unknown_key_is_rejected() {
    assert!(err(&format!("bogus = 1\n{VALID}")).contains("bogus"));
}

#[test]
fn inline_key_is_rejected() {
    let text = VALID.replacen("api_key_env = \"GROQ_KEY\"", "api_key = \"sk-x\"", 1);
    assert!(err(&text).contains("inline `api_key`"));
}

#[test]
fn missing_env_var_names_provider_and_variable() {
    let message = Config::from_toml(VALID, |name| (name == "LOCAL_KEY").then(|| "k".into()))
        .unwrap_err()
        .to_string();
    assert!(
        message.contains("groq") && message.contains("GROQ_KEY"),
        "{message}"
    );
}

#[test]
fn unknown_provider_in_endpoint() {
    let text = VALID.replace("provider = \"local\"", "provider = \"nope\"");
    assert!(err(&text).contains("unknown provider `nope`"));
}

#[test]
fn unknown_target_in_route() {
    let text = VALID.replace("capable = [\"smart\"]", "capable = [\"ghost\"]");
    assert!(err(&text).contains("unknown target `ghost`"));
}

#[test]
fn route_and_target_sharing_a_name() {
    let text = VALID.replace("[routes.auto]", "[routes.fast]");
    assert!(err(&text).contains("both a route and a target"));
}

#[test]
fn duplicate_provider_names_are_rejected() {
    let text = format!("{VALID}\n[providers.groq]\nbase_url = \"x\"\napi_key_env = \"y\"\n");
    assert!(err(&text).contains("groq"));
}

#[test]
fn target_without_endpoints() {
    let text = VALID.replace(
        "endpoints = [{ provider = \"groq\", model = \"big-model\" }]",
        "endpoints = []",
    );
    assert!(err(&text).contains("no endpoints"));
}

#[test]
fn random_weights_must_match_targets() {
    let text = format!(
        "{VALID}\n[routes.split]\ntype = \"random\"\ntargets = [\"fast\", \"smart\"]\nweights = [1.0]\n"
    );
    assert!(err(&text).contains("weights"));
}

#[test]
fn confidence_threshold_range() {
    let text = VALID.replace(
        "capable = [\"smart\"]",
        "capable = [\"smart\"]\nconfidence_threshold = 1.5",
    );
    assert!(err(&text).contains("confidence_threshold"));
}

#[test]
fn every_route_type_parses() {
    let text = format!(
        r#"{VALID}
[routes.one]
type = "passthrough"
targets = ["fast"]
[routes.split]
type = "random"
targets = ["fast", "smart"]
weights = [0.7, 0.3]
seed = 7
[routes.judged]
type = "llm_classifier"
mode = "escalation"
efficient = ["fast"]
capable = ["smart"]
judge = ["fast"]
"#
    );
    let config = Config::from_toml(&text, env).unwrap();
    assert_eq!(config.routes.len(), 4);
}

#[test]
fn provider_headers_load() {
    let text = VALID.replacen(
        "api_key_env = \"GROQ_KEY\"",
        "api_key_env = \"GROQ_KEY\"\nheaders = { \"x-app\" = \"conductor\" }",
        1,
    );
    let config = Config::from_toml(&text, env).unwrap();
    assert_eq!(config.providers["groq"].headers["x-app"], "conductor");
    assert!(config.providers["local"].headers.is_empty());
}

#[test]
fn authentication_headers_are_rejected() {
    for name in ["authorization", "X-Api-Key"] {
        let text = VALID.replacen(
            "api_key_env = \"GROQ_KEY\"",
            &format!("api_key_env = \"GROQ_KEY\"\nheaders = {{ \"{name}\" = \"x\" }}"),
            1,
        );
        let message = err(&text);
        assert!(
            message.contains("groq") && message.contains(name),
            "{message}"
        );
    }
}

#[test]
fn invalid_header_names_are_rejected() {
    let text = VALID.replacen(
        "api_key_env = \"GROQ_KEY\"",
        "api_key_env = \"GROQ_KEY\"\nheaders = { \"bad name\" = \"x\" }",
        1,
    );
    let message = err(&text);
    assert!(
        message.contains("groq") && message.contains("bad name"),
        "{message}"
    );
}

const HASH_A: &str = "sha256:0000000000000000000000000000000000000000000000000000000000000001";
const HASH_B: &str = "sha256:0000000000000000000000000000000000000000000000000000000000000002";

/// VALID with every endpoint priced, a ledger, and the given extra TOML appended.
fn budgeted(extra: &str) -> String {
    let priced = VALID
        .replace(
            "{ provider = \"groq\", model = \"llama-3.3-70b\" }",
            "{ provider = \"groq\", model = \"llama-3.3-70b\", price = { input = 0.2, output = 0.8 } }",
        )
        .replace(
            "{ provider = \"local\", model = \"llama3.3\" }",
            "{ provider = \"local\", model = \"llama3.3\", price = { input = 0.0, output = 0.0 } }",
        )
        .replace(
            "[{ provider = \"groq\", model = \"big-model\" }]",
            "[{ provider = \"groq\", model = \"big-model\", price = { input = 3.0, output = 15.0, cached_input = 0.3 } }]",
        );
    format!("{priced}\n[ledger]\npath = \"humpyard.db\"\n{extra}")
}

#[test]
fn valid_budget_config_loads() {
    let text = budgeted(&format!(
        "[keys.alice]\nsha256 = \"{HASH_A}\"\nallowed_routes = [\"auto\"]\ndaily_usd = 5.0\nmonthly_tokens = 1000000\nover_budget = \"free_only\"\n[budget]\nrestricted_at = 0.9\nrestricted_max_output_price = 2.0\n"
    ));
    let config = Config::from_toml(&text, env).unwrap();
    let alice = &config.keys["alice"];
    assert_eq!(alice.sha256[31], 1);
    assert_eq!(alice.over_budget, OverBudget::FreeOnly);
    assert_eq!(alice.limits.daily_usd, Some(5.0));
    assert_eq!(alice.limits.monthly_tokens, Some(1_000_000));
    assert_eq!(config.ledger.as_deref(), Some(Path::new("humpyard.db")));
    assert_eq!(config.budget.restricted_at, 0.9);
    assert_eq!(
        config.targets["smart"][0]
            .price
            .as_ref()
            .unwrap()
            .cached_input,
        Some(0.3)
    );
}

#[test]
fn config_without_keys_is_open_with_defaults() {
    let config = Config::from_toml(VALID, env).unwrap();
    assert!(config.keys.is_empty() && config.ledger.is_none());
    assert_eq!(config.budget.restricted_at, 0.8);
}

#[test]
fn plaintext_key_is_rejected_naming_the_key() {
    for field in ["key", "api_key", "secret"] {
        let text = budgeted(&format!(
            "[keys.alice]\nsha256 = \"{HASH_A}\"\n{field} = \"sk-plain\"\n"
        ));
        let message = err(&text);
        assert!(
            message.contains("keys.alice") && message.contains("plaintext"),
            "{message}"
        );
    }
}

#[test]
fn malformed_or_duplicate_hashes_are_rejected() {
    let bad = budgeted("[keys.alice]\nsha256 = \"sha256:abc\"\n");
    assert!(err(&bad).contains("keys.alice.sha256"));
    let dup = budgeted(&format!(
        "[keys.alice]\nsha256 = \"{HASH_A}\"\n[keys.bob]\nsha256 = \"{HASH_A}\"\n"
    ));
    assert!(err(&dup).contains("duplicate"));
    let ok = budgeted(&format!(
        "[keys.alice]\nsha256 = \"{HASH_A}\"\n[keys.bob]\nsha256 = \"{HASH_B}\"\n"
    ));
    assert!(Config::from_toml(&ok, env).is_ok());
}

#[test]
fn budget_without_ledger_is_rejected() {
    let text = format!("{VALID}\n[keys.alice]\nsha256 = \"{HASH_A}\"\ndaily_tokens = 10\n");
    let message = err(&text);
    assert!(message.contains("ledger"), "{message}");
}

#[test]
fn key_without_limits_needs_no_ledger_or_prices() {
    let text = format!("{VALID}\n[keys.alice]\nsha256 = \"{HASH_A}\"\n");
    assert!(Config::from_toml(&text, env).is_ok());
}

#[test]
fn usd_budget_requires_every_endpoint_priced() {
    let text = format!(
        "{VALID}\n[ledger]\npath = \"x.db\"\n[keys.alice]\nsha256 = \"{HASH_A}\"\ndaily_usd = 1.0\n"
    );
    let message = err(&text);
    assert!(
        message.contains("needs a `price`") && message.contains("groq/llama-3.3-70b"),
        "{message}"
    );
}

#[test]
fn token_budget_does_not_require_prices() {
    let text = format!(
        "{VALID}\n[ledger]\npath = \"x.db\"\n[keys.alice]\nsha256 = \"{HASH_A}\"\ndaily_tokens = 5\n"
    );
    assert!(Config::from_toml(&text, env).is_ok());
}

#[test]
fn a_request_cost_ceiling_loads_when_every_endpoint_is_priced() {
    let text = budgeted(&format!(
        "[keys.alice]\nsha256 = \"{HASH_A}\"\nmax_request_usd = 0.50\n"
    ));
    let config = Config::from_toml(&text, env).unwrap();
    assert_eq!(config.keys["alice"].max_request_usd, Some(0.5));
}

#[test]
fn a_request_cost_ceiling_requires_every_endpoint_priced() {
    let text = format!("{VALID}\n[keys.alice]\nsha256 = \"{HASH_A}\"\nmax_request_usd = 0.50\n");
    let message = err(&text);
    assert!(
        message.contains("needs a `price`") && message.contains("groq/llama-3.3-70b"),
        "{message}"
    );
}

#[test]
fn a_non_positive_request_cost_ceiling_is_rejected() {
    for value in ["0", "-1.0"] {
        let text = budgeted(&format!(
            "[keys.alice]\nsha256 = \"{HASH_A}\"\nmax_request_usd = {value}\n"
        ));
        assert!(err(&text).contains("keys.alice.max_request_usd"), "{value}");
    }
}

fn key_with(settings: &str) -> String {
    format!("{VALID}\n[keys.alice]\nsha256 = \"{HASH_A}\"\n{settings}\n")
}

#[test]
fn a_key_loads_with_a_request_rate_and_a_concurrency_limit() {
    let config = Config::from_toml(
        &key_with("max_requests_per_minute = 60\nmax_concurrent = 4"),
        env,
    )
    .unwrap();
    assert_eq!(config.keys["alice"].max_requests_per_minute, Some(60));
    assert_eq!(config.keys["alice"].max_concurrent, Some(4));
    let none = Config::from_toml(&key_with(""), env).unwrap();
    assert_eq!(none.keys["alice"].max_requests_per_minute, None);
    assert_eq!(none.keys["alice"].max_concurrent, None);
}

#[test]
fn the_request_rate_may_be_at_most_one_hundred_thousand() {
    let top = Config::from_toml(&key_with("max_requests_per_minute = 100000"), env).unwrap();
    assert_eq!(top.keys["alice"].max_requests_per_minute, Some(100_000));
    let message = err(&key_with("max_requests_per_minute = 100001"));
    assert!(
        message.contains("keys.alice.max_requests_per_minute"),
        "{message}"
    );
}

#[test]
fn a_zero_negative_or_non_integer_limit_names_the_key_and_the_setting() {
    for setting in ["max_requests_per_minute", "max_concurrent"] {
        for value in ["0", "-1", "4294967296", "1.5", "\"4\""] {
            let message = err(&key_with(&format!("{setting} = {value}")));
            assert!(
                message.contains(setting) && message.contains("alice"),
                "{setting} = {value}: {message}"
            );
        }
    }
}

#[test]
fn invalid_limits_and_fractions_are_rejected() {
    let negative = budgeted(&format!(
        "[keys.alice]\nsha256 = \"{HASH_A}\"\ndaily_usd = -1.0\n"
    ));
    assert!(err(&negative).contains("keys.alice.daily_usd"));
    let fraction = budgeted("[budget]\nrestricted_at = 1.5\n");
    assert!(err(&fraction).contains("restricted_at"));
    let price = budgeted("[budget]\nrestricted_max_output_price = -2.0\n");
    assert!(err(&price).contains("restricted_max_output_price"));
}

#[test]
fn allowlist_must_name_known_routes() {
    let text = budgeted(&format!(
        "[keys.alice]\nsha256 = \"{HASH_A}\"\nallowed_routes = [\"ghost\"]\n"
    ));
    assert!(err(&text).contains("unknown route or target `ghost`"));
}

#[test]
fn debug_output_hides_keys() {
    let config = Config::from_toml(VALID, env).unwrap();
    assert!(!format!("{config:?}").contains("secret-"));
}

#[test]
fn shutdown_grace_defaults_to_thirty_seconds_and_accepts_the_valid_range() {
    assert_eq!(
        Config::from_toml(VALID, env).unwrap().shutdown_grace_secs,
        30
    );
    for secs in [0, 5, 3600] {
        let text = format!("shutdown_grace_secs = {secs}\n{VALID}");
        assert_eq!(
            Config::from_toml(&text, env).unwrap().shutdown_grace_secs,
            secs
        );
    }
}

#[test]
fn shutdown_grace_above_an_hour_is_rejected_naming_the_key() {
    let text = format!("shutdown_grace_secs = 3601\n{VALID}");
    let message = err(&text);
    assert!(message.contains("shutdown_grace_secs"), "{message}");
}

#[test]
fn health_defaults_and_overrides() {
    let defaults = Config::from_toml(VALID, env).unwrap().health;
    assert_eq!(
        (
            defaults.failure_threshold,
            defaults.cooldown_secs,
            defaults.max_cooldown_secs
        ),
        (3, 30, 300)
    );
    let text = format!(
        "{VALID}\n[health]\nfailure_threshold = 5\ncooldown_secs = 2\nmax_cooldown_secs = 9\n"
    );
    let health = Config::from_toml(&text, env).unwrap().health;
    assert_eq!(
        (
            health.failure_threshold,
            health.cooldown_secs,
            health.max_cooldown_secs
        ),
        (5, 2, 9)
    );
}

#[test]
fn health_values_are_validated_by_key_and_ignored_when_disabled() {
    for (section, key) in [
        ("cooldown_secs = 0", "cooldown_secs"),
        (
            "cooldown_secs = 86401\nmax_cooldown_secs = 86400",
            "cooldown_secs",
        ),
        (
            "cooldown_secs = 60\nmax_cooldown_secs = 30",
            "max_cooldown_secs",
        ),
        ("max_cooldown_secs = 86401", "max_cooldown_secs"),
    ] {
        let message = err(&format!("{VALID}\n[health]\n{section}\n"));
        assert!(message.contains(key), "{section}: {message}");
    }
    let disabled = format!("{VALID}\n[health]\nfailure_threshold = 0\ncooldown_secs = 0\n");
    assert!(Config::from_toml(&disabled, env).is_ok());
    assert!(err(&format!("{VALID}\n[health]\nbogus = 1\n")).contains("bogus"));
}

#[test]
fn decision_retention_defaults_to_ninety_days_and_is_validated() {
    assert_eq!(
        Config::from_toml(VALID, env)
            .unwrap()
            .decision_retention_days,
        90
    );
    let forever = format!("decision_retention_days = 0\n{VALID}");
    assert_eq!(
        Config::from_toml(&forever, env)
            .unwrap()
            .decision_retention_days,
        0
    );
    let too_long = format!("decision_retention_days = 3651\n{VALID}");
    assert!(err(&too_long).contains("decision_retention_days"));
}

fn with_price(price: &str) -> String {
    format!(
        "{VALID}\n[targets.priced]\nendpoints = [{{ provider = \"groq\", model = \"m\", price = {price} }}]\n"
    )
}

#[test]
fn price_tiers_load_in_order_with_optional_cached_prices() {
    let config = Config::from_toml(
        &with_price(
            "{ input = 1.0, output = 2.0, tiers = [{ above_tokens = 1000, input = 2.0, output = 4.0, cached_input = 0.5 }, { above_tokens = 5000, input = 3.0, output = 6.0 }] }",
        ),
        env,
    )
    .unwrap();
    let price = config.targets["priced"][0].price.as_ref().unwrap();
    assert_eq!(price.tiers.len(), 2);
    assert_eq!(price.tiers[0].above_tokens, 1000);
    assert_eq!(price.tiers[0].cached_input, Some(0.5));
    assert_eq!(price.tiers[1].cached_input, None);
    // A price without tiers is unchanged.
    let plain = Config::from_toml(&with_price("{ input = 1.0, output = 2.0 }"), env).unwrap();
    assert_eq!(
        plain.targets["priced"][0].price.as_ref().unwrap().tiers,
        Vec::new()
    );
}

#[test]
fn bad_price_tiers_are_rejected_with_the_target_named() {
    for (tiers, expected) in [
        (
            "[{ above_tokens = 0, input = 1.0, output = 1.0 }]",
            "increasing order",
        ),
        (
            "[{ above_tokens = 5, input = 1.0, output = 1.0 }, { above_tokens = 5, input = 1.0, output = 1.0 }]",
            "increasing order",
        ),
        (
            "[{ above_tokens = 9, input = 1.0, output = 1.0 }, { above_tokens = 5, input = 1.0, output = 1.0 }]",
            "increasing order",
        ),
        (
            "[{ above_tokens = 5, input = -1.0, output = 1.0 }]",
            "must not be negative",
        ),
        (
            "[{ above_tokens = 5, input = 1.0, output = 1.0, cached_input = -0.1 }]",
            "must not be negative",
        ),
        ("[{ above_tokens = 5, input = 1.0 }]", "output"),
        (
            "[{ above_tokens = 5, input = 1.0, output = 1.0, surprise = 1 }]",
            "surprise",
        ),
    ] {
        let message = err(&with_price(&format!(
            "{{ input = 1.0, output = 2.0, tiers = {tiers} }}"
        )));
        assert!(message.contains(expected), "{tiers}: {message}");
    }
}

#[test]
fn override_settings_default_to_four_hours_and_a_day() {
    let o = Config::from_toml(VALID, env).unwrap().overrides;
    assert_eq!((o.default_secs, o.max_secs), (14_400, 86_400));
    let text = format!("{VALID}\n[overrides]\ndefault_secs = 60\nmax_secs = 600\n");
    let o = Config::from_toml(&text, env).unwrap().overrides;
    assert_eq!((o.default_secs, o.max_secs), (60, 600));
}

#[test]
fn override_settings_are_validated() {
    for (section, key) in [
        ("default_secs = 90000", "default_secs"),
        ("default_secs = 0", "default_secs"),
        ("max_secs = 0", "max_secs"),
        ("max_secs = 604801", "max_secs"),
        ("default_secs = 7200\nmax_secs = 3600", "default_secs"),
    ] {
        let message = err(&format!("{VALID}\n[overrides]\n{section}\n"));
        assert!(message.contains(key), "{section}: {message}");
    }
    // The ceiling itself is allowed, and so is a default equal to the maximum.
    let text = format!("{VALID}\n[overrides]\ndefault_secs = 604800\nmax_secs = 604800\n");
    assert!(Config::from_toml(&text, env).is_ok());
}

#[test]
fn manage_overrides_is_off_unless_a_key_sets_it() {
    let ops = format!("sha256:{}", "0".repeat(64));
    let app = format!("sha256:{}", "1".repeat(64));
    let text = format!(
        "{VALID}\n[keys.ops]\nsha256 = \"{ops}\"\nmanage_overrides = true\n[keys.app]\nsha256 = \"{app}\"\n"
    );
    let config = Config::from_toml(&text, env).unwrap();
    assert!(config.keys["ops"].manage_overrides);
    assert!(!config.keys["app"].manage_overrides);
    assert!(
        !config.keys["ops"].read_config,
        "the two settings are independent"
    );
}

#[test]
fn provider_drop_fields_load() {
    let text = VALID.replacen(
        "api_key_env = \"GROQ_KEY\"",
        "api_key_env = \"GROQ_KEY\"\ndrop_fields = [\"store\", \"prompt_cache_key\"]",
        1,
    );
    let config = Config::from_toml(&text, env).unwrap();
    assert_eq!(
        config.providers["groq"].drop_fields,
        ["store", "prompt_cache_key"]
    );
    assert_eq!(config.providers["local"].drop_fields, Vec::<String>::new());
}

#[test]
fn a_provider_may_not_be_named_reference() {
    let text = format!(
        "{VALID}\n[providers.reference]\nbase_url = \"http://127.0.0.1:1/v1\"\napi_key_env = \"GROQ_KEY\"\n"
    );
    let message = err(&text);
    assert!(
        message.contains("reference") && message.contains("reserved"),
        "{message}"
    );
}

#[test]
fn an_empty_drop_field_name_is_rejected() {
    let text = VALID.replacen(
        "api_key_env = \"GROQ_KEY\"",
        "api_key_env = \"GROQ_KEY\"\ndrop_fields = [\"store\", \"\"]",
        1,
    );
    let message = err(&text);
    assert!(
        message.contains("groq") && message.contains("drop_fields"),
        "{message}"
    );
}

#[test]
fn provider_tool_call_extra_content_loads_and_must_be_a_table() {
    let with = |value: &str| {
        VALID.replacen(
            "api_key_env = \"GROQ_KEY\"",
            &format!("api_key_env = \"GROQ_KEY\"\ntool_call_extra_content = {value}"),
            1,
        )
    };
    let config =
        Config::from_toml(&with("{ google = { thought_signature = \"x\" } }"), env).unwrap();
    assert_eq!(
        config.providers["groq"].tool_call_extra_content,
        Some(serde_json::json!({"google": {"thought_signature": "x"}}))
    );
    assert_eq!(config.providers["local"].tool_call_extra_content, None);
    let message = err(&with("\"x\""));
    assert!(
        message.contains("groq") && message.contains("tool_call_extra_content"),
        "{message}"
    );
}

const HASH_C: &str = "sha256:0000000000000000000000000000000000000000000000000000000000000003";

fn admin_config(extra: &str) -> String {
    format!("{VALID}\n{extra}")
}

#[test]
fn an_admin_section_with_credentials_loads() {
    let text = admin_config(&format!(
        "[admin]\nlisten = \"127.0.0.1:9090\"\n[admin.credentials.gary]\nsha256 = \"{HASH_A}\"\nscopes = [\"read\", \"overrides\", \"credentials\"]\n\
         [admin.credentials.sam]\nsha256 = \"{HASH_B}\"\nscopes = [\"read\"]\nexpires = 2027-01-01T00:00:00Z\n"
    ));
    let config = Config::from_toml(&text, env).unwrap();
    assert!(config.admin.enabled());
    assert_eq!(config.admin.listen, Some("127.0.0.1:9090".parse().unwrap()));
    let gary = &config.admin.credentials["gary"];
    assert_eq!(gary.scopes.len(), 3);
    assert_eq!(gary.expires_ms, None);
    let sam = &config.admin.credentials["sam"];
    assert_eq!(sam.scopes.iter().next(), Some(&AdminScope::Read));
    assert_eq!(sam.expires_ms, Some(1_798_761_600_000));
}

#[test]
fn the_config_scope_loads_alone_and_is_not_implied_by_another() {
    let text = admin_config(&format!(
        "[admin]\n[admin.credentials.editor]\nsha256 = \"{HASH_A}\"\nscopes = [\"config\"]\n\
         [admin.credentials.owner]\nsha256 = \"{HASH_B}\"\nscopes = [\"read\", \"overrides\", \"credentials\"]\n"
    ));
    let config = Config::from_toml(&text, env).unwrap();
    let editor = &config.admin.credentials["editor"];
    assert_eq!(
        editor.scopes.iter().collect::<Vec<_>>(),
        [&AdminScope::Config]
    );
    // Holding every other scope grants nothing here, and `config` grants nothing else.
    assert!(
        !config.admin.credentials["owner"]
            .scopes
            .contains(&AdminScope::Config)
    );
    assert!(!editor.scopes.contains(&AdminScope::Read));
    assert_eq!(AdminScope::parse("config"), Some(AdminScope::Config));
    assert_eq!(AdminScope::Config.as_str(), "config");
}

#[test]
fn the_config_write_scope_loads_alone_and_is_not_implied_by_config() {
    let text = admin_config(&format!(
        "[admin]\n[admin.credentials.writer]\nsha256 = \"{HASH_A}\"\nscopes = [\"config_write\"]\n\
         [admin.credentials.editor]\nsha256 = \"{HASH_B}\"\nscopes = [\"config\", \"read\"]\n"
    ));
    let config = Config::from_toml(&text, env).unwrap();
    assert_eq!(
        config.admin.credentials["writer"]
            .scopes
            .iter()
            .collect::<Vec<_>>(),
        [&AdminScope::ConfigWrite]
    );
    assert!(
        !config.admin.credentials["editor"]
            .scopes
            .contains(&AdminScope::ConfigWrite)
    );
    assert_eq!(
        AdminScope::parse("config_write"),
        Some(AdminScope::ConfigWrite)
    );
    assert_eq!(AdminScope::ConfigWrite.as_str(), "config_write");
}

#[test]
fn writing_the_config_file_is_off_by_default_and_needs_a_credential() {
    let off = Config::from_toml(&admin_config("[admin]\n"), env).unwrap();
    assert!(!off.admin.allow_config_writes);
    let default_section = Config::from_toml(
        &admin_config(&format!(
            "[admin]\n[admin.credentials.a]\nsha256 = \"{HASH_A}\"\nscopes = [\"read\"]\n"
        )),
        env,
    )
    .unwrap();
    assert!(!default_section.admin.allow_config_writes);
    let on = Config::from_toml(
        &admin_config(&format!(
            "[admin]\nallow_config_writes = true\n[admin.credentials.a]\nsha256 = \"{HASH_A}\"\nscopes = [\"config_write\"]\n"
        )),
        env,
    )
    .unwrap();
    assert!(on.admin.allow_config_writes);
    let alone = err(&admin_config("[admin]\nallow_config_writes = true\n"));
    assert!(alone.contains("allow_config_writes"), "{alone}");
}

#[test]
fn no_admin_section_leaves_the_admin_api_off() {
    let config = Config::from_toml(VALID, env).unwrap();
    assert!(!config.admin.enabled());
    assert_eq!(config.admin, AdminConfig::default());
    // An empty section is the same.
    let config = Config::from_toml(&admin_config("[admin]\n"), env).unwrap();
    assert!(!config.admin.enabled());
}

#[test]
fn an_admin_listener_needs_a_credential_and_its_own_address() {
    let alone = err(&admin_config("[admin]\nlisten = \"127.0.0.1:9090\"\n"));
    assert!(alone.contains("admin.listen needs at least one"), "{alone}");
    let same = err(&admin_config(&format!(
        "[admin]\nlisten = \"127.0.0.1:8080\"\n[admin.credentials.a]\nsha256 = \"{HASH_A}\"\nscopes = [\"read\"]\n"
    )));
    assert!(same.contains("must differ from listen"), "{same}");
    let metrics = err(&admin_config(&format!(
        "[metrics]\nenabled = true\nlisten = \"127.0.0.1:9090\"\n[admin]\nlisten = \"127.0.0.1:9090\"\n\
         [admin.credentials.a]\nsha256 = \"{HASH_A}\"\nscopes = [\"read\"]\n"
    )));
    assert!(
        metrics.contains("must differ from metrics.listen"),
        "{metrics}"
    );
}

#[test]
fn scopes_are_a_closed_non_empty_set_without_repeats() {
    let credential = |scopes: &str| {
        admin_config(&format!(
            "[admin.credentials.gary]\nsha256 = \"{HASH_A}\"\nscopes = {scopes}\n"
        ))
    };
    let none = err(&credential("[]"));
    assert!(
        none.contains("admin.credentials.gary.scopes needs at least one"),
        "{none}"
    );
    let unknown = err(&credential("[\"read\", \"root\"]"));
    assert!(
        unknown.contains("unknown scope `root`") && unknown.contains("admin.credentials.gary"),
        "{unknown}"
    );
    let twice = err(&credential("[\"read\", \"read\"]"));
    assert!(twice.contains("lists `read` twice"), "{twice}");
}

#[test]
fn a_secret_may_not_be_reused_across_kinds_or_credentials() {
    let as_client = err(&admin_config(&format!(
        "[keys.alice]\nsha256 = \"{HASH_A}\"\n[admin.credentials.gary]\nsha256 = \"{HASH_A}\"\nscopes = [\"read\"]\n"
    )));
    assert!(
        as_client.contains("admin.credentials.gary") && as_client.contains("`alice`"),
        "{as_client}"
    );
    let as_metrics = err(&admin_config(&format!(
        "[metrics]\nenabled = true\nbearer_sha256 = \"{HASH_B}\"\n[admin.credentials.gary]\nsha256 = \"{HASH_B}\"\nscopes = [\"read\"]\n"
    )));
    assert!(
        as_metrics.contains("must not be the metrics credential"),
        "{as_metrics}"
    );
    let twice = err(&admin_config(&format!(
        "[admin.credentials.gary]\nsha256 = \"{HASH_C}\"\nscopes = [\"read\"]\n[admin.credentials.sam]\nsha256 = \"{HASH_C}\"\nscopes = [\"read\"]\n"
    )));
    assert!(
        twice.contains("same hash as admin credential `gary`"),
        "{twice}"
    );
}

#[test]
fn a_plaintext_admin_secret_or_a_bad_hash_is_refused() {
    let plain = err(&admin_config(
        "[admin.credentials.gary]\nsecret = \"hunter2\"\nscopes = [\"read\"]\n",
    ));
    assert!(
        plain.contains("admin.credentials.gary") && plain.contains("plaintext"),
        "{plain}"
    );
    let bad = err(&admin_config(
        "[admin.credentials.gary]\nsha256 = \"abc\"\nscopes = [\"read\"]\n",
    ));
    assert!(bad.contains("admin.credentials.gary.sha256"), "{bad}");
}

#[test]
fn an_admin_id_is_a_short_safe_name() {
    for id in ["has space", "slash/ed", "ünï", &"x".repeat(65)] {
        let text = admin_config(&format!(
            "[admin.credentials.\"{id}\"]\nsha256 = \"{HASH_A}\"\nscopes = [\"read\"]\n"
        ));
        assert!(err(&text).contains("an id is 1 to 64"), "{id}");
    }
}

#[test]
fn an_expiry_must_name_its_moment_exactly() {
    let with = |expires: &str| {
        admin_config(&format!(
            "[admin.credentials.gary]\nsha256 = \"{HASH_A}\"\nscopes = [\"read\"]\nexpires = {expires}\n"
        ))
    };
    for bad in ["2027-01-01", "2027-01-01T00:00:00", "12:00:00"] {
        let message = err(&with(bad));
        assert!(
            message.contains("admin.credentials.gary.expires must be a full"),
            "{bad}: {message}"
        );
    }
    // The same moment in two spellings is the same expiry.
    let utc = Config::from_toml(&with("2027-01-01T00:00:00Z"), env).unwrap();
    let offset = Config::from_toml(&with("2027-01-01T01:00:00+01:00"), env).unwrap();
    assert_eq!(
        utc.admin.credentials["gary"].expires_ms,
        offset.admin.credentials["gary"].expires_ms
    );
}

#[test]
fn an_expiry_reads_back_as_a_utc_timestamp() {
    let text = admin_config(&format!(
        "[admin.credentials.gary]\nsha256 = \"{HASH_A}\"\nscopes = [\"read\"]\nexpires = 2027-03-04T05:06:07+01:00\n\
         [admin.credentials.sam]\nsha256 = \"{HASH_B}\"\nscopes = [\"read\"]\n"
    ));
    let config = Config::from_toml(&text, env).unwrap();
    assert_eq!(
        config.admin.credentials["gary"].expires_utc().as_deref(),
        Some("2027-03-04T04:06:07Z")
    );
    assert_eq!(config.admin.credentials["sam"].expires_utc(), None);
}

fn with_aliases(extra: &str) -> String {
    format!("{VALID}\n{extra}")
}

#[test]
fn aliases_are_optional_and_on_by_default() {
    let plain = Config::from_toml(VALID, env).unwrap();
    assert!(plain.aliases.is_empty());
    assert!(plain.model_aliases);
    assert_eq!(plain.resolve_model("auto"), "auto");

    let config = Config::from_toml(
        &with_aliases(
            "[aliases.claude-fast]\nmodel = \"fast\"\ndisplay_name = \"Fast\"\ndescription = \"Small and quick\"\n[aliases.claude-auto]\nmodel = \"auto\"\n",
        ),
        env,
    )
    .unwrap();
    assert_eq!(config.resolve_model("claude-fast"), "fast");
    assert_eq!(config.resolve_model("claude-auto"), "auto");
    assert_eq!(config.resolve_model("fast"), "fast");
    assert_eq!(config.resolve_model("nope"), "nope");
    let alias = &config.aliases["claude-fast"];
    assert_eq!(alias.display_name.as_deref(), Some("Fast"));
    assert_eq!(alias.description.as_deref(), Some("Small and quick"));
}

#[test]
fn an_alias_must_not_collide_with_a_name() {
    let route = with_aliases("[aliases.auto]\nmodel = \"fast\"\n");
    assert!(err(&route).contains("aliases.auto") && err(&route).contains("route or target"));
    let target = with_aliases("[aliases.smart]\nmodel = \"fast\"\n");
    assert!(err(&target).contains("aliases.smart"));
}

#[test]
fn an_alias_names_a_route_or_target_and_never_another_alias() {
    let ghost = with_aliases("[aliases.claude-x]\nmodel = \"ghost\"\n");
    let message = err(&ghost);
    assert!(message.contains("aliases.claude-x.model") && message.contains("`ghost`"));
    assert!(message.contains("auto, fast, smart"));
    let chain = with_aliases(
        "[aliases.claude-a]\nmodel = \"fast\"\n[aliases.claude-b]\nmodel = \"claude-a\"\n",
    );
    assert!(err(&chain).contains("aliases.claude-b.model"));
}

#[test]
fn alias_ids_and_labels_are_bounded() {
    for id in ["Claude", "has space", &"a".repeat(65)] {
        let text = with_aliases(&format!("[aliases.\"{id}\"]\nmodel = \"fast\"\n"));
        assert!(err(&text).contains("an alias id is 1 to 64"), "{id}");
    }
    let long_name = with_aliases(&format!(
        "[aliases.claude-x]\nmodel = \"fast\"\ndisplay_name = \"{}\"\n",
        "n".repeat(65)
    ));
    assert!(err(&long_name).contains("aliases.claude-x.display_name"));
    let long_description = with_aliases(&format!(
        "[aliases.claude-x]\nmodel = \"fast\"\ndescription = \"{}\"\n",
        "d".repeat(257)
    ));
    assert!(err(&long_description).contains("aliases.claude-x.description"));
    let control = with_aliases("[aliases.claude-x]\nmodel = \"fast\"\ndescription = \"a\\nb\"\n");
    assert!(err(&control).contains("no control characters"));
    let edge = with_aliases(&format!(
        "[aliases.claude-x]\nmodel = \"fast\"\ndisplay_name = \"{}\"\ndescription = \"{}\"\n",
        "n".repeat(64),
        "d".repeat(256)
    ));
    assert!(Config::from_toml(&edge, env).is_ok());
}

#[test]
fn the_switch_turns_resolution_off_but_not_validation() {
    let off = format!(
        "model_aliases = false\n{}",
        with_aliases("[aliases.claude-fast]\nmodel = \"fast\"\n")
    );
    let config = Config::from_toml(&off, env).unwrap();
    assert!(!config.model_aliases);
    assert_eq!(config.resolve_model("claude-fast"), "claude-fast");

    let on = format!(
        "model_aliases = true\n{}",
        with_aliases("[aliases.claude-fast]\nmodel = \"fast\"\n")
    );
    assert_eq!(
        Config::from_toml(&on, env)
            .unwrap()
            .resolve_model("claude-fast"),
        "fast"
    );

    let bad = format!(
        "model_aliases = false\n{}",
        with_aliases("[aliases.auto]\nmodel = \"fast\"\n")
    );
    assert!(err(&bad).contains("aliases.auto"));
}

#[test]
fn a_key_cannot_grant_an_alias() {
    let text = format!(
        "{VALID}\n[aliases.claude-fast]\nmodel = \"fast\"\n[keys.alice]\nsha256 = \"{HASH_A}\"\nallowed_routes = [\"claude-fast\"]\n[ledger]\npath = \"x.db\"\n"
    );
    assert!(err(&text).contains("unknown route or target `claude-fast`"));
}

// Key profiles (`add-key-profiles`): a key inherits its profile's settings and may only narrow them.

/// VALID, priced and with a ledger, a profile `trial` with `profile_settings`, and key `alice` on it with
/// `key_settings`.
fn profiled(profile_settings: &str, key_settings: &str) -> String {
    budgeted(&format!(
        "[profiles.trial]\n{profile_settings}\n[keys.alice]\nsha256 = \"{HASH_A}\"\nprofile = \"trial\"\n{key_settings}\n"
    ))
}

#[test]
fn a_profile_with_budgets_and_a_limit_loads_and_is_inherited() {
    let config = Config::from_toml(
        &profiled(
            "daily_usd = 5.0\nmax_requests_per_minute = 60\nmax_concurrent = 4\nallowed_routes = [\"auto\"]\nover_budget = \"free_only\"",
            "",
        ),
        env,
    )
    .unwrap();
    let key = &config.keys["alice"];
    assert_eq!(key.limits.daily_usd, Some(5.0));
    assert_eq!(key.max_requests_per_minute, Some(60));
    assert_eq!(key.max_concurrent, Some(4));
    assert_eq!(key.allowed_routes, Some(vec!["auto".to_string()]));
    assert_eq!(key.over_budget, OverBudget::FreeOnly);
    assert_eq!(key.profile.as_deref(), Some("trial"));
}

#[test]
fn a_key_without_a_profile_is_unchanged() {
    let config = Config::from_toml(&key_with("daily_usd = 1.0"), env);
    assert!(config.is_err(), "a budget still needs a ledger");
    let config = Config::from_toml(&key_with("max_concurrent = 2"), env).unwrap();
    assert_eq!(config.keys["alice"].profile, None);
    assert_eq!(config.keys["alice"].max_concurrent, Some(2));
    assert_eq!(config.keys["alice"].over_budget, OverBudget::Block);
}

#[test]
fn a_profile_cannot_grant_a_privilege() {
    for setting in [
        "read_config = true",
        "manage_overrides = true",
        "sha256 = \"x\"",
    ] {
        let message = err(&profiled(setting, ""));
        assert!(
            message.contains(setting.split(' ').next().unwrap()),
            "{message}"
        );
    }
}

#[test]
fn an_invalid_profile_value_names_the_profile_and_the_setting() {
    for (setting, field) in [
        ("max_concurrent = 0", "max_concurrent"),
        (
            "max_requests_per_minute = 100001",
            "max_requests_per_minute",
        ),
        ("max_requests_per_minute = 1.5", "max_requests_per_minute"),
        ("daily_usd = -1.0", "daily_usd"),
        ("max_request_usd = 0.0", "max_request_usd"),
        ("allowed_routes = [\"ghost\"]", "allowed_routes"),
    ] {
        let message = err(&profiled(setting, ""));
        assert!(
            message.contains(&format!("profiles.trial.{field}")),
            "{setting}: {message}"
        );
    }
}

#[test]
fn a_key_naming_an_unknown_profile_is_refused() {
    let message = err(&budgeted(&format!(
        "[keys.alice]\nsha256 = \"{HASH_A}\"\nprofile = \"ghost\"\n"
    )));
    assert!(
        message.contains("keys.alice.profile") && message.contains("ghost"),
        "{message}"
    );
}

#[test]
fn a_profile_no_key_uses_is_allowed() {
    let text = budgeted("[profiles.spare]\ndaily_usd = 1.0\n");
    assert!(Config::from_toml(&text, env).is_ok());
}

#[test]
fn a_key_may_set_something_narrower_than_its_profile() {
    let config = Config::from_toml(
        &profiled(
            "daily_usd = 5.0\nmonthly_tokens = 1000\nmax_request_usd = 1.0\nmax_requests_per_minute = 60\nmax_concurrent = 4\nover_budget = \"free_only\"",
            "daily_usd = 2.0\nmonthly_tokens = 1000\nmax_request_usd = 0.5\nmax_requests_per_minute = 10\nmax_concurrent = 1\nover_budget = \"block\"",
        ),
        env,
    )
    .unwrap();
    let key = &config.keys["alice"];
    assert_eq!(key.limits.daily_usd, Some(2.0));
    assert_eq!(key.limits.monthly_tokens, Some(1000));
    assert_eq!(key.max_request_usd, Some(0.5));
    assert_eq!(key.max_requests_per_minute, Some(10));
    assert_eq!(key.max_concurrent, Some(1));
    assert_eq!(key.over_budget, OverBudget::Block);
}

#[test]
fn a_key_wider_than_its_profile_is_refused_naming_key_profile_and_setting() {
    for (profile, key, field) in [
        ("daily_usd = 5.0", "daily_usd = 10.0", "daily_usd"),
        ("monthly_usd = 5.0", "monthly_usd = 5.5", "monthly_usd"),
        ("daily_tokens = 100", "daily_tokens = 101", "daily_tokens"),
        (
            "monthly_tokens = 100",
            "monthly_tokens = 101",
            "monthly_tokens",
        ),
        (
            "max_request_usd = 1.0",
            "max_request_usd = 2.0",
            "max_request_usd",
        ),
        (
            "max_requests_per_minute = 60",
            "max_requests_per_minute = 61",
            "max_requests_per_minute",
        ),
        ("max_concurrent = 4", "max_concurrent = 5", "max_concurrent"),
        (
            "allowed_routes = [\"auto\"]",
            "allowed_routes = [\"auto\", \"fast\"]",
            "allowed_routes",
        ),
        (
            "over_budget = \"block\"",
            "over_budget = \"free_only\"",
            "over_budget",
        ),
    ] {
        let message = err(&profiled(profile, key));
        assert!(
            message.contains(&format!("keys.alice.{field}")) && message.contains("`trial`"),
            "{key}: {message}"
        );
    }
}

#[test]
fn a_key_may_use_a_subset_of_its_profiles_routes() {
    let config = Config::from_toml(
        &profiled(
            "allowed_routes = [\"auto\", \"fast\"]",
            "allowed_routes = [\"fast\"]",
        ),
        env,
    )
    .unwrap();
    assert_eq!(
        config.keys["alice"].allowed_routes,
        Some(vec!["fast".to_string()])
    );
}

#[test]
fn a_profile_that_leaves_a_setting_unset_bounds_nothing() {
    let config = Config::from_toml(
        &profiled(
            "daily_usd = 5.0",
            "monthly_usd = 1000.0\nmax_concurrent = 9\nallowed_routes = [\"fast\"]",
        ),
        env,
    )
    .unwrap();
    let key = &config.keys["alice"];
    assert_eq!(key.limits.monthly_usd, Some(1000.0));
    assert_eq!(key.max_concurrent, Some(9));
    assert_eq!(key.allowed_routes, Some(vec!["fast".to_string()]));
}

#[test]
fn an_inherited_budget_needs_a_ledger_like_a_budget_set_on_the_key() {
    let text = format!(
        "{VALID}\n[profiles.trial]\ndaily_tokens = 100\n[keys.alice]\nsha256 = \"{HASH_A}\"\nprofile = \"trial\"\n"
    );
    assert!(err(&text).contains("ledger"));
}

// A per-request cap on an endpoint (`add-endpoint-request-cap`): separate from the context window.

fn capped(settings: &str) -> String {
    format!(
        "{VALID}\n[targets.capped]\nstrengths = [\"general\"]\nendpoints = [{{ provider = \"groq\", model = \"m\", {settings} }}]\n"
    )
}

#[test]
fn an_endpoint_may_declare_a_request_cap_beside_a_large_window() {
    let config = Config::from_toml(
        &capped("context_window = 131072, max_request_tokens = 8000"),
        env,
    )
    .unwrap();
    let endpoint = &config.targets["capped"][0];
    assert_eq!(endpoint.context_window, Some(131_072));
    assert_eq!(endpoint.max_request_tokens, Some(8000));
    assert!(config.declares_context_windows());
}

#[test]
fn an_endpoint_without_a_cap_has_none() {
    let config = Config::from_toml(&capped("context_window = 131072"), env).unwrap();
    assert_eq!(config.targets["capped"][0].max_request_tokens, None);
    let only_cap = Config::from_toml(&capped("max_request_tokens = 8000"), env).unwrap();
    assert!(
        only_cap.declares_context_windows(),
        "a cap alone makes the gateway measure prompts"
    );
}

#[test]
fn the_pool_filter_reads_the_window_not_the_cap() {
    let text = format!(
        "{}\n[routes.pool]\ntype = \"passthrough\"\npool = {{ strength = \"general\", min_context_window = 32000 }}\n",
        capped("context_window = 131072, max_request_tokens = 8000")
    );
    let config = Config::from_toml(&text, env).unwrap();
    assert_eq!(config.pools["pool"].members, ["capped"]);
}

#[test]
fn a_zero_negative_or_non_integer_cap_names_the_setting() {
    for value in ["0", "-1", "1.5", "\"8000\"", "true"] {
        let message = err(&capped(&format!("max_request_tokens = {value}")));
        assert!(
            message.contains("max_request_tokens must be a whole number of at least 1"),
            "{value}: {message}"
        );
    }
}

#[test]
fn a_cap_above_the_window_names_the_target_the_endpoint_and_the_setting() {
    let message = err(&capped(
        "context_window = 8000, max_request_tokens = 131072",
    ));
    assert!(
        message.contains("`capped`")
            && message.contains("groq/m")
            && message.contains("max_request_tokens")
            && message.contains("context_window"),
        "{message}"
    );
    // At the window is fine.
    assert!(
        Config::from_toml(
            &capped("context_window = 8000, max_request_tokens = 8000"),
            env
        )
        .is_ok()
    );
}

// Actors (`add-actors`, ADR 0037): named owners of keys. Labels only; they grant nothing.

/// VALID with `actors` appended and key `alice` carrying `key_settings`.
fn with_actors(actors: &str, key_settings: &str) -> String {
    format!("{VALID}\n{actors}\n[keys.alice]\nsha256 = \"{HASH_A}\"\n{key_settings}\n")
}

const GARY_AND_AGENT: &str =
    "[actors.gary]\nkind = \"human\"\n[actors.claude-code]\nkind = \"agent\"\nowner = \"gary\"\n";

#[test]
fn a_human_and_an_agent_load() {
    let config = Config::from_toml(&with_actors(GARY_AND_AGENT, ""), env).unwrap();
    assert_eq!(config.actors["gary"].kind, ActorKind::Human);
    assert_eq!(config.actors["claude-code"].kind, ActorKind::Agent);
    assert_eq!(config.actors["claude-code"].owner.as_deref(), Some("gary"));
    assert_eq!(config.actors["gary"].owner, None);
}

#[test]
fn a_configuration_without_actors_loads_and_a_key_is_unchanged() {
    let config = Config::from_toml(&key_with("max_concurrent = 2"), env).unwrap();
    assert!(config.actors.is_empty());
    assert_eq!(config.keys["alice"].actor, None);
    assert_eq!(config.keys["alice"].owner, None);
    assert_eq!(config.keys["alice"].max_concurrent, Some(2));
}

#[test]
fn an_actor_with_no_kind_or_an_unknown_one_is_refused_naming_it() {
    let message = err(&with_actors("[actors.gary]\ndisplay_name = \"Gary\"", ""));
    assert!(message.contains("actors.gary.kind"), "{message}");
    let message = err(&with_actors("[actors.gary]\nkind = \"bot\"", ""));
    assert!(
        message.contains("actors.gary.kind") && message.contains("bot"),
        "{message}"
    );
    let message = err(&with_actors("[actors.gary]\nkind = \"Human\"", ""));
    assert!(message.contains("actors.gary.kind"), "{message}");
}

#[test]
fn an_agent_owner_must_be_a_human_that_exists() {
    let message = err(&with_actors(
        "[actors.a]\nkind = \"agent\"\n[actors.b]\nkind = \"agent\"\nowner = \"a\"",
        "",
    ));
    assert!(
        message.contains("actors.b.owner") && message.contains("agent"),
        "{message}"
    );
    let message = err(&with_actors(
        "[actors.b]\nkind = \"agent\"\nowner = \"sam\"",
        "",
    ));
    assert!(
        message.contains("actors.b.owner") && message.contains("sam"),
        "{message}"
    );
}

#[test]
fn a_human_cannot_have_an_owner() {
    let message = err(&with_actors(
        "[actors.gary]\nkind = \"human\"\n[actors.sam]\nkind = \"human\"\nowner = \"gary\"",
        "",
    ));
    assert!(message.contains("actors.sam.owner"), "{message}");
}

#[test]
fn an_actor_cannot_carry_authority() {
    for setting in [
        "profile = \"trial\"",
        "allowed_routes = [\"auto\"]",
        "daily_usd = 1.0",
        "read_config = true",
    ] {
        let text = with_actors(&format!("[actors.gary]\nkind = \"human\"\n{setting}"), "");
        let message = err(&text);
        assert!(
            message.contains(setting.split(' ').next().unwrap()),
            "{setting}: {message}"
        );
    }
}

#[test]
fn a_key_names_an_actor_and_several_keys_may_name_the_same_one() {
    let text = format!(
        "{}\n[keys.bob]\nsha256 = \"{HASH_B}\"\nactor = \"claude-code\"\n",
        with_actors(GARY_AND_AGENT, "actor = \"claude-code\"")
    );
    let config = Config::from_toml(&text, env).unwrap();
    assert_eq!(config.keys["alice"].actor.as_deref(), Some("claude-code"));
    assert_eq!(config.keys["bob"].actor.as_deref(), Some("claude-code"));
}

#[test]
fn a_key_naming_an_unknown_actor_is_refused_naming_the_key_and_the_actor() {
    let message = err(&with_actors(GARY_AND_AGENT, "actor = \"openclaw\""));
    assert!(
        message.contains("keys.alice.actor") && message.contains("openclaw"),
        "{message}"
    );
    let message = err(&key_with("actor = \"gary\""));
    assert!(message.contains("keys.alice.actor"), "{message}");
}

#[test]
fn a_key_rolls_up_to_its_owner() {
    let human = Config::from_toml(&with_actors(GARY_AND_AGENT, "actor = \"gary\""), env).unwrap();
    assert_eq!(human.keys["alice"].owner.as_deref(), Some("gary"));
    let agent =
        Config::from_toml(&with_actors(GARY_AND_AGENT, "actor = \"claude-code\""), env).unwrap();
    assert_eq!(agent.keys["alice"].owner.as_deref(), Some("gary"));
    let orphan = Config::from_toml(
        &with_actors(
            "[actors.openclaw]\nkind = \"agent\"",
            "actor = \"openclaw\"",
        ),
        env,
    )
    .unwrap();
    assert_eq!(orphan.keys["alice"].actor.as_deref(), Some("openclaw"));
    assert_eq!(orphan.keys["alice"].owner, None);
}

#[test]
fn an_actor_changes_nothing_a_key_may_do() {
    let settings = "allowed_routes = [\"auto\"]\nmax_concurrent = 2\nover_budget = \"free_only\"";
    let plain = Config::from_toml(&key_with(settings), env).unwrap();
    for (actors, name) in [(GARY_AND_AGENT, "gary"), (GARY_AND_AGENT, "claude-code")] {
        let with = Config::from_toml(
            &with_actors(actors, &format!("{settings}\nactor = \"{name}\"")),
            env,
        )
        .unwrap();
        let (a, b) = (&plain.keys["alice"], &with.keys["alice"]);
        assert_eq!(a.allowed_routes, b.allowed_routes);
        assert_eq!(a.max_concurrent, b.max_concurrent);
        assert_eq!(a.max_requests_per_minute, b.max_requests_per_minute);
        assert_eq!(a.over_budget, b.over_budget);
        assert_eq!(a.limits, b.limits);
        assert_eq!(a.max_request_usd, b.max_request_usd);
        assert_eq!(
            (a.read_config, a.manage_overrides),
            (b.read_config, b.manage_overrides)
        );
    }
}

#[test]
fn the_documented_actors_example_loads_as_written() {
    let docs = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/docs/configuration.md"
    ))
    .unwrap();
    let block = docs
        .split("```toml")
        .filter_map(|part| part.split("```").next())
        .find(|part| part.contains("[actors.gary]"))
        .expect("docs/configuration.md has an actors example");
    let text = block.replace("sha256:<64 hex digits>", HASH_A);
    let config = Config::from_toml(&format!("{VALID}\n{text}"), env).unwrap();
    assert_eq!(config.actors.len(), 2);
    assert_eq!(
        config.keys["cc-laptop"].actor.as_deref(),
        Some("claude-code")
    );
    assert_eq!(config.keys["cc-laptop"].owner.as_deref(), Some("gary"));
}

// Request defaults on an endpoint (`add-endpoint-request-defaults`, ADR 0038).

fn defaulted(settings: &str) -> String {
    format!(
        "{VALID}\n[targets.dflt]\nstrengths = [\"general\"]\nendpoints = [{{ provider = \"groq\", model = \"m\", request_defaults = {{ {settings} }} }}]\n"
    )
}

#[test]
fn an_endpoint_may_declare_request_defaults() {
    let config = Config::from_toml(
        &defaulted("reasoning_effort = \"none\", temperature = 0.7, top_p = 0.8, top_k = 20"),
        env,
    )
    .unwrap();
    let defaults = &config.targets["dflt"][0].request_defaults;
    assert_eq!(defaults["reasoning_effort"], "none");
    assert_eq!(defaults["temperature"], 0.7);
    assert_eq!(defaults["top_p"], 0.8);
    assert_eq!(defaults["top_k"], 20);
    assert_eq!(defaults.len(), 4);
}

#[test]
fn every_allowed_field_loads_at_the_edges_of_its_range() {
    for settings in [
        "reasoning_effort = \"high\"",
        "temperature = 0, top_p = 0, min_p = 0, presence_penalty = -2, frequency_penalty = -2",
        "temperature = 2, top_p = 1, min_p = 1, presence_penalty = 2, frequency_penalty = 2, top_k = 1",
        "temperature = 1",
    ] {
        Config::from_toml(&defaulted(settings), env).unwrap_or_else(|e| panic!("{settings}: {e}"));
    }
}

#[test]
fn an_empty_table_is_the_same_as_none() {
    let empty = Config::from_toml(&defaulted(""), env).unwrap();
    assert!(empty.targets["dflt"][0].request_defaults.is_empty());
    let none = Config::from_toml(&capped("context_window = 8000"), env).unwrap();
    assert!(none.targets["capped"][0].request_defaults.is_empty());
}

#[test]
fn a_field_outside_the_list_is_refused_naming_the_endpoint_and_the_field() {
    for name in ["max_tokens", "stop", "seed", "tempature", "thinking"] {
        let message = err(&defaulted(&format!("{name} = 1")));
        assert!(
            message.contains("`dflt`")
                && message.contains("groq/m")
                && message.contains(&format!("request_defaults.{name}"))
                && message.contains("reasoning_effort, temperature, top_p, top_k, min_p"),
            "{name}: {message}"
        );
    }
}

#[test]
fn a_wrong_type_or_a_value_out_of_range_names_the_field_and_what_is_allowed() {
    for (settings, field, wants) in [
        ("temperature = 5", "temperature", "from 0 to 2"),
        ("temperature = -0.1", "temperature", "from 0 to 2"),
        ("temperature = \"hot\"", "temperature", "must be a number"),
        ("top_p = 1.5", "top_p", "from 0 to 1"),
        ("min_p = -1", "min_p", "from 0 to 1"),
        ("top_k = 0", "top_k", "whole number of at least 1"),
        ("top_k = 1.5", "top_k", "whole number of at least 1"),
        ("top_k = \"20\"", "top_k", "whole number of at least 1"),
        ("presence_penalty = 3", "presence_penalty", "from -2 to 2"),
        (
            "frequency_penalty = -3",
            "frequency_penalty",
            "from -2 to 2",
        ),
        (
            "reasoning_effort = \"\"",
            "reasoning_effort",
            "non-empty string",
        ),
        (
            "reasoning_effort = 1",
            "reasoning_effort",
            "non-empty string",
        ),
        (
            "reasoning_effort = true",
            "reasoning_effort",
            "non-empty string",
        ),
        ("temperature = nan", "temperature", "must be a number"),
    ] {
        let message = err(&defaulted(settings));
        assert!(
            message.contains("`dflt`")
                && message.contains("groq/m")
                && message.contains(&format!("request_defaults.{field}"))
                && message.contains(wants),
            "{settings}: {message}"
        );
    }
}

#[test]
fn request_defaults_appear_in_the_serialized_endpoint_only_when_there_are_some() {
    let with = Config::from_toml(&defaulted("temperature = 0.7"), env).unwrap();
    let json = serde_json::to_value(&with.targets["dflt"][0]).unwrap();
    assert_eq!(json["request_defaults"]["temperature"], 0.7);
    let without = Config::from_toml(&capped("context_window = 8000"), env).unwrap();
    let json = serde_json::to_value(&without.targets["capped"][0]).unwrap();
    assert!(json.get("request_defaults").is_none(), "{json}");
}
