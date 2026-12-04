//! `POST /admin/v1/config/write` (spec `config-write`, ADR 0042, change `add-config-direct-write`): the patch
//! endpoint's edits written to the configuration file, only when the operator allows it, only against the
//! fingerprint the editor read, atomically, then reloaded.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // test scaffolding

mod common;

use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::PathBuf;
use std::time::Duration;

use humpyard::config::Config;
use humpyard::server::{self, Reload};
use serde_json::{Value, json};
use tokio::sync::mpsc;

const SECRET_HEADER: &str = "SECRET-HEADER-VALUE-4417";
const NEW_SECRET: &str = "BRAND-NEW-SECRET-9921";

struct Credentials {
    metrics: String,
    metrics_hash: String,
    writer: String,
    config_only: String,
    hashes: [String; 2],
    key_hash: String,
}

fn credentials() -> Credentials {
    let [writer, config_only, key, metrics] =
        std::array::from_fn(|_| humpyard::auth::generate_key().unwrap());
    Credentials {
        metrics: metrics.0,
        metrics_hash: metrics.1,
        writer: writer.0,
        config_only: config_only.0,
        hashes: [writer.1, config_only.1],
        key_hash: key.1,
    }
}

fn text(creds: &Credentials, allow: Option<bool>) -> String {
    let allow = allow.map_or(String::new(), |a| format!("allow_config_writes = {a}\n"));
    format!(
        r#"# The gateway.
listen = "127.0.0.1:0"
# The providers.
[providers.p]
base_url = "http://127.0.0.1:1"   # local
api_key_env = "PATH"
headers = {{ "x-session" = "{SECRET_HEADER}" }}

# The first target.
[targets.t]
class = "public"
endpoints = [{{ provider = "p", model = "m", context_window = 131072 }}]

[routes.r]
type = "passthrough"
targets = ["t"]

[keys.alice]
sha256 = "{key_hash}"
allowed_routes = ["r"]

[metrics]
enabled = true
bearer_sha256 = "{metrics_hash}"

[admin]
{allow}
[admin.credentials.writer]
sha256 = "{}"
scopes = ["read", "config", "config_write"]
[admin.credentials.cfgonly]
sha256 = "{}"
scopes = ["read", "config"]
"#,
        creds.hashes[0],
        creds.hashes[1],
        key_hash = creds.key_hash,
        metrics_hash = creds.metrics_hash,
    )
}

struct Gateway {
    url: String,
    path: PathBuf,
    stop: mpsc::Sender<()>,
    task: tokio::task::JoinHandle<Result<(), String>>,
    creds: Credentials,
    dir: tempfile::TempDir,
}

async fn start(allow: Option<bool>) -> Gateway {
    let creds = credentials();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("humpyard.toml");
    let file_text = text(&creds, allow);
    std::fs::write(&path, &file_text).unwrap();
    let config = Config::from_toml_with(&file_text, |n| std::env::var(n).ok(), &|f| {
        std::fs::read_to_string(f).ok()
    })
    .unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let (_reload, triggers) = mpsc::channel(4);
    let (stop, signals) = mpsc::channel(4);
    let reload = Some(Reload {
        path: path.clone(),
        triggers,
    });
    let task = tokio::spawn(server::run(config, listener, signals, reload));
    Gateway {
        url,
        path,
        stop,
        task,
        creds,
        dir,
    }
}

/// What a refused write must leave alone, read from the outside.
#[derive(Debug, PartialEq)]
struct Observed {
    file: String,
    fingerprint: String,
    reload_attempts: u64,
}

impl Gateway {
    fn file(&self) -> String {
        std::fs::read_to_string(&self.path).unwrap()
    }

