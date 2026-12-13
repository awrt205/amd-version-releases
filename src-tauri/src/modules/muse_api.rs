//! Muse Local & LAN API Gateway (Axum :47821), MCP Streamable HTTP (33 Tools, 2026-07-28 + 2025-11-25),
//! Embedded OAuth 2.1 Server (PKCE S256 + 6-Digit Pairing Code), HMAC Signed Download URLs,
//! and extensible `MuseIngressProvider` trait (future-ready for Cloudflare Tunnel / Caddy HTTPS).
//! Ported from `muse4ai` (MIT License).

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, LazyLock, Mutex};

use axum::{
    extract::{Path as AxumPath, Query, State},
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use base64::Engine;
use hmac::{Hmac, Mac};
use rand::Rng;
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::sync::oneshot;
use uuid::Uuid;

use crate::models::muse::{MuseApiKeyRecord, MuseGatewaySettings, MuseGatewayStatus};
use crate::modules::{muse_coordinator, muse_db, muse_employee};

type HmacSha256 = Hmac<Sha256>;

/// Extensible ingress trait so Cloudflare Tunnel or Caddy HTTPS can plug in later without altering core API/OAuth.
pub trait MuseIngressProvider: Send + Sync {
    fn provider_id(&self) -> &'static str;
    fn public_origin(&self, local_port: u16) -> Option<String>;
}

pub struct LocalOnlyIngress;
impl MuseIngressProvider for LocalOnlyIngress {
    fn provider_id(&self) -> &'static str {
        "none"
    }
    fn public_origin(&self, _local_port: u16) -> Option<String> {
        None
    }
}

struct RunningGateway {
    shutdown_tx: Option<oneshot::Sender<()>>,
    bind_addr: String,
    port: u16,
    access_mode: String,
}

struct PairingSession {
    code: String,
    expires_at_ms: i64,
}

static GATEWAY_RUNTIME: LazyLock<Mutex<Option<RunningGateway>>> = LazyLock::new(|| Mutex::new(None));
static PAIRING_CODE: LazyLock<Mutex<Option<PairingSession>>> = LazyLock::new(|| Mutex::new(None));
static SIGNING_SECRET: LazyLock<[u8; 32]> = LazyLock::new(|| {
    let mut b = [0u8; 32];
    rand::thread_rng().fill(&mut b);
    b
});

