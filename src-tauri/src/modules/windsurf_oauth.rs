use base64::Engine;
use serde_json::{json, Value};

use crate::models::windsurf::{WindsurfAccount, WindsurfOAuthCompletePayload};
use crate::modules::client_version::WindsurfVersionMetadata;
use crate::modules::logger;

const WINDSURF_REGISTER_API_BASE_URL: &str = "https://register.windsurf.com";
const WINDSURF_WEB_BACKEND_API_BASE_URL: &str = "https://web-backend.windsurf.com";
const WINDSURF_BACKEND_API_BASE_URL: &str = "https://windsurf.com/_backend";
const WINDSURF_DEVIN_AUTH_BASE_URL: &str = "https://windsurf.com/_devin-auth";
pub(super) const WINDSURF_DEFAULT_API_SERVER_URL: &str = "https://server.codeium.com";
const WINDSURF_AUTH1_API_SERVER_URL: &str = "https://server.self-serve.windsurf.com";
pub(super) const DEVIN_DESKTOP_SESSION_TYPE: &str = "devin-desktop-session";
const APP_USER_AGENT: &str = "amdpit-tools";
const FIREBASE_API_KEY: &str = "AIzaSyDsOl-1XpT5err0Tcnx8FFod1H8gVGIycY";
const FIREBASE_SIGN_IN_URL: &str =
    "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword";

const POST_AUTH_METHOD_PATH: &str =
    "/exa.seat_management_pb.SeatManagementService/WindsurfPostAuth";
const GET_PLAN_STATUS_METHOD_PATH: &str =
    "/exa.seat_management_pb.SeatManagementService/GetPlanStatus";

#[derive(Debug, Clone)]
struct RegisterResult {
    api_key: String,
    api_server_url: String,
    name: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WindsurfPasswordAuthMethod {
    Firebase,
    Auth1,
}

impl WindsurfPasswordAuthMethod {
    fn as_str(&self) -> &'static str {
        match self {
            Self::Firebase => "firebase",
            Self::Auth1 => "auth1",
        }
    }
}

#[derive(Debug, Clone)]
enum ProtoFieldValue {
    Varint(u64),
    Fixed64(u64),
    Bytes(Vec<u8>),
}

fn now_timestamp() -> i64 {
    chrono::Utc::now().timestamp()
}

fn pick_string_from_object(obj: Option<&Value>, keys: &[&str]) -> Option<String> {
    let Some(obj) = obj.and_then(Value::as_object) else {
        return None;
    };

    for key in keys {
        if let Some(value) = obj.get(*key) {
            match value {
                Value::String(text) if !text.trim().is_empty() => {
                    return Some(text.trim().to_string())
                }
                Value::Number(num) => return Some(num.to_string()),
                _ => {}
            }
        }
    }
    None
}

fn pick_i64_from_object(obj: Option<&Value>, keys: &[&str]) -> Option<i64> {
    let Some(obj) = obj.and_then(Value::as_object) else {
        return None;
    };

    for key in keys {
        if let Some(value) = obj.get(*key) {
            if let Some(v) = value.as_i64() {
                return Some(v);
            }
            if let Some(v) = value.as_u64() {
                if v <= i64::MAX as u64 {
                    return Some(v as i64);
                }
            }
            if let Some(v) = value.as_str().and_then(|s| s.parse::<i64>().ok()) {
                return Some(v);
            }
        }
    }
    None
}

fn normalize_non_empty(input: Option<String>) -> Option<String> {
    input.and_then(|value| {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

fn resolve_api_server_url(
    auth_status_raw: Option<&Value>,
    api_server_url_hint: Option<&str>,
) -> String {
    normalize_non_empty(api_server_url_hint.map(|value| value.to_string()))
        .or_else(|| pick_string_from_object(auth_status_raw, &["apiServerUrl", "api_server_url"]))
        .unwrap_or_else(|| WINDSURF_DEFAULT_API_SERVER_URL.to_string())
}

fn parse_proto_timestamp_seconds(value: Option<&Value>) -> Option<i64> {
    let Some(value) = value else {
        return None;
    };
    if let Some(seconds) = value.as_i64() {
        return Some(seconds);
    }
    if let Some(seconds) = value.as_u64() {
        if seconds <= i64::MAX as u64 {
            return Some(seconds as i64);
        }
    }
    let obj = value.as_object()?;
    if let Some(seconds) = obj.get("seconds") {
        if let Some(v) = seconds.as_i64() {
            return Some(v);
        }
        if let Some(v) = seconds.as_u64() {
            if v <= i64::MAX as u64 {
                return Some(v as i64);
            }
        }
        if let Some(v) = seconds.as_str().and_then(|s| s.parse::<i64>().ok()) {
            return Some(v);
        }
    }
    None
}

fn sanitize_login(raw: &str) -> String {
    let mut text = raw.trim().to_lowercase();
    if text.is_empty() {
        return "windsurf_user".to_string();
    }
    text = text
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.' {
                ch
            } else {
                '_'
            }
        })
        .collect();
    text.trim_matches('_').to_string()
}

fn hash_to_u64(value: &str) -> u64 {
    let digest = md5::compute(value);
    let bytes = digest.0;
    let mut out: u64 = 0;
    for byte in bytes.iter().take(8) {
        out = (out << 8) | (*byte as u64);
    }
    out
}

fn build_synthetic_copilot_token(
    total_prompt: Option<i64>,
    total_flow: Option<i64>,
    reset_at: Option<i64>,
    plan_name: Option<&str>,
) -> String {
    let total_prompt = total_prompt.unwrap_or(0).max(0);
    let total_flow = total_flow.unwrap_or(0).max(0);
    let reset_at = reset_at.unwrap_or(0).max(0);
    let sku = plan_name
        .unwrap_or("windsurf")
        .trim()
        .to_lowercase()
        .replace(' ', "_");

    format!(
        "cq={};tq={};rd={}:0;sku={};source=windsurf",
        total_prompt, total_flow, reset_at, sku
    )
}

async fn post_seat_management_json(
    base_url: &str,
    method: &str,
    body: Value,
) -> Result<Value, String> {
    let base = base_url.trim().trim_end_matches('/');
    let url = format!(
        "{}/exa.seat_management_pb.SeatManagementService/{}",
        base, method
    );
    let client = crate::utils::http::platform_client_builder("windsurf")?.build().map_err(|error| error.to_string())?;

    let response = client
        .post(url.clone())
        .header("User-Agent", APP_USER_AGENT)
        .header("Accept", "application/json")
        .header("Content-Type", "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Yêu cầu Windsurf {} thất bại: {}", method, e))?;

    let status = response.status();
    let text = response
        .text()
        .await
        .unwrap_or_else(|_| "<no-body>".to_string());

    if !status.is_success() {
        return Err(format!(
            "Yêu cầu Windsurf {} thất bại: status={}, body_len={}",
            method,
            status,
            text.len()
        ));
    }

    serde_json::from_str::<Value>(&text).map_err(|e| {
        format!(
            "Phân tích phản hồi Windsurf {} thất bại: {} (body_len={})",
            method,
            e,
            text.len()
        )
    })
}

async fn register_user(firebase_id_token: &str) -> Result<RegisterResult, String> {
    let payload = json!({
        "firebase_id_token": firebase_id_token
    });
    let value =
        post_seat_management_json(WINDSURF_REGISTER_API_BASE_URL, "RegisterUser", payload).await?;

    let api_key = pick_string_from_object(Some(&value), &["apiKey", "api_key"])
        .ok_or_else(|| "Phản hồi RegisterUser thiếu apiKey".to_string())?;
    let api_server_url = pick_string_from_object(Some(&value), &["apiServerUrl", "api_server_url"])
        .unwrap_or_else(|| WINDSURF_DEFAULT_API_SERVER_URL.to_string());
    let name = pick_string_from_object(Some(&value), &["name"]);

    Ok(RegisterResult {
        api_key,
        api_server_url,
        name,
    })
}