    fn names(&self) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(self.dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    async fn get(&self, path: &str) -> (u16, Value) {
        let response = reqwest::Client::new()
            .get(format!("{}{path}", self.url))
            .bearer_auth(&self.creds.writer)
            .send()
            .await
            .unwrap();
        (
            response.status().as_u16(),
            response.json().await.unwrap_or(Value::Null),
        )
    }

    async fn fingerprint(&self) -> String {
        let (status, body) = self.get("/admin/v1/config").await;
        assert_eq!(status, 200, "{body}");
        body["config"]["fingerprint"].as_str().unwrap().to_string()
    }

    async fn observed(&self) -> Observed {
        let (_, health) = self.get("/admin/v1/health").await;
        Observed {
            file: self.file(),
            fingerprint: self.fingerprint().await,
            reload_attempts: health["reload"]["attempts"].as_u64().unwrap_or(0),
        }
    }

    async fn post(
        &self,
        route: &str,
        secret: &str,
        fingerprint: &str,
        edits: Value,
    ) -> (u16, Value) {
        let body = json!({"fingerprint": fingerprint, "edits": edits});
        let response = reqwest::Client::new()
            .post(format!("{}/admin/v1/config/{route}", self.url))
            .bearer_auth(secret)
            .json(&body)
            .send()
            .await
            .unwrap();
        (
            response.status().as_u16(),
            response.json().await.unwrap_or(Value::Null),
        )
    }

    /// A write by the writer against the file's current fingerprint.
    async fn write(&self, edits: Value) -> (u16, Value) {
        let fingerprint = self.fingerprint().await;
        self.post("write", &self.creds.writer.clone(), &fingerprint, edits)
            .await
    }

    async fn shut_down(self) {
        self.stop.send(()).await.unwrap();
        let _ = tokio::time::timeout(Duration::from_secs(10), self.task).await;
        drop(self.dir);
    }
}

fn set_cap(value: &Value) -> Value {
    json!([{"op": "set", "path": ["targets", "t", "endpoints", 0, "max_request_tokens"], "value": value}])
}

#[tokio::test]
async fn writing_is_off_by_default_and_a_refusal_changes_nothing() {
    for allow in [None, Some(false)] {
        let g = start(allow).await;
        let before = g.observed().await;
        let (status, body) = g.write(set_cap(&json!(8000))).await;
        assert_eq!(status, 403, "{body}");
        assert_eq!(body["error"]["code"], "config_writes_disabled");
        assert_eq!(g.observed().await, before);
        g.shut_down().await;
    }
}

#[tokio::test]
async fn the_config_scope_alone_cannot_write() {
    let g = start(Some(true)).await;
    let before = g.observed().await;
    let fingerprint = g.fingerprint().await;
    let (status, body) = g
        .post(
            "write",
            &g.creds.config_only.clone(),
            &fingerprint,
            set_cap(&json!(8000)),
        )
        .await;
    assert_eq!(status, 403, "{body}");
    assert_eq!(body["error"]["code"], "admin_scope_required");
    assert!(
        body["error"]["message"]
            .as_str()
            .unwrap()
            .contains("config_write")
    );
    assert_eq!(g.observed().await, before);
    // The same credential still gets a patch, which writes nothing.
    let (status, _) = g
        .post(
            "patch",
            &g.creds.config_only.clone(),
            &fingerprint,
            set_cap(&json!(8000)),
        )
        .await;
    assert_eq!(status, 200);
    assert_eq!(g.observed().await, before);
    g.shut_down().await;
}

#[tokio::test]
async fn a_valid_write_replaces_the_file_reloads_and_reports_it() {
    let g = start(Some(true)).await;
    let before = g.observed().await;
    let mode = std::fs::metadata(&g.path).unwrap().permissions().mode() & 0o7777;
    let (status, body) = g.write(set_cap(&json!(8000))).await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["object"], "config_write");
    assert_eq!(body["changed"], true);
    assert_eq!(body["reloaded"], true);
    assert_eq!(body["base_fingerprint"], before.fingerprint);

