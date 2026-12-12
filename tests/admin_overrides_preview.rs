//! The override preview (spec: `admin-api`, change `add-override-actions`): `POST /admin/v1/overrides/preview` says what an
//! override would do to each route without making it, refuses what creating refuses, needs only `read`, stores and records
//! nothing, counts the overrides already in force, and agrees with the planner (`explain`) once the override is made.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // test scaffolding

mod common;

use axum::Router;
use axum::response::IntoResponse;
use axum::routing::post;
use common::{chat_completion, serve, usage};
use humpyard::config::Config;
use humpyard::server;
use serde_json::{Value, json};

struct Rig {
    url: String,
    app: String,
    gary: String,
    sam: String,
    robin: String,
    metrics: String,
    _dir: tempfile::TempDir,
}

async fn completions() -> axum::response::Response {
    axum::Json(chat_completion("m", "ok", Some(usage(10, 5)))).into_response()
}

/// Providers `p` and `q`; targets `a` and `b` on `p`, `c` and `d` on `q`; routes `r1` (a, c), `r2` (a, b) and `r3` (d).
/// `with_ledger` false gives a gateway that cannot store an override.
async fn rig(with_ledger: bool) -> Rig {
    let upstream = format!(
        "http://{}",
        serve(Router::new().route("/chat/completions", post(completions))).await
    );
    let gen_key = || humpyard::auth::generate_key().unwrap();
    let ((app, app_h), (gary, gary_h), (sam, sam_h), (robin, robin_h), (metrics, metrics_h)) =
        (gen_key(), gen_key(), gen_key(), gen_key(), gen_key());
    let dir = tempfile::tempdir().unwrap();
    let ledger = if with_ledger {
        format!(
            "[ledger]\npath = \"{}\"\n",
            dir.path().join("l.db").display()
        )
    } else {
        String::new()
    };
    let toml = format!(
        r#"listen = "127.0.0.1:0"
{ledger}
[metrics]
enabled = true
bearer_sha256 = "{metrics_h}"
[keys.app]
sha256 = "{app_h}"
read_config = true
[admin.credentials.gary]
sha256 = "{gary_h}"
scopes = ["read", "overrides"]
[admin.credentials.sam]
sha256 = "{sam_h}"
scopes = ["read"]
[admin.credentials.robin]
sha256 = "{robin_h}"
scopes = ["overrides"]
[providers.p]
base_url = "{upstream}"
api_key_env = "PATH"
max_retries = 0
[providers.q]
base_url = "{upstream}"
api_key_env = "PATH"
max_retries = 0
[targets.a]
endpoints = [{{ provider = "p", model = "m" }}]
[targets.b]
endpoints = [{{ provider = "p", model = "m" }}]
[targets.c]
endpoints = [{{ provider = "q", model = "m" }}]
[targets.d]
endpoints = [{{ provider = "q", model = "m" }}]
[routes.r1]
type = "passthrough"
targets = ["a", "c"]
[routes.r2]
type = "passthrough"
targets = ["a", "b"]
[routes.r3]
type = "passthrough"
targets = ["d"]
"#
    );
    let config = Config::from_toml(&toml, |n| std::env::var(n).ok()).unwrap();
    let url = format!(
        "http://{}",
        serve(server::router(config).await.unwrap()).await
    );
    Rig {
        url,
        app,
        gary,
        sam,
        robin,
        metrics,
        _dir: dir,
    }
}

impl Rig {
    async fn call(
        &self,
        method: reqwest::Method,
        path: &str,
        key: Option<&str>,
        body: Option<Value>,
    ) -> (u16, Value) {
        let mut request = reqwest::Client::new().request(method, format!("{}{path}", self.url));
        if let Some(key) = key {
            request = request.bearer_auth(key);
        }
        if let Some(body) = body {
            request = request.json(&body);
        }
        let response = request.send().await.unwrap();
        let status = response.status().as_u16();
        (status, response.json().await.unwrap_or(Value::Null))
    }

    async fn preview(&self, key: &str, body: Value) -> (u16, Value) {
        self.call(
            reqwest::Method::POST,
            "/admin/v1/overrides/preview",
            Some(key),
            Some(body),
        )
        .await
    }

    async fn create(&self, key: &str, body: Value) -> (u16, Value) {
        self.call(
            reqwest::Method::POST,
            "/admin/v1/overrides",
            Some(key),
            Some(body),
        )
        .await
    }

    async fn list(&self, query: &str) -> Value {
        self.call(
            reqwest::Method::GET,
            &format!("/admin/v1/overrides{query}"),
            Some(&self.sam),
            None,
        )
        .await
        .1
    }

    async fn explain(&self, route: &str) -> Value {
        self.call(
            reqwest::Method::POST,
            "/v1/route/explain",
            Some(&self.app),
            Some(json!({"model": route})),
        )
        .await
        .1
    }