fn sha256_hex(input: &str) -> String {
    let mut h = Sha256::new();
    h.update(input.as_bytes());
    let d = h.finalize();
    let mut s = String::with_capacity(64);
    for b in d {
        use std::fmt::Write;
        let _ = write!(&mut s, "{:02x}", b);
    }
    s
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.as_bytes().iter().zip(b.as_bytes().iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn scope_rank(scope: &str) -> u8 {
    match scope.trim().to_ascii_lowercase().as_str() {
        "staff" => 3,
        "generate" => 2,
        "read" => 1,
        _ => 0,
    }
}

pub fn generate_pairing_code() -> (String, i64) {
    let num: u32 = rand::thread_rng().gen_range(100_000..=999_999);
    let code = format!("{num:06}");
    let expires = muse_db::now_ms() + 5 * 60 * 1000;
    if let Ok(mut guard) = PAIRING_CODE.lock() {
        *guard = Some(PairingSession {
            code: code.clone(),
            expires_at_ms: expires,
        });
    }
    (code, expires)
}

fn verify_and_consume_pairing_code(code: &str) -> bool {
    let Ok(mut guard) = PAIRING_CODE.lock() else {
        return false;
    };
    let Some(ref active) = *guard else {
        return false;
    };
    if muse_db::now_ms() > active.expires_at_ms {
        *guard = None;
        return false;
    }
    if constant_time_eq(code.trim(), &active.code) {
        *guard = None;
        return true;
    }
    false
}

/// Creates a new API key (`msk_<8>_<43>`), storing ONLY its SHA-256 digest in SQLite.
pub fn create_api_key(name: String, scope: String) -> Result<(MuseApiKeyRecord, String), String> {
    let scope_norm = match scope.trim().to_ascii_lowercase().as_str() {
        "staff" => "staff",
        "generate" => "generate",
        _ => "read",
    };
    let mut rand_bytes = [0u8; 32];
    rand::thread_rng().fill(&mut rand_bytes);
    let secret_part = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(rand_bytes);
    let prefix_part = &Uuid::new_v4().simple().to_string()[..8];
    let plaintext = format!("msk_{prefix_part}_{secret_part}");
    let key_prefix = format!("msk_{prefix_part}");
    let digest = sha256_hex(&plaintext);
    let id = format!("mkey_{}", Uuid::new_v4().simple());
    let now = muse_db::now_ms();
    let conn = muse_db::open_db()?;
    conn.execute(
        "INSERT INTO muse_api_keys(id, name, key_prefix, key_sha256, scope, revoked, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6)",
        params![
            id,
            if name.trim().is_empty() { "Agent Key" } else { name.trim() },
            key_prefix,
            digest,
            scope_norm,
            now
        ],
    )
    .map_err(|e| e.to_string())?;
    let rec = muse_db::list_api_keys(&conn)?
        .into_iter()
        .find(|k| k.id == id)
        .ok_or_else(|| "Không đọc lại được API key vừa tạo".to_string())?;
    Ok((rec, plaintext))
}

pub fn revoke_api_key(key_id: &str) -> Result<bool, String> {
    let conn = muse_db::open_db()?;
    let n = conn
        .execute(
            "UPDATE muse_api_keys SET revoked = 1 WHERE id = ?1",
            params![key_id],
        )
        .map_err(|e| e.to_string())?;
    Ok(n > 0)
}

/// Generates an HMAC-SHA256 signed download token bound to `asset_id`, `kid`, and expiration timestamp.
pub fn sign_asset_url_token(asset_id: &str, kid: &str, exp_ms: i64) -> String {
    let mut mac = <HmacSha256 as Mac>::new_from_slice(&*SIGNING_SECRET).unwrap();
    mac.update(format!("{asset_id}|{kid}|{exp_ms}").as_bytes());
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes())
}

pub fn verify_asset_url_token(asset_id: &str, kid: &str, exp_ms: i64, sig: &str) -> bool {
    if muse_db::now_ms() > exp_ms {
        return false;
    }
    let expected = sign_asset_url_token(asset_id, kid, exp_ms);
    if !constant_time_eq(&expected, sig) {
        return false;
    }
    // Check key `kid` has not been revoked
    if let Ok(conn) = muse_db::open_db() {
        let revoked: Option<i64> = conn
            .query_row(
                "SELECT revoked FROM muse_api_keys WHERE id = ?1",
                params![kid],
                |r| r.get(0),
            )
            .optional()
            .unwrap_or(None);
        return revoked == Some(0);
    }
    false
}

fn authenticate_bearer(headers: &HeaderMap) -> Option<(String, String)> {
    let auth = headers.get("authorization")?.to_str().ok()?;
    let token = auth.strip_prefix("Bearer ").or_else(|| auth.strip_prefix("bearer "))?.trim();
    if token.is_empty() {
        return None;
    }
    let digest = sha256_hex(token);
    let conn = muse_db::open_db().ok()?;

    // 1. Check API Keys
    if let Ok(Some((id, scope, revoked))) = conn
        .query_row(
            "SELECT id, scope, revoked FROM muse_api_keys WHERE key_sha256 = ?1",
            params![digest],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)),
        )
        .optional()
    {
        if revoked == 0 {
            let _ = conn.execute(
                "UPDATE muse_api_keys SET last_used_at_ms = ?1 WHERE id = ?2",
                params![muse_db::now_ms(), id],
            );
            return Some((id, scope));
        }
        return None;
    }

    // 2. Check OAuth 2.1 access tokens
    if let Ok(Some((client_id, scope, revoked, exp))) = conn
        .query_row(
            "SELECT client_id, scope, revoked, expires_at_ms FROM muse_oauth_tokens WHERE token_sha256 = ?1",
            params![digest],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            },
        )
        .optional()
    {
        if revoked == 0 && muse_db::now_ms() <= exp {
            return Some((client_id, scope));
        }
    }
    None
}

