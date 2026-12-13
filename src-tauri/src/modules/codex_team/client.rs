use super::schema::{TeamError, TeamErrorCode, TokenSource};
use super::token::{self, ResolvedTeamToken};
use crate::modules::{codex_proxy_runtime, logger};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE, USER_AGENT};
use reqwest::{Method, StatusCode};
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

pub const CHATGPT_BACKEND_API_BASE: &str = "https://chatgpt.com/backend-api";
pub const CHATGPT_WEB_USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36";
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
pub const MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;
const MUTATION_MIN_INTERVAL: Duration = Duration::from_secs(1);
const MAX_GET_429_RETRIES: usize = 2;
const MAX_ERROR_MESSAGE_CHARS: usize = 200;

/// Strict allowlist of special headers observed in official OpenAI Admin Console code.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SpecialHeader {
    InviteResendSurface,
    AccountUserUpdateSource,
}

impl SpecialHeader {
    pub fn pair(self) -> (&'static str, &'static str) {
        match self {
            Self::InviteResendSurface => {
                ("X-OpenAI-Workspace-Invite-Surface", "admin_console_members")
            }
            Self::AccountUserUpdateSource => {
                ("X-OpenAI-Account-User-Update-Source", "web_members_table")
            }
        }
    }
}

/// Per-account mutation rate limiter (`<= 1 mutation / second`).
static MUTATION_LIMITERS: LazyLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<Option<Instant>>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn mutation_limiter_for(account_id: &str) -> Arc<tokio::sync::Mutex<Option<Instant>>> {
    let mut map = MUTATION_LIMITERS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    map.entry(account_id.to_string())
        .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(None)))
        .clone()
}

pub async fn acquire_mutation_slot(account_id: &str) {
    let limiter = mutation_limiter_for(account_id);
    let mut last = limiter.lock().await;
    if let Some(prev) = *last {
        let elapsed = prev.elapsed();
        if elapsed < MUTATION_MIN_INTERVAL {
            tokio::time::sleep(MUTATION_MIN_INTERVAL - elapsed).await;
        }
    }
    *last = Some(Instant::now());
}

/// Build the exact header set specified in `PLAN_CODEX_TEAM_MEMBERS.md` Section 1.8.
/// No cookies and no extraneous headers are ever attached.
pub fn build_team_headers(
    access_token: &str,
    workspace_id: &str,
    has_body: bool,
    special: Option<SpecialHeader>,
) -> Result<HeaderMap, TeamError> {
    let mut headers = HeaderMap::new();
    headers.insert(
        AUTHORIZATION,
        HeaderValue::from_str(&format!("Bearer {}", access_token.trim())).map_err(|_| {
            TeamError::new(TeamErrorCode::AuthExpired, "Authorization header không hợp lệ.")
        })?,
    );
    headers.insert(
        HeaderName::from_static("chatgpt-account-id"),
        HeaderValue::from_str(workspace_id.trim()).map_err(|_| {
            TeamError::new(
                TeamErrorCode::WorkspaceMismatch,
                "ChatGPT-Account-ID header không hợp lệ.",
            )
        })?,
    );
    headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
    headers.insert(USER_AGENT, HeaderValue::from_static(CHATGPT_WEB_USER_AGENT));

    if has_body {
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    }

    if let Some(header) = special {
        let (name, val) = header.pair();
        let header_name = HeaderName::from_bytes(name.as_bytes()).map_err(|_| {
            TeamError::new(TeamErrorCode::Internal, "Special header name không hợp lệ.")
        })?;
        headers.insert(header_name, HeaderValue::from_static(val));
    }

    Ok(headers)
}

#[derive(Debug, Clone)]
pub struct RawApiResponse {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub body: String,
    pub token_source: TokenSource,
}