    async fn gauge_total(&self) -> i64 {
        let text = reqwest::Client::new()
            .get(format!("{}/metrics", self.url))
            .bearer_auth(&self.metrics)
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        text.lines()
            .filter(|l| l.starts_with("humpyard_overrides_active"))
            .filter_map(|l| l.rsplit(' ').next()?.parse::<i64>().ok())
            .sum()
    }
}

fn drain(provider: &str) -> Value {
    json!({"kind": "drain_provider", "subject": provider, "reason": "testing", "expires_in_secs": 600})
}
fn disable(target: &str) -> Value {
    json!({"kind": "disable_target", "subject": target, "reason": "testing", "expires_in_secs": 600})
}

fn route<'a>(preview: &'a Value, name: &str) -> Option<&'a Value> {
    preview["routes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["route"] == name)
}

#[tokio::test]
async fn a_drain_that_empties_one_route_and_only_thins_another_says_so() {
    let rig = rig(true).await;
    let (status, preview) = rig.preview(&rig.sam, drain("p")).await;
    assert_eq!(status, 200, "{preview}");
    // r1 (a on p, c on q) keeps c; r2 (a and b, both on p) is left with nothing; r3 (d on q) is untouched.
    let r1 = route(&preview, "r1").unwrap();
    assert_eq!(
        (
            r1["before"].as_i64(),
            r1["after"].as_i64(),
            r1["empty"].as_bool()
        ),
        (Some(2), Some(1), Some(false))
    );
    assert_eq!(r1["removed"], json!(["a"]));
    let r2 = route(&preview, "r2").unwrap();
    assert_eq!(
        (
            r2["before"].as_i64(),
            r2["after"].as_i64(),
            r2["empty"].as_bool()
        ),
        (Some(2), Some(0), Some(true))
    );
    assert_eq!(r2["removed"], json!(["a", "b"]));
    assert!(
        route(&preview, "r3").is_none(),
        "a route it does not change is not listed"
    );
    assert_eq!(preview["leaves_empty"], json!(["r2"]));
    assert!(
        preview["note"]
            .as_str()
            .unwrap()
            .contains("individual request")
    );
}

