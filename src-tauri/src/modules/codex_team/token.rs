use super::schema::{TeamError, TeamErrorCode, TokenSource};
use crate::models::codex::CodexAccount;
use crate::modules::{codex_account, codex_proxy_runtime, logger};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{LazyLock, RwLock};
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::Url;

const WEB_SESSION_WINDOW_PREFIX: &str = "codex-team-session-";
const WEB_SESSION_LOGIN_TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Debug, Clone)]
pub struct WebSessionEntry {
    pub access_token: String,
    pub workspace_id: String,
    pub user_id: Option<String>,
    pub plan_type: Option<String>,
    pub expires_at: Option<i64>,
}

impl WebSessionEntry {
    pub fn is_expired(&self) -> bool {
        let now = Utc::now().timestamp();
        self.expires_at.is_some_and(|exp| exp <= now + 30)
    }
}

/// RAM-only store for Option B (`chatgpt.com/api/auth/session`) access tokens.
/// Never persisted to disk and never modifies saved Codex account schemas.
static WEB_SESSIONS: LazyLock<RwLock<HashMap<String, WebSessionEntry>>> =
    LazyLock::new(|| RwLock::new(HashMap::new()));

#[derive(Debug, Clone)]
pub struct JwtAuthClaims {
    pub workspace_id: Option<String>,
    pub user_id: Option<String>,
    pub email: Option<String>,
    pub plan_type: Option<String>,
    pub exp: Option<i64>,
}

pub fn decode_jwt_claims(token: &str) -> Option<JwtAuthClaims> {
    let mut parts = token.trim().split('.');
    let _header = parts.next()?;
    let payload_b64 = parts.next()?;
    let bytes = URL_SAFE_NO_PAD.decode(payload_b64).ok()?;
    let value: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    let auth = value.get("https://api.openai.com/auth");

    let workspace_id = auth
        .and_then(|a| {
            a.get("chatgpt_account_id")
                .or_else(|| a.get("account_id"))
                .and_then(|v| v.as_str())
        })
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let user_id = auth
        .and_then(|a| {
            a.get("chatgpt_user_id")
                .or_else(|| a.get("user_id"))
                .and_then(|v| v.as_str())
        })
        .or_else(|| value.get("sub").and_then(|v| v.as_str()))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let email = value
        .get("email")
        .and_then(|v| v.as_str())
        .or_else(|| {
            value
                .get("https://api.openai.com/profile")
                .and_then(|p| p.get("email"))
                .and_then(|v| v.as_str())
        })
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let plan_type = auth
        .and_then(|a| a.get("chatgpt_plan_type").and_then(|v| v.as_str()))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let exp = value.get("exp").and_then(|v| v.as_i64());

    Some(JwtAuthClaims {
        workspace_id,
        user_id,
        email,
        plan_type,
        exp,
    })
}

pub fn is_team_like_plan(plan: Option<&str>) -> bool {
    let Some(raw) = plan else {
        return false;
    };
    let upper = raw.trim().to_ascii_uppercase();
    upper.contains("TEAM")
        || upper.contains("BUSINESS")
        || upper.contains("ENTERPRISE")
        || upper.contains("EDU")
}

#[derive(Debug, Clone)]
pub struct ResolvedTeamToken {
    pub account: CodexAccount,
    pub access_token: String,
    pub workspace_id: String,
    pub actor_user_id: Option<String>,
    pub actor_email: Option<String>,
    pub token_source: TokenSource,
    pub observed_generation: u64,
}

pub fn get_ram_web_session(account_id: &str) -> Option<WebSessionEntry> {
    let guard = WEB_SESSIONS.read().ok()?;
    let entry = guard.get(account_id)?;
    if entry.is_expired() {
        return None;
    }
    Some(entry.clone())
}

pub fn set_ram_web_session(account_id: &str, entry: WebSessionEntry) {
    if let Ok(mut guard) = WEB_SESSIONS.write() {
        guard.insert(account_id.to_string(), entry);
    }
}

pub fn clear_ram_web_session(account_id: &str) {
    if let Ok(mut guard) = WEB_SESSIONS.write() {
        guard.remove(account_id);
    }
}

fn expected_workspace_id(account: &CodexAccount) -> Option<String> {
    account
        .account_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| {
            codex_account::extract_chatgpt_account_id_from_access_token(
                &account.tokens.access_token,
            )
        })
}