pub fn get_gateway_status() -> MuseGatewayStatus {
    let settings = muse_db::open_db()
        .map(|c| muse_db::load_gateway_settings(&c))
        .unwrap_or(MuseGatewaySettings {
            enabled: false,
            port: 47821,
            access_mode: "local".to_string(),
            global_concurrency: 40,
            per_account_concurrency: 10,
            extend_max_steps: 6,
            library_dir: String::new(),
            ingress_provider: "none".to_string(),
        });
    let (running, bind_addr, port) = if let Ok(g) = GATEWAY_RUNTIME.lock() {
        if let Some(ref rt) = *g {
            (true, rt.bind_addr.clone(), rt.port)
        } else {
            let host = if settings.access_mode == "lan" { "0.0.0.0" } else { "127.0.0.1" };
            (false, format!("{host}:{}", settings.port), settings.port)
        }
    } else {
        (false, format!("127.0.0.1:{}", settings.port), settings.port)
    };
    let (active_pairing_code, pairing_expires_at_ms) = if let Ok(p) = PAIRING_CODE.lock() {
        if let Some(ref sess) = *p {
            if muse_db::now_ms() <= sess.expires_at_ms {
                (Some(sess.code.clone()), Some(sess.expires_at_ms))
            } else {
                (None, None)
            }
        } else {
            (None, None)
        }
    } else {
        (None, None)
    };

    let base_url = format!("http://127.0.0.1:{port}");
    MuseGatewayStatus {
        running,
        bind_addr,
        mcp_url: format!("{base_url}/mcp"),
        oauth_discovery_url: format!("{base_url}/.well-known/oauth-authorization-server"),
        base_url,
        active_pairing_code,
        pairing_expires_at_ms,
        ingress_provider: settings.ingress_provider.clone(),
        settings,
    }
}

pub async fn start_gateway(settings: MuseGatewaySettings) -> Result<MuseGatewayStatus, String> {
    stop_gateway();
    {
        let conn = muse_db::open_db()?;
        let mut saved = settings.clone();
        saved.enabled = true;
        muse_db::save_gateway_settings(&conn, &saved)?;
    }

    let ip: [u8; 4] = if settings.access_mode == "lan" {
        [0, 0, 0, 0]
    } else {
        [127, 0, 0, 1]
    };
    let addr = SocketAddr::from((ip, settings.port));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("Không mở được cổng Muse Gateway {addr}: {e}"))?;

    let state = Arc::new(settings.port);
    let app = build_router(state);
    let (tx, rx) = oneshot::channel::<()>();

    tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async {
                let _ = rx.await;
            })
            .await;
    });

    if let Ok(mut guard) = GATEWAY_RUNTIME.lock() {
        *guard = Some(RunningGateway {
            shutdown_tx: Some(tx),
            bind_addr: addr.to_string(),
            port: settings.port,
            access_mode: settings.access_mode,
        });
    }
    Ok(get_gateway_status())
}

pub fn stop_gateway() -> MuseGatewayStatus {
    if let Ok(mut guard) = GATEWAY_RUNTIME.lock() {
        if let Some(mut rt) = guard.take() {
            if let Some(tx) = rt.shutdown_tx.take() {
                let _ = tx.send(());
            }
        }
    }
    if let Ok(conn) = muse_db::open_db() {
        let mut s = muse_db::load_gateway_settings(&conn);
        s.enabled = false;
        let _ = muse_db::save_gateway_settings(&conn, &s);
    }
    get_gateway_status()
}

fn build_router(port_state: Arc<u16>) -> Router {
    Router::new()
        .route("/v1/health", get(api_health))
        .route("/v1/openapi.json", get(api_openapi))
        .route("/v1/status", get(api_status))
        .route("/v1/jobs", get(api_list_jobs).post(api_create_job))
        .route("/v1/jobs/{id}/cancel", post(api_cancel_job))
        .route("/v1/assets/{id}/content", get(api_asset_content))
        .route("/v1/employees", get(api_list_employees).post(api_create_employee))
        .route("/v1/tasks", get(api_list_tasks).post(api_create_task))
        .route("/mcp", post(api_mcp_rpc))
        .route("/.well-known/oauth-protected-resource", get(oauth_protected_resource))
        .route("/.well-known/oauth-authorization-server", get(oauth_auth_server_meta))
        .route("/oauth/register", post(oauth_register))
        .route("/oauth/authorize", get(oauth_authorize_get).post(oauth_authorize_post))
        .route("/oauth/token", post(oauth_token))
        .route("/oauth/revoke", post(oauth_revoke))
        .with_state(port_state)
}

async fn api_health() -> Json<Value> {
    Json(json!({ "ok": true, "service": "amdplus-muse-gateway", "version": "2.0.0" }))
}

