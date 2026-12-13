use serde::{Deserialize, Serialize};

const CLIENT_ID: &str = "1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com";
const CLIENT_SECRET: &str = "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";
pub(crate) const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const USERINFO_URL: &str = "https://www.googleapis.com/oauth2/v2/userinfo";
const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const DEFAULT_OAUTH_CLIENT_KEY: &str = "antigravity_enterprise";
const TOKEN_REFRESH_SKEW_SECONDS: i64 = 900;
pub const AICODE_SCOPE: &str = "https://www.googleapis.com/auth/aicode";
// Match Antigravity-Manager's native OAuth UA and known-stable fallback.
// Do not run version probes or remote discovery on the authorization path.
const NATIVE_OAUTH_USER_AGENT: &str = "vscode/1.X.X (Antigravity/4.3.0)";

#[derive(Debug, Serialize, Deserialize)]
pub struct TokenResponse {
    pub access_token: String,
    pub expires_in: i64,
    #[serde(default)]
    pub token_type: String,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub id_token: Option<String>,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(skip)]
    pub oauth_client_key: Option<String>,
}

pub fn scope_lacks_aicode(scope: Option<&str>) -> bool {
    let Some(scope) = scope.map(str::trim).filter(|value| !value.is_empty()) else {
        return false;
    };
    !scope
        .split_whitespace()
        .any(|item| item.eq_ignore_ascii_case(AICODE_SCOPE))
}

#[derive(Debug, Serialize, Deserialize)]
pub struct UserInfo {
    #[serde(default)]
    pub id: Option<String>,
    pub email: String,
    pub name: Option<String>,
    pub given_name: Option<String>,
    pub family_name: Option<String>,
    pub picture: Option<String>,
}

impl UserInfo {
    pub fn get_display_name(&self) -> Option<String> {
        if let Some(name) = &self.name {
            if !name.trim().is_empty() {
                return Some(name.clone());
            }
        }

        match (&self.given_name, &self.family_name) {
            (Some(given), Some(family)) => Some(format!("{} {}", given, family)),
            (Some(given), None) => Some(given.clone()),
            (None, Some(family)) => Some(family.clone()),
            (None, None) => None,
        }
    }
}

fn normalize_oauth_client_key(value: &str) -> String {
    value.trim().to_ascii_lowercase()
}

fn resolve_oauth_client_key(preferred: Option<&str>) -> Result<String, String> {
    match preferred.map(normalize_oauth_client_key) {
        Some(key) if key == DEFAULT_OAUTH_CLIENT_KEY => Ok(key),
        Some(key) if key.is_empty() => Ok(DEFAULT_OAUTH_CLIENT_KEY.to_string()),
        Some(key) => Err(format!(
            "OAuth client không xác định: {}, phiên bản hiện tại chỉ hỗ trợ {}",
            key, DEFAULT_OAUTH_CLIENT_KEY
        )),
        None => Ok(DEFAULT_OAUTH_CLIENT_KEY.to_string()),
    }
}

pub(crate) fn oauth_client_config(
    preferred: Option<&str>,
) -> Result<(&'static str, &'static str, String), String> {
    let key = resolve_oauth_client_key(preferred)?;
    Ok((CLIENT_ID, CLIENT_SECRET, key))
}

/// 生成 OAuth 授权 URL
pub fn get_auth_url(redirect_uri: &str, state: Option<&str>) -> String {
    let (client_id, _, _) = oauth_client_config(None).expect("Cấu hình OAuth client mặc định không hợp lệ");
    let scopes = vec![
        "openid",
        "https://www.googleapis.com/auth/cloud-platform",
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/userinfo.profile",
        "https://www.googleapis.com/auth/cclog",
        "https://www.googleapis.com/auth/experimentsandconfigs",
        // Required by Antigravity voice transcription (Amdpit #2361).
        "https://www.googleapis.com/auth/aicode",
    ]
    .join(" ");

    let mut params = vec![
        ("client_id", client_id),
        ("redirect_uri", redirect_uri),
        ("response_type", "code"),
        ("scope", &scopes),
        ("access_type", "offline"),
        ("prompt", "consent"),
        ("include_granted_scopes", "true"),
    ];

    if let Some(state) = state.filter(|value| !value.trim().is_empty()) {
        params.push(("state", state));
    }

    let url = url::Url::parse_with_params(AUTH_URL, &params).expect("Auth URL không hợp lệ");
    url.to_string()
}