async fn get_one_time_auth_token(
    api_server_url: &str,
    firebase_id_token: &str,
) -> Result<String, String> {
    let payload = json!({
        "firebaseIdToken": firebase_id_token
    });
    let value = post_seat_management_json(api_server_url, "GetOneTimeAuthToken", payload).await?;
    pick_string_from_object(Some(&value), &["authToken", "auth_token"])
        .ok_or_else(|| "Phản hồi GetOneTimeAuthToken thiếu authToken".to_string())
}

async fn get_current_user(api_server_url: &str, auth_token: &str) -> Result<Value, String> {
    let payload = json!({
        "authToken": auth_token,
        "includeSubscription": true
    });
    post_seat_management_json(api_server_url, "GetCurrentUser", payload).await
}

async fn get_plan_status(api_server_url: &str, auth_token: &str) -> Result<Value, String> {
    let payload = json!({
        "authToken": auth_token,
        "includeTopUpStatus": true
    });
    post_seat_management_json(api_server_url, "GetPlanStatus", payload).await
}

fn build_user_status_metadata(api_key: &str, versions: &WindsurfVersionMetadata) -> Value {
    let normalized_os = match std::env::consts::OS {
        "macos" => "darwin",
        other => other,
    };

    json!({
        "apiKey": api_key,
        "ideName": "Windsurf",
        // 服务端会校验这些字段；官方 Devin/Windsurf 扩展使用产品版本和
        // language server 版本，而不是固定的占位版本。
        "ideVersion": versions.ide_version.as_deref().unwrap_or("1.0.0"),
        "extensionName": "codeium.windsurf",
        "extensionVersion": versions.extension_version.as_deref().unwrap_or("1.0.0"),
        "locale": "zh-CN",
        "os": normalized_os,
        "disableTelemetry": false,
        "sessionId": format!("agtools-{}", now_timestamp()),
        "requestId": now_timestamp().to_string()
    })
}

async fn user_status_request(api_key: &str) -> Value {
    let versions = tokio::task::spawn_blocking(|| {
        crate::modules::client_version::detect_windsurf_version_metadata("Windsurf", None)
    })
    .await
    .unwrap_or_default();
    json!({
        "metadata": build_user_status_metadata(api_key, &versions)
    })
}

async fn get_user_status_by_api_key(api_server_url: &str, api_key: &str) -> Result<Value, String> {
    let payload = user_status_request(api_key).await;
    post_seat_management_json(api_server_url, "GetUserStatus", payload).await
}

fn merge_plan_snapshot(
    current_user: Option<&Value>,
    user_status_resp: Option<&Value>,
    plan_status_resp: Option<&Value>,
) -> (Option<Value>, Option<Value>, Option<Value>) {
    let user_status = user_status_resp
        .and_then(|value| value.get("userStatus"))
        .cloned();
    let plan_status_from_status = user_status
        .as_ref()
        .and_then(|value| value.get("planStatus"))
        .cloned();
    let plan_status = plan_status_resp
        .and_then(|value| value.get("planStatus"))
        .cloned()
        .or(plan_status_from_status);

    (user_status, plan_status, current_user.cloned())
}

fn build_payload_from_remote(
    source_token: String,
    token_type: Option<String>,
    api_key: String,
    api_server_url: String,
    auth_token: Option<String>,
    register_name: Option<String>,
    current_user_resp: Option<Value>,
    user_status_resp: Option<Value>,
    plan_status_resp: Option<Value>,
    auth_status_raw: Option<Value>,
) -> WindsurfOAuthCompletePayload {
    let current_user = current_user_resp
        .as_ref()
        .and_then(|value| value.get("user"));
    let (user_status, plan_status, current_user_snapshot) = merge_plan_snapshot(
        current_user_resp.as_ref(),
        user_status_resp.as_ref(),
        plan_status_resp.as_ref(),
    );

    let plan_info = plan_status
        .as_ref()
        .and_then(|value| value.get("planInfo"))
        .cloned()
        .or_else(|| {
            user_status_resp
                .as_ref()
                .and_then(|value| value.get("planInfo"))
                .cloned()
        });

    let name = pick_string_from_object(current_user, &["name"])
        .or_else(|| pick_string_from_object(user_status.as_ref(), &["name"]))
        .or(register_name);
    let email = pick_string_from_object(current_user, &["email"])
        .or_else(|| pick_string_from_object(user_status.as_ref(), &["email"]));
    let username = pick_string_from_object(current_user, &["username"])
        .or_else(|| pick_string_from_object(user_status.as_ref(), &["username"]));
    let user_id = pick_string_from_object(current_user, &["id"])
        .or_else(|| pick_string_from_object(user_status.as_ref(), &["id"]));

    let login_seed = username
        .clone()
        .or_else(|| {
            email
                .clone()
                .map(|value| value.split('@').next().unwrap_or("").to_string())
        })
        .or_else(|| name.clone())
        .unwrap_or_else(|| "windsurf_user".to_string());
    let github_login = sanitize_login(&login_seed);
    let github_id = hash_to_u64(
        user_id
            .as_deref()
            .or(email.as_deref())
            .unwrap_or_else(|| github_login.as_str()),
    );

    let available_prompt = pick_i64_from_object(
        plan_status.as_ref(),
        &["availablePromptCredits", "available_prompt_credits"],
    );
    let used_prompt = pick_i64_from_object(
        plan_status.as_ref(),
        &["usedPromptCredits", "used_prompt_credits"],
    );
    let available_flow = pick_i64_from_object(
        plan_status.as_ref(),
        &["availableFlowCredits", "available_flow_credits"],
    );
    let used_flow = pick_i64_from_object(
        plan_status.as_ref(),
        &["usedFlowCredits", "used_flow_credits"],
    );

    let total_prompt = match (available_prompt, used_prompt) {
        (Some(a), Some(u)) => Some((a + u).max(0)),
        (Some(a), None) => Some(a.max(0)),
        _ => None,
    };
    let total_flow = match (available_flow, used_flow) {
        (Some(a), Some(u)) => Some((a + u).max(0)),
        (Some(a), None) => Some(a.max(0)),
        _ => None,
    };

    let reset_at = plan_status
        .as_ref()
        .and_then(|value| value.get("planEnd"))
        .and_then(|value| parse_proto_timestamp_seconds(Some(value)));

    let plan_name = pick_string_from_object(plan_info.as_ref(), &["planName", "plan_name"])
        .or_else(|| pick_string_from_object(plan_info.as_ref(), &["teamsTier", "teams_tier"]));

    let copilot_token =
        build_synthetic_copilot_token(total_prompt, total_flow, reset_at, plan_name.as_deref());
    let copilot_limited_user_quotas = if available_prompt.is_some() || available_flow.is_some() {
        Some(json!({
            "completions": available_prompt.unwrap_or(0).max(0),
            "chat": available_flow.unwrap_or(0).max(0)
        }))
    } else {
        None
    };
    let copilot_quota_reset_date = reset_at
        .and_then(|seconds| chrono::DateTime::from_timestamp(seconds, 0))
        .map(|dt| dt.to_rfc3339());
    let copilot_quota_snapshots = Some(json!({
        "windsurfPlanStatus": plan_status,
        "windsurfPlanInfo": plan_info,
        "windsurfUserStatus": user_status,
        "windsurfCurrentUser": current_user_snapshot
    }));

    let windsurf_auth_status_raw = {
        let mut merged = auth_status_raw.unwrap_or_else(|| json!({}));
        if !merged.is_object() {
            merged = json!({});
        }
        if let Some(obj) = merged.as_object_mut() {
            obj.insert("apiKey".to_string(), Value::String(api_key.clone()));
            obj.insert(
                "apiServerUrl".to_string(),
                Value::String(api_server_url.clone()),
            );
            if let Some(value) = name.as_ref().map(|v| v.trim()).filter(|v| !v.is_empty()) {
                obj.insert("name".to_string(), Value::String(value.to_string()));
            }
            if let Some(value) = email.as_ref().map(|v| v.trim()).filter(|v| !v.is_empty()) {
                obj.insert("email".to_string(), Value::String(value.to_string()));
            }
        }
        Some(merged)
    };

    WindsurfOAuthCompletePayload {
        github_login,
        github_id,
        github_name: name,
        github_email: email,
        github_access_token: source_token,
        github_token_type: token_type,
        github_scope: None,
        copilot_token,
        copilot_plan: plan_name,
        copilot_chat_enabled: Some(true),
        copilot_expires_at: None,
        copilot_refresh_in: None,
        copilot_quota_snapshots,
        copilot_quota_reset_date,
        copilot_limited_user_quotas,
        copilot_limited_user_reset_date: reset_at,
        windsurf_api_key: Some(api_key),
        windsurf_api_server_url: Some(api_server_url),
        windsurf_auth_token: auth_token,
        windsurf_user_status: user_status_resp,
        windsurf_plan_status: plan_status_resp,
        windsurf_auth_status_raw,
        ..Default::default()
    }
}