fn sanitize_server_text(raw: &str) -> String {
    let compact: String = raw
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if compact.chars().count() > MAX_ERROR_MESSAGE_CHARS {
        let mut s: String = compact.chars().take(MAX_ERROR_MESSAGE_CHARS).collect();
        s.push('…');
        s
    } else {
        compact
    }
}

pub fn extract_detail_from_json(body: &str) -> (Option<String>, Option<String>) {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(body) else {
        return (None, None);
    };
    let mut code = val
        .get("detail")
        .and_then(|d| d.get("code"))
        .and_then(|c| c.as_str())
        .or_else(|| {
            val.get("error")
                .and_then(|e| e.get("code"))
                .and_then(|c| c.as_str())
        })
        .or_else(|| val.get("code").and_then(|c| c.as_str()))
        .map(sanitize_server_text);

    let msg = val
        .get("detail")
        .and_then(|d| {
            if let Some(s) = d.as_str() {
                return Some(s.to_string());
            }
            if let Some(arr) = d.as_array() {
                let mut parts: Vec<String> = Vec::new();
                for item in arr.iter().take(4) {
                    if let Some(s) = item.as_str() {
                        let trimmed = s.trim();
                        if !trimmed.is_empty() {
                            parts.push(trimmed.to_string());
                        }
                        continue;
                    }
                    if code.is_none() {
                        if let Some(t) = item.get("type").and_then(|v| v.as_str()) {
                            let sanitized_type = sanitize_server_text(t);
                            if !sanitized_type.is_empty() {
                                code = Some(sanitized_type);
                            }
                        }
                    }
                    let loc = item
                        .get("loc")
                        .and_then(|l| l.as_array())
                        .map(|locs| {
                            locs.iter()
                                .filter_map(|p| {
                                    p.as_str()
                                        .map(|s| s.to_string())
                                        .or_else(|| p.as_i64().map(|n| n.to_string()))
                                })
                                .collect::<Vec<_>>()
                                .join(".")
                        })
                        .filter(|s| !s.is_empty());
                    let m = item
                        .get("msg")
                        .or_else(|| item.get("message"))
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty());
                    match (loc, m) {
                        (Some(loc), Some(m)) => parts.push(format!("{loc}: {m}")),
                        (None, Some(m)) => parts.push(m.to_string()),
                        (Some(loc), None) => parts.push(loc),
                        (None, None) => {}
                    }
                }
                if !parts.is_empty() {
                    return Some(parts.join("; "));
                }
                return None;
            }
            d.get("message")
                .and_then(|m| m.as_str())
                .or_else(|| d.get("error").and_then(|m| m.as_str()))
                .map(|s| s.to_string())
        })
        .or_else(|| {
            val.get("error")
                .and_then(|e| e.as_str().or_else(|| e.get("message").and_then(|m| m.as_str())))
                .map(|s| s.to_string())
        })
        .or_else(|| {
            val.get("message")
                .and_then(|m| m.as_str())
                .map(|s| s.to_string())
        })
        .map(|s| sanitize_server_text(&s));

    (code, msg)
}

fn is_html_or_cloudflare_block(status: StatusCode, headers: &HeaderMap, body: &str) -> bool {
    if status.is_redirection() {
        return true;
    }
    let content_type = headers
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if content_type.contains("text/html") {
        return true;
    }
    let trimmed = body.trim_start();
    if trimmed.starts_with("<!DOCTYPE html")
        || trimmed.starts_with("<!doctype html")
        || trimmed.starts_with("<html")
    {
        return true;
    }
    let has_cf = headers.contains_key("cf-ray") || headers.contains_key("cf-mitigated");
    if has_cf && (status == StatusCode::FORBIDDEN || status == StatusCode::SERVICE_UNAVAILABLE) {
        let lower = body.to_ascii_lowercase();
        if lower.contains("cloudflare") || lower.contains("just a moment") || lower.contains("challenge") {
            return true;
        }
    }
    false
}