/// 使用 Authorization Code 交换 Token
pub async fn exchange_code(code: &str, redirect_uri: &str) -> Result<TokenResponse, String> {
    crate::modules::logger::log_info(&format!("Bắt đầu trao đổi Token, redirect_uri: {}", redirect_uri));
    let client = crate::utils::http::create_platform_client_with_proxy("antigravity", 15, None)?;
    let (client_id, client_secret, client_key) = oauth_client_config(None)?;

    let params = [
        ("client_id", client_id),
        ("client_secret", client_secret),
        ("code", code),
        ("redirect_uri", redirect_uri),
        ("grant_type", "authorization_code"),
    ];

    let response = client
        .post(TOKEN_URL)
        .header(reqwest::header::USER_AGENT, NATIVE_OAUTH_USER_AGENT)
        .form(&params)
        .send()
        .await
        .map_err(|e| {
            let msg = format!("Yêu cầu trao đổi Token thất bại: {}", e);
            crate::modules::logger::log_error(&msg);
            msg
        })?;

    let status = response.status();
    crate::modules::logger::log_info(&format!("Trạng thái phản hồi trao đổi Token: {}", status));

    if status.is_success() {
        let mut token_res = response.json::<TokenResponse>().await.map_err(|e| {
            let msg = format!("Phân tích Token thất bại: {}", e);
            crate::modules::logger::log_error(&msg);
            msg
        })?;
        token_res.oauth_client_key = Some(client_key);

        if token_res.refresh_token.is_some() {
            crate::modules::logger::log_info("Trao đổi Token thành công, đã nhận refresh_token");
        } else {
            crate::modules::logger::log_warn(
                "Cảnh báo: Google không trả về refresh_token, có thể đã ủy quyền ứng dụng này trước đó",
            );
        }

        Ok(token_res)
    } else {
        let error_text = response.text().await.unwrap_or_default();
        let msg = format!("Trao đổi Token thất bại ({}), body_len={}", status, error_text.len());
        crate::modules::logger::log_error(&msg);
        Err(msg)
    }
}

/// 使用 refresh_token 刷新 access_token
pub async fn refresh_access_token(refresh_token: &str) -> Result<TokenResponse, String> {
    refresh_access_token_with_client(refresh_token, None).await
}

/// Refresh with an already-built client so account-level egress applies to the token endpoint.
pub async fn refresh_access_token_with_http_client(
    refresh_token: &str,
    oauth_client_key: Option<&str>,
    client: &reqwest::Client,
) -> Result<TokenResponse, String> {
    refresh_access_token_at(client, TOKEN_URL, refresh_token, oauth_client_key).await
}

/// 使用指定 OAuth client 刷新 access_token。
pub async fn refresh_access_token_with_client(
    refresh_token: &str,
    oauth_client_key: Option<&str>,
) -> Result<TokenResponse, String> {
    refresh_access_token_with_client_and_proxy(refresh_token, oauth_client_key, None).await
}

/// 使用指定 OAuth client 与可选账号独立代理刷新 access_token。
pub async fn refresh_access_token_with_client_and_proxy(
    refresh_token: &str,
    oauth_client_key: Option<&str>,
    egress_proxy_url: Option<&str>,
) -> Result<TokenResponse, String> {
    let client = crate::utils::http::create_platform_client_with_proxy("antigravity", 15, egress_proxy_url)?;
    refresh_access_token_at(&client, TOKEN_URL, refresh_token, oauth_client_key).await
}