pub async fn resolve_token(account_id: &str) -> Result<ResolvedTeamToken, TeamError> {
    let account = codex_account::prepare_account_for_quota_query(account_id)
        .await
        .map_err(|err| {
            if err.contains("账号不存在") {
                TeamError::new(TeamErrorCode::AccountNotFound, "Không tìm thấy tài khoản Codex.")
            } else {
                TeamError::new(TeamErrorCode::AuthExpired, err)
            }
        })?;

    if account.is_api_key_auth()
        || account.is_agent_identity_auth()
        || codex_account::is_pending_oauth_account(&account)
    {
        return Err(TeamError::new(
            TeamErrorCode::NotTeamAccount,
            "Quản lý thành viên Team chỉ hỗ trợ tài khoản Codex OAuth gói Team/Business.",
        ));
    }

    let workspace_id = expected_workspace_id(&account).ok_or_else(|| {
        TeamError::new(
            TeamErrorCode::WorkspaceMismatch,
            "Không xác định được workspace Team (chatgpt_account_id). Hãy đăng nhập lại tài khoản vào workspace Team.",
        )
    })?;

    // Prefer a valid RAM-only web session token (Option B) if the user signed in for this account.
    if let Some(web) = get_ram_web_session(account_id) {
        if web.workspace_id == workspace_id {
            let claims = decode_jwt_claims(&web.access_token);
            return Ok(ResolvedTeamToken {
                actor_user_id: web
                    .user_id
                    .or_else(|| claims.as_ref().and_then(|c| c.user_id.clone()))
                    .or_else(|| account.user_id.clone()),
                actor_email: claims
                    .as_ref()
                    .and_then(|c| c.email.clone())
                    .or_else(|| Some(account.email.clone())),
                observed_generation: account.token_generation,
                account,
                access_token: web.access_token,
                workspace_id,
                token_source: TokenSource::WebSession,
            });
        } else {
            clear_ram_web_session(account_id);
        }
    }

    let access_token = account.tokens.access_token.trim().to_string();
    if access_token.is_empty() {
        return Err(TeamError::new(
            TeamErrorCode::AuthExpired,
            "Tài khoản không có access_token hợp lệ. Hãy đăng nhập lại.",
        ));
    }

    let claims = decode_jwt_claims(&access_token);
    if let Some(claim_ws) = claims.as_ref().and_then(|c| c.workspace_id.as_deref()) {
        if claim_ws != workspace_id {
            return Err(TeamError::new(
                TeamErrorCode::WorkspaceMismatch,
                "Token hiện tại không thuộc workspace Team này. Hãy đăng nhập lại tài khoản vào đúng workspace Team.",
            ));
        }
    }

    Ok(ResolvedTeamToken {
        actor_user_id: claims
            .as_ref()
            .and_then(|c| c.user_id.clone())
            .or_else(|| account.user_id.clone()),
        actor_email: claims
            .as_ref()
            .and_then(|c| c.email.clone())
            .or_else(|| Some(account.email.clone())),
        observed_generation: account.token_generation,
        account,
        access_token,
        workspace_id,
        token_source: TokenSource::CodexOauth,
    })
}