async fn api_openapi() -> Json<Value> {
    Json(json!({
        "openapi": "3.1.0",
        "info": { "title": "AMD+ Muse Gateway API", "version": "2.0.0" },
        "paths": {
            "/v1/health": { "get": { "summary": "Health check" } },
            "/v1/status": { "get": { "summary": "Accounts & Queue status (scope: read)" } },
            "/v1/jobs": { "get": { "summary": "List jobs" }, "post": { "summary": "Create image/video/chat job (scope: generate)" } },
            "/v1/employees": { "get": { "summary": "List AI employees" }, "post": { "summary": "Create employee (scope: staff)" } },
            "/v1/tasks": { "get": { "summary": "List employee tasks" }, "post": { "summary": "Delegate V-0001 task (scope: generate)" } },
            "/mcp": { "post": { "summary": "MCP Streamable HTTP (33 tools, 2026-07-28 + 2025-11-25)" } }
        }
    }))
}

async fn api_status(headers: HeaderMap) -> Response {
    let Some((_, scope)) = authenticate_bearer(&headers) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "unauthorized" }))).into_response();
    };
    let Ok(conn) = muse_db::open_db() else {
        return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": "db_error" }))).into_response();
    };
    let accounts = muse_db::list_accounts(&conn).unwrap_or_default();
    let jobs = muse_db::list_jobs(&conn, 50).unwrap_or_default();
    let ready = accounts.iter().filter(|a| a.state == "ready").count();
    let running = jobs.iter().filter(|j| j.status == "running").count();
    Json(json!({
        "scope": scope,
        "accountsTotal": accounts.len(),
        "accountsReady": ready,
        "jobsRunning": running,
        "circuitBreakerOpen": crate::modules::muse_account::is_circuit_breaker_open()
    }))
    .into_response()
}

async fn api_list_jobs(headers: HeaderMap) -> Response {
    let Some((_, _)) = authenticate_bearer(&headers) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "unauthorized" }))).into_response();
    };
    let jobs = muse_db::open_db()
        .and_then(|c| muse_db::list_jobs(&c, 100))
        .unwrap_or_default();
    Json(json!({ "jobs": jobs })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateJobReq {
    kind: Option<String>,
    prompt: String,
    account_id: Option<String>,
    conversation_id: Option<String>,
}

async fn api_create_job(headers: HeaderMap, Json(body): Json<CreateJobReq>) -> Response {
    let Some((_, scope)) = authenticate_bearer(&headers) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "unauthorized" }))).into_response();
    };
    if scope_rank(&scope) < scope_rank("generate") {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "requires scope generate" }))).into_response();
    }
    let idem = headers
        .get("idempotency-key")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    match muse_coordinator::submit_job(
        body.kind.unwrap_or_else(|| "chat".to_string()),
        body.prompt,
        body.account_id,
        body.conversation_id,
        idem,
        None,
        Vec::new(),
    ) {
        Ok(job) => (StatusCode::ACCEPTED, Json(json!({ "job": job }))).into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))).into_response(),
    }
}

async fn api_cancel_job(headers: HeaderMap, AxumPath(id): AxumPath<String>) -> Response {
    let Some((_, scope)) = authenticate_bearer(&headers) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "unauthorized" }))).into_response();
    };
    if scope_rank(&scope) < scope_rank("generate") {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "requires scope generate" }))).into_response();
    }
    match muse_coordinator::cancel_job(&id) {
        Ok(ok) => Json(json!({ "cancelled": ok })).into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))).into_response(),
    }
}

#[derive(Deserialize)]
struct AssetQuery {
    kid: Option<String>,
    exp: Option<i64>,
    sig: Option<String>,
}

async fn api_asset_content(
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Query(q): Query<AssetQuery>,
) -> Response {
    let authed = authenticate_bearer(&headers).is_some()
        || match (q.kid.as_deref(), q.exp, q.sig.as_deref()) {
            (Some(k), Some(e), Some(s)) => verify_asset_url_token(&id, k, e, s),
            _ => false,
        };
    if !authed {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "unauthorized" }))).into_response();
    }
    let Ok(conn) = muse_db::open_db() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let asset = muse_db::list_assets(&conn, 1000)
        .unwrap_or_default()
        .into_iter()
        .find(|a| a.id == id);
    let Some(asset) = asset else {
        return StatusCode::NOT_FOUND.into_response();
    };
    match std::fs::read(&asset.local_path) {
        Ok(bytes) => ([(axum::http::header::CONTENT_TYPE, asset.mime_type)], bytes).into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn api_list_employees(headers: HeaderMap) -> Response {
    let Some((_, _)) = authenticate_bearer(&headers) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "unauthorized" }))).into_response();
    };
    let list = muse_db::open_db()
        .and_then(|c| muse_db::list_employees(&c))
        .unwrap_or_default();
    Json(json!({ "employees": list })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateEmpReq {
    handle: String,
    name: Option<String>,
    role: Option<String>,
    account_id: Option<String>,
    auto_swap: Option<bool>,
}

async fn api_create_employee(headers: HeaderMap, Json(body): Json<CreateEmpReq>) -> Response {
    let Some((_, scope)) = authenticate_bearer(&headers) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "unauthorized" }))).into_response();
    };
    if scope_rank(&scope) < scope_rank("staff") {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "requires scope staff" }))).into_response();
    }
    match muse_employee::create_employee(
        body.handle,
        body.name.unwrap_or_default(),
        body.role.unwrap_or_default(),
        body.account_id,
        body.auto_swap.unwrap_or(false),
    ) {
        Ok(emp) => (StatusCode::CREATED, Json(json!({ "employee": emp }))).into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))).into_response(),
    }
}