    let after = g.observed().await;
    assert_eq!(after.fingerprint, body["fingerprint"].as_str().unwrap());
    assert_ne!(after.fingerprint, before.fingerprint);
    assert!(after.reload_attempts > before.reload_attempts);
    assert!(g.file().contains("max_request_tokens = 8000"));
    // A line no edit touched is byte-identical, comments included.
    let new = g.file();
    let changed: Vec<(&str, &str)> = before
        .file
        .lines()
        .zip(new.lines())
        .filter(|(old, new)| old != new)
        .collect();
    assert_eq!(before.file.lines().count(), new.lines().count());
    assert_eq!(changed.len(), 1, "{changed:?}");
    assert!(changed[0].1.contains("max_request_tokens = 8000"));
    assert_eq!(
        std::fs::metadata(&g.path).unwrap().permissions().mode() & 0o7777,
        mode
    );
    assert_eq!(g.names(), ["humpyard.toml"]);
    g.shut_down().await;
}

#[tokio::test]
async fn a_stale_fingerprint_is_refused_with_the_current_one() {
    let g = start(Some(true)).await;
    let before = g.observed().await;
    let (status, body) = g
        .post(
            "write",
            &g.creds.writer.clone(),
            "sha256:stale",
            set_cap(&json!(8000)),
        )
        .await;
    assert_eq!(status, 409, "{body}");
    assert_eq!(body["error"]["code"], "stale_fingerprint");
    assert_eq!(body["error"]["current_fingerprint"], before.fingerprint);
    assert_eq!(g.observed().await, before);
    g.shut_down().await;
}

#[tokio::test]
async fn a_result_the_loader_rejects_and_an_admin_edit_write_nothing() {
    let g = start(Some(true)).await;
    let before = g.observed().await;
    let (status, body) = g.write(set_cap(&json!(0))).await;
    assert_eq!(status, 422, "{body}");
    assert_eq!(body["error"]["code"], "config_rejected");
    let (status, body) = g
        .write(json!([{"op": "set", "path": ["admin", "allow_config_writes"], "value": false}]))
        .await;
    assert_eq!(status, 400, "{body}");
    assert_eq!(body["error"]["code"], "invalid_edit");
    assert_eq!(g.observed().await, before);
    g.shut_down().await;
}

#[tokio::test]
async fn edits_that_change_nothing_write_nothing_and_do_not_reload() {
    let g = start(Some(true)).await;
    let before = g.observed().await;
    let modified = std::fs::metadata(&g.path).unwrap().modified().unwrap();
    let (status, body) = g
        .write(json!([{"op": "set", "path": ["targets", "t", "endpoints", 0, "context_window"], "value": 131_072}]))
        .await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["changed"], false);
    assert_eq!(body["reloaded"], false);
    assert_eq!(g.observed().await, before);
    assert_eq!(
        std::fs::metadata(&g.path).unwrap().modified().unwrap(),
        modified
    );
    g.shut_down().await;
}

#[tokio::test]
async fn two_writers_naming_the_same_fingerprint_let_exactly_one_win() {
    let g = start(Some(true)).await;
    let fingerprint = g.fingerprint().await;
    let writer = g.creds.writer.clone();
    let (a, b) = tokio::join!(
        g.post("write", &writer, &fingerprint, set_cap(&json!(8000))),
        g.post("write", &writer, &fingerprint, set_cap(&json!(9000))),
    );
    let mut statuses = [a.0, b.0];
    statuses.sort_unstable();
    assert_eq!(statuses, [200, 409], "{a:?} {b:?}");
    let loser = if a.0 == 409 { &a.1 } else { &b.1 };
    assert_eq!(loser["error"]["code"], "stale_fingerprint");
    assert_eq!(g.names(), ["humpyard.toml"]);
    g.shut_down().await;
}

#[tokio::test]
async fn a_directory_that_cannot_be_written_is_reported_and_the_patch_still_works() {
    let g = start(Some(true)).await;
    let before = g.observed().await;
    let dir = g.dir.path().to_path_buf();
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o555)).unwrap();
    let (status, body) = g.write(set_cap(&json!(8000))).await;
    let fingerprint = g.fingerprint().await;
    let (patch_status, patch) = g
        .post(
            "patch",
            &g.creds.writer.clone(),
            &fingerprint,
            set_cap(&json!(8000)),
        )
        .await;
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
    // A superuser can write anywhere; that says nothing about the endpoint.
    if status != 200 {
        assert_eq!(status, 409, "{body}");
        assert_eq!(body["error"]["code"], "config_file_read_only");
        assert_eq!(g.observed().await, before);
        assert_eq!(patch_status, 200, "{patch}");
    }
    g.shut_down().await;
}