#[tokio::test]
async fn routes_are_listed_by_name_and_a_disable_that_empties_nothing_names_none() {
    let rig = rig(true).await;
    let (_, preview) = rig.preview(&rig.sam, disable("a")).await;
    let names: Vec<_> = preview["routes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["route"].as_str().unwrap())
        .collect();
    assert_eq!(names, vec!["r1", "r2"]);
    assert_eq!(preview["leaves_empty"], json!([]));
    assert_eq!(route(&preview, "r2").unwrap()["after"], 1);
}

#[tokio::test]
async fn overrides_already_in_force_are_counted_so_two_harmless_ones_that_empty_a_route_are_caught()
{
    let rig = rig(true).await;
    assert_eq!(rig.create(&rig.gary, disable("a")).await.0, 201);
    // With `a` already out, r1 has only `c`; taking `c` out as well leaves it with nothing.
    let (_, preview) = rig.preview(&rig.sam, disable("c")).await;
    let r1 = route(&preview, "r1").unwrap();
    assert_eq!(
        (r1["before"].as_i64(), r1["after"].as_i64()),
        (Some(1), Some(0))
    );
    assert_eq!(preview["leaves_empty"], json!(["r1"]));
}

#[tokio::test]
async fn a_route_already_empty_is_not_named_as_newly_emptied() {
    let rig = rig(true).await;
    assert_eq!(rig.create(&rig.gary, disable("a")).await.0, 201);
    assert_eq!(rig.create(&rig.gary, disable("b")).await.0, 201);
    // r2 has no target left already; draining `p` changes nothing there.
    let (_, preview) = rig.preview(&rig.sam, drain("p")).await;
    assert!(route(&preview, "r2").is_none());
    assert!(
        !preview["leaves_empty"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r == "r2")
    );
}

#[tokio::test]
async fn it_refuses_what_creating_refuses_with_the_same_status_and_code() {
    let rig = rig(true).await;
    let bad = [
        json!({"kind": "freeze_everything", "subject": "a", "reason": "x"}),
        json!({"kind": "disable_target", "subject": "nope", "reason": "x"}),
        json!({"kind": "drain_provider", "subject": "nope", "reason": "x"}),
        json!({"kind": "pin_route", "subject": "a", "reason": "x"}),
        json!({"kind": "pin_route", "subject": "c", "route": "r2", "reason": "x"}),
        json!({"kind": "pin_route", "subject": "a", "route": "nope", "reason": "x"}),
        json!({"kind": "disable_target", "subject": "a", "route": "r1", "reason": "x"}),
        json!({"kind": "disable_target", "subject": "a", "reason": "x", "expires_in_secs": 0}),
        json!({"kind": "disable_target", "subject": "a", "reason": "x", "expires_in_secs": 999_999_999}),
    ];
    for body in bad {
        let (made, made_body) = rig.create(&rig.gary, body.clone()).await;
        let (previewed, previewed_body) = rig.preview(&rig.gary, body.clone()).await;
        assert_eq!(made, 400, "creating {body} should be refused: {made_body}");
        assert_eq!(previewed, made, "previewing {body}: {previewed_body}");
        assert_eq!(
            previewed_body["error"]["code"], made_body["error"]["code"],
            "{body}"
        );
    }
    assert_eq!(
        rig.list("").await["overrides"],
        json!([]),
        "a refused create stored nothing either"
    );
}

#[tokio::test]
async fn a_gateway_without_a_ledger_refuses_a_preview_as_it_refuses_creating() {
    let rig = rig(false).await;
    let (made, made_body) = rig.create(&rig.gary, disable("a")).await;
    let (previewed, previewed_body) = rig.preview(&rig.gary, disable("a")).await;
    assert_eq!((made, previewed), (409, 409));
    assert_eq!(previewed_body["error"]["code"], "overrides_need_ledger");
    assert_eq!(made_body["error"]["code"], previewed_body["error"]["code"]);
}

#[tokio::test]
async fn a_preview_stores_nothing_records_nothing_and_does_not_move_the_gauge() {
    let rig = rig(true).await;
    let before = rig.gauge_total().await;
    for body in [
        drain("p"),
        disable("a"),
        json!({"kind": "pin_route", "subject": "a", "route": "r1", "reason": "x"}),
    ] {
        assert_eq!(rig.preview(&rig.sam, body).await.0, 200);
    }
    assert_eq!(rig.list("").await["overrides"], json!([]));
    assert_eq!(
        rig.list("?history=true").await["overrides"],
        json!([]),
        "nothing was made, so nothing was audited as ended"
    );
    assert_eq!((before, rig.gauge_total().await), (0, 0));
}

#[tokio::test]
async fn it_needs_the_read_scope_and_no_more() {
    let rig = rig(true).await;
    assert_eq!(
        rig.preview(&rig.sam, disable("a")).await.0,
        200,
        "read is enough"
    );
    let (status, body) = rig.preview(&rig.robin, disable("a")).await;
    assert_eq!(
        (status, &body["error"]["scope"]),
        (403, &json!("read")),
        "overrides alone is not read"
    );
    let (status, body) = rig
        .call(
            reqwest::Method::POST,
            "/admin/v1/overrides/preview",
            None,
            Some(disable("a")),
        )
        .await;
    assert_eq!(
        (status, &body["error"]["code"]),
        (401, &json!("admin_credential_invalid"))
    );
    // Being able to preview does not let a read credential make the override.
    assert_eq!(rig.create(&rig.sam, disable("a")).await.0, 403);
    assert_eq!(rig.list("").await["overrides"], json!([]));
}

/// The target names `explain` says the overrides took out of `route`'s plan.
async fn overridden(rig: &Rig, route: &str) -> Vec<String> {
    let mut names: Vec<String> = rig.explain(route).await["overridden_targets"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|o| o["target"].as_str().unwrap().to_string())
        .collect();
    names.sort();
    names
}

/// What the preview said each route would lose, by route, for the routes it listed.
fn predicted(preview: &Value) -> Vec<(String, Vec<String>)> {
    preview["routes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| {
            let mut removed: Vec<String> = r["removed"]
                .as_array()
                .unwrap()
                .iter()
                .map(|t| t.as_str().unwrap().to_string())
                .collect();
            removed.sort();
            (r["route"].as_str().unwrap().to_string(), removed)
        })
        .collect()
}

#[tokio::test]
async fn the_preview_agrees_with_the_planner_once_the_override_is_made() {
    for body in [
        drain("p"),
        disable("a"),
        json!({"kind": "pin_route", "subject": "a", "route": "r1", "reason": "x", "expires_in_secs": 600}),
    ] {
        let rig = rig(true).await;
        let (_, preview) = rig.preview(&rig.sam, body.clone()).await;
        let predicted = predicted(&preview);
        assert_eq!(rig.create(&rig.gary, body.clone()).await.0, 201, "{body}");
        for name in ["r1", "r2", "r3"] {
            let expected = predicted
                .iter()
                .find(|(r, _)| r == name)
                .map(|(_, removed)| removed.clone())
                .unwrap_or_default();
            assert_eq!(
                overridden(&rig, name).await,
                expected,
                "route {name} after {body}"
            );
        }
    }
}