/// Refreshes the Codex OAuth token ONCE using the existing managed token authority lock.
pub async fn refresh_codex_oauth_once(
    account_id: &str,
    observed_generation: u64,
) -> Result<ResolvedTeamToken, TeamError> {
    codex_account::force_refresh_managed_account_after_observed(
        account_id,
        observed_generation,
        "codex_team_401",
    )
    .await
    .map_err(|err| {
        TeamError::new(
            TeamErrorCode::AuthExpired,
            format!("Làm mới phiên đăng nhập thất bại: {}", err),
        )
    })?;
    resolve_token(account_id).await
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebSessionStartResult {
    pub ok: bool,
    pub workspace_id: String,
    pub expires_at: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct CapturedSessionPayload {
    #[serde(rename = "accessToken")]
    access_token: Option<String>,
    expires: Option<String>,
}

/// Option B: open an ephemeral incognito WebView to `https://chatgpt.com/` so the user
/// signs into their Team workspace directly. Reads `/api/auth/session` -> `accessToken`
/// strictly into RAM (never persisted to disk, no new Tauri permissions required).
pub async fn start_web_session_login(
    app: AppHandle,
    account_id: &str,
) -> Result<WebSessionStartResult, TeamError> {
    let account_id_owned = account_id.to_string();
    let account = tauri::async_runtime::spawn_blocking(move || {
        codex_account::load_account(&account_id_owned)
    })
    .await
    .map_err(|_| TeamError::new(TeamErrorCode::Internal, "Không thể tải tài khoản Codex."))?
    .ok_or_else(|| TeamError::new(TeamErrorCode::AccountNotFound, "Không tìm thấy tài khoản Codex."))?;

    let expected_ws = expected_workspace_id(&account).ok_or_else(|| {
        TeamError::new(
            TeamErrorCode::WorkspaceMismatch,
            "Tài khoản chưa có mã workspace Team (chatgpt_account_id).",
        )
    })?;

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| TeamError::new(TeamErrorCode::Internal, format!("Không mở được cổng cục bộ: {}", e)))?;
    let port = listener
        .local_addr()
        .map_err(|e| TeamError::new(TeamErrorCode::Internal, e.to_string()))?
        .port();
    let nonce = uuid::Uuid::new_v4().to_string();
    let window_label = format!(
        "{}{}",
        WEB_SESSION_WINDOW_PREFIX,
        &uuid::Uuid::new_v4().simple().to_string()[..8]
    );

    let browser_proxy = match codex_proxy_runtime::ensure(&account.id).await {
        Ok(Some(url_str)) => Url::parse(&url_str).ok(),
        _ => None,
    };

    let init_script = format!(
        r#"(function() {{
  if (window.__amdCodexTeamSessionBridge) return;
  window.__amdCodexTeamSessionBridge = true;
  const endpoint = "http://127.0.0.1:{port}/session?nonce={nonce}";
  let stopped = false;
  async function tick() {{
    if (stopped) return;
    try {{
      if (location.hostname !== "chatgpt.com" && location.hostname !== "admin.openai.com") return;
      const resp = await fetch("https://chatgpt.com/api/auth/session", {{ credentials: "include" }});
      if (!resp.ok) return;
      const data = await resp.json();
      if (!data || typeof data.accessToken !== "string" || data.accessToken.length < 20) return;
      const push = await fetch(endpoint, {{
        method: "POST",
        headers: {{ "Content-Type": "application/json" }},
        body: JSON.stringify({{ accessToken: data.accessToken, expires: data.expires || null }})
      }});
      if (push.ok) {{
        const res = await push.json().catch(() => ({{}}));
        if (res && res.accepted) {{
          stopped = true;
        }}
      }}
    }} catch (_err) {{}}
  }}
  setInterval(tick, 1800);
  setTimeout(tick, 900);
}})();"#,
        port = port,
        nonce = nonce
    );

    let start_url = Url::parse("https://chatgpt.com/")
        .map_err(|e| TeamError::new(TeamErrorCode::Internal, e.to_string()))?;

    let mut builder = WebviewWindowBuilder::new(&app, &window_label, WebviewUrl::External(start_url))
        .title("Đăng nhập phiên ChatGPT Team (RAM-only · AMD+)")
        .inner_size(980.0, 740.0)
        .min_inner_size(680.0, 560.0)
        .center()
        .incognito(true)
        .initialization_script(&init_script)
        .on_navigation(|url| matches!(url.scheme(), "https" | "about"));

    if let Some(proxy) = browser_proxy {
        #[cfg(windows)]
        {
            if let Ok(cache_dir) = app.path().app_cache_dir() {
                let isolated = cache_dir
                    .join("codex-team-webview")
                    .join(&window_label);
                builder = builder.data_directory(isolated);
            }
        }
        builder = builder.proxy_url(proxy);
    }

    builder.build().map_err(|e| {
        TeamError::new(
            TeamErrorCode::Internal,
            format!("Không thể mở cửa sổ đăng nhập ChatGPT: {}", e),
        )
    })?;

    let accept_future = async {
        loop {
            if app.get_webview_window(&window_label).is_none() {
                return Err(TeamError::new(
                    TeamErrorCode::AuthExpired,
                    "Cửa sổ đăng nhập đã bị đóng trước khi lấy được phiên Team.",
                ));
            }
            let accepted = tokio::time::timeout(Duration::from_secs(2), listener.accept()).await;
            let (mut stream, _) = match accepted {
                Ok(Ok(pair)) => pair,
                Ok(Err(e)) => {
                    return Err(TeamError::new(
                        TeamErrorCode::Internal,
                        format!("Lỗi kênh nhận phiên cục bộ: {}", e),
                    ));
                }
                Err(_) => continue,
            };

            let mut buf = vec![0u8; 32 * 1024];
            let n = match tokio::time::timeout(Duration::from_secs(5), stream.read(&mut buf)).await
            {
                Ok(Ok(n)) if n > 0 => n,
                _ => continue,
            };
            let raw = String::from_utf8_lossy(&buf[..n]);
            let first_line = raw.lines().next().unwrap_or("");
            let cors_headers = "Access-Control-Allow-Origin: https://chatgpt.com\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n";

            if first_line.starts_with("OPTIONS ") {
                let resp = format!(
                    "HTTP/1.1 204 No Content\r\n{}Content-Length: 0\r\nConnection: close\r\n\r\n",
                    cors_headers
                );
                let _ = stream.write_all(resp.as_bytes()).await;
                continue;
            }

            let expected_path = format!("POST /session?nonce={} ", nonce);
            if !first_line.starts_with(&expected_path) {
                let resp = format!(
                    "HTTP/1.1 403 Forbidden\r\n{}Content-Length: 0\r\nConnection: close\r\n\r\n",
                    cors_headers
                );
                let _ = stream.write_all(resp.as_bytes()).await;
                continue;
            }

            let body = raw.split("\r\n\r\n").nth(1).unwrap_or("").trim();
            let parsed: Result<CapturedSessionPayload, _> = serde_json::from_str(body);
            let token = parsed
                .ok()
                .and_then(|p| p.access_token)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());

            let Some(access_token) = token else {
                let resp = format!(
                    "HTTP/1.1 200 OK\r\n{}Content-Type: application/json\r\nContent-Length: 18\r\nConnection: close\r\n\r\n{{\"accepted\":false}}",
                    cors_headers
                );
                let _ = stream.write_all(resp.as_bytes()).await;
                continue;
            };

            let claims = decode_jwt_claims(&access_token);
            let claim_ws = claims.as_ref().and_then(|c| c.workspace_id.as_deref());
            if claim_ws != Some(expected_ws.as_str()) {
                // User is logged into personal or another workspace; wait until they switch to the Team workspace.
                let resp = format!(
                    "HTTP/1.1 200 OK\r\n{}Content-Type: application/json\r\nContent-Length: 18\r\nConnection: close\r\n\r\n{{\"accepted\":false}}",
                    cors_headers
                );
                let _ = stream.write_all(resp.as_bytes()).await;
                continue;
            }

            let entry = WebSessionEntry {
                access_token,
                workspace_id: expected_ws.clone(),
                user_id: claims.as_ref().and_then(|c| c.user_id.clone()),
                plan_type: claims.as_ref().and_then(|c| c.plan_type.clone()),
                expires_at: claims.as_ref().and_then(|c| c.exp),
            };
            let expires_at = entry.expires_at;
            set_ram_web_session(account_id, entry);

            let resp = format!(
                "HTTP/1.1 200 OK\r\n{}Content-Type: application/json\r\nContent-Length: 17\r\nConnection: close\r\n\r\n{{\"accepted\":true}}",
                cors_headers
            );
            let _ = stream.write_all(resp.as_bytes()).await;
            logger::log_info("[CodexTeam] Đã nhận phiên web ChatGPT Team (chỉ lưu trong RAM).");
            return Ok(WebSessionStartResult {
                ok: true,
                workspace_id: expected_ws.clone(),
                expires_at,
            });
        }
    };

    let result = tokio::time::timeout(WEB_SESSION_LOGIN_TIMEOUT, accept_future)
        .await
        .unwrap_or_else(|_| {
            Err(TeamError::new(
                TeamErrorCode::AuthExpired,
                "Hết thời gian chờ đăng nhập phiên web ChatGPT Team (5 phút).",
            ))
        });

    if let Some(win) = app.get_webview_window(&window_label) {
        let _ = win.destroy();
    }

    result
}