async fn refresh_access_token_at(
    client: &reqwest::Client,
    token_url: &str,
    refresh_token: &str,
    oauth_client_key: Option<&str>,
) -> Result<TokenResponse, String> {
    let (client_id, client_secret, client_key) = oauth_client_config(oauth_client_key)?;
    let params = [
        ("client_id", client_id),
        ("client_secret", client_secret),
        ("refresh_token", refresh_token),
        ("grant_type", "refresh_token"),
    ];

    for attempt in 0..2 {
        let response = client
            .post(token_url)
            .header(reqwest::header::USER_AGENT, NATIVE_OAUTH_USER_AGENT)
            .form(&params)
            .send()
            .await
            .map_err(|e| format_refresh_transport_error("Yêu cầu làm mới thất bại", e))?;

        if response.status().is_success() {
            let mut token_data = response
                .json::<TokenResponse>()
                .await
                .map_err(|e| format_refresh_transport_error("Phân tích dữ liệu làm mới thất bại", e))?;
            token_data.oauth_client_key = Some(client_key);
            if scope_lacks_aicode(token_data.scope.as_deref()) {
                crate::modules::logger::log_warn(
                    "[OAuth] refresh_token hiện tại thiếu quyền https://www.googleapis.com/auth/aicode, ứng dụng desktop Antigravity 2.35+ có thể tự động đăng xuất sau khi khởi động, khuyến nghị ủy quyền lại tài khoản này qua OAuth",
                );
            }
            return Ok(token_data);
        }

        let status = response.status();
        let error_text = response.text().await.unwrap_or_default();
        let error_payload = serde_json::from_str::<serde_json::Value>(&error_text).ok();
        let error_code = error_payload
            .as_ref()
            .and_then(|value| value.get("error")?.as_str())
            .filter(|code| {
                !code.is_empty()
                    && code
                        .bytes()
                        .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == b'_')
            });
        let invalid_grant = error_code == Some("invalid_grant");
        if attempt == 0 && invalid_grant {
            crate::modules::logger::log_warn("OAuth invalid_grant, chờ ngắn rồi xác nhận lại");
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
            continue;
        }
        let mut error = format!(
            "Làm mới thất bại: status={}, error_code={}, body_len={}",
            status,
            error_code.unwrap_or("-"),
            error_text.len()
        );
        if invalid_grant {
            if let Some(description) = error_payload
                .as_ref()
                .and_then(|value| value.get("error_description")?.as_str())
            {
                error.push_str(&format!(", error_description={}", description));
            }
        }
        return Err(error);
    }
    unreachable!("OAuth refresh attempts are bounded")
}

/// 获取用户信息
pub async fn get_user_info(access_token: &str) -> Result<UserInfo, String> {
    let client = crate::utils::http::create_platform_client_with_proxy("antigravity", 15, None)?;

    let response = client
        .get(USERINFO_URL)
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| format!("Yêu cầu thông tin người dùng thất bại: {}", e))?;

    if response.status().is_success() {
        response
            .json::<UserInfo>()
            .await
            .map_err(|e| format!("Phân tích thông tin người dùng thất bại: {}", e))
    } else {
        let error_text = response.text().await.unwrap_or_default();
        Err(format!("Lấy thông tin người dùng thất bại: {}", error_text))
    }
}

/// 检查并在需要时刷新 Token
pub async fn ensure_fresh_token(
    current_token: &crate::models::TokenData,
) -> Result<crate::models::TokenData, String> {
    let client = crate::utils::http::create_platform_client_with_proxy("antigravity", 15, None)?;
    ensure_fresh_token_with_http_client(current_token, &client).await
}

