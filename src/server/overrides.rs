//! `POST`, `GET` and `DELETE /v1/overrides`: expiring runtime overrides (spec: `gateway-api`).
//!
//! An override only removes candidates, always expires and is audited (ADR 0025). Writing needs a key with
//! `manage_overrides`; listing needs that or `read_config`; a gateway with no keys is open, and so is this.
//! Subjects are checked against the configuration being served, so an override can never name something that
//! does not exist, and a pin can never add reach.

use std::collections::HashMap;
use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::{Value, json};
use switchyard_protocol::WireFormat;

use super::{AppState, Snapshot, authenticate, class_allows};
use crate::auth::KeyRecord;
use crate::overrides::{
    Create, Kind, Override, OverrideError, OverrideStore, Past, Status, check_shape,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct CreateBody {
    kind: String,
    subject: String,
    route: Option<String>,
    reason: String,
    expires_in_secs: Option<u64>,
}

/// The body of an override preview: what creating takes, except that the reason is optional (a preview is read before the
/// reason is written) and is not used.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct PreviewBody {
    kind: String,
    subject: String,
    route: Option<String>,
    #[allow(dead_code)]
    // accepted so a client can send the body it would create with; it changes nothing here
    reason: Option<String>,
    expires_in_secs: Option<u64>,
}

fn refuse(status: StatusCode, kind: &str, code: &str, message: impl Into<String>) -> Response {
    (
        status,
        Json(json!({"error": {"message": message.into(), "type": kind, "code": code}})),
    )
        .into_response()
}

fn not_manageable() -> Response {
    refuse(
        StatusCode::FORBIDDEN,
        "permission_error",
        "overrides_not_manageable",
        "this key may not manage overrides (set `manage_overrides = true` on it)",
    )
}

/// `None` is an open gateway (no keys configured), which may do anything.
fn may_manage(caller: Option<&KeyRecord>) -> bool {
    caller.is_none_or(|key| key.manage_overrides)
}

fn may_list(caller: Option<&KeyRecord>) -> bool {
    caller.is_none_or(|key| key.manage_overrides || key.read_config)
}

fn override_json(o: &Override, stale: bool, now_ms: i64) -> Value {
    json!({
        "id": o.id,
        "kind": o.kind.as_str(),
        "subject": o.subject,
        "route": o.route,
        "reason": o.reason,
        "created_ms": o.created_ms,
        "expires_ms": o.expires_ms,
        "expires_in_secs": (o.expires_ms.saturating_sub(now_ms) / 1000).max(0),
        "created_by": o.created_by,
        "stale": stale,
    })
}

/// Whether an override names something the configuration being served no longer has (a reload removed it).
/// It stays stored and has no effect until it expires.
fn is_stale(snap: &Snapshot, o: &Override) -> bool {
    match o.kind {
        Kind::DisableTarget => !snap.config.targets.contains_key(&o.subject),
        Kind::DrainProvider => !snap.config.providers.contains_key(&o.subject),
        Kind::PinRoute => !o.route.as_deref().is_some_and(|route| {
            snap.config
                .routes
                .get(route)
                .is_some_and(|spec| spec.target_refs().contains(&o.subject.as_str()))
        }),
    }
}

/// Whether the configuration being served allows this override to be created: it names things that exist,
/// and a pin neither adds a target to the route nor crosses a class a strict route forbids.
fn check_subject(
    snap: &Snapshot,
    kind: Kind,
    subject: &str,
    route: Option<&str>,
) -> Result<(), String> {
    match kind {
        Kind::DisableTarget => snap
            .config
            .targets
            .contains_key(subject)
            .then_some(())
            .ok_or_else(|| format!("target `{subject}` is not in the loaded configuration")),
        Kind::DrainProvider => snap
            .config
            .providers
            .contains_key(subject)
            .then_some(())
            .ok_or_else(|| format!("provider `{subject}` is not in the loaded configuration")),
        Kind::PinRoute => {
            let route = route.ok_or("`pin_route` names a route and a target")?;
            let spec = snap
                .config
                .routes
                .get(route)
                .ok_or_else(|| format!("route `{route}` is not in the loaded configuration"))?;
            if !spec.target_refs().contains(&subject) {
                return Err(format!(
                    "target `{subject}` is not one of route `{route}`'s targets; a pin never adds reach"
                ));
            }
            if !class_allows(snap, route, subject) {
                return Err(format!(
                    "route `{route}` does not allow the class of target `{subject}`"
                ));
            }
            Ok(())
        }
    }
}

fn invalid(message: impl Into<String>) -> Response {
    refuse(
        StatusCode::BAD_REQUEST,
        "invalid_request_error",
        "invalid_override",
        message,
    )
}