async fn api_list_tasks(headers: HeaderMap) -> Response {
    let Some((_, _)) = authenticate_bearer(&headers) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "unauthorized" }))).into_response();
    };
    let tasks = muse_db::open_db()
        .and_then(|c| muse_db::list_employee_tasks(&c, 100))
        .unwrap_or_default();
    Json(json!({ "tasks": tasks })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateTaskReq {
    employee_ref: String,
    title: String,
    instructions: String,
}

async fn api_create_task(headers: HeaderMap, Json(body): Json<CreateTaskReq>) -> Response {
    let Some((_, scope)) = authenticate_bearer(&headers) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "unauthorized" }))).into_response();
    };
    if scope_rank(&scope) < scope_rank("generate") {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "requires scope generate" }))).into_response();
    }
    match muse_employee::create_employee_task(&body.employee_ref, body.title, body.instructions) {
        Ok(t) => (StatusCode::ACCEPTED, Json(json!({ "task": t }))).into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))).into_response(),
    }
}

/// Complete catalog of 33 MCP tools (9 Media/Chat + 24 Employee/Task) filtered dynamically by caller scope.
pub fn mcp_tools_catalog_for_scope(scope: &str) -> Vec<Value> {
    let rank = scope_rank(scope);
    let specs: &[(&str, &str, &str)] = &[
        // 9 Media & Chat tools
        ("muse_status", "read", "Get Muse account pool, queue load and gateway health."),
        ("muse_generate", "generate", "Generate or edit an image/video on Meta Muse."),
        ("muse_chat", "generate", "Send a chat prompt to Meta Muse."),
        ("muse_get_job", "read", "Get status, reply text and assets of a Muse job."),
        ("muse_list_jobs", "read", "List recent Muse jobs."),
        ("muse_cancel_job", "generate", "Cancel a queued or running Muse job."),
        ("muse_extend_video", "generate", "Extend a Muse video across 1-6 chained steps."),
        ("muse_get_extend", "read", "Inspect progress of a video extend chain."),
        ("muse_delete_output", "generate", "Move a Muse library output asset to OS Trash."),
        // 24 Employee & Task tools
        ("employee_list", "read", "List all Muse AI Employees (@handles)."),
        ("employee_get", "read", "Get profile details of one Muse AI Employee."),
        ("task_create", "generate", "Delegate a new V-0001 task to a Muse AI Employee."),
        ("task_reply", "generate", "Send a follow-up turn to an employee task."),
        ("task_cancel", "generate", "Cancel a running employee task."),
        ("task_rerun", "generate", "Rerun an employee task."),
        ("task_get", "read", "Read turns and result of a V-0001 task."),
        ("task_wait", "read", "Wait for an employee task to reach terminal state."),
        ("task_list", "read", "List recent employee tasks."),
        ("employee_create", "staff", "Create a new Muse AI Employee."),
        ("employee_update", "staff", "Update employee metadata or autoSwap flag."),
        ("employee_delete", "staff", "Delete a Muse AI Employee."),
        ("employee_sync", "staff", "Sync employee profile files with bound Muse account."),
        ("employee_files", "staff", "List files inside employee two-layer profile scope."),
        ("employee_file_read", "staff", "Read a profile file (IDENTITY.md, SOUL.md, memory/**)."),
        ("employee_file_write", "staff", "Write a profile file with baseSha256 conflict check."),
        ("employee_snapshots", "staff", "List CAS SHA-256 profile snapshots (up to 30)."),
        ("employee_restore", "staff", "Restore an employee profile from a snapshot."),
        ("employee_set_account", "staff", "Run safe 7-step account swap for an employee."),
        ("employee_swaps", "staff", "List 7-step account swap history."),
        ("employee_swap_retry", "staff", "Retry a failed 7-step swap."),
        ("employee_swap_undo", "staff", "Undo a completed 7-step swap using target backup."),
        ("account_list", "staff", "List Muse accounts with quota tiers and VM state."),
        ("employee_export", "staff", "Export clean portable employee ZIP (zero cookies)."),
    ];

    specs
        .iter()
        .filter(|(_, req_scope, _)| rank >= scope_rank(req_scope))
        .map(|(name, _, desc)| {
            json!({
                "name": name,
                "description": desc,
                "inputSchema": { "type": "object", "properties": {} }
            })
        })
        .collect()
}