pub async fn ensure_fresh_token_with_http_client(
    current_token: &crate::models::TokenData,
    client: &reqwest::Client,
) -> Result<crate::models::TokenData, String> {
    let now = chrono::Local::now().timestamp();

    if !token_needs_refresh(current_token.expiry_timestamp, now) {
        return Ok(current_token.clone());
    }

    crate::modules::logger::log_info("Token sắp hết hạn, đang làm mới...");
    match refresh_access_token_with_http_client(
        &current_token.refresh_token,
        current_token.oauth_client_key.as_deref(),
        client,
    )
    .await
    {
        Ok(response) => Ok(build_refreshed_token(current_token, response)),
        Err(error)
            if can_reuse_access_token(current_token, &error, chrono::Utc::now().timestamp()) =>
        {
            crate::modules::logger::log_warn(
                "[OAuth] Gia hạn trước tạm thời thất bại, tiếp tục dùng access_token vẫn còn hiệu lực",
            );
            Ok(current_token.clone())
        }
        Err(error) => Err(error),
    }
}

fn can_reuse_access_token(token: &crate::models::TokenData, error: &str, now: i64) -> bool {
    !token.access_token.trim().is_empty()
        && token.expiry_timestamp > now + 30
        && (is_transient_refresh_transport_error(error)
            || (is_transient_http_error(error)
                && ![
                    "invalid_grant",
                    "invalid_client",
                    "invalid_token",
                    "access_denied",
                ]
                .iter()
                .any(|code| error.contains(code))))
}

const REFRESH_TRANSPORT_ERROR_PREFIX: &str = "[transient_transport]";

pub(crate) fn format_refresh_transport_error(context: &str, error: reqwest::Error) -> String {
    if error.is_timeout() || error.is_connect() || error.is_body() || error.is_request() {
        format!("{}: {} {}", context, REFRESH_TRANSPORT_ERROR_PREFIX, error)
    } else {
        format!("{}: {}", context, error)
    }
}

pub(crate) fn is_transient_http_status(status: u16) -> bool {
    matches!(status, 408 | 429 | 500..=599)
}

pub(crate) fn is_transient_http_error(error: &str) -> bool {
    error.match_indices("status=").any(|(index, prefix)| {
        error[index + prefix.len()..]
            .split(|ch: char| !ch.is_ascii_digit())
            .next()
            .and_then(|code| code.parse().ok())
            .is_some_and(is_transient_http_status)
    })
}

pub(crate) fn is_transient_refresh_transport_error(error: &str) -> bool {
    error
        .split_once(": ")
        .is_some_and(|(_, error)| error.starts_with(REFRESH_TRANSPORT_ERROR_PREFIX))
}

pub(crate) fn is_transient_network_message(error: &str) -> bool {
    [
        "error sending request",
        "error decoding response body",
        "timed out",
        "timeout",
        "connection reset",
        "connection refused",
        "connection closed",
        "broken pipe",
        "dns error",
        "Quá thời gian",
        "Kết nối bị đặt lại",
    ]
    .iter()
    .any(|marker| error.contains(marker))
}

fn build_refreshed_token(
    current_token: &crate::models::TokenData,
    response: TokenResponse,
) -> crate::models::TokenData {
    let mut token = crate::models::TokenData::new(
        response.access_token,
        response
            .refresh_token
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| current_token.refresh_token.clone()),
        response.expires_in,
        current_token.email.clone(),
        current_token.project_id.clone(),
        current_token.session_id.clone(),
    )
    .with_oauth_metadata(
        response.oauth_client_key,
        response.id_token.or_else(|| current_token.id_token.clone()),
    )
    .with_granted_scopes(
        response
            .scope
            .or_else(|| current_token.granted_scopes.clone()),
    );
    token.is_gcp_tos = current_token.is_gcp_tos;
    token
}

fn token_needs_refresh(expiry_timestamp: i64, now: i64) -> bool {
    expiry_timestamp <= now + TOKEN_REFRESH_SKEW_SECONDS
}