async fn build_payload_from_firebase_token(
    firebase_id_token: &str,
    auth_status_raw: Option<Value>,
) -> Result<WindsurfOAuthCompletePayload, String> {
    let register = register_user(firebase_id_token).await?;
    let auth_token =
        match get_one_time_auth_token(&register.api_server_url, firebase_id_token).await {
            Ok(token) => Some(token),
            Err(err) => {
                logger::log_warn(&format!(
                    "[Windsurf OAuth] GetOneTimeAuthToken thất bại (sẽ tiếp tục thử dùng apiKey để lấy trạng thái người dùng): {}",
                    err
                ));
                None
            }
        };
    let current_user = if let Some(auth_token) = auth_token.as_deref() {
        match get_current_user(&register.api_server_url, auth_token).await {
            Ok(value) => Some(value),
            Err(err) => {
                logger::log_warn(&format!(
                    "[Windsurf OAuth] GetCurrentUser thất bại (đã bỏ qua): {}",
                    err
                ));
                None
            }
        }
    } else {
        None
    };
    let plan_status = if let Some(auth_token) = auth_token.as_deref() {
        match get_plan_status(&register.api_server_url, auth_token).await {
            Ok(value) => Some(value),
            Err(err) => {
                logger::log_warn(&format!(
                    "[Windsurf OAuth] GetPlanStatus thất bại (đã bỏ qua): {}",
                    err
                ));
                None
            }
        }
    } else {
        None
    };
    let user_status =
        match get_user_status_by_api_key(&register.api_server_url, &register.api_key).await {
            Ok(value) => Some(value),
            Err(err) => {
                logger::log_warn(&format!(
                    "[Windsurf OAuth] GetUserStatus thất bại (sẽ dẫn đến thiếu email/hạn mức): {}",
                    err
                ));
                None
            }
        };

    Ok(build_payload_from_remote(
        firebase_id_token.to_string(),
        Some("Bearer".to_string()),
        register.api_key,
        register.api_server_url,
        auth_token,
        register.name,
        current_user,
        user_status,
        plan_status,
        auth_status_raw,
    ))
}

async fn build_payload_from_api_key(
    api_key: &str,
    auth_status_raw: Option<Value>,
    api_server_url_hint: Option<&str>,
) -> Result<WindsurfOAuthCompletePayload, String> {
    let api_server_url = resolve_api_server_url(auth_status_raw.as_ref(), api_server_url_hint);
    let user_status = match get_user_status_by_api_key(&api_server_url, api_key).await {
        Ok(value) => Some(value),
        Err(err) => {
            logger::log_warn(&format!(
                "[Windsurf OAuth] Chế độ API Key GetUserStatus thất bại (sẽ dẫn đến thiếu email/hạn mức): {}",
                err
            ));
            None
        }
    };

    Ok(build_payload_from_remote(
        api_key.to_string(),
        Some("ApiKey".to_string()),
        api_key.to_string(),
        api_server_url,
        None,
        None,
        None,
        user_status,
        None,
        auth_status_raw,
    ))
}

pub async fn build_payload_from_devin_code(
    code: &str,
) -> Result<WindsurfOAuthCompletePayload, String> {
    let authorization = crate::modules::windsurf_devin_oauth::exchange_desktop_code(code).await?;
    let user_id = pick_string_from_object(Some(&authorization.identity), &["userId", "user_id"]);
    // Namespace the authenticated subject by organization when Devin supplies it.
    // Never match different accounts by display name.
    let subject = json!([
        DEVIN_DESKTOP_SESSION_TYPE,
        authorization.org_id.as_deref(),
        user_id
            .as_deref()
            .or(authorization.account_id.as_deref())
            .unwrap_or(&authorization.session_token)
    ]);
    let mut payload = build_devin_desktop_session_payload(
        &authorization.session_token,
        Some(authorization.identity),
        None,
    );
    payload.github_id = hash_to_u64(&subject.to_string());
    payload.devin_account_id = authorization.account_id;
    payload.devin_org_id = authorization.org_id;
    if let (Some(user_id), Some(raw)) = (user_id, payload.windsurf_auth_status_raw.as_mut()) {
        raw["userId"] = Value::String(user_id);
    }
    Ok(payload)
}

fn build_devin_desktop_session_payload(
    session_token: &str,
    identity: Option<Value>,
    user_status: Option<Value>,
) -> WindsurfOAuthCompletePayload {
    let has_user_status = user_status.is_some();
    let mut payload = build_payload_from_remote(
        session_token.to_owned(),
        Some("Bearer".to_owned()),
        session_token.to_owned(),
        WINDSURF_DEFAULT_API_SERVER_URL.to_owned(),
        Some(session_token.to_owned()),
        None,
        identity.map(|user| json!({ "user": user })),
        user_status,
        None,
        None,
    );
    if !has_user_status {
        payload.copilot_token.clear();
        payload.copilot_quota_snapshots = None;
        payload.copilot_chat_enabled = None;
    }
    payload.windsurf_token_type = Some(DEVIN_DESKTOP_SESSION_TYPE.to_owned());
    payload.devin_session_token = Some(session_token.to_owned());
    payload
}

pub async fn build_payload_from_token(token: &str) -> Result<WindsurfOAuthCompletePayload, String> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err("Token không được để trống".to_string());
    }

    if trimmed.starts_with("sk-ws-") {
        return build_payload_from_api_key(trimmed, None, None).await;
    }

    if trimmed.starts_with("eyJ") {
        return build_payload_from_firebase_token(trimmed, None).await;
    }

    // Devin Auth: auth1_xxx 长期凭证（注册机产物 / 用户从其他来源粘贴）
    // 走完整 4 步链路 (PostAuth → GetOTT → RegisterUser → GetCurrentUser) 拿可用的 IDE token
    if trimmed.starts_with("auth1_") {
        return build_payload_from_devin_auth1_token(trimmed, None).await;
    }

    if trimmed.starts_with("devin-session-token$") {
        return build_payload_from_auth1_session_token(trimmed, None).await;
    }

    Err(
        "Định dạng Token không được hỗ trợ: vui lòng dùng Windsurf API Key, Firebase JWT, thông tin xác thực Devin auth1 hoặc Devin Session Token"
            .to_string(),
    )
}

/// 用 Devin auth1 长期凭证构造 payload。
///
/// 这是 Devin 体系的"主入口"——走完整 4 步链路拿到机器绑定的 ide_token，
/// 同时把 auth1/account/org/proto 都写入 payload 的 Devin 字段以备后续刷新。
async fn build_payload_from_devin_auth1_token(
    auth1_token: &str,
    email_hint: Option<&str>,
) -> Result<WindsurfOAuthCompletePayload, String> {
    let refresh = crate::modules::windsurf_devin_oauth::full_refresh_from_auth1(auth1_token)
        .await
        .map_err(|err| format!("Làm mới Devin auth1 thất bại: {}", err))?;
    Ok(build_devin_payload(email_hint, None, &refresh).await)
}