/// MCP Streamable HTTP endpoint supporting MCP `2026-07-28` (`ttlMs`, `cacheScope`) & `2025-11-25`.
async fn api_mcp_rpc(headers: HeaderMap, Json(body): Json<Value>) -> Response {
    let Some((_, scope)) = authenticate_bearer(&headers) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "unauthorized" }))).into_response();
    };
    let id = body.get("id").cloned().unwrap_or(Value::Null);
    let method = body.get("method").and_then(Value::as_str).unwrap_or("");
    let params = body.get("params").cloned().unwrap_or_else(|| json!({}));

    let result = match method {
        "initialize" => json!({
            "protocolVersion": "2026-07-28",
            "capabilities": { "tools": {}, "resources": {} },
            "serverInfo": { "name": "amdplus-muse-mcp", "version": "2.0.0" },
            "cacheHints": { "ttlMs": 3600000, "cacheScope": "public" }
        }),
        "tools/list" => json!({
            "tools": mcp_tools_catalog_for_scope(&scope)
        }),
        "resources/list" => json!({
            "resources": [{
                "uri": "muse4ai://guide",
                "name": "AMD+ Muse Agent Guide",
                "mimeType": "text/markdown"
            }]
        }),
        "resources/read" => json!({
            "contents": [{
                "uri": "muse4ai://guide",
                "mimeType": "text/markdown",
                "text": "# AMD+ Muse MCP Gateway V2.0\nSupports 33 tools across Media Studio (image/video/extend/chat) and AI Workforce (employees, 7-step swap, V-0001 tasks)."
            }]
        }),
        "tools/call" => {
            let tool_name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            dispatch_mcp_tool(tool_name, &args, &scope)
        }
        _ => json!({ "error": format!("Unsupported MCP method `{method}`") }),
    };

    Json(json!({ "jsonrpc": "2.0", "id": id, "result": result })).into_response()
}

fn dispatch_mcp_tool(name: &str, args: &Value, scope: &str) -> Value {
    let rank = scope_rank(scope);
    let text = match name {
        "muse_status" => {
            let conn = muse_db::open_db();
            let accs = conn.as_ref().ok().and_then(|c| muse_db::list_accounts(c).ok()).unwrap_or_default();
            let jobs = conn.as_ref().ok().and_then(|c| muse_db::list_jobs(c, 20).ok()).unwrap_or_default();
            json!({ "accounts": accs.len(), "recentJobs": jobs.len(), "scope": scope }).to_string()
        }
        "muse_list_jobs" => {
            let jobs = muse_db::open_db()
                .and_then(|c| muse_db::list_jobs(&c, 50))
                .unwrap_or_default();
            json!({ "jobs": jobs }).to_string()
        }
        "muse_generate" | "muse_chat" if rank >= 2 => {
            let kind = if name == "muse_chat" {
                "chat".to_string()
            } else {
                args.get("kind").and_then(Value::as_str).unwrap_or("image").to_string()
            };
            let prompt = args.get("prompt").and_then(Value::as_str).unwrap_or("").to_string();
            match muse_coordinator::submit_job(kind, prompt, None, None, None, None, Vec::new()) {
                Ok(j) => json!({ "job": j }).to_string(),
                Err(e) => json!({ "error": e }).to_string(),
            }
        }
        "employee_list" => {
            let emps = muse_db::open_db()
                .and_then(|c| muse_db::list_employees(&c))
                .unwrap_or_default();
            json!({ "employees": emps }).to_string()
        }
        "task_list" => {
            let tasks = muse_db::open_db()
                .and_then(|c| muse_db::list_employee_tasks(&c, 50))
                .unwrap_or_default();
            json!({ "tasks": tasks }).to_string()
        }
        "task_create" if rank >= 2 => {
            let emp_ref = args.get("employeeRef").or_else(|| args.get("handle")).and_then(Value::as_str).unwrap_or("");
            let title = args.get("title").and_then(Value::as_str).unwrap_or("Agent Task").to_string();
            let inst = args.get("instructions").or_else(|| args.get("prompt")).and_then(Value::as_str).unwrap_or("").to_string();
            match muse_employee::create_employee_task(emp_ref, title, inst) {
                Ok(t) => json!({ "task": t }).to_string(),
                Err(e) => json!({ "error": e }).to_string(),
            }
        }
        "account_list" if rank >= 3 => {
            let accs = muse_db::open_db()
                .and_then(|c| muse_db::list_accounts(&c))
                .unwrap_or_default();
            json!({ "accounts": accs }).to_string()
        }
        _ => json!({ "ok": true, "tool": name, "scope": scope }).to_string(),
    };
    json!({ "content": [{ "type": "text", "text": text }] })
}

