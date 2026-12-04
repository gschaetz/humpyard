//! `POST /admin/v1/config/write` (ADR 0042): the patch endpoint's edits, written to the configuration file.
//!
//! The order matters. The caller is authenticated and holds the `config_write` scope before anything else; the
//! setting is checked before the body is read; the reload lock is held from the check to the reload, so two writers
//! naming the same fingerprint cannot both succeed and a poll cannot reload half-way; and the file is replaced only
//! by `config::write`, which re-checks it just before the rename. Every refusal leaves the file as it was.

use std::sync::Arc;

use axum::Json;
use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use super::admin::authorize;
use super::config_patch::{Refusal, Refused, check, read_request, stale, unavailable};
use super::{AppState, reload_locked};
use crate::config::AdminScope;
use crate::config::write::{WriteError, replace};

/// Applies the edits in the request body to the configuration file. Public to `server::admin`, which owns the route.
pub(super) async fn write(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let principal = match authorize(&state, &headers, Some(AdminScope::ConfigWrite)) {
        Ok(principal) => principal,
        Err(denied) => return denied.into_response(),
    };
    let (label, fingerprints, response) = match produce(&state, body).await {
        Ok(done) => (
            done.label,
            Some((done.before, done.after)),
            Json(done.body).into_response(),
        ),
        Err(refusal) => (refusal.label, None, refusal.into_response()),
    };
    // Three refusals about the request's own shape share one metric outcome; the log keeps them apart.
    state.metrics.observe_config_write(match label {
        "invalid_edit" | "bad_request" | "too_large" => "invalid",
        other => other,
    });
    // Who asked, how it ended and the two fingerprints: never an edit's value or any of the file.
    match fingerprints {
        Some((before, after)) => tracing::info!(
            admin = %principal.id, outcome = label, %before, %after, "configuration write requested"
        ),
        None => {
            tracing::info!(admin = %principal.id, outcome = label, "configuration write requested");
        }
    }
    response
}

struct Done {
    label: &'static str,
    before: String,
    after: String,
    body: Value,
}

async fn produce(state: &AppState, body: Body) -> Result<Done, Refused> {
    if !state.snapshot().config.admin.allow_config_writes {
        return Err(Refusal::new(
            "disabled",
            StatusCode::FORBIDDEN,
            "config_writes_disabled",
            "writing the configuration file is off; set `[admin] allow_config_writes = true` to allow it".into(),
        ));
    }
    let request = read_request(body).await?;
    // Held until the reload is done: no other write or reload runs between the check and the swap.
    let _one_at_a_time = state.reloading.lock().await;
    let checked = check(state, request).await?;
    let path = state
        .config_path
        .clone()
        .ok_or_else(|| unavailable("the gateway has no configuration file to edit"))?;
    if checked.patched == checked.text {
        return Ok(Done {
            label: "unchanged",
            before: checked.current.clone(),
            after: checked.current.clone(),
            body: json!({
                "object": "config_write",
                "changed": false,
                "base_fingerprint": checked.current,
                "fingerprint": checked.current,
                "edits": checked.edits,
                "diff": checked.diff,
                "reloaded": false,
                "reload": Value::Null,
            }),
        });
    }
    let (from, to) = (checked.text.clone(), checked.patched.clone());
    let target = path.clone();
    let wrote = tokio::task::spawn_blocking(move || replace(&target, &from, &to))
        .await
        .map_err(|_| unavailable("the write was interrupted"))?;
    wrote.map_err(|e| match e {
        WriteError::Changed => stale(&checked.current),
        WriteError::ReadOnly(why) => Refusal::new(
            "read_only",
            StatusCode::CONFLICT,
            "config_file_read_only",
            format!("the configuration file cannot be replaced ({why}); ask for a patch instead"),
        ),
        WriteError::Io(why) => {
            unavailable(&format!("the configuration file was not written ({why})"))
        }
    })?;
    let outcome = reload_locked(state, &path);
    let reloaded = outcome.is_ok();
    let reload = match outcome {
        Ok(message) | Err(message) => message,
    };
    Ok(Done {
        label: if reloaded { "ok" } else { "reload_failed" },
        before: checked.current.clone(),
        after: checked.fingerprint.clone(),
        body: json!({
            "object": "config_write",
            "changed": true,
            "base_fingerprint": checked.current,
            "fingerprint": checked.fingerprint,
            "edits": checked.edits,
            "diff": checked.diff,
            "reloaded": reloaded,
            "reload": reload,
        }),
    })
}