/// 把 DevinFullRefreshResult 转成 WindsurfOAuthCompletePayload。
///
/// 设计要点：
/// - `windsurf_api_key` 填 `ide_token`，注入 IDE 时直接用作 sessions.accessToken
/// - `windsurf_api_server_url` 用 Devin 专用的 self-serve 域名
/// - `devin_*` 字段全填，便于 refresh 时识别走 Devin 路径
/// - GitHub 字段用 email 兜底（Devin 账号没有 GitHub 概念）
/// - 调用 GetUserStatus 拉配额数据填 plan_status/quota（失败不致命）
async fn build_devin_payload(
    email_hint: Option<&str>,
    name_hint: Option<&str>,
    refresh: &crate::modules::windsurf_devin_oauth::DevinFullRefreshResult,
) -> WindsurfOAuthCompletePayload {
    let email = email_hint
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let github_login = email
        .as_ref()
        .map(|e| e.split('@').next().unwrap_or(e).to_string())
        .unwrap_or_else(|| {
            // user_id 取 hash 做 login fallback
            format!("devin_{}", &refresh.account_id)
        });
    // github_id 用 account_id 的 md5 取低 64 位，保证相同账号 ID 稳定（不与 sk-ws 体系冲突）
    let github_id = {
        let digest = md5::compute(&refresh.account_id);
        let mut buf = [0u8; 8];
        buf.copy_from_slice(&digest.0[..8]);
        u64::from_be_bytes(buf)
    };

    // 拉 Devin 配额数据（GetUserStatus），失败不致命
    let user_status_resp =
        match crate::modules::windsurf_devin_oauth::fetch_devin_user_status(&refresh.ide_token)
            .await
        {
            Ok(value) => Some(value),
            Err(err) => {
                logger::log_warn(&format!(
                    "[Windsurf Devin] GetUserStatus thất bại (sẽ thiếu thông tin hạn mức): {}",
                    err
                ));
                None
            }
        };

    // 解析配额响应
    let user_status = user_status_resp
        .as_ref()
        .and_then(|v| v.get("userStatus"))
        .cloned();
    let mut plan_status = user_status
        .as_ref()
        .and_then(|v| v.get("planStatus"))
        .cloned();
    let plan_info = user_status_resp
        .as_ref()
        .and_then(|v| v.get("planInfo"))
        .cloned()
        .or_else(|| {
            user_status
                .as_ref()
                .and_then(|v| v.get("planInfo"))
                .cloned()
        });
    let plan_name = plan_info
        .as_ref()
        .and_then(|v| pick_string_from_object(Some(v), &["planName"]))
        .filter(|s| !s.trim().is_empty());

    // Free 账号服务端不返回 planEnd（计划无限期），但前端 UI「配额周期」需要这个字段。
    // Fallback 顺序: weeklyResetAtUnix → dailyResetAtUnix（按下一次配额重置当作周期结束）
    if let Some(ps) = plan_status.as_mut() {
        if let Some(obj) = ps.as_object_mut() {
            // 调试：列出 planStatus 顶层 key，方便排查字段名变化
            let key_list: Vec<&str> = obj.keys().map(|k| k.as_str()).collect();
            logger::log_info(&format!(
                "[Windsurf Devin] Các key cấp cao nhất của planStatus: {:?}",
                key_list
            ));

            let has_plan_end = obj.get("planEnd").map(|v| !v.is_null()).unwrap_or(false);
            if !has_plan_end {
                // 兼容 i64 / f64 / 字符串 三种类型（服务端返回不一定）
                let extract_unix_secs = |v: &Value| -> Option<i64> {
                    if let Some(n) = v.as_i64() {
                        return Some(n);
                    }
                    if let Some(f) = v.as_f64() {
                        if f.is_finite() && f > 0.0 {
                            return Some(f as i64);
                        }
                    }
                    if let Some(s) = v.as_str() {
                        let trimmed = s.trim();
                        if let Ok(n) = trimmed.parse::<i64>() {
                            return Some(n);
                        }
                        if let Ok(f) = trimmed.parse::<f64>() {
                            if f.is_finite() && f > 0.0 {
                                return Some(f as i64);
                            }
                        }
                    }
                    None
                };
                let candidates = [
                    "weeklyResetAtUnix",
                    "weeklyQuotaResetAtUnix",
                    "weekly_reset_at_unix",
                    "weekly_quota_reset_at_unix",
                    "dailyResetAtUnix",
                    "dailyQuotaResetAtUnix",
                    "daily_reset_at_unix",
                    "daily_quota_reset_at_unix",
                ];
                let mut fallback_reset: Option<(&str, i64)> = None;
                for key in &candidates {
                    if let Some(v) = obj.get(*key) {
                        if let Some(n) = extract_unix_secs(v) {
                            fallback_reset = Some((key, n));
                            break;
                        }
                    }
                }
                // 也试试嵌套 quotaUsage 子对象（用户切号器代码里见过这个结构）
                if fallback_reset.is_none() {
                    if let Some(qu) = obj.get("quotaUsage").and_then(|v| v.as_object()) {
                        for key in &candidates {
                            if let Some(v) = qu.get(*key) {
                                if let Some(n) = extract_unix_secs(v) {
                                    fallback_reset = Some((key, n));
                                    break;
                                }
                            }
                        }
                    }
                }

                match fallback_reset {
                    Some((key, reset)) => {
                        logger::log_info(&format!(
                            "[Windsurf Devin] Fallback planEnd khớp {} = {}",
                            key, reset
                        ));
                        obj.insert("planEnd".to_string(), json!(reset));
                    }
                    None => {
                        logger::log_warn(
                            "[Windsurf Devin] Fallback planEnd thất bại: không tìm thấy trường thời gian đặt lại nào trong planStatus",
                        );
                    }
                }
            }
        }
    }

    // 构造与 Firebase 路径兼容的配额快照（前端读这些字段）
    let copilot_quota_snapshots = if user_status_resp.is_some() {
        Some(json!({
            "windsurfPlanStatus": plan_status,
            "windsurfPlanInfo": plan_info,
            "windsurfUserStatus": user_status,
            "windsurfCurrentUser": serde_json::Value::Null,
        }))
    } else {
        None
    };

    // 限额快照（提取关键数字字段，前端 extract_quota_metrics 会读 chat/completions 等键）
    let copilot_limited_user_quotas = plan_status.as_ref().and_then(|ps| {
        let obj = ps.as_object()?;
        let mut limited = serde_json::Map::new();
        // 通用字段映射（前端 extract_limited_metrics 会优先读这些）
        for key in &[
            "completions",
            "chat",
            "availablePromptCredits",
            "availableFlowCredits",
            "usedPromptCredits",
            "usedFlowCredits",
        ] {
            if let Some(v) = obj.get(*key) {
                limited.insert(key.to_string(), v.clone());
            }
        }
        if limited.is_empty() {
            None
        } else {
            Some(Value::Object(limited))
        }
    });

    let copilot_limited_user_reset_date = plan_status.as_ref().and_then(|ps| {
        ps.get("dailyResetAtUnix")
            .or_else(|| ps.get("dailyQuotaResetAtUnix"))
            .and_then(|v| v.as_i64())
    });

    // 写入 state.vscdb 的 windsurfAuthStatus 用，IDE 启动时读取
    let mut auth_status_raw = json!({
        "apiKey": refresh.ide_token,
        "apiServerUrl": "https://server.self-serve.windsurf.com",
        "authMethod": "auth1",
    });
    if let Some(obj) = auth_status_raw.as_object_mut() {
        if let Some(e) = email.as_ref() {
            obj.insert("email".to_string(), Value::String(e.clone()));
        }
        if let Some(n) = name_hint.map(|s| s.trim()).filter(|s| !s.is_empty()) {
            obj.insert("name".to_string(), Value::String(n.to_string()));
        }
        if let Some(proto) = refresh.user_status_proto_b64.as_ref() {
            obj.insert(
                "userStatusProtoBinaryBase64".to_string(),
                Value::String(proto.clone()),
            );
        }
    }

    WindsurfOAuthCompletePayload {
        github_login,
        github_id,
        github_name: name_hint.map(|s| s.to_string()),
        github_email: email.clone(),
        // ide_token 也存到 access_token，与现有刷新逻辑兼容（虽然 Devin 主刷新用 auth1）
        github_access_token: refresh.ide_token.clone(),
        github_token_type: Some("Bearer".to_string()),
        github_scope: None,
        copilot_token: refresh.ide_token.clone(),
        copilot_plan: plan_name,
        copilot_chat_enabled: Some(true),
        copilot_expires_at: None,
        copilot_refresh_in: None,
        copilot_quota_snapshots,
        copilot_quota_reset_date: None,
        copilot_limited_user_quotas,
        copilot_limited_user_reset_date,
        windsurf_api_key: Some(refresh.ide_token.clone()),
        windsurf_api_server_url: Some("https://server.self-serve.windsurf.com".to_string()),
        windsurf_auth_token: Some(refresh.session_token.clone()),
        windsurf_user_status: user_status,
        windsurf_plan_status: plan_status,
        windsurf_auth_status_raw: Some(auth_status_raw),
        // 标记为 Devin 账号，refresh_payload_for_account 据此分流
        windsurf_token_type: Some("devin-session".to_string()),
        devin_auth1_token: Some(refresh.auth1_token.clone()),
        devin_account_id: Some(refresh.account_id.clone()),
        devin_org_id: Some(refresh.org_id.clone()),
        devin_session_token: Some(refresh.session_token.clone()),
        devin_user_status_proto_b64: refresh.user_status_proto_b64.clone(),
    }
}