pub fn classify_http_error(
    status: StatusCode,
    headers: &HeaderMap,
    body: &str,
) -> TeamError {
    let code_num = status.as_u16();
    if is_html_or_cloudflare_block(status, headers, body) {
        return TeamError::new(
            TeamErrorCode::CloudflareBlocked,
            "ChatGPT tạm chặn truy cập tự động (redirect / Cloudflare). Hãy mở trang quản trị chính thức hoặc đổi proxy.",
        )
        .with_http(code_num);
    }

    let (detail_code, detail_msg) = extract_detail_from_json(body);

    match status {
        StatusCode::UNAUTHORIZED => TeamError::new(
            TeamErrorCode::AuthExpired,
            "Phiên đăng nhập hết hạn hoặc không được chấp nhận (401). Hãy đăng nhập lại.",
        )
        .with_http(code_num)
        .with_detail(detail_code),
        StatusCode::FORBIDDEN => TeamError::new(
            TeamErrorCode::Forbidden,
            detail_msg
                .map(|m| format!("Không đủ quyền (403): {}", m))
                .unwrap_or_else(|| "Không đủ quyền (403).".to_string()),
        )
        .with_http(code_num)
        .with_detail(detail_code),
        StatusCode::NOT_FOUND => TeamError::new(
            TeamErrorCode::NotFound,
            "Thành viên hoặc lời mời không còn tồn tại (404). Hãy tải lại danh sách.",
        )
        .with_http(code_num)
        .with_detail(detail_code),
        StatusCode::TOO_MANY_REQUESTS => TeamError::new(
            TeamErrorCode::RateLimited,
            "OpenAI đang giới hạn tần suất (429). Vui lòng thử lại sau ít giây.",
        )
        .with_http(code_num)
        .with_detail(detail_code),
        StatusCode::BAD_REQUEST
        | StatusCode::CONFLICT
        | StatusCode::UNPROCESSABLE_ENTITY => {
            let summary = match (&detail_code, &detail_msg) {
                (Some(c), Some(m)) if c != m => format!("{} ({})", m, c),
                (_, Some(m)) => m.clone(),
                (Some(c), None) => c.clone(),
                (None, None) => format!("Yêu cầu bị từ chối (HTTP {}).", code_num),
            };
            TeamError::new(TeamErrorCode::BadRequest, summary)
                .with_http(code_num)
                .with_detail(detail_code)
        }
        _ => {
            let fallback = detail_msg
                .or(detail_code.clone())
                .unwrap_or_else(|| format!("Máy chủ trả lỗi HTTP {}.", code_num));
            TeamError::new(TeamErrorCode::NetworkError, fallback)
                .with_http(code_num)
                .with_detail(detail_code)
        }
    }
}

fn parse_retry_after_secs(headers: &HeaderMap) -> u64 {
    headers
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok())
        .map(|s| s.clamp(1, 15))
        .unwrap_or(2)
}

