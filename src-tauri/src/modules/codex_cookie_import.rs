use crate::models::codex::CodexAccount;
use crate::modules::{atomic_write, codex_account, codex_account_proxy, config, logger};
use base64::Engine;
use chrono::Utc;
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, CONTENT_TYPE, COOKIE, REFERER, USER_AGENT};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use url::Url;

const CHATGPT_SESSION_URL: &str = "https://chatgpt.com/api/auth/session";
const CHATGPT_WEB_REFERER: &str = "https://chatgpt.com/";
const CHATGPT_WEB_USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(25);
const MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;
const BATCH_MIN_INTERVAL: Duration = Duration::from_secs(1);
const COOKIE_VAULT_FILE: &str = "codex_cookie_vault.dpapi.json";
pub const COOKIE_IMPORT_PROGRESS_EVENT: &str = "codex-j2team-cookie-import-progress";

const SESSION_COOKIE_PRIMARY: &str = "__Secure-next-auth.session-token";
const SESSION_COOKIE_CHUNK_PREFIX: &str = "__Secure-next-auth.session-token.";

static ACTIVE_JOBS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static VAULT_LOCK: LazyLock<Mutex<()>> = LazyLock::new(|| Mutex::new(()));

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CookieImportErrorKind {
    EncryptedOrInvalidJson,
    InvalidDomainUrl,
    MissingSessionCookie,
    CookiesExpired,
    CloudflareBlocked,
    ProxyError,
    NetworkError,
    ImportFailed,
    VaultUnavailable,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CookieImportError {
    pub kind: CookieImportErrorKind,
    pub message: String,
}

impl CookieImportError {
    pub fn new(kind: CookieImportErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}

impl From<CookieImportError> for String {
    fn from(err: CookieImportError) -> Self {
        serde_json::to_string(&err).unwrap_or(err.message)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct J2TeamCookieEntry {
    #[serde(default)]
    pub domain: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub value: String,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub secure: Option<bool>,
    #[serde(default)]
    pub http_only: Option<bool>,
    #[serde(default)]
    pub same_site: Option<String>,
    #[serde(default)]
    pub host_only: Option<bool>,
    #[serde(default)]
    pub session: Option<bool>,
    #[serde(default)]
    pub expiration_date: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct J2TeamCookieBundle {
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub cookies: Vec<J2TeamCookieEntry>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CookieImportItemStatus {
    Imported,
    Expired,
    Blocked,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CookieImportItemResult {
    pub index: usize,
    pub status: CookieImportItemStatus,
    pub email: Option<String>,
    pub account_id: Option<String>,
    pub plan_type: Option<String>,
    pub saved_cookies_dpapi: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CookieImportProgressEvent {
    pub job_id: String,
    pub current: usize,
    pub total: usize,
    pub done: bool,
    pub cancelled: bool,
    pub item: Option<CookieImportItemResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct J2TeamBatchImportResult {
    pub job_id: String,
    pub total: usize,
    pub imported_count: usize,
    pub expired_count: usize,
    pub blocked_count: usize,
    pub error_count: usize,
    pub cancelled: bool,
    pub items: Vec<CookieImportItemResult>,
    pub imported_accounts: Vec<CodexAccount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedCookieAccountMeta {
    pub account_id: String,
    pub email: Option<String>,
    pub saved_at: i64,
    pub cookie_count: usize,
    pub dpapi_supported: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct CookieVaultDocument {
    version: u32,
    entries: BTreeMap<String, CookieVaultEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CookieVaultEntry {
    encrypted_b64: String,
    saved_at: i64,
    cookie_count: usize,
    #[serde(default)]
    email_hint: Option<String>,
}

pub fn is_allowed_chatgpt_host(raw_host: &str) -> bool {
    let host = raw_host
        .trim()
        .trim_start_matches('.')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if host.is_empty() {
        return false;
    }
    host == "chatgpt.com"
        || host.ends_with(".chatgpt.com")
        || host == "openai.com"
        || host.ends_with(".openai.com")
}

fn validate_bundle_url(url_opt: Option<&str>) -> Result<(), CookieImportError> {
    let Some(raw) = url_opt.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(());
    };
    let parsed = Url::parse(raw).map_err(|_| {
        CookieImportError::new(
            CookieImportErrorKind::InvalidDomainUrl,
            "Trường url trong file cookies không hợp lệ.",
        )
    })?;
    let host = parsed.host_str().unwrap_or("");
    if !is_allowed_chatgpt_host(host) {
        return Err(CookieImportError::new(
            CookieImportErrorKind::InvalidDomainUrl,
            "File cookies không thuộc chatgpt.com/openai.com — đã từ chối để bảo vệ dữ liệu của bạn.",
        ));
    }
    Ok(())
}

/// Parses J2TEAM Cookies JSON (single object or array of objects).
/// Rejects password-encrypted J2TEAM blobs cleanly.
pub fn parse_j2team_export(raw: &str) -> Result<Vec<J2TeamCookieBundle>, CookieImportError> {
    let trimmed = raw.trim().trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return Err(CookieImportError::new(
            CookieImportErrorKind::EncryptedOrInvalidJson,
            "Nội dung JSON cookies đang trống.",
        ));
    }

    let parsed: serde_json::Value = serde_json::from_str(trimmed).map_err(|_| {
        CookieImportError::new(
            CookieImportErrorKind::EncryptedOrInvalidJson,
            "Hãy xuất lại từ J2TEAM Cookies mà không đặt mật khẩu.",
        )
    })?;

    let mut raw_items = Vec::new();
    match parsed {
        serde_json::Value::Object(ref map) => {
            if !map.get("cookies").is_some_and(|v| v.is_array()) {
                return Err(CookieImportError::new(
                    CookieImportErrorKind::EncryptedOrInvalidJson,
                    "Hãy xuất lại từ J2TEAM Cookies mà không đặt mật khẩu.",
                ));
            }
            raw_items.push(parsed);
        }
        serde_json::Value::Array(arr) => {
            if arr.is_empty() {
                return Err(CookieImportError::new(
                    CookieImportErrorKind::EncryptedOrInvalidJson,
                    "Danh sách J2TEAM Cookies đang trống.",
                ));
            }
            // Also support a raw EditThisCookie-style flat cookie array if all elements have `name`+`value`+`domain`.
            let looks_like_cookie_array = arr.iter().all(|v| {
                v.as_object().is_some_and(|m| {
                    m.get("name").is_some()
                        && m.get("value").is_some()
                        && m.get("cookies").is_none()
                })
            });
            if looks_like_cookie_array {
                raw_items.push(serde_json::json!({ "cookies": arr }));
            } else {
                for item in arr {
                    if !item
                        .as_object()
                        .is_some_and(|m| m.get("cookies").is_some_and(|v| v.is_array()))
                    {
                        return Err(CookieImportError::new(
                            CookieImportErrorKind::EncryptedOrInvalidJson,
                            "Hãy xuất lại từ J2TEAM Cookies mà không đặt mật khẩu.",
                        ));
                    }
                    raw_items.push(item);
                }
            }
        }
        _ => {
            return Err(CookieImportError::new(
                CookieImportErrorKind::EncryptedOrInvalidJson,
                "Hãy xuất lại từ J2TEAM Cookies mà không đặt mật khẩu.",
            ));
        }
    }

    let mut bundles = Vec::with_capacity(raw_items.len());
    for item in raw_items {
        let bundle: J2TeamCookieBundle = serde_json::from_value(item).map_err(|_| {
            CookieImportError::new(
                CookieImportErrorKind::EncryptedOrInvalidJson,
                "Hãy xuất lại từ J2TEAM Cookies mà không đặt mật khẩu.",
            )
        })?;
        validate_bundle_url(bundle.url.as_deref())?;
        bundles.push(bundle);
    }

    Ok(bundles)
}

fn is_chatgpt_session_cookie_name(name: &str) -> bool {
    name == SESSION_COOKIE_PRIMARY || name.starts_with(SESSION_COOKIE_CHUNK_PREFIX)
}

fn sanitize_cookie_token(raw: &str) -> Option<&str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return None;
    }
    Some(trimmed)
}

#[derive(Debug, Clone)]
pub struct BuiltCookieHeader {
    pub header: String,
    pub cookie_count: usize,
}

/// Filters cookies to `chatgpt.com` / `.openai.com`, skips expired entries,
/// requires at least one `__Secure-next-auth.session-token` (or chunk), and builds `Cookie` header.
pub fn build_cookie_header(
    bundle: &J2TeamCookieBundle,
    now_epoch_secs: f64,
) -> Result<BuiltCookieHeader, CookieImportError> {
    validate_bundle_url(bundle.url.as_deref())?;

    let mut pairs: Vec<(String, String)> = Vec::new();
    let mut has_session_token = false;

    for c in &bundle.cookies {
        if !is_allowed_chatgpt_host(&c.domain) {
            continue;
        }
        if c.session != Some(true) {
            if let Some(exp) = c.expiration_date {
                if exp.is_finite() && exp > 0.0 && exp <= now_epoch_secs {
                    continue;
                }
            }
        }
        let Some(name) = sanitize_cookie_token(&c.name) else {
            continue;
        };
        if name.contains('=') || name.contains(';') {
            continue;
        }
        let Some(value) = sanitize_cookie_token(&c.value) else {
            continue;
        };
        if value.contains(';') {
            continue;
        }
        if is_chatgpt_session_cookie_name(name) {
            has_session_token = true;
        }
        pairs.push((name.to_string(), value.to_string()));
    }

    if !has_session_token {
        return Err(CookieImportError::new(
            CookieImportErrorKind::MissingSessionCookie,
            "File không có cookie đăng nhập ChatGPT (thiếu __Secure-next-auth.session-token hoặc cookie đã hết hạn).",
        ));
    }

    let cookie_count = pairs.len();
    let header = pairs
        .into_iter()
        .map(|(k, v)| format!("{}={}", k, v))
        .collect::<Vec<_>>()
        .join("; ");

    Ok(BuiltCookieHeader {
        header,
        cookie_count,
    })
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SessionResponseClassification {
    Valid {
        session_json: String,
        email: Option<String>,
        account_id_hint: Option<String>,
    },
    Expired(String),
    Blocked(String),
    Error(String),
}

/// Pure classifier for `GET https://chatgpt.com/api/auth/session` response.
pub fn classify_session_response(
    status: StatusCode,
    headers: &HeaderMap,
    body: &str,
) -> SessionResponseClassification {
    if status.is_redirection() {
        return SessionResponseClassification::Expired(
            "Cookies không còn hiệu lực, hãy xuất lại.".to_string(),
        );
    }

    let content_type = headers
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let trimmed = body.trim();
    let lower_head = trimmed
        .chars()
        .take(512)
        .collect::<String>()
        .to_ascii_lowercase();
    let is_html = content_type.contains("text/html")
        || lower_head.starts_with("<!doctype html")
        || lower_head.starts_with("<html");
    let has_cf = headers.contains_key("cf-ray") || headers.contains_key("cf-mitigated");

    if status == StatusCode::FORBIDDEN
        || status == StatusCode::SERVICE_UNAVAILABLE
        || (has_cf
            && is_html
            && (lower_head.contains("cloudflare") || lower_head.contains("just a moment")))
    {
        return SessionResponseClassification::Blocked(
            "ChatGPT tạm chặn, thử lại sau hoặc gán proxy rồi nhập lại.".to_string(),
        );
    }

    if is_html || lower_head.contains("/auth/login") {
        return SessionResponseClassification::Expired(
            "Cookies không còn hiệu lực, hãy xuất lại.".to_string(),
        );
    }

    if status == StatusCode::UNAUTHORIZED {
        return SessionResponseClassification::Expired(
            "Cookies đã hết hạn, hãy đăng nhập lại trình duyệt rồi xuất lại.".to_string(),
        );
    }

    if !status.is_success() {
        return SessionResponseClassification::Error(format!(
            "ChatGPT trả lỗi HTTP {}.",
            status.as_u16()
        ));
    }

    let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) else {
        return SessionResponseClassification::Expired(
            "Phản hồi phiên không hợp lệ — cookies có thể đã hết hạn.".to_string(),
        );
    };

    let access_token = val
        .get("accessToken")
        .or_else(|| val.get("access_token"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let Some(_) = access_token else {
        return SessionResponseClassification::Expired(
            "Cookies đã hết hạn hoặc bị thu hồi, hãy đăng nhập lại trình duyệt rồi xuất lại."
                .to_string(),
        );
    };

    let email = val
        .get("user")
        .and_then(|u| u.get("email"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let account_id_hint = val
        .get("account")
        .and_then(|a| a.get("id"))
        .and_then(|v| v.as_str())
        .or_else(|| val.get("account_id").and_then(|v| v.as_str()))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    SessionResponseClassification::Valid {
        session_json: trimmed.to_string(),
        email,
        account_id_hint,
    }
}

async fn read_body_bounded(mut response: reqwest::Response) -> Result<String, CookieImportError> {
    if let Some(len) = response.content_length() {
        if len as usize > MAX_RESPONSE_BYTES {
            return Err(CookieImportError::new(
                CookieImportErrorKind::NetworkError,
                "Phản hồi từ chatgpt.com vượt quá giới hạn 2 MB.",
            ));
        }
    }
    let mut buf = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| {
        CookieImportError::new(
            CookieImportErrorKind::NetworkError,
            "Không kết nối được chatgpt.com.",
        )
    })? {
        if buf.len().saturating_add(chunk.len()) > MAX_RESPONSE_BYTES {
            return Err(CookieImportError::new(
                CookieImportErrorKind::NetworkError,
                "Phản hồi từ chatgpt.com vượt quá giới hạn 2 MB.",
            ));
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

fn build_exchange_client(proxy_url: Option<&str>) -> Result<reqwest::Client, CookieImportError> {
    let builder = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(REQUEST_TIMEOUT);

    let builder = if let Some(raw_proxy) = proxy_url.map(str::trim).filter(|s| !s.is_empty()) {
        let normalized = codex_account_proxy::normalize_direct_proxy(raw_proxy).map_err(|_| {
            CookieImportError::new(
                CookieImportErrorKind::ProxyError,
                "Địa chỉ proxy không hợp lệ (hỗ trợ http://, https://, socks5://, socks5h://).",
            )
        })?;
        let proxy = reqwest::Proxy::all(&normalized).map_err(|_| {
            CookieImportError::new(CookieImportErrorKind::ProxyError, "Proxy không hợp lệ.")
        })?;
        builder.no_proxy().proxy(proxy)
    } else {
        crate::utils::http::apply_platform_proxy(builder, "codex").map_err(|_| {
            CookieImportError::new(
                CookieImportErrorKind::ProxyError,
                "Không thể khởi tạo proxy mặc định cho Codex.",
            )
        })?
    };

    builder.build().map_err(|_| {
        CookieImportError::new(
            CookieImportErrorKind::NetworkError,
            "Không thể tạo HTTP client.",
        )
    })
}

/// Calls `GET https://chatgpt.com/api/auth/session` with Cookie header (never logs cookie values).
pub async fn exchange_cookies_for_session(
    cookie_header: &str,
    proxy_url: Option<&str>,
) -> Result<SessionResponseClassification, CookieImportError> {
    let client = build_exchange_client(proxy_url)?;
    let mut headers = HeaderMap::new();
    headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
    headers.insert(REFERER, HeaderValue::from_static(CHATGPT_WEB_REFERER));
    headers.insert(USER_AGENT, HeaderValue::from_static(CHATGPT_WEB_USER_AGENT));
    headers.insert(
        COOKIE,
        HeaderValue::from_str(cookie_header).map_err(|_| {
            CookieImportError::new(
                CookieImportErrorKind::MissingSessionCookie,
                "Giá trị cookie chứa ký tự không hợp lệ.",
            )
        })?,
    );

    let response = client
        .get(CHATGPT_SESSION_URL)
        .headers(headers)
        .send()
        .await
        .map_err(|_| {
            CookieImportError::new(
                CookieImportErrorKind::NetworkError,
                "Không kết nối được chatgpt.com.",
            )
        })?;

    let status = response.status();
    let resp_headers = response.headers().clone();
    let body = read_body_bounded(response).await?;

    logger::log_info(&format!(
        "[CodexCookieImport] /api/auth/session status={} body_len={}",
        status.as_u16(),
        body.len()
    ));

    Ok(classify_session_response(status, &resp_headers, &body))
}

// ============================================================================
// Windows DPAPI Encrypted Cookie Vault (separate file, never alters CodexAccount)
// ============================================================================

fn dpapi_supported() -> bool {
    cfg!(windows)
}

#[cfg(windows)]
fn dpapi_protect(plain: &str) -> Result<String, String> {
    use windows::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    unsafe {
        let mut input = CRYPT_INTEGER_BLOB {
            cbData: plain.len() as u32,
            pbData: plain.as_ptr() as *mut u8,
        };
        let mut output = CRYPT_INTEGER_BLOB::default();
        CryptProtectData(
            &mut input,
            None,
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
        .map_err(|e| format!("DPAPI protect thất bại: {}", e))?;
        let slice = std::slice::from_raw_parts(output.pbData, output.cbData as usize);
        let b64 = base64::engine::general_purpose::STANDARD.encode(slice);
        let _ = windows::Win32::Foundation::LocalFree(windows::Win32::Foundation::HLOCAL(
            output.pbData as _,
        ));
        Ok(b64)
    }
}

#[cfg(not(windows))]
fn dpapi_protect(_plain: &str) -> Result<String, String> {
    Err("Lưu cookies mã hóa DPAPI chỉ khả dụng trên Windows.".to_string())
}

#[cfg(windows)]
fn dpapi_unprotect(b64: &str) -> Result<String, String> {
    use windows::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    let raw = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|_| "Dữ liệu DPAPI không hợp lệ.".to_string())?;
    unsafe {
        let mut input = CRYPT_INTEGER_BLOB {
            cbData: raw.len() as u32,
            pbData: raw.as_ptr() as *mut u8,
        };
        let mut output = CRYPT_INTEGER_BLOB::default();
        CryptUnprotectData(
            &mut input,
            None,
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
        .map_err(|e| format!("DPAPI unprotect thất bại: {}", e))?;
        let slice = std::slice::from_raw_parts(output.pbData, output.cbData as usize);
        let text = String::from_utf8_lossy(slice).into_owned();
        let _ = windows::Win32::Foundation::LocalFree(windows::Win32::Foundation::HLOCAL(
            output.pbData as _,
        ));
        Ok(text)
    }
}

#[cfg(not(windows))]
fn dpapi_unprotect(_b64: &str) -> Result<String, String> {
    Err("Lưu cookies mã hóa DPAPI chỉ khả dụng trên Windows.".to_string())
}

fn vault_path() -> Result<PathBuf, String> {
    let dir = config::get_shared_dir();
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("Tạo thư mục vault lỗi: {}", e))?;
    }
    Ok(dir.join(COOKIE_VAULT_FILE))
}

fn load_vault_unlocked() -> CookieVaultDocument {
    let Ok(path) = vault_path() else {
        return CookieVaultDocument {
            version: 1,
            entries: BTreeMap::new(),
        };
    };
    let Ok(raw) = fs::read_to_string(&path) else {
        return CookieVaultDocument {
            version: 1,
            entries: BTreeMap::new(),
        };
    };
    serde_json::from_str::<CookieVaultDocument>(&raw).unwrap_or(CookieVaultDocument {
        version: 1,
        entries: BTreeMap::new(),
    })
}

fn save_vault_unlocked(doc: &CookieVaultDocument) -> Result<(), String> {
    let path = vault_path()?;
    let json = serde_json::to_string_pretty(doc).map_err(|e| e.to_string())?;
    atomic_write::write_string_atomic(&path, &json).map_err(|e| e.to_string())
}

pub fn save_dpapi_cookies_for_account(
    account_id: &str,
    email_hint: Option<&str>,
    bundle: &J2TeamCookieBundle,
    cookie_count: usize,
) -> Result<bool, String> {
    if !dpapi_supported() {
        return Ok(false);
    }
    // Only persist allowed chatgpt.com / openai.com cookies inside DPAPI ciphertext.
    let filtered = J2TeamCookieBundle {
        url: Some(CHATGPT_WEB_REFERER.to_string()),
        cookies: bundle
            .cookies
            .iter()
            .filter(|c| is_allowed_chatgpt_host(&c.domain))
            .cloned()
            .collect(),
    };
    let serialized = serde_json::to_string(&filtered).map_err(|e| e.to_string())?;
    let encrypted_b64 = dpapi_protect(&serialized)?;

    let _guard = VAULT_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut doc = load_vault_unlocked();
    doc.version = 1;
    doc.entries.insert(
        account_id.to_string(),
        CookieVaultEntry {
            encrypted_b64,
            saved_at: Utc::now().timestamp(),
            cookie_count,
            email_hint: email_hint.map(str::to_string),
        },
    );
    save_vault_unlocked(&doc)?;
    Ok(true)
}

pub fn list_saved_cookie_accounts() -> Vec<SavedCookieAccountMeta> {
    let _guard = VAULT_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let doc = load_vault_unlocked();
    doc.entries
        .into_iter()
        .map(|(account_id, entry)| SavedCookieAccountMeta {
            account_id,
            email: entry.email_hint,
            saved_at: entry.saved_at,
            cookie_count: entry.cookie_count,
            dpapi_supported: dpapi_supported(),
        })
        .collect()
}

pub fn delete_saved_cookies(account_id: &str) -> Result<bool, String> {
    let _guard = VAULT_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut doc = load_vault_unlocked();
    let removed = doc.entries.remove(account_id).is_some();
    if removed {
        save_vault_unlocked(&doc)?;
    }
    Ok(removed)
}

fn load_saved_bundle(account_id: &str) -> Result<J2TeamCookieBundle, CookieImportError> {
    let encrypted = {
        let _guard = VAULT_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let doc = load_vault_unlocked();
        doc.entries
            .get(account_id)
            .map(|e| e.encrypted_b64.clone())
            .ok_or_else(|| {
                CookieImportError::new(
                    CookieImportErrorKind::VaultUnavailable,
                    "Không tìm thấy cookies đã lưu cho tài khoản này.",
                )
            })?
    };

    let plain = dpapi_unprotect(&encrypted).map_err(|e| {
        CookieImportError::new(CookieImportErrorKind::VaultUnavailable, e)
    })?;
    serde_json::from_str::<J2TeamCookieBundle>(&plain).map_err(|_| {
        CookieImportError::new(
            CookieImportErrorKind::VaultUnavailable,
            "Dữ liệu cookies trong kho DPAPI không hợp lệ.",
        )
    })
}

pub fn cancel_import_job(job_id: &str) {
    if let Ok(map) = ACTIVE_JOBS.lock() {
        if let Some(flag) = map.get(job_id) {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

/// Refreshes an existing web-session account using its DPAPI-saved J2TEAM cookies.
pub async fn refresh_account_from_saved_cookies(
    app: &AppHandle,
    account_id: &str,
    proxy_url: Option<&str>,
) -> Result<CookieImportItemResult, CookieImportError> {
    let acc_id_owned = account_id.to_string();
    let bundle = tauri::async_runtime::spawn_blocking(move || load_saved_bundle(&acc_id_owned))
        .await
        .map_err(|_| {
            CookieImportError::new(
                CookieImportErrorKind::VaultUnavailable,
                "Lỗi đọc kho cookies DPAPI.",
            )
        })??;

    let now = Utc::now().timestamp() as f64;
    let built = build_cookie_header(&bundle, now)?;
    let outcome = exchange_cookies_for_session(&built.header, proxy_url).await?;

    match outcome {
        SessionResponseClassification::Valid {
            session_json,
            email,
            ..
        } => {
            let accounts = codex_account::import_from_json(&session_json)
                .await
                .map_err(|e| CookieImportError::new(CookieImportErrorKind::ImportFailed, e))?;
            crate::commands::codex::schedule_imported_codex_quota_refresh(
                app, &accounts,
            );
            let _ = crate::modules::tray::update_tray_menu(app);
            let first = accounts.first();
            Ok(CookieImportItemResult {
                index: 0,
                status: CookieImportItemStatus::Imported,
                email: first.map(|a| a.email.clone()).or(email),
                account_id: first.map(|a| a.id.clone()),
                plan_type: first.and_then(|a| a.plan_type.clone()),
                saved_cookies_dpapi: true,
                message: "Đã làm mới phiên web từ cookies DPAPI đã lưu.".to_string(),
            })
        }
        SessionResponseClassification::Expired(msg) => Ok(CookieImportItemResult {
            index: 0,
            status: CookieImportItemStatus::Expired,
            email: None,
            account_id: Some(account_id.to_string()),
            plan_type: None,
            saved_cookies_dpapi: true,
            message: msg,
        }),
        SessionResponseClassification::Blocked(msg) => Ok(CookieImportItemResult {
            index: 0,
            status: CookieImportItemStatus::Blocked,
            email: None,
            account_id: Some(account_id.to_string()),
            plan_type: None,
            saved_cookies_dpapi: true,
            message: msg,
        }),
        SessionResponseClassification::Error(msg) => Ok(CookieImportItemResult {
            index: 0,
            status: CookieImportItemStatus::Error,
            email: None,
            account_id: Some(account_id.to_string()),
            plan_type: None,
            saved_cookies_dpapi: true,
            message: msg,
        }),
    }
}

/// Imports single or batch J2TEAM Cookies exports sequentially (`<= 1 req/s`),
/// exchanging each bundle for `/api/auth/session` and feeding into `codex_account::import_from_json`.
pub async fn import_j2team_cookies_batch(
    app: AppHandle,
    payload: String,
    proxy_url: Option<String>,
    save_cookies_dpapi: bool,
) -> Result<J2TeamBatchImportResult, CookieImportError> {
    let bundles = parse_j2team_export(&payload)?;
    let job_id = uuid::Uuid::new_v4().to_string();
    let cancel_flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut map) = ACTIVE_JOBS.lock() {
        map.insert(job_id.clone(), cancel_flag.clone());
    }

    let total = bundles.len();
    let mut items = Vec::with_capacity(total);
    let mut imported_accounts = Vec::new();
    let mut imported_count = 0usize;
    let mut expired_count = 0usize;
    let mut blocked_count = 0usize;
    let mut error_count = 0usize;
    let mut cancelled = false;
    let mut last_request_at: Option<Instant> = None;

    for (idx, bundle) in bundles.into_iter().enumerate() {
        if cancel_flag.load(Ordering::SeqCst) {
            cancelled = true;
            break;
        }

        let now = Utc::now().timestamp() as f64;
        let built = match build_cookie_header(&bundle, now) {
            Ok(b) => b,
            Err(err) => {
                error_count += 1;
                let item = CookieImportItemResult {
                    index: idx,
                    status: CookieImportItemStatus::Error,
                    email: None,
                    account_id: None,
                    plan_type: None,
                    saved_cookies_dpapi: false,
                    message: err.message,
                };
                items.push(item.clone());
                let _ = app.emit(
                    COOKIE_IMPORT_PROGRESS_EVENT,
                    CookieImportProgressEvent {
                        job_id: job_id.clone(),
                        current: idx + 1,
                        total,
                        done: idx + 1 == total,
                        cancelled: false,
                        item: Some(item),
                    },
                );
                continue;
            }
        };

        // Enforce <= 1 request/second between bundles
        if let Some(prev) = last_request_at {
            let elapsed = prev.elapsed();
            if elapsed < BATCH_MIN_INTERVAL {
                tokio::time::sleep(BATCH_MIN_INTERVAL - elapsed).await;
            }
        }
        if cancel_flag.load(Ordering::SeqCst) {
            cancelled = true;
            break;
        }
        last_request_at = Some(Instant::now());

        let exchange = exchange_cookies_for_session(&built.header, proxy_url.as_deref()).await;
        // Cookie header is dropped right after this scope unless DPAPI save was explicitly requested.
        let item = match exchange {
            Ok(SessionResponseClassification::Valid {
                session_json,
                email,
                ..
            }) => match codex_account::import_from_json(&session_json).await {
                Ok(accounts) => {
                    let first = accounts.first().cloned();
                    let mut saved_dpapi = false;
                    if save_cookies_dpapi {
                        if let Some(ref acc) = first {
                            let acc_id = acc.id.clone();
                            let em = acc.email.clone();
                            let b_clone = bundle.clone();
                            let cnt = built.cookie_count;
                            saved_dpapi = tauri::async_runtime::spawn_blocking(move || {
                                save_dpapi_cookies_for_account(&acc_id, Some(&em), &b_clone, cnt)
                                    .unwrap_or(false)
                            })
                            .await
                            .unwrap_or(false);
                        }
                    }
                    imported_count += 1;
                    imported_accounts.extend(accounts);
                    CookieImportItemResult {
                        index: idx,
                        status: CookieImportItemStatus::Imported,
                        email: first.as_ref().map(|a| a.email.clone()).or(email),
                        account_id: first.as_ref().map(|a| a.id.clone()),
                        plan_type: first.as_ref().and_then(|a| a.plan_type.clone()),
                        saved_cookies_dpapi: saved_dpapi,
                        message: "Đã nhập thành công (Phiên web — sẽ hết hạn, nhập lại cookies khi cần)."
                            .to_string(),
                    }
                }
                Err(err) => {
                    error_count += 1;
                    CookieImportItemResult {
                        index: idx,
                        status: CookieImportItemStatus::Error,
                        email,
                        account_id: None,
                        plan_type: None,
                        saved_cookies_dpapi: false,
                        message: format!("Đổi token thành công nhưng lưu tài khoản lỗi: {}", err),
                    }
                }
            },
            Ok(SessionResponseClassification::Expired(msg)) => {
                expired_count += 1;
                CookieImportItemResult {
                    index: idx,
                    status: CookieImportItemStatus::Expired,
                    email: None,
                    account_id: None,
                    plan_type: None,
                    saved_cookies_dpapi: false,
                    message: msg,
                }
            }
            Ok(SessionResponseClassification::Blocked(msg)) => {
                blocked_count += 1;
                CookieImportItemResult {
                    index: idx,
                    status: CookieImportItemStatus::Blocked,
                    email: None,
                    account_id: None,
                    plan_type: None,
                    saved_cookies_dpapi: false,
                    message: msg,
                }
            }
            Ok(SessionResponseClassification::Error(msg)) => {
                error_count += 1;
                CookieImportItemResult {
                    index: idx,
                    status: CookieImportItemStatus::Error,
                    email: None,
                    account_id: None,
                    plan_type: None,
                    saved_cookies_dpapi: false,
                    message: msg,
                }
            }
            Err(err) => {
                if err.kind == CookieImportErrorKind::CloudflareBlocked {
                    blocked_count += 1;
                } else {
                    error_count += 1;
                }
                CookieImportItemResult {
                    index: idx,
                    status: if err.kind == CookieImportErrorKind::CloudflareBlocked {
                        CookieImportItemStatus::Blocked
                    } else {
                        CookieImportItemStatus::Error
                    },
                    email: None,
                    account_id: None,
                    plan_type: None,
                    saved_cookies_dpapi: false,
                    message: err.message,
                }
            }
        };

        items.push(item.clone());
        let _ = app.emit(
            COOKIE_IMPORT_PROGRESS_EVENT,
            CookieImportProgressEvent {
                job_id: job_id.clone(),
                current: idx + 1,
                total,
                done: idx + 1 == total,
                cancelled: false,
                item: Some(item),
            },
        );
    }

    if let Ok(mut map) = ACTIVE_JOBS.lock() {
        map.remove(&job_id);
    }

    if cancelled {
        let _ = app.emit(
            COOKIE_IMPORT_PROGRESS_EVENT,
            CookieImportProgressEvent {
                job_id: job_id.clone(),
                current: items.len(),
                total,
                done: true,
                cancelled: true,
                item: None,
            },
        );
    }

    if !imported_accounts.is_empty() {
        crate::commands::codex::schedule_imported_codex_quota_refresh(
            &app,
            &imported_accounts,
        );
        let _ = crate::modules::tray::update_tray_menu(&app);
    }

    Ok(J2TeamBatchImportResult {
        job_id,
        total,
        imported_count,
        expired_count,
        blocked_count,
        error_count,
        cancelled,
        items,
        imported_accounts,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_single_and_array_j2team_exports() {
        let single_raw = include_str!("codex_cookie_import_fixtures/j2team_sample.json");
        let single = parse_j2team_export(single_raw).expect("single parse");
        assert_eq!(single.len(), 1);
        assert_eq!(single[0].cookies.len(), 4);

        let arr_raw = format!("[{}, {}]", single_raw, single_raw);
        let arr = parse_j2team_export(&arr_raw).expect("array parse");
        assert_eq!(arr.len(), 2);
    }

    #[test]
    fn rejects_encrypted_or_non_chatgpt_j2team_exports() {
        // Password-encrypted J2TEAM blob (not a JSON object with `cookies`)
        let encrypted = r#""U2FsdGVkX19abcdef1234567890encryptedblob""#;
        let err = parse_j2team_export(encrypted).unwrap_err();
        assert_eq!(err.kind, CookieImportErrorKind::EncryptedOrInvalidJson);

        let raw_blob = "U2FsdGVkX19notjson==";
        let err2 = parse_j2team_export(raw_blob).unwrap_err();
        assert_eq!(err2.kind, CookieImportErrorKind::EncryptedOrInvalidJson);

        // Wrong target domain
        let wrong_domain = r#"{"url":"https://evilchatgpt.com/","cookies":[]}"#;
        let err3 = parse_j2team_export(wrong_domain).unwrap_err();
        assert_eq!(err3.kind, CookieImportErrorKind::InvalidDomainUrl);
    }

    #[test]
    fn filters_domains_skips_expired_and_supports_chunked_session_cookie() {
        let sample = include_str!("codex_cookie_import_fixtures/j2team_sample.json");
        let bundles = parse_j2team_export(sample).unwrap();
        // Now = 1800000000: expired cookie (1600000000) must be dropped, unrelated domain dropped.
        let built = build_cookie_header(&bundles[0], 1_800_000_000.0).unwrap();
        assert_eq!(built.cookie_count, 2);
        assert!(built.header.contains("__Secure-next-auth.session-token=fake_session_token_value"));
        assert!(built.header.contains("_puid=user-fake-puid"));
        assert!(!built.header.contains("expired_cookie"));
        assert!(!built.header.contains("other_site"));

        // Chunked NextAuth session token
        let chunked = J2TeamCookieBundle {
            url: Some("https://chatgpt.com/".into()),
            cookies: vec![
                J2TeamCookieEntry {
                    domain: ".chatgpt.com".into(),
                    name: "__Secure-next-auth.session-token.0".into(),
                    value: "part0".into(),
                    path: Some("/".into()),
                    secure: Some(true),
                    http_only: Some(true),
                    same_site: None,
                    host_only: None,
                    session: Some(true),
                    expiration_date: None,
                },
                J2TeamCookieEntry {
                    domain: ".chatgpt.com".into(),
                    name: "__Secure-next-auth.session-token.1".into(),
                    value: "part1".into(),
                    path: Some("/".into()),
                    secure: Some(true),
                    http_only: Some(true),
                    same_site: None,
                    host_only: None,
                    session: Some(true),
                    expiration_date: None,
                },
            ],
        };
        let built_chunked = build_cookie_header(&chunked, 1_800_000_000.0).unwrap();
        assert_eq!(built_chunked.cookie_count, 2);
    }

    #[test]
    fn classifies_session_responses_correctly() {
        let ok_body = include_str!("codex_cookie_import_fixtures/session_sample.json");
        let ok = classify_session_response(StatusCode::OK, &HeaderMap::new(), ok_body);
        match ok {
            SessionResponseClassification::Valid { email, account_id_hint, .. } => {
                assert_eq!(email.as_deref(), Some("demo@example.com"));
                assert_eq!(account_id_hint.as_deref(), Some("ws-demo-001"));
            }
            other => panic!("expected Valid, got {:?}", other),
        }

        let empty = classify_session_response(StatusCode::OK, &HeaderMap::new(), "{}");
        assert!(matches!(empty, SessionResponseClassification::Expired(_)));

        let redir = classify_session_response(StatusCode::FOUND, &HeaderMap::new(), "");
        assert!(matches!(redir, SessionResponseClassification::Expired(_)));

        let mut cf_headers = HeaderMap::new();
        cf_headers.insert("cf-ray", HeaderValue::from_static("12345"));
        cf_headers.insert(CONTENT_TYPE, HeaderValue::from_static("text/html"));
        let cf = classify_session_response(
            StatusCode::FORBIDDEN,
            &cf_headers,
            "<!doctype html><html>Just a moment...</html>",
        );
        assert!(matches!(cf, SessionResponseClassification::Blocked(_)));
    }
}