fn parse_error_message_from_body_text(body_text: &str) -> Option<String> {
    let parsed = serde_json::from_str::<Value>(body_text).ok()?;
    let message = pick_string_from_object(Some(&parsed), &["detail", "message", "error"])
        .or_else(|| {
            parsed
                .get("error")
                .and_then(|value| pick_string_from_object(Some(value), &["message", "detail"]))
        })
        .or_else(|| {
            parsed
                .get("error")
                .and_then(Value::as_str)
                .map(|value| value.to_string())
        })?;
    let trimmed = message.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

async fn detect_password_auth_method(
    email: &str,
) -> Result<(WindsurfPasswordAuthMethod, Option<bool>), String> {
    let url = format!("{}/connections", WINDSURF_DEVIN_AUTH_BASE_URL);
    let body = json!({
        "product": "windsurf",
        "email": email
    });
    let client = crate::utils::http::platform_client_builder("windsurf")?.build().map_err(|error| error.to_string())?;
    let response = client
        .post(url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .header("User-Agent", APP_USER_AGENT)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Kiểm tra phương thức xác thực tài khoản thất bại: {}", e))?;

    let status = response.status();
    let body_text = response
        .text()
        .await
        .unwrap_or_else(|_| "<no-body>".to_string());
    if !status.is_success() {
        let detail =
            parse_error_message_from_body_text(&body_text).unwrap_or_else(|| body_text.clone());
        return Err(format!(
            "Kiểm tra phương thức xác thực tài khoản thất bại: HTTP {}{}",
            status.as_u16(),
            if detail.is_empty() {
                String::new()
            } else {
                format!(" ({})", detail)
            }
        ));
    }

    let parsed: Value =
        serde_json::from_str(&body_text).map_err(|e| format!("Phân tích phương thức xác thực tài khoản thất bại: {}", e))?;
    let auth_method = parsed.get("auth_method");
    let method = pick_string_from_object(auth_method, &["method"])
        .unwrap_or_else(|| "firebase".to_string())
        .to_lowercase();
    let has_password = auth_method
        .and_then(Value::as_object)
        .and_then(|obj| obj.get("has_password"))
        .and_then(Value::as_bool);

    let resolved = if method == "auth1" {
        WindsurfPasswordAuthMethod::Auth1
    } else {
        WindsurfPasswordAuthMethod::Firebase
    };

    Ok((resolved, has_password))
}

async fn login_with_auth1_password(email: &str, password: &str) -> Result<String, String> {
    let url = format!("{}/password/login", WINDSURF_DEVIN_AUTH_BASE_URL);
    let body = json!({
        "email": email,
        "password": password
    });
    let client = crate::utils::http::platform_client_builder("windsurf")?.build().map_err(|error| error.to_string())?;
    let response = client
        .post(url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .header("User-Agent", APP_USER_AGENT)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Yêu cầu đăng nhập Devin Auth thất bại: {}", e))?;

    let status = response.status();
    let body_text = response
        .text()
        .await
        .unwrap_or_else(|_| "<no-body>".to_string());
    if !status.is_success() {
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return Err("Email hoặc mật khẩu không đúng".to_string());
        }
        let detail =
            parse_error_message_from_body_text(&body_text).unwrap_or_else(|| body_text.clone());
        return Err(format!(
            "Đăng nhập Devin Auth thất bại: HTTP {}{}",
            status.as_u16(),
            if detail.is_empty() {
                String::new()
            } else {
                format!(" ({})", detail)
            }
        ));
    }

    let parsed: Value = serde_json::from_str(&body_text)
        .map_err(|e| format!("Phân tích phản hồi đăng nhập Devin Auth thất bại: {}", e))?;
    pick_string_from_object(Some(&parsed), &["token"])
        .ok_or_else(|| "Phản hồi Devin Auth thiếu token".to_string())
}

fn pick_auth1_org_id(payload: &Value) -> Option<String> {
    let orgs = payload.get("orgs")?.as_array()?;
    let preferred = orgs.iter().find(|org| {
        let Some(obj) = org.as_object() else {
            return false;
        };
        if !pick_string_from_object(Some(org), &["id"])
            .map(|value| !value.trim().is_empty())
            .unwrap_or(false)
        {
            return false;
        }
        obj.get("primary").and_then(Value::as_bool).unwrap_or(false)
            || obj
                .get("isPrimary")
                .and_then(Value::as_bool)
                .unwrap_or(false)
            || obj.get("isAdmin").and_then(Value::as_bool).unwrap_or(false)
    });
    let fallback = orgs.iter().find(|org| {
        pick_string_from_object(Some(org), &["id"])
            .map(|value| !value.trim().is_empty())
            .unwrap_or(false)
    });
    preferred
        .and_then(|org| pick_string_from_object(Some(org), &["id"]))
        .or_else(|| fallback.and_then(|org| pick_string_from_object(Some(org), &["id"])))
}

async fn request_auth1_session(auth1_token: &str, org_id: &str) -> Result<Value, String> {
    let url = format!(
        "{}{}",
        WINDSURF_WEB_BACKEND_API_BASE_URL, POST_AUTH_METHOD_PATH
    );
    let body = json!({
        "auth1Token": auth1_token,
        "orgId": org_id
    });
    let client = crate::utils::http::platform_client_builder("windsurf")?.build().map_err(|error| error.to_string())?;
    let response = client
        .post(url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .header("Connect-Protocol-Version", "1")
        .header("User-Agent", APP_USER_AGENT)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Yêu cầu WindsurfPostAuth thất bại: {}", e))?;

    let status = response.status();
    let body_text = response
        .text()
        .await
        .unwrap_or_else(|_| "<no-body>".to_string());
    if !status.is_success() {
        let detail =
            parse_error_message_from_body_text(&body_text).unwrap_or_else(|| body_text.clone());
        return Err(format!(
            "WindsurfPostAuth thất bại: HTTP {}{}",
            status.as_u16(),
            if detail.is_empty() {
                String::new()
            } else {
                format!(" ({})", detail)
            }
        ));
    }
    serde_json::from_str(&body_text).map_err(|e| format!("Phân tích phản hồi WindsurfPostAuth thất bại: {}", e))
}

async fn exchange_auth1_for_session(
    auth1_token: &str,
) -> Result<(String, Option<String>, Option<String>), String> {
    let first = request_auth1_session(auth1_token, "").await?;
    let first_session = pick_string_from_object(Some(&first), &["sessionToken", "session_token"]);
    let first_account_id = pick_string_from_object(Some(&first), &["accountId", "account_id"]);
    let first_primary_org_id =
        pick_string_from_object(Some(&first), &["primaryOrgId", "primary_org_id"]);
    if let Some(session_token) = first_session {
        return Ok((session_token, first_account_id, first_primary_org_id));
    }

    let retry_org_id = pick_auth1_org_id(&first);
    if let Some(org_id) = retry_org_id {
        let second = request_auth1_session(auth1_token, &org_id).await?;
        let second_session =
            pick_string_from_object(Some(&second), &["sessionToken", "session_token"]);
        if let Some(session_token) = second_session {
            return Ok((
                session_token,
                pick_string_from_object(Some(&second), &["accountId", "account_id"])
                    .or(first_account_id),
                pick_string_from_object(Some(&second), &["primaryOrgId", "primary_org_id"])
                    .or(first_primary_org_id)
                    .or(Some(org_id)),
            ));
        }
    }

    Err("WindsurfPostAuth không trả về sessionToken".to_string())
}

fn parse_proto_fields(
    data: &[u8],
) -> Result<std::collections::HashMap<u32, Vec<ProtoFieldValue>>, String> {
    let mut fields: std::collections::HashMap<u32, Vec<ProtoFieldValue>> =
        std::collections::HashMap::new();
    let mut offset = 0usize;
    while offset < data.len() {
        let (tag, new_offset) = crate::utils::protobuf::read_varint(data, offset)?;
        if tag == 0 {
            break;
        }
        let field_no = (tag >> 3) as u32;
        let wire_type = (tag & 0x7) as u8;
        match wire_type {
            0 => {
                let (value, next) = crate::utils::protobuf::read_varint(data, new_offset)?;
                fields
                    .entry(field_no)
                    .or_default()
                    .push(ProtoFieldValue::Varint(value));
                offset = next;
            }
            1 => {
                let bytes = data.get(new_offset..new_offset + 8)
                    .ok_or_else(|| "protobuf fixed64 out of bounds".to_string())?;
                fields.entry(field_no).or_default().push(ProtoFieldValue::Fixed64(
                    u64::from_le_bytes(bytes.try_into().unwrap()),
                ));
                offset = new_offset + 8;
            }
            2 => {
                let (len, content_offset) = crate::utils::protobuf::read_varint(data, new_offset)?;
                let len = len as usize;
                if content_offset + len > data.len() {
                    return Err("Trường độ dài protobuf vượt quá giới hạn".to_string());
                }
                let value = data[content_offset..content_offset + len].to_vec();
                fields
                    .entry(field_no)
                    .or_default()
                    .push(ProtoFieldValue::Bytes(value));
                offset = content_offset + len;
            }
            _ => {
                let next = crate::utils::protobuf::skip_field(data, new_offset, wire_type)?;
                offset = next;
            }
        }
    }
    Ok(fields)
}

fn proto_first_varint(
    fields: &std::collections::HashMap<u32, Vec<ProtoFieldValue>>,
    field_no: u32,
) -> Option<u64> {
    fields.get(&field_no).and_then(|items| {
        items.iter().find_map(|item| match item {
            ProtoFieldValue::Varint(v) => Some(*v),
            _ => None,
        })
    })
}

fn proto_first_bytes(
    fields: &std::collections::HashMap<u32, Vec<ProtoFieldValue>>,
    field_no: u32,
) -> Option<Vec<u8>> {
    fields.get(&field_no).and_then(|items| {
        items.iter().find_map(|item| match item {
            ProtoFieldValue::Bytes(v) => Some(v.clone()),
            _ => None,
        })
    })
}

fn proto_first_string(
    fields: &std::collections::HashMap<u32, Vec<ProtoFieldValue>>,
    field_no: u32,
) -> Option<String> {
    proto_first_bytes(fields, field_no).and_then(|bytes| String::from_utf8(bytes).ok())
}

fn parse_auth1_plan_status_proto_response(proto_bytes: &[u8]) -> Result<Value, String> {
    let root = parse_proto_fields(proto_bytes)?;
    let plan_status_bytes = proto_first_bytes(&root, 1)
        .ok_or_else(|| "Phản hồi Auth1 planStatus thiếu field#1(planStatus)".to_string())?;
    let plan_status_fields = parse_proto_fields(&plan_status_bytes)?;

    let plan_info_fields =
        proto_first_bytes(&plan_status_fields, 1).and_then(|bytes| parse_proto_fields(&bytes).ok());
    let plan_name = plan_info_fields
        .as_ref()
        .and_then(|fields| proto_first_string(fields, 2))
        .filter(|text| !text.trim().is_empty())
        .unwrap_or_else(|| "Unknown".to_string());

    let plan_end_seconds = proto_first_bytes(&plan_status_fields, 3)
        .and_then(|bytes| parse_proto_fields(&bytes).ok())
        .and_then(|fields| proto_first_varint(&fields, 1))
        .map(|value| value as i64);

    let daily_remaining = proto_first_varint(&plan_status_fields, 14).map(|value| value as i64);
    let weekly_remaining = proto_first_varint(&plan_status_fields, 15).map(|value| value as i64);
    let overage_micros = proto_first_varint(&plan_status_fields, 16).map(|value| value as i64);
    let daily_reset_at = proto_first_varint(&plan_status_fields, 17).map(|value| value as i64);
    let weekly_reset_at = proto_first_varint(&plan_status_fields, 18).map(|value| value as i64);

    let mut plan_info = json!({"planName": plan_name});
    if let Some(fields) = plan_info_fields.as_ref() {
        if let Some(strategy) = proto_first_varint(fields, 35) {
            let name = match strategy {
                1 => Some("BILLING_STRATEGY_CREDITS"),
                2 => Some("BILLING_STRATEGY_QUOTA"),
                3 => Some("BILLING_STRATEGY_ACU"),
                _ => None,
            };
            if let Some(name) = name { plan_info["billingStrategy"] = json!(name); }
        }
        for (number, key) in [(12, "monthlyPromptCredits"), (13, "monthlyFlowCredits")] {
            if let Some(value) = proto_first_varint(fields, number) { plan_info[key] = json!(value); }
        }
        for (number, key) in [(36, "hideDailyQuota"), (37, "hideWeeklyQuota")] {
            if let Some(value) = proto_first_varint(fields, number) { plan_info[key] = json!(value != 0); }
        }
    }
    // Older responses can omit the strategy, but quota fields still establish the mode.
    if plan_info.get("billingStrategy").is_none() && (daily_remaining.is_some() || weekly_remaining.is_some()) {
        plan_info["billingStrategy"] = json!("BILLING_STRATEGY_QUOTA");
    }
    let mut plan_status_json = json!({"planInfo": plan_info});
    for (number, key) in [(8, "availablePromptCredits"), (9, "availableFlowCredits"), (4, "availableFlexCredits"), (7, "usedFlexCredits"), (5, "usedFlowCredits"), (6, "usedPromptCredits")] {
        if let Some(value) = proto_first_varint(&plan_status_fields, number) { plan_status_json[key] = json!(value); }
    }
    for (number, key) in [(19, "acuConsumed"), (20, "acuLimit"), (21, "dollarsConsumed"), (22, "dollarsLimit")] {
        if let Some(value) = plan_status_fields.get(&number).and_then(|items| items.iter().find_map(|item| {
            match item { ProtoFieldValue::Fixed64(bits) => Some(f64::from_bits(*bits)), _ => None }
        })).filter(|value| value.is_finite()) { plan_status_json[key] = json!(value); }
    }
    if let Some(obj) = plan_status_json.as_object_mut() {
        if let Some(v) = daily_remaining {
            obj.insert("dailyQuotaRemainingPercent".to_string(), json!(v));
        }
        if let Some(v) = weekly_remaining {
            obj.insert("weeklyQuotaRemainingPercent".to_string(), json!(v));
        }
        if let Some(v) = overage_micros {
            obj.insert("overageBalanceMicros".to_string(), json!(v));
        }
        if let Some(v) = daily_reset_at {
            obj.insert("dailyQuotaResetAtUnix".to_string(), json!(v));
        }
        if let Some(v) = weekly_reset_at {
            obj.insert("weeklyQuotaResetAtUnix".to_string(), json!(v));
        }
        if let Some(v) = plan_end_seconds {
            obj.insert("planEnd".to_string(), json!({ "seconds": v }));
        }
    }

    Ok(json!({ "planStatus": plan_status_json }))
}

async fn fetch_auth1_plan_status(session_token: &str) -> Result<Value, String> {
    let mut body = crate::utils::protobuf::encode_string_field(1, session_token);
    body.extend(crate::utils::protobuf::encode_varint((2 << 3) as u64));
    body.extend(crate::utils::protobuf::encode_varint(1));

    let url = format!(
        "{}{}",
        WINDSURF_BACKEND_API_BASE_URL, GET_PLAN_STATUS_METHOD_PATH
    );
    let client = crate::utils::http::platform_client_builder("windsurf")?.build().map_err(|error| error.to_string())?;
    let response = client
        .post(url)
        .header("Content-Type", "application/proto")
        .header("Accept", "*/*")
        .header("Connect-Protocol-Version", "1")
        .header("X-Auth-Token", session_token)
        .header("Origin", "https://windsurf.com")
        .header("Referer", "https://windsurf.com/")
        .header("User-Agent", APP_USER_AGENT)
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Auth1 lấy thông tin gói thất bại: {}", e))?;

    let status = response.status();
    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("Đọc phản hồi gói Auth1 thất bại: {}", e))?;
    if !status.is_success() {
        return Err(format!(
            "Auth1 lấy thông tin gói thất bại: HTTP {}, body_len={}",
            status.as_u16(),
            bytes.len()
        ));
    }
    parse_auth1_plan_status_proto_response(bytes.as_ref())
}

async fn build_payload_from_auth1_session_token(
    session_token: &str,
    auth_status_raw: Option<Value>,
) -> Result<WindsurfOAuthCompletePayload, String> {
    // 与官方客户端一致：Auth1 链路优先使用 devin-session-token 作为 metadata.apiKey。
    let api_key = session_token.trim().to_string();
    let api_server_url = resolve_api_server_url(
        auth_status_raw.as_ref(),
        Some(WINDSURF_AUTH1_API_SERVER_URL),
    );
    let user_status = match get_user_status_by_api_key(&api_server_url, &api_key).await {
        Ok(value) => Some(value),
        Err(err) => {
            logger::log_warn(&format!(
                "[Windsurf OAuth] GetUserStatus chế độ Auth1 thất bại (sẽ dẫn đến thiếu email/hạn mức): {}",
                err
            ));
            None
        }
    };
    let plan_status = match fetch_auth1_plan_status(session_token).await {
        Ok(value) => Some(value),
        Err(err) => {
            logger::log_warn(&format!(
                "[Windsurf OAuth] GetPlanStatus chế độ Auth1 thất bại (sẽ dẫn đến thiếu quota): {}",
                err
            ));
            None
        }
    };

    if user_status.is_none() && plan_status.is_none() {
        return Err("Không lấy được bản chụp hạn mức hợp lệ sau khi đăng nhập Auth1".to_string());
    }

    Ok(build_payload_from_remote(
        session_token.to_string(),
        Some("Bearer".to_string()),
        api_key,
        api_server_url,
        Some(session_token.to_string()),
        None,
        None,
        user_status,
        plan_status,
        auth_status_raw,
    ))
}

async fn sign_in_with_firebase_password(email: &str, password: &str) -> Result<String, String> {
    let url = format!("{}?key={}", FIREBASE_SIGN_IN_URL, FIREBASE_API_KEY);
    let body = json!({
        "email": email,
        "password": password,
        "returnSecureToken": true,
        "clientType": "CLIENT_TYPE_WEB"
    });

    let client = crate::utils::http::platform_client_builder("windsurf")?.build().map_err(|error| error.to_string())?;
    let response = client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Accept", "*/*")
        .header("Accept-Language", "zh-CN,zh;q=0.9")
        .header("Cache-Control", "no-cache")
        .header("Pragma", "no-cache")
        .header(
            "Sec-Ch-Ua",
            r#""Chromium";v="142", "Google Chrome";v="142", "Not_A Brand";v="99""#,
        )
        .header("Sec-Ch-Ua-Mobile", "?0")
        .header("Sec-Ch-Ua-Platform", r#""Windows""#)
        .header("Sec-Fetch-Dest", "empty")
        .header("Sec-Fetch-Mode", "cors")
        .header("Sec-Fetch-Site", "cross-site")
        .header("X-Client-Version", "Chrome/JsCore/11.0.0/FirebaseCore-web")
        .header("Referer", "https://windsurf.com/")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Yêu cầu đăng nhập Firebase thất bại: {}", e))?;

    let status = response.status();
    let text = response
        .text()
        .await
        .unwrap_or_else(|_| "<no-body>".to_string());

    if !status.is_success() {
        let error_msg = serde_json::from_str::<Value>(&text)
            .ok()
            .and_then(|value| {
                value
                    .get("error")
                    .and_then(|error| error.get("message"))
                    .and_then(Value::as_str)
                    .map(|message| message.to_string())
            })
            .unwrap_or_else(|| text.clone());

        let friendly = match error_msg.as_str() {
            "EMAIL_NOT_FOUND" => "Email không tồn tại".to_string(),
            "INVALID_PASSWORD" | "INVALID_LOGIN_CREDENTIALS" => "Email hoặc mật khẩu không đúng".to_string(),
            "USER_DISABLED" => "Tài khoản đã bị vô hiệu hóa".to_string(),
            "TOO_MANY_ATTEMPTS_TRY_LATER" => "Thử quá nhiều lần, vui lòng thử lại sau".to_string(),
            _ => format!("Đăng nhập Firebase thất bại: {}", error_msg),
        };
        return Err(friendly);
    }

    let firebase_resp: Value =
        serde_json::from_str(&text).map_err(|e| format!("Phân tích phản hồi Firebase thất bại: {}", e))?;
    firebase_resp
        .get("idToken")
        .and_then(Value::as_str)
        .map(|value| value.to_string())
        .ok_or_else(|| "Phản hồi Firebase thiếu idToken".to_string())
}

pub async fn build_payload_from_password(
    email: &str,
    password: &str,
) -> Result<WindsurfOAuthCompletePayload, String> {
    let email = email.trim();
    if email.is_empty() || password.is_empty() {
        return Err("Email và mật khẩu không được để trống".to_string());
    }

    logger::log_info("[Windsurf PasswordLogin] Bắt đầu đăng nhập bằng email và mật khẩu");
    let (auth_method, has_password) = detect_password_auth_method(email).await?;
    logger::log_info(&format!(
        "[Windsurf PasswordLogin] Phương thức xác thực tài khoản: method={}, has_password={}",
        auth_method.as_str(),
        has_password
            .map(|value| value.to_string())
            .unwrap_or_else(|| "unknown".to_string())
    ));

    match auth_method {
        WindsurfPasswordAuthMethod::Firebase => {
            let id_token = sign_in_with_firebase_password(email, password).await?;
            logger::log_info("[Windsurf PasswordLogin] Đăng nhập Firebase thành công, bắt đầu lấy thông tin tài khoản");
            build_payload_from_firebase_token(&id_token, None).await
        }
        WindsurfPasswordAuthMethod::Auth1 => {
            if has_password == Some(false) {
                return Err(
                    "Tài khoản này chưa bật đăng nhập bằng mật khẩu, có thể là tài khoản Google/SSO, vui lòng đặt mật khẩu trong tài khoản Windsurf trước rồi mới thêm"
                        .to_string(),
                );
            }

            logger::log_info("[Windsurf PasswordLogin] Bắt đầu đăng nhập Auth1 (chạy đủ chuỗi 4 bước)");
            let login_result =
                crate::modules::windsurf_devin_oauth::login_with_password(email, password).await?;
            logger::log_info(&format!(
                "[Windsurf PasswordLogin] Đổi email/mật khẩu lấy auth1 của Auth1 thành công (user_id={:?})",
                login_result.user_id
            ));

            let refresh = crate::modules::windsurf_devin_oauth::full_refresh_from_auth1(
                &login_result.auth1_token,
            )
            .await?;
            logger::log_info(&format!(
                "[Windsurf PasswordLogin] Hoàn tất chuỗi Auth1 thành công: account_id={}, org_id={}",
                refresh.account_id, refresh.org_id
            ));

            Ok(build_devin_payload(Some(email), None, &refresh).await)
        }
    }
}

pub async fn build_payload_from_local_auth_status(
    auth_status: Value,
) -> Result<WindsurfOAuthCompletePayload, String> {
    let auth_method_is_auth1 =
        pick_string_from_object(Some(&auth_status), &["authMethod", "auth_method"])
            .map(|value| value.eq_ignore_ascii_case("auth1"))
            .unwrap_or(false);
    let session_token =
        pick_string_from_object(Some(&auth_status), &["sessionToken", "session_token"]).and_then(
            |value| {
                let trimmed = value.trim();
                if trimmed.starts_with("devin-session-token$") {
                    Some(trimmed.to_string())
                } else {
                    None
                }
            },
        );

    if auth_method_is_auth1 {
        let session_token = session_token
            .ok_or_else(|| "Thông tin đăng nhập Windsurf cục bộ thiếu Auth1 sessionToken".to_string())?;
        return build_payload_from_auth1_session_token(&session_token, Some(auth_status)).await;
    }

    let payload = if auth_status
        .get("firebaseIdToken")
        .and_then(Value::as_str)
        .map(|value| !value.trim().is_empty())
        .unwrap_or(false)
    {
        let firebase_token = auth_status
            .get("firebaseIdToken")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        build_payload_from_firebase_token(&firebase_token, Some(auth_status.clone())).await?
    } else if let Some(session_token) = session_token {
        build_payload_from_auth1_session_token(&session_token, Some(auth_status.clone())).await?
    } else {
        let api_key = pick_string_from_object(Some(&auth_status), &["apiKey", "api_key"])
            .ok_or_else(|| "Thông tin đăng nhập Windsurf cục bộ thiếu apiKey".to_string())?;
        build_payload_from_api_key(&api_key, Some(auth_status.clone()), None).await?
    };

    Ok(payload)
}

pub async fn refresh_payload_for_account(
    account: &WindsurfAccount,
) -> Result<WindsurfOAuthCompletePayload, String> {
    if account.windsurf_token_type.as_deref() == Some(DEVIN_DESKTOP_SESSION_TYPE) {
        let session_token = account.github_access_token.as_str();
        let user_status = crate::modules::windsurf_devin_oauth::fetch_desktop_session_status(
            session_token,
            user_status_request(session_token).await,
        )
        .await?;
        let mut payload = build_devin_desktop_session_payload(session_token, None, Some(user_status));
        payload.github_id = account.github_id;
        payload.github_login.clone_from(&account.github_login);
        let user_id = pick_string_from_object(account.windsurf_auth_status_raw.as_ref(), &["userId"]);
        if let (Some(user_id), Some(raw)) = (user_id, payload.windsurf_auth_status_raw.as_mut()) {
            raw["userId"] = Value::String(user_id);
        }
        return Ok(payload);
    }

    // ===== Devin 账号: auth1 是长期凭证，优先走完整 4 步链路刷新 =====
    // 这条路径产出真正的机器绑定 ide_token + 新鲜 user_status_proto，
    // IDE 启动后能立即对话；旧的 build_payload_from_auth1_session_token 路径
    // 因为漏了 RegisterUser 步骤，产出的只是 sessionToken，不能机器对话。
    if let Some(auth1) = account
        .devin_auth1_token
        .as_deref()
        .map(str::trim)
        .filter(|s| s.starts_with("auth1_"))
    {
        logger::log_info(&format!(
            "[Windsurf Refresh] Đang làm mới bằng Devin auth1: account_id={}, login={}",
            account.id, account.github_login
        ));
        let refresh = crate::modules::windsurf_devin_oauth::full_refresh_from_auth1(auth1).await?;
        return Ok(build_devin_payload(
            account.github_email.as_deref(),
            account.github_name.as_deref(),
            &refresh,
        )
        .await);
    }

    let mut auth_status_hint = account
        .windsurf_auth_status_raw
        .clone()
        .unwrap_or_else(|| json!({}));
    if !auth_status_hint.is_object() {
        auth_status_hint = json!({});
    }
    if let Some(obj) = auth_status_hint.as_object_mut() {
        if let Some(api_key) = account
            .windsurf_api_key
            .as_ref()
            .map(|value| value.trim())
            .filter(|value| !value.is_empty())
        {
            obj.insert("apiKey".to_string(), Value::String(api_key.to_string()));
        }
        if let Some(api_server_url) = account
            .windsurf_api_server_url
            .as_ref()
            .map(|value| value.trim())
            .filter(|value| !value.is_empty())
        {
            obj.insert(
                "apiServerUrl".to_string(),
                Value::String(api_server_url.to_string()),
            );
        }
        if let Some(name) = account
            .github_name
            .as_ref()
            .map(|value| value.trim())
            .filter(|value| !value.is_empty())
        {
            obj.insert("name".to_string(), Value::String(name.to_string()));
        }
        if let Some(email) = account
            .github_email
            .as_ref()
            .map(|value| value.trim())
            .filter(|value| !value.is_empty())
        {
            obj.insert("email".to_string(), Value::String(email.to_string()));
        }
        if let Some(session_token) = account
            .windsurf_auth_token
            .as_ref()
            .map(|value| value.trim())
            .filter(|value| value.starts_with("devin-session-token$"))
        {
            obj.insert(
                "sessionToken".to_string(),
                Value::String(session_token.to_string()),
            );
            obj.insert("authMethod".to_string(), Value::String("auth1".to_string()));
        }
    }

    let auth_method_is_auth1 =
        pick_string_from_object(Some(&auth_status_hint), &["authMethod", "auth_method"])
            .map(|value| value.eq_ignore_ascii_case("auth1"))
            .unwrap_or(false);
    let auth1_session_token = account
        .windsurf_auth_token
        .as_ref()
        .map(|value| value.trim())
        .filter(|value| value.starts_with("devin-session-token$"))
        .map(|value| value.to_string())
        .or_else(|| {
            pick_string_from_object(Some(&auth_status_hint), &["sessionToken", "session_token"])
                .and_then(|value| {
                    let trimmed = value.trim();
                    if trimmed.starts_with("devin-session-token$") {
                        Some(trimmed.to_string())
                    } else {
                        None
                    }
                })
        })
        .or_else(|| {
            let token = account.github_access_token.trim();
            if token.starts_with("devin-session-token$") {
                Some(token.to_string())
            } else {
                None
            }
        });

    if auth_method_is_auth1 || auth1_session_token.is_some() {
        if let Some(session_token) = auth1_session_token {
            return build_payload_from_auth1_session_token(
                &session_token,
                Some(auth_status_hint.clone()),
            )
            .await;
        }
        return Err("Tài khoản Auth1 thiếu sessionToken khả dụng, không thể làm mới hạn mức".to_string());
    }

    if let Some(api_key) = account
        .windsurf_api_key
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        return build_payload_from_api_key(
            api_key,
            Some(auth_status_hint.clone()),
            account.windsurf_api_server_url.as_deref(),
        )
        .await;
    }

    if account
        .github_token_type
        .as_deref()
        .map(|value| value.eq_ignore_ascii_case("bearer"))
        .unwrap_or(false)
    {
        if account
            .github_access_token
            .trim()
            .starts_with("devin-session-token$")
        {
            return build_payload_from_auth1_session_token(
                account.github_access_token.trim(),
                Some(auth_status_hint.clone()),
            )
            .await;
        }
        if account.github_access_token.trim().starts_with("sk-ws-") {
            return build_payload_from_api_key(
                account.github_access_token.trim(),
                Some(auth_status_hint.clone()),
                account.windsurf_api_server_url.as_deref(),
            )
            .await;
        }
        return build_payload_from_firebase_token(
            &account.github_access_token,
            Some(auth_status_hint.clone()),
        )
        .await;
    }

    build_payload_from_token(&account.github_access_token).await
}