async fn read_body_bounded(mut response: reqwest::Response) -> Result<String, TeamError> {
    if let Some(len) = response.content_length() {
        if len as usize > MAX_RESPONSE_BYTES {
            return Err(TeamError::new(
                TeamErrorCode::SchemaViolation,
                format!("Phản hồi vượt quá giới hạn {} bytes.", MAX_RESPONSE_BYTES),
            ));
        }
    }
    let mut buf = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| {
        TeamError::new(
            TeamErrorCode::NetworkError,
            format!("Lỗi đọc phản hồi mạng: {}", e),
        )
    })? {
        if buf.len().saturating_add(chunk.len()) > MAX_RESPONSE_BYTES {
            return Err(TeamError::new(
                TeamErrorCode::SchemaViolation,
                format!("Phản hồi vượt quá giới hạn {} bytes.", MAX_RESPONSE_BYTES),
            ));
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

async fn build_http_client(resolved: &ResolvedTeamToken) -> Result<reqwest::Client, TeamError> {
    let builder = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(REQUEST_TIMEOUT);
    let builder = codex_proxy_runtime::client_builder(&resolved.account, builder)
        .await
        .map_err(|e| {
            TeamError::new(
                TeamErrorCode::NetworkError,
                format!("Không thể khởi tạo proxy cho tài khoản: {}", e),
            )
        })?;
    builder.build().map_err(|e| {
        TeamError::new(
            TeamErrorCode::NetworkError,
            format!("Không thể tạo HTTP client: {}", e),
        )
    })
}

/// Execute a ChatGPT Team Backend API request.
/// - `is_mutation = false` (GET): retries 401 once via managed OAuth refresh, retries 429 up to 2 times.
/// - `is_mutation = true` (POST/PATCH/DELETE): enforces `<= 1/s` per account, NEVER auto-retries on timeout/network/429.
pub async fn send_request(
    account_id: &str,
    method: Method,
    path_and_query: &str,
    json_body: Option<&serde_json::Value>,
    special: Option<SpecialHeader>,
    is_mutation: bool,
) -> Result<RawApiResponse, TeamError> {
    if is_mutation {
        acquire_mutation_slot(account_id).await;
    }

    let mut resolved = token::resolve_token(account_id).await?;
    let url = format!("{}{}", CHATGPT_BACKEND_API_BASE, path_and_query);
    let mut did_refresh_401 = false;
    let mut retries_429 = 0usize;

    loop {
        let client = build_http_client(&resolved).await?;
        let headers = build_team_headers(
            &resolved.access_token,
            &resolved.workspace_id,
            json_body.is_some(),
            special,
        )?;

        let mut req = client.request(method.clone(), &url).headers(headers);
        if let Some(body) = json_body {
            req = req.json(body);
        }

        let response = req.send().await.map_err(|e| {
            if e.is_timeout() {
                TeamError::new(
                    TeamErrorCode::NetworkError,
                    "Quá thời gian chờ (30 giây). Nếu đây là thao tác thay đổi, hãy tải lại danh sách để kiểm tra trạng thái thật trước khi bấm lại.",
                )
            } else {
                TeamError::new(
                    TeamErrorCode::NetworkError,
                    format!("Lỗi kết nối mạng: {}", sanitize_server_text(&e.to_string())),
                )
            }
        })?;

        let status = response.status();
        let resp_headers = response.headers().clone();
        let body = read_body_bounded(response).await?;

        if status == StatusCode::UNAUTHORIZED && !is_mutation && !did_refresh_401 {
            if resolved.token_source == TokenSource::CodexOauth {
                did_refresh_401 = true;
                logger::log_info("[CodexTeam] Gặp 401 trên lệnh đọc, thử làm mới Codex OAuth token 1 lần.");
                if let Ok(refreshed) =
                    token::refresh_codex_oauth_once(account_id, resolved.observed_generation).await
                {
                    resolved = refreshed;
                    continue;
                }
            } else {
                token::clear_ram_web_session(account_id);
            }
        }

        if status == StatusCode::TOO_MANY_REQUESTS
            && !is_mutation
            && retries_429 < MAX_GET_429_RETRIES
        {
            retries_429 += 1;
            let wait_secs = parse_retry_after_secs(&resp_headers);
            logger::log_info(&format!(
                "[CodexTeam] Gặp 429 trên lệnh đọc, chờ {}s rồi thử lại ({}/{}).",
                wait_secs, retries_429, MAX_GET_429_RETRIES
            ));
            tokio::time::sleep(Duration::from_secs(wait_secs)).await;
            continue;
        }

        if status.is_redirection() || is_html_or_cloudflare_block(status, &resp_headers, &body) {
            return Err(classify_http_error(status, &resp_headers, &body));
        }

        if !status.is_success() {
            if status == StatusCode::UNAUTHORIZED && resolved.token_source == TokenSource::WebSession
            {
                token::clear_ram_web_session(account_id);
            }
            return Err(classify_http_error(status, &resp_headers, &body));
        }

        return Ok(RawApiResponse {
            status,
            headers: resp_headers,
            body,
            token_source: resolved.token_source,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_exact_headers_without_extras() {
        let get_headers = build_team_headers("tok123", "ws-abc", false, None).unwrap();
        assert_eq!(get_headers.len(), 4);
        assert_eq!(get_headers.get(AUTHORIZATION).unwrap(), "Bearer tok123");
        assert_eq!(get_headers.get("chatgpt-account-id").unwrap(), "ws-abc");
        assert_eq!(get_headers.get(ACCEPT).unwrap(), "application/json");
        assert_eq!(get_headers.get(USER_AGENT).unwrap(), CHATGPT_WEB_USER_AGENT);
        assert!(get_headers.get(CONTENT_TYPE).is_none());
        assert!(get_headers.get("cookie").is_none());
        assert!(get_headers.get("referer").is_none());

        let resend_headers = build_team_headers(
            "tok123",
            "ws-abc",
            false,
            Some(SpecialHeader::InviteResendSurface),
        )
        .unwrap();
        assert_eq!(resend_headers.len(), 5);
        assert_eq!(
            resend_headers
                .get("x-openai-workspace-invite-surface")
                .unwrap(),
            "admin_console_members"
        );

        let patch_headers = build_team_headers(
            "tok123",
            "ws-abc",
            true,
            Some(SpecialHeader::AccountUserUpdateSource),
        )
        .unwrap();
        assert_eq!(patch_headers.len(), 6);
        assert_eq!(patch_headers.get(CONTENT_TYPE).unwrap(), "application/json");
        assert_eq!(
            patch_headers
                .get("x-openai-account-user-update-source")
                .unwrap(),
            "web_members_table"
        );
    }

    #[test]
    fn classifies_http_errors_and_cloudflare_blocks() {
        let mut cf_headers = HeaderMap::new();
        cf_headers.insert(CONTENT_TYPE, HeaderValue::from_static("text/html; charset=utf-8"));
        cf_headers.insert("cf-ray", HeaderValue::from_static("123456"));
        let err = classify_http_error(StatusCode::FORBIDDEN, &cf_headers, "<html>Just a moment</html>");
        assert_eq!(err.code, TeamErrorCode::CloudflareBlocked);

        let redirect_err = classify_http_error(StatusCode::FOUND, &HeaderMap::new(), "");
        assert_eq!(redirect_err.code, TeamErrorCode::CloudflareBlocked);

        let forbidden_err = classify_http_error(
            StatusCode::FORBIDDEN,
            &HeaderMap::new(),
            r#"{"detail":{"code":"insufficient_permissions","message":"Not allowed"}}"#,
        );
        assert_eq!(forbidden_err.code, TeamErrorCode::Forbidden);
        assert_eq!(forbidden_err.detail_code.as_deref(), Some("insufficient_permissions"));

        let bad_req = classify_http_error(
            StatusCode::CONFLICT,
            &HeaderMap::new(),
            r#"{"detail":{"code":"already_invited","message":"Already invited"}}"#,
        );
        assert_eq!(bad_req.code, TeamErrorCode::BadRequest);
        assert_eq!(bad_req.http_status, Some(409));

        let unprocessable = classify_http_error(
            StatusCode::UNPROCESSABLE_ENTITY,
            &HeaderMap::new(),
            r#"{"detail":[{"loc":["query","limit"],"msg":"Input should be less than or equal to 100","type":"less_than_equal"}]}"#,
        );
        assert_eq!(unprocessable.code, TeamErrorCode::BadRequest);
        assert_eq!(unprocessable.http_status, Some(422));
        assert_eq!(unprocessable.detail_code.as_deref(), Some("less_than_equal"));
        assert!(unprocessable.message.contains("query.limit"));
        assert!(unprocessable.message.contains("Input should be less than or equal to 100"));
    }
}
