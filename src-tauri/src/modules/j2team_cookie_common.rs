use crate::modules::{atomic_write, config};
use base64::Engine;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};
use url::Url;

static SHARED_VAULT_LOCK: LazyLock<Mutex<()>> = LazyLock::new(|| Mutex::new(()));

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SharedCookieErrorKind {
    EncryptedOrInvalidJson,
    InvalidDomainUrl,
    MissingRequiredCookie,
    CookiesExpired,
    CloudflareBlocked,
    ProxyError,
    NetworkError,
    ImportFailed,
    VaultUnavailable,
    UnsupportedPlatform,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedCookieError {
    pub kind: SharedCookieErrorKind,
    pub message: String,
}

impl SharedCookieError {
    pub fn new(kind: SharedCookieErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}

impl From<SharedCookieError> for String {
    fn from(err: SharedCookieError) -> Self {
        serde_json::to_string(&err).unwrap_or(err.message)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedJ2TeamCookieEntry {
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
pub struct SharedJ2TeamBundle {
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub cookies: Vec<SharedJ2TeamCookieEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedSavedCookieMeta {
    pub account_id: String,
    pub email: Option<String>,
    pub saved_at: i64,
    pub cookie_count: usize,
    pub dpapi_supported: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct SharedCookieVaultDoc {
    version: u32,
    entries: BTreeMap<String, SharedCookieVaultEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SharedCookieVaultEntry {
    encrypted_b64: String,
    saved_at: i64,
    cookie_count: usize,
    #[serde(default)]
    email_hint: Option<String>,
}

/// Checks whether `raw_host` exactly matches or is a strict subdomain of any entry in `allowed_roots`.
pub fn host_matches_roots(raw_host: &str, allowed_roots: &[&str]) -> bool {
    let host = raw_host
        .trim()
        .trim_start_matches('.')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if host.is_empty() {
        return false;
    }
    allowed_roots.iter().any(|root| {
        let r = root
            .trim()
            .trim_start_matches('.')
            .trim_end_matches('.')
            .to_ascii_lowercase();
        !r.is_empty() && (host == r || host.ends_with(&format!(".{}", r)))
    })
}

pub fn validate_bundle_url_for_roots(
    url_opt: Option<&str>,
    allowed_roots: &[&str],
    platform_label: &str,
) -> Result<(), SharedCookieError> {
    let Some(raw) = url_opt.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(());
    };
    let parsed = Url::parse(raw).map_err(|_| {
        SharedCookieError::new(
            SharedCookieErrorKind::InvalidDomainUrl,
            "Trường url trong file cookies không hợp lệ.",
        )
    })?;
    let host = parsed.host_str().unwrap_or("");
    if !host_matches_roots(host, allowed_roots) {
        return Err(SharedCookieError::new(
            SharedCookieErrorKind::InvalidDomainUrl,
            format!(
                "File cookies không thuộc tên miền của {} ({}) — đã từ chối để bảo vệ dữ liệu của bạn.",
                platform_label,
                allowed_roots.join(" / ")
            ),
        ));
    }
    Ok(())
}

/// Parses J2TEAM Cookies JSON (single object, array of objects, or flat cookie array)
/// and rejects password-encrypted J2TEAM blobs cleanly.
pub fn parse_j2team_export_for_roots(
    raw: &str,
    allowed_roots: &[&str],
    platform_label: &str,
) -> Result<Vec<SharedJ2TeamBundle>, SharedCookieError> {
    let trimmed = raw.trim().trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return Err(SharedCookieError::new(
            SharedCookieErrorKind::EncryptedOrInvalidJson,
            "Nội dung JSON cookies đang trống.",
        ));
    }

    let parsed: serde_json::Value = serde_json::from_str(trimmed).map_err(|_| {
        SharedCookieError::new(
            SharedCookieErrorKind::EncryptedOrInvalidJson,
            "Hãy xuất lại từ J2TEAM Cookies mà không đặt mật khẩu.",
        )
    })?;

    let mut raw_items = Vec::new();
    match parsed {
        serde_json::Value::Object(ref map) => {
            if !map.get("cookies").is_some_and(|v| v.is_array()) {
                return Err(SharedCookieError::new(
                    SharedCookieErrorKind::EncryptedOrInvalidJson,
                    "Hãy xuất lại từ J2TEAM Cookies mà không đặt mật khẩu.",
                ));
            }
            raw_items.push(parsed);
        }
        serde_json::Value::Array(arr) => {
            if arr.is_empty() {
                return Err(SharedCookieError::new(
                    SharedCookieErrorKind::EncryptedOrInvalidJson,
                    "Danh sách J2TEAM Cookies đang trống.",
                ));
            }
            let flat_cookie_array = arr.iter().all(|v| {
                v.as_object().is_some_and(|m| {
                    m.get("name").is_some()
                        && m.get("value").is_some()
                        && m.get("cookies").is_none()
                })
            });
            if flat_cookie_array {
                raw_items.push(serde_json::json!({ "cookies": arr }));
            } else {
                for item in arr {
                    if !item
                        .as_object()
                        .is_some_and(|m| m.get("cookies").is_some_and(|v| v.is_array()))
                    {
                        return Err(SharedCookieError::new(
                            SharedCookieErrorKind::EncryptedOrInvalidJson,
                            "Hãy xuất lại từ J2TEAM Cookies mà không đặt mật khẩu.",
                        ));
                    }
                    raw_items.push(item);
                }
            }
        }
        _ => {
            return Err(SharedCookieError::new(
                SharedCookieErrorKind::EncryptedOrInvalidJson,
                "Hãy xuất lại từ J2TEAM Cookies mà không đặt mật khẩu.",
            ));
        }
    }

    let mut bundles = Vec::with_capacity(raw_items.len());
    for item in raw_items {
        let bundle: SharedJ2TeamBundle = serde_json::from_value(item).map_err(|_| {
            SharedCookieError::new(
                SharedCookieErrorKind::EncryptedOrInvalidJson,
                "Hãy xuất lại từ J2TEAM Cookies mà không đặt mật khẩu.",
            )
        })?;
        validate_bundle_url_for_roots(bundle.url.as_deref(), allowed_roots, platform_label)?;
        bundles.push(bundle);
    }

    Ok(bundles)
}

pub fn filter_valid_cookies_for_roots(
    bundle: &SharedJ2TeamBundle,
    allowed_roots: &[&str],
    now_epoch_secs: f64,
) -> Vec<SharedJ2TeamCookieEntry> {
    bundle
        .cookies
        .iter()
        .filter(|c| {
            if !host_matches_roots(&c.domain, allowed_roots) {
                return false;
            }
            if c.session != Some(true) {
                if let Some(exp) = c.expiration_date {
                    if exp.is_finite() && exp > 0.0 && exp <= now_epoch_secs {
                        return false;
                    }
                }
            }
            let name = c.name.trim();
            let value = c.value.trim();
            !name.is_empty()
                && !value.is_empty()
                && !name.chars().any(char::is_control)
                && !value.chars().any(char::is_control)
                && !name.contains('=')
                && !name.contains(';')
                && !value.contains(';')
        })
        .cloned()
        .collect()
}

pub fn dpapi_supported() -> bool {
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

fn vault_file_path(file_name: &str) -> Result<PathBuf, String> {
    let dir = config::get_shared_dir();
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("Tạo thư mục vault lỗi: {}", e))?;
    }
    Ok(dir.join(file_name))
}

fn load_vault(file_name: &str) -> SharedCookieVaultDoc {
    let Ok(path) = vault_file_path(file_name) else {
        return SharedCookieVaultDoc {
            version: 1,
            entries: BTreeMap::new(),
        };
    };
    let Ok(raw) = fs::read_to_string(&path) else {
        return SharedCookieVaultDoc {
            version: 1,
            entries: BTreeMap::new(),
        };
    };
    serde_json::from_str::<SharedCookieVaultDoc>(&raw).unwrap_or(SharedCookieVaultDoc {
        version: 1,
        entries: BTreeMap::new(),
    })
}

fn save_vault(file_name: &str, doc: &SharedCookieVaultDoc) -> Result<(), String> {
    let path = vault_file_path(file_name)?;
    let json = serde_json::to_string_pretty(doc).map_err(|e| e.to_string())?;
    atomic_write::write_string_atomic(&path, &json).map_err(|e| e.to_string())
}

pub fn vault_save_bundle(
    file_name: &str,
    account_id: &str,
    email_hint: Option<&str>,
    bundle: &SharedJ2TeamBundle,
    allowed_roots: &[&str],
) -> Result<bool, String> {
    if !dpapi_supported() {
        return Ok(false);
    }
    let filtered = SharedJ2TeamBundle {
        url: bundle.url.clone(),
        cookies: bundle
            .cookies
            .iter()
            .filter(|c| host_matches_roots(&c.domain, allowed_roots))
            .cloned()
            .collect(),
    };
    let cookie_count = filtered.cookies.len();
    let serialized = serde_json::to_string(&filtered).map_err(|e| e.to_string())?;
    let encrypted_b64 = dpapi_protect(&serialized)?;

    let _guard = SHARED_VAULT_LOCK
        .lock()
        .unwrap_or_else(|p| p.into_inner());
    let mut doc = load_vault(file_name);
    doc.version = 1;
    doc.entries.insert(
        account_id.to_string(),
        SharedCookieVaultEntry {
            encrypted_b64,
            saved_at: Utc::now().timestamp(),
            cookie_count,
            email_hint: email_hint.map(str::to_string),
        },
    );
    save_vault(file_name, &doc)?;
    Ok(true)
}

pub fn vault_list(file_name: &str) -> Vec<SharedSavedCookieMeta> {
    let _guard = SHARED_VAULT_LOCK
        .lock()
        .unwrap_or_else(|p| p.into_inner());
    let doc = load_vault(file_name);
    doc.entries
        .into_iter()
        .map(|(account_id, entry)| SharedSavedCookieMeta {
            account_id,
            email: entry.email_hint,
            saved_at: entry.saved_at,
            cookie_count: entry.cookie_count,
            dpapi_supported: dpapi_supported(),
        })
        .collect()
}

pub fn vault_delete(file_name: &str, account_id: &str) -> Result<bool, String> {
    let _guard = SHARED_VAULT_LOCK
        .lock()
        .unwrap_or_else(|p| p.into_inner());
    let mut doc = load_vault(file_name);
    let removed = doc.entries.remove(account_id).is_some();
    if removed {
        save_vault(file_name, &doc)?;
    }
    Ok(removed)
}

pub fn vault_load_bundle(
    file_name: &str,
    account_id: &str,
) -> Result<SharedJ2TeamBundle, SharedCookieError> {
    let encrypted = {
        let _guard = SHARED_VAULT_LOCK
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        let doc = load_vault(file_name);
        doc.entries
            .get(account_id)
            .map(|e| e.encrypted_b64.clone())
            .ok_or_else(|| {
                SharedCookieError::new(
                    SharedCookieErrorKind::VaultUnavailable,
                    "Không tìm thấy cookies đã lưu cho tài khoản này.",
                )
            })?
    };

    let plain = dpapi_unprotect(&encrypted)
        .map_err(|e| SharedCookieError::new(SharedCookieErrorKind::VaultUnavailable, e))?;
    serde_json::from_str::<SharedJ2TeamBundle>(&plain).map_err(|_| {
        SharedCookieError::new(
            SharedCookieErrorKind::VaultUnavailable,
            "Dữ liệu cookies trong kho DPAPI không hợp lệ.",
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_strict_domain_matching() {
        assert!(host_matches_roots(".cursor.com", &["cursor.com"]));
        assert!(host_matches_roots("api.cursor.com", &["cursor.com"]));
        assert!(!host_matches_roots("evilcursor.com", &["cursor.com"]));
        assert!(host_matches_roots(".claude.ai", &["claude.ai"]));
        assert!(!host_matches_roots("fake-claude.ai", &["claude.ai"]));
    }

    #[test]
    fn rejects_encrypted_blob_and_filters_expired_cookies() {
        let err = parse_j2team_export_for_roots("U2FsdGVkX19blob==", &["cursor.com"], "Cursor")
            .unwrap_err();
        assert_eq!(err.kind, SharedCookieErrorKind::EncryptedOrInvalidJson);

        let raw = r#"{
            "url": "https://cursor.com/dashboard",
            "cookies": [
                {"domain": ".cursor.com", "name": "WorkosCursorSessionToken", "value": "user_1%3A%3Aa.b.c", "expirationDate": 2000000000.5},
                {"domain": ".cursor.com", "name": "old", "value": "x", "expirationDate": 1500000000},
                {"domain": ".other.com", "name": "other", "value": "y", "session": true}
            ]
        }"#;
        let bundles = parse_j2team_export_for_roots(raw, &["cursor.com"], "Cursor").unwrap();
        let valid = filter_valid_cookies_for_roots(&bundles[0], &["cursor.com"], 1_800_000_000.0);
        assert_eq!(valid.len(), 1);
        assert_eq!(valid[0].name, "WorkosCursorSessionToken");
    }
}