#[tokio::test]
async fn a_symbolic_link_is_followed_and_kept() {
    let creds = credentials();
    let dir = tempfile::tempdir().unwrap();
    let real = dir.path().join("real");
    std::fs::create_dir_all(&real).unwrap();
    let target = real.join("humpyard.toml");
    let file_text = text(&creds, Some(true));
    std::fs::write(&target, &file_text).unwrap();
    let link = dir.path().join("humpyard.toml");
    symlink(&target, &link).unwrap();
    let config = Config::from_toml_with(&file_text, |n| std::env::var(n).ok(), &|f| {
        std::fs::read_to_string(f).ok()
    })
    .unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let (_reload, triggers) = mpsc::channel(4);
    let (stop, signals) = mpsc::channel(4);
    let task = tokio::spawn(server::run(
        config,
        listener,
        signals,
        Some(Reload {
            path: link.clone(),
            triggers,
        }),
    ));
    let g = Gateway {
        url,
        path: link.clone(),
        stop,
        task,
        creds,
        dir,
    };
    let (status, body) = g.write(set_cap(&json!(8000))).await;
    assert_eq!(status, 200, "{body}");
    assert!(
        std::fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink()
    );
    assert!(
        std::fs::read_to_string(&target)
            .unwrap()
            .contains("max_request_tokens = 8000")
    );
    assert_eq!(
        std::fs::read_dir(&real).unwrap().count(),
        1,
        "no temporary file is left beside the target"
    );
    g.shut_down().await;
}

#[tokio::test]
async fn a_secret_set_by_an_edit_appears_nowhere_in_the_answer() {
    let g = start(Some(true)).await;
    let (status, body) = g
        .write(json!([{"op": "set", "path": ["providers", "p", "headers", "x-session"], "value": NEW_SECRET}]))
        .await;
    assert_eq!(status, 200, "{body}");
    let answer = body.to_string();
    assert!(!answer.contains(NEW_SECRET), "{answer}");
    assert!(!answer.contains(SECRET_HEADER), "{answer}");
    // It is in the file, which is the point of the write; and nowhere else the gateway reports.
    assert!(g.file().contains(NEW_SECRET));
    let (_, view) = g.get("/admin/v1/config").await;
    assert!(!view.to_string().contains(NEW_SECRET));
    g.shut_down().await;
}

#[tokio::test]
async fn every_attempt_is_counted_by_a_bounded_outcome_and_the_label_names_no_one() {
    let g = start(Some(true)).await;
    g.write(set_cap(&json!(8000))).await; // ok
    g.write(set_cap(&json!(8000))).await; // unchanged
    g.write(set_cap(&json!(0))).await; // rejected
    g.write(json!([{"op": "set", "path": ["admin", "allow_config_writes"], "value": false}]))
        .await; // invalid
    g.post(
        "write",
        &g.creds.writer.clone(),
        "sha256:stale",
        set_cap(&json!(9000)),
    )
    .await; // stale
    let text = reqwest::Client::new()
        .get(format!("{}/metrics", g.url))
        .bearer_auth(&g.creds.metrics)
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    for outcome in ["ok", "unchanged", "rejected", "invalid", "stale"] {
        assert!(
            text.contains(&format!(
                "humpyard_config_writes_total{{outcome=\"{outcome}\"}} 1"
            )),
            "{outcome}: {text}"
        );
    }
    let counters: String = text
        .lines()
        .filter(|l| l.contains("config_writes_total"))
        .collect();
    for hidden in ["writer", g.creds.writer.as_str(), NEW_SECRET, SECRET_HEADER] {
        assert!(!counters.contains(hidden), "the counter names `{hidden}`");
    }
    g.shut_down().await;
}