fn store_of(state: &AppState) -> Option<Arc<dyn OverrideStore>> {
    state.overrides.clone()
}

pub(super) async fn create_override(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<CreateBody>,
) -> Response {
    let snap = state.snapshot();
    let caller = match authenticate(&snap, &headers).await {
        Ok(caller) => caller,
        Err(error) => return error.into_response_for(WireFormat::OpenAiChat),
    };
    if !may_manage(caller.as_ref()) {
        return not_manageable();
    }
    let created_by = caller.as_ref().map_or("anonymous", |key| key.id.as_str());
    create_core(&state, &snap, body, created_by).await
}

/// Creates the override `body` asks for, recorded as made by `created_by` (a client key id, or `admin:<id>`);
/// the client endpoint and the admin API serve the same rules.
pub(super) async fn create_core(
    state: &AppState,
    snap: &Snapshot,
    body: CreateBody,
    created_by: &str,
) -> Response {
    let Some(store) = store_of(state) else {
        return refuse(
            StatusCode::CONFLICT,
            "invalid_request_error",
            "overrides_need_ledger",
            "overrides need a `[ledger]`: without one nothing would survive a restart",
        );
    };
    let Some(kind) = Kind::parse(&body.kind) else {
        return invalid(format!(
            "unknown kind `{}`; use `disable_target`, `drain_provider` or `pin_route`",
            body.kind
        ));
    };
    if let Err(message) = check_subject(snap, kind, &body.subject, body.route.as_deref()) {
        return invalid(message);
    }
    let request = Create {
        kind,
        subject: body.subject,
        route: body.route,
        reason: body.reason,
        expires_in_secs: body.expires_in_secs,
        created_by: created_by.to_string(),
    };
    match store
        .create(request, snap.config.overrides, state.clock.now_ms())
        .await
    {
        Ok(created) => {
            tracing::info!(
                id = created.id,
                kind = created.kind.as_str(),
                subject = %created.subject,
                by = %created.created_by,
                expires_ms = created.expires_ms,
                "override created"
            );
            let now_ms = state.clock.now_ms();
            (
                StatusCode::CREATED,
                Json(override_json(&created, false, now_ms)),
            )
                .into_response()
        }
        Err(OverrideError::Ledger(error)) => {
            tracing::error!(%error, "could not store an override");
            refuse(
                StatusCode::INTERNAL_SERVER_ERROR,
                "api_error",
                "ledger_error",
                "the override could not be stored",
            )
        }
        Err(error) => invalid(error.to_string()),
    }
}

/// What a preview says about what it does not know: eligibility is also decided for each request.
const PREVIEW_NOTE: &str = "Counts each route's targets, as the planner takes overrides out of a route's plan. It does not \
    account for the capabilities, key limits and policy of an individual request, so a request may find none on a route \
    that still has targets.";

/// What an override would do to each route, without making it: for every route it changes, how many targets the route
/// has before and after (the overrides already in force counted both times), which it removes, and which routes it would
/// leave with no target. It refuses what creating refuses (the kind, a subject the configuration has, a pin's route and
/// target, the duration, a missing ledger) and stores and records nothing. The removal is the planner's own
/// (`removed_by_override`), so the preview cannot disagree with what a request then does.
pub(super) async fn preview_core(state: &AppState, snap: &Snapshot, body: PreviewBody) -> Response {
    if store_of(state).is_none() {
        return refuse(
            StatusCode::CONFLICT,
            "invalid_request_error",
            "overrides_need_ledger",
            "overrides need a `[ledger]`: without one nothing would survive a restart",
        );
    }
    let Some(kind) = Kind::parse(&body.kind) else {
        return invalid(format!(
            "unknown kind `{}`; use `disable_target`, `drain_provider` or `pin_route`",
            body.kind
        ));
    };
    if let Err(message) = check_subject(snap, kind, &body.subject, body.route.as_deref()) {
        return invalid(message);
    }
    if let Err(error) = check_shape(
        kind,
        body.route.as_deref(),
        body.expires_in_secs,
        snap.config.overrides,
    ) {
        return invalid(error.to_string());
    }
    let now_ms = state.clock.now_ms();
    let in_force = state.active_overrides().await;
    let mut with_it = in_force.clone();
    with_it.push(Override {
        id: 0,
        kind,
        subject: body.subject,
        route: body.route,
        reason: String::new(),
        created_ms: now_ms,
        expires_ms: now_ms.saturating_add(1),
        created_by: String::new(),
    });
    let mut changed: Vec<Value> = Vec::new();
    let mut leaves_empty: Vec<String> = Vec::new();
    for (route, spec) in &snap.config.routes {
        // The route's targets its classes allow, once each, in the route's order: what the planner starts from.
        let mut targets: Vec<&str> = Vec::new();
        for target in spec.target_refs() {
            if class_allows(snap, route, target) && !targets.contains(&target) {
                targets.push(target);
            }
        }
        let kept = |overrides: &[Override], target: &str| {
            super::removed_by_override(snap, overrides, route, target).is_none()
        };
        let before = targets.iter().filter(|t| kept(&in_force, t)).count();
        let removed: Vec<&str> = targets
            .iter()
            .copied()
            .filter(|t| kept(&in_force, t) && !kept(&with_it, t))
            .collect();
        if removed.is_empty() {
            continue;
        }
        let after = before - removed.len();
        let empty = after == 0;
        if empty {
            leaves_empty.push(route.clone());
        }
        changed.push(json!({
            "route": route,
            "before": before,
            "after": after,
            "removed": removed,
            "empty": empty,
        }));
    }
    Json(json!({
        "routes": changed,
        "leaves_empty": leaves_empty,
        "note": PREVIEW_NOTE,
    }))
    .into_response()
}