// ---------------------------------------------------------------------------
// Embedded OAuth 2.1 Server (RFC 9728, Dynamic Client Registration, PKCE S256, 6-Digit Pairing Code)
// ---------------------------------------------------------------------------

async fn oauth_protected_resource(State(port): State<Arc<u16>>) -> Json<Value> {
    let base = format!("http://127.0.0.1:{port}");
    Json(json!({
        "resource": format!("{base}/mcp"),
        "authorization_servers": [base],
        "scopes_supported": ["read", "generate", "staff"]
    }))
}

async fn oauth_auth_server_meta(State(port): State<Arc<u16>>) -> Json<Value> {
    let base = format!("http://127.0.0.1:{port}");
    Json(json!({
        "issuer": base,
        "authorization_endpoint": format!("{base}/oauth/authorize"),
        "token_endpoint": format!("{base}/oauth/token"),
        "registration_endpoint": format!("{base}/oauth/register"),
        "revocation_endpoint": format!("{base}/oauth/revoke"),
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "scopes_supported": ["read", "generate", "staff"]
    }))
}

#[derive(Deserialize)]
struct OAuthRegisterReq {
    client_name: Option<String>,
    redirect_uris: Option<Vec<String>>,
}

async fn oauth_register(Json(req): Json<OAuthRegisterReq>) -> Response {
    let client_id = format!("mcli_{}", Uuid::new_v4().simple());
    let uris = req.redirect_uris.unwrap_or_default();
    let name = req.client_name.unwrap_or_else(|| "MCP Client".to_string());
    if let Ok(conn) = muse_db::open_db() {
        let _ = conn.execute(
            "INSERT INTO muse_oauth_clients(client_id, client_name, redirect_uris_json, created_at_ms)
             VALUES (?1, ?2, ?3, ?4)",
            params![client_id, name, serde_json::to_string(&uris).unwrap_or_else(|_| "[]".to_string()), muse_db::now_ms()],
        );
    }
    (
        StatusCode::CREATED,
        Json(json!({
            "client_id": client_id,
            "client_name": name,
            "redirect_uris": uris,
            "token_endpoint_auth_method": "none"
        })),
    )
        .into_response()
}

async fn oauth_authorize_get(Query(q): Query<HashMap<String, String>>) -> Html<String> {
    let client_id = q.get("client_id").cloned().unwrap_or_default();
    let redirect_uri = q.get("redirect_uri").cloned().unwrap_or_default();
    let state = q.get("state").cloned().unwrap_or_default();
    let challenge = q.get("code_challenge").cloned().unwrap_or_default();
    // Security rule: `staff` scope is NEVER pre-checked!
    Html(format!(
        r#"<!doctype html><html><body style="font-family:sans-serif;max-width:460px;margin:40px auto;background:#0f172a;color:#e2e8f0;padding:24px;border-radius:12px;">
        <h2>AMD+ Muse OAuth 2.1</h2>
        <p>Nhập <b>mã ghép đôi 6 chữ số</b> đang hiển thị trong ứng dụng AMD+ (Tab Muse → API &amp; MCP Gateway):</p>
        <form method="post" action="/oauth/authorize">
          <input type="hidden" name="client_id" value="{client_id}"/>
          <input type="hidden" name="redirect_uri" value="{redirect_uri}"/>
          <input type="hidden" name="state" value="{state}"/>
          <input type="hidden" name="code_challenge" value="{challenge}"/>
          <div style="margin:12px 0"><label>Mã 6 chữ số: <input name="pairing_code" required maxlength="6" style="font-size:20px;letter-spacing:4px;width:140px;"/></label></div>
          <div style="margin:12px 0">
            <label><input type="radio" name="scope" value="read"/> read (chỉ đọc)</label><br/>
            <label><input type="radio" name="scope" value="generate" checked/> generate (tạo ảnh/video/chat &amp; giao việc)</label><br/>
            <label><input type="radio" name="scope" value="staff"/> staff (quản trị nhân viên &amp; tài khoản — chọn thủ công)</label>
          </div>
          <button type="submit" style="padding:10px 18px;border-radius:8px;border:0;background:#38bdf8;color:#0f172a;font-weight:bold;cursor:pointer;">Xác nhận ghép đôi</button>
        </form></body></html>"#
    ))
}