/// How far back `?history=true` looks, and the most rows it returns.
const HISTORY_WINDOW_MS: i64 = 30 * 24 * 3_600 * 1_000;
const HISTORY_LIMIT: i64 = 200;

fn past_json(p: &Past, snap: &Snapshot, now_ms: i64) -> Value {
    let mut v = override_json(
        &p.entry,
        p.status == Status::Active && is_stale(snap, &p.entry),
        now_ms,
    );
    v["status"] = json!(p.status.as_str());
    v["ended_ms"] = json!(p.ended_ms);
    v
}

pub(super) async fn list_overrides(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(params): Query<HashMap<String, String>>,
) -> Response {
    let snap = state.snapshot();
    let caller = match authenticate(&snap, &headers).await {
        Ok(caller) => caller,
        Err(error) => return error.into_response_for(WireFormat::OpenAiChat),
    };
    if !may_list(caller.as_ref()) {
        return not_manageable();
    }
    list_core(&state, &snap, &params).await
}

/// The overrides in force, or with `?history=true` those of the last 30 days; the client endpoint and the admin
/// API serve the same list. Credential revocations are never part of it.
pub(super) async fn list_core(
    state: &AppState,
    snap: &Snapshot,
    params: &HashMap<String, String>,
) -> Response {
    let now_ms = state.clock.now_ms();
    if params
        .get("history")
        .is_some_and(|v| v == "true" || v == "1")
    {
        // `?history=true`: every override of the last 30 days, in force or ended, newest first.
        // Notice any that have run out first, so their expiry is audited before they are listed.
        state.active_overrides().await;
        let past = match &state.overrides {
            Some(store) => store
                .history(now_ms, now_ms - HISTORY_WINDOW_MS, HISTORY_LIMIT)
                .await
                .unwrap_or_else(|error| {
                    tracing::error!(%error, "could not read the override history");
                    Vec::new()
                }),
            None => Vec::new(),
        };
        let rows: Vec<Value> = past.iter().map(|p| past_json(p, snap, now_ms)).collect();
        return Json(json!({"overrides": rows})).into_response();
    }
    let overrides: Vec<Value> = state
        .active_overrides()
        .await
        .iter()
        .map(|o| override_json(o, is_stale(snap, o), now_ms))
        .collect();
    Json(json!({"overrides": overrides})).into_response()
}

pub(super) async fn remove_override(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Response {
    let snap = state.snapshot();
    let caller = match authenticate(&snap, &headers).await {
        Ok(caller) => caller,
        Err(error) => return error.into_response_for(WireFormat::OpenAiChat),
    };
    if !may_manage(caller.as_ref()) {
        return not_manageable();
    }
    let by = caller.as_ref().map_or("anonymous", |key| key.id.as_str());
    remove_core(&state, id, by).await
}

/// Removes override `id`, recorded as removed by `by`; the client endpoint and the admin API serve the same
/// rule. Only an override in force can be removed, and never a credential revocation.
pub(super) async fn remove_core(state: &AppState, id: i64, by: &str) -> Response {
    let not_found = || {
        refuse(
            StatusCode::NOT_FOUND,
            "not_found_error",
            "override_not_found",
            format!("no override {id} is in force"),
        )
    };
    let Some(store) = store_of(state) else {
        return not_found();
    };
    match store.revoke(id, by, state.clock.now_ms()).await {
        Ok(true) => {
            tracing::info!(id, by, "override removed");
            Json(json!({"id": id, "removed": true})).into_response()
        }
        Ok(false) => not_found(),
        Err(error) => {
            tracing::error!(%error, "could not remove an override");
            refuse(
                StatusCode::INTERNAL_SERVER_ERROR,
                "api_error",
                "ledger_error",
                "the override could not be removed",
            )
        }
    }
}