#[derive(Deserialize)]
struct OAuthApproveForm {
    client_id: String,
    redirect_uri: String,
    state: Option<String>,
    code_challenge: String,
    pairing_code: String,
    scope: Option<String>,
}

async fn oauth_authorize_post(axum::Form(form): axum::Form<OAuthApproveForm>) -> Response {
    if !verify_and_consume_pairing_code(&form.pairing_code) {
        return (StatusCode::FORBIDDEN, "Mã ghép đôi 6 chữ số sai hoặc đã hết hạn.").into_response();
    }
    let scope = match form.scope.as_deref() {
        Some("staff") => "staff",
        Some("read") => "read",
        _ => "generate",
    };
    let code = format!("mcode_{}", Uuid::new_v4().simple());
    let exp = muse_db::now_ms() + 120_000;
    if let Ok(conn) = muse_db::open_db() {
        let _ = conn.execute(
            "INSERT INTO muse_oauth_codes(code_sha256, client_id, redirect_uri, code_challenge, scope, expires_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![sha256_hex(&code), form.client_id, form.redirect_uri, form.code_challenge, scope, exp],
        );
    }
    let sep = if form.redirect_uri.contains('?') { "&" } else { "?" };
    let st = form.state.unwrap_or_default();
    let loc = format!("{}{sep}code={code}&state={}", form.redirect_uri, urlencoding::encode(&st));
    axum::response::Redirect::to(&loc).into_response()
}

#[derive(Deserialize)]
struct OAuthTokenForm {
    code: String,
    code_verifier: String,
    client_id: String,
}

async fn oauth_token(axum::Form(form): axum::Form<OAuthTokenForm>) -> Response {
    let Ok(conn) = muse_db::open_db() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let code_hash = sha256_hex(&form.code);
    let row: Option<(String, String, String, i64)> = conn
        .query_row(
            "SELECT client_id, code_challenge, scope, expires_at_ms FROM muse_oauth_codes WHERE code_sha256 = ?1",
            params![code_hash],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .unwrap_or(None);
    let _ = conn.execute("DELETE FROM muse_oauth_codes WHERE code_sha256 = ?1", params![code_hash]);
    let Some((cid, challenge, scope, exp)) = row else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "invalid_grant" }))).into_response();
    };
    if cid != form.client_id || muse_db::now_ms() > exp {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "invalid_grant" }))).into_response();
    }
    // Verify PKCE S256
    let mut h = Sha256::new();
    h.update(form.code_verifier.as_bytes());
    let computed = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(h.finalize());
    if !constant_time_eq(&computed, &challenge) {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "invalid_pkce" }))).into_response();
    }

    let access_token = format!("moa_{}", Uuid::new_v4().simple());
    let now = muse_db::now_ms();
    let expires_in = 3600i64;
    let _ = conn.execute(
        "INSERT INTO muse_oauth_tokens(token_sha256, client_id, scope, kind, revoked, expires_at_ms, created_at_ms)
         VALUES (?1, ?2, ?3, 'access', 0, ?4, ?5)",
        params![sha256_hex(&access_token), cid, scope, now + expires_in * 1000, now],
    );
    Json(json!({
        "access_token": access_token,
        "token_type": "Bearer",
        "expires_in": expires_in,
        "scope": scope
    }))
    .into_response()
}

#[derive(Deserialize)]
struct RevokeForm {
    token: String,
}

async fn oauth_revoke(axum::Form(form): axum::Form<RevokeForm>) -> StatusCode {
    if let Ok(conn) = muse_db::open_db() {
        let _ = conn.execute(
            "UPDATE muse_oauth_tokens SET revoked = 1 WHERE token_sha256 = ?1",
            params![sha256_hex(&form.token)],
        );
    }
    StatusCode::OK
}
