use crate::modules::j2team_cookie_common::{
    dpapi_supported, filter_valid_cookies_for_roots, parse_j2team_export_for_roots, vault_delete,
    vault_list, vault_load_bundle, vault_save_bundle, SharedCookieError, SharedCookieErrorKind,
    SharedJ2TeamBundle, SharedSavedCookieMeta,
};
use crate::modules::muse_gateway::client as muse_client;
use crate::modules::{claude_account, cursor_account, logger, muse_account, muse_db};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

pub const PLATFORM_COOKIE_IMPORT_PROGRESS_EVENT: &str = "platform-j2team-cookie-import-progress";
const BATCH_MIN_INTERVAL: Duration = Duration::from_secs(1);
const MAX_COOKIE_PAYLOAD_BYTES: usize = 10 * 1024 * 1024;

const CURSOR_HOSTS: &[&str] = &["cursor.com", "cursor.sh"];
const CLAUDE_HOSTS: &[&str] = &["claude.ai"];
const MUSE_HOSTS: &[&str] = &["muse.ai", "metaaivm.com"];

static ACTIVE_JOBS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SupportedCookiePlatform {
    Cursor,
    Claude,
    Muse,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformCookieSupportInfo {
    pub platform: String,
    pub label: String,
    pub supported: bool,
    pub dpapi_supported: bool,
    pub reason: Option<String>,
    pub site: Option<String>,
    pub required_cookie: Option<String>,
    pub recommended_tab: String,
}

pub fn get_platform_cookie_support(platform_raw: &str) -> PlatformCookieSupportInfo {
    let key = platform_raw.trim().to_ascii_lowercase();
    let dpapi = dpapi_supported();
    match key.as_str() {
        "codex" => PlatformCookieSupportInfo {
            platform: "codex".to_string(),
            label: "Codex".to_string(),
            supported: true,
            dpapi_supported: dpapi,
            reason: None,
            site: Some("https://chatgpt.com/".to_string()),
            required_cookie: Some("__Secure-next-auth.session-token".to_string()),
            recommended_tab: "j2team".to_string(),
        },
        "cursor" => PlatformCookieSupportInfo {
            platform: "cursor".to_string(),
            label: "Cursor".to_string(),
            supported: true,
            dpapi_supported: dpapi,
            reason: None,
            site: Some("https://cursor.com/dashboard".to_string()),
            required_cookie: Some("WorkosCursorSessionToken".to_string()),
            recommended_tab: "j2team".to_string(),
        },
        "claude" | "claude_manager" => PlatformCookieSupportInfo {
            platform: "claude".to_string(),
            label: "Claude".to_string(),
            supported: true,
            dpapi_supported: dpapi,
            reason: None,
            site: Some("https://claude.ai/".to_string()),
            required_cookie: Some("sessionKey".to_string()),
            recommended_tab: "j2team".to_string(),
        },
        "muse" => PlatformCookieSupportInfo {
            platform: "muse".to_string(),
            label: "Muse".to_string(),
            supported: true,
            dpapi_supported: dpapi,
            reason: None,
            site: Some("https://muse.ai/".to_string()),
            required_cookie: Some("Cookie phiên muse.ai (status=assigned)".to_string()),
            recommended_tab: "j2team".to_string(),
        },
        "antigravity" | "antigravity_ide" => PlatformCookieSupportInfo {
            platform: key,
            label: "Antigravity".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "Antigravity xác thực qua Google OAuth Desktop (refresh_token), không hỗ trợ chuyển đổi trực tiếp từ cookie trình duyệt J2TEAM."
                    .to_string(),
            ),
            site: Some("https://antigravity.google/".to_string()),
            required_cookie: Some("Google OAuth refresh_token (không dùng cookie web)".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "gemini" => PlatformCookieSupportInfo {
            platform: "gemini".to_string(),
            label: "Gemini".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "Gemini Desktop dùng OAuth PKCE / hồ sơ Chromium gắn khóa thiết bị (DPAPI + DBSC), không thể nhập phiên chỉ từ J2TEAM Cookies."
                    .to_string(),
            ),
            site: Some("https://gemini.google.com/".to_string()),
            required_cookie: Some("OAuth PKCE / hồ sơ Chromium cục bộ".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "github_copilot" => PlatformCookieSupportInfo {
            platform: "github_copilot".to_string(),
            label: "GitHub Copilot".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "GitHub Copilot xác thực bằng Device OAuth (token ghu_), không sử dụng cookie đăng nhập trình duyệt."
                    .to_string(),
            ),
            site: Some("https://github.com/login/device".to_string()),
            required_cookie: Some("GitHub Device OAuth token (ghu_)".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "windsurf" => PlatformCookieSupportInfo {
            platform: "windsurf".to_string(),
            label: "Windsurf".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "Windsurf xác thực bằng Devin Auth / Firebase JWT (devin-session-token$), chưa có chuẩn đổi trực tiếp từ cookie web J2TEAM an toàn."
                    .to_string(),
            ),
            site: Some("https://windsurf.com/".to_string()),
            required_cookie: Some("Firebase JWT / Auth Token Windsurf".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "kiro" => PlatformCookieSupportInfo {
            platform: "kiro".to_string(),
            label: "Kiro".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "Kiro dùng AWS SSO OIDC / Desktop OAuth (refresh_token), không hỗ trợ nhập từ cookie trình duyệt."
                    .to_string(),
            ),
            site: Some("https://kiro.dev/".to_string()),
            required_cookie: Some("AWS SSO OIDC / Desktop OAuth token".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "trae" | "trae_solo" | "trae_cn" | "trae_solo_cn" => PlatformCookieSupportInfo {
            platform: key,
            label: "Trae".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "Trae bắt buộc OAuth refresh_token kèm ClientID/ClientSecret, chưa hỗ trợ chuyển đổi từ cookie web J2TEAM."
                    .to_string(),
            ),
            site: Some("https://www.trae.ai/".to_string()),
            required_cookie: Some("OAuth refresh_token + ClientID/ClientSecret".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "zed" => PlatformCookieSupportInfo {
            platform: "zed".to_string(),
            label: "Zed".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "Zed xác thực bằng Native RSA OAuth callback qua localhost, không sử dụng phiên đăng nhập bằng cookie web."
                    .to_string(),
            ),
            site: Some("https://zed.dev/".to_string()),
            required_cookie: Some("Native RSA OAuth token".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "qoder" | "qoder_cn" => PlatformCookieSupportInfo {
            platform: key,
            label: "Qoder".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "Qoder dùng Device PKCE OAuth gắn định danh thiết bị (machine_token), không thể tái tạo phiên từ J2TEAM Cookies."
                    .to_string(),
            ),
            site: Some("https://qoder.com/".to_string()),
            required_cookie: Some("Device PKCE OAuth + machine_token".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "codebuddy" => PlatformCookieSupportInfo {
            platform: "codebuddy".to_string(),
            label: "CodeBuddy".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "CodeBuddy xác thực bằng OAuth Bearer access_token, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies."
                    .to_string(),
            ),
            site: Some("https://copilot.tencent.com/".to_string()),
            required_cookie: Some("OAuth Bearer access_token".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "codebuddy_cn" => PlatformCookieSupportInfo {
            platform: "codebuddy_cn".to_string(),
            label: "CodeBuddy CN".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "CodeBuddy CN xác thực bằng OAuth Bearer access_token, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies."
                    .to_string(),
            ),
            site: Some("https://copilot.tencent.com/".to_string()),
            required_cookie: Some("OAuth Bearer access_token".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "workbuddy" => PlatformCookieSupportInfo {
            platform: "workbuddy".to_string(),
            label: "WorkBuddy".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "WorkBuddy xác thực bằng OAuth Bearer access_token, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies."
                    .to_string(),
            ),
            site: Some("https://copilot.tencent.com/".to_string()),
            required_cookie: Some("OAuth Bearer access_token".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "workbuddy_ai" => PlatformCookieSupportInfo {
            platform: "workbuddy_ai".to_string(),
            label: "WorkBuddy AI".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "WorkBuddy AI xác thực bằng OAuth Bearer access_token, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies."
                    .to_string(),
            ),
            site: Some("https://copilot.tencent.com/".to_string()),
            required_cookie: Some("OAuth Bearer access_token".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "minimaxcode" => PlatformCookieSupportInfo {
            platform: "minimaxcode".to_string(),
            label: "MiniMax Code".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "MiniMax Code dùng OAuth / API token ứng dụng riêng, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies."
                    .to_string(),
            ),
            site: Some("https://www.minimaxi.com/".to_string()),
            required_cookie: Some("OAuth / API token MiniMax Code".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "grok" => PlatformCookieSupportInfo {
            platform: "grok".to_string(),
            label: "Grok".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "Grok trong AMD+ sử dụng luồng OAuth / nhập token chuẩn riêng, hiện chưa hỗ trợ đổi trực tiếp từ J2TEAM Cookies."
                    .to_string(),
            ),
            site: Some("https://grok.com/".to_string()),
            required_cookie: Some("OAuth / token phiên chuẩn Grok".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        "zcode" => PlatformCookieSupportInfo {
            platform: "zcode".to_string(),
            label: "ZCode".to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(
                "ZCode sử dụng OAuth / token ứng dụng riêng, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies."
                    .to_string(),
            ),
            site: None,
            required_cookie: Some("OAuth / token ứng dụng ZCode".to_string()),
            recommended_tab: "oauth".to_string(),
        },
        other => PlatformCookieSupportInfo {
            platform: other.to_string(),
            label: other.to_string(),
            supported: false,
            dpapi_supported: dpapi,
            reason: Some(format!(
                "Nền tảng '{}' chưa hỗ trợ nhập bằng J2TEAM Cookies.",
                other
            )),
            site: None,
            required_cookie: None,
            recommended_tab: "oauth".to_string(),
        },
    }
}

impl SupportedCookiePlatform {
    pub fn parse(raw: &str) -> Result<Self, SharedCookieError> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "cursor" => Ok(Self::Cursor),
            "claude" | "claude_manager" => Ok(Self::Claude),
            "muse" => Ok(Self::Muse),
            other => {
                let info = get_platform_cookie_support(other);
                Err(SharedCookieError::new(
                    SharedCookieErrorKind::UnsupportedPlatform,
                    info.reason.unwrap_or_else(|| {
                        format!("Nền tảng '{}' chưa hỗ trợ nhập bằng J2TEAM Cookies.", other)
                    }),
                ))
            }
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Cursor => "Cursor",
            Self::Claude => "Claude",
            Self::Muse => "Muse",
        }
    }

    pub fn allowed_roots(self) -> &'static [&'static str] {
        match self {
            Self::Cursor => CURSOR_HOSTS,
            Self::Claude => CLAUDE_HOSTS,
            Self::Muse => MUSE_HOSTS,
        }
    }

    pub fn vault_file(self) -> &'static str {
        match self {
            Self::Cursor => "ai_cookie_vault_cursor.dpapi.json",
            Self::Claude => "ai_cookie_vault_claude.dpapi.json",
            Self::Muse => "ai_cookie_vault_muse.dpapi.json",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PlatformCookieItemStatus {
    Imported,
    Expired,
    Blocked,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformCookieImportItemResult {
    pub index: usize,
    pub status: PlatformCookieItemStatus,
    pub email: Option<String>,
    pub account_id: Option<String>,
    pub plan_type: Option<String>,
    pub saved_cookies_dpapi: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformCookieProgressEvent {
    pub platform: String,
    pub job_id: String,
    pub current: usize,
    pub total: usize,
    pub done: bool,
    pub cancelled: bool,
    pub item: Option<PlatformCookieImportItemResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformCookieBatchResult {
    pub platform: String,
    pub job_id: String,
    pub total: usize,
    pub imported_count: usize,
    pub expired_count: usize,
    pub blocked_count: usize,
    pub error_count: usize,
    pub cancelled: bool,
    pub items: Vec<PlatformCookieImportItemResult>,
}

pub fn cancel_job(job_id: &str) {
    if let Ok(map) = ACTIVE_JOBS.lock() {
        if let Some(flag) = map.get(job_id) {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

fn classify_error_status(err_text: &str) -> PlatformCookieItemStatus {
    let lower = err_text.to_ascii_lowercase();
    if lower.contains("cloudflare")
        || lower.contains("403")
        || lower.contains("just a moment")
        || lower.contains("challenge")
    {
        PlatformCookieItemStatus::Blocked
    } else if lower.contains("401")
        || lower.contains("hết hạn")
        || lower.contains("expired")
        || lower.contains("unauthorized")
        || lower.contains("needs_login")
        || lower.contains("invalid_browser_token")
    {
        PlatformCookieItemStatus::Expired
    } else {
        PlatformCookieItemStatus::Error
    }
}

/// Extracts and validates `WorkosCursorSessionToken` from a Cursor J2TEAM cookie bundle.
pub fn extract_cursor_access_token_from_bundle(
    bundle: &SharedJ2TeamBundle,
    now_epoch_secs: f64,
) -> Result<String, SharedCookieError> {
    let cookies = filter_valid_cookies_for_roots(bundle, CURSOR_HOSTS, now_epoch_secs);
    let session_cookie = cookies
        .iter()
        .find(|c| c.name.trim() == "WorkosCursorSessionToken")
        .ok_or_else(|| {
            SharedCookieError::new(
                SharedCookieErrorKind::MissingRequiredCookie,
                "File không có cookie đăng nhập Cursor (thiếu WorkosCursorSessionToken hoặc đã hết hạn).",
            )
        })?;

    let formatted = format!("WorkosCursorSessionToken={}", session_cookie.value.trim());
    cursor_account::normalize_pasted_access_token(&formatted).map_err(|_| {
        SharedCookieError::new(
            SharedCookieErrorKind::CookiesExpired,
            "Cookie WorkosCursorSessionToken không hợp lệ hoặc đã hỏng, hãy xuất lại từ cursor.com.",
        )
    })
}

async fn import_single_cursor_bundle(
    bundle: &SharedJ2TeamBundle,
    save_cookies_dpapi: bool,
    index: usize,
) -> PlatformCookieImportItemResult {
    let now = Utc::now().timestamp() as f64;
    let access_token = match extract_cursor_access_token_from_bundle(bundle, now) {
        Ok(tok) => tok,
        Err(err) => {
            return PlatformCookieImportItemResult {
                index,
                status: if err.kind == SharedCookieErrorKind::CookiesExpired {
                    PlatformCookieItemStatus::Expired
                } else {
                    PlatformCookieItemStatus::Error
                },
                email: None,
                account_id: None,
                plan_type: None,
                saved_cookies_dpapi: false,
                message: err.message,
            };
        }
    };

    let payload = crate::models::cursor::CursorImportPayload {
        email: "unknown".to_string(),
        auth_id: None,
        name: None,
        access_token,
        refresh_token: None,
        membership_type: None,
        subscription_status: None,
        sign_up_type: None,
        cursor_auth_raw: None,
        cursor_usage_raw: None,
        status: None,
        status_reason: None,
    };

    let (upserted, previous_account) = match tauri::async_runtime::spawn_blocking(move || {
        let before_map: HashMap<String, crate::models::cursor::CursorAccount> =
            cursor_account::list_accounts_checked()
                .unwrap_or_default()
                .into_iter()
                .map(|acc| (acc.id.clone(), acc))
                .collect();
        let upserted = cursor_account::upsert_account(payload)?;
        let prev = before_map.get(&upserted.id).cloned();
        Ok::<_, String>((upserted, prev))
    })
    .await
    {
        Ok(Ok(pair)) => pair,
        Ok(Err(err)) => {
            return PlatformCookieImportItemResult {
                index,
                status: PlatformCookieItemStatus::Error,
                email: None,
                account_id: None,
                plan_type: None,
                saved_cookies_dpapi: false,
                message: format!("Lưu tài khoản Cursor thất bại: {}", err),
            };
        }
        Err(_) => {
            return PlatformCookieImportItemResult {
                index,
                status: PlatformCookieItemStatus::Error,
                email: None,
                account_id: None,
                plan_type: None,
                saved_cookies_dpapi: false,
                message: "Lỗi tác vụ nền khi lưu tài khoản Cursor.".to_string(),
            };
        }
    };

    // Refresh immediately to validate the session against cursor.com and populate email/plan/quota.
    let final_acc = match cursor_account::refresh_account_async(&upserted.id).await {
        Ok(refreshed) => refreshed,
        Err(err) => {
            logger::log_warn(&format!(
                "[CursorCookieImport] Làm mới sau khi nhập thất bại: {}",
                err
            ));
            let st = classify_error_status(&err);
            if st == PlatformCookieItemStatus::Expired {
                let id_to_rollback = upserted.id.clone();
                let _ = tauri::async_runtime::spawn_blocking(move || {
                    if let Some(old) = previous_account {
                        let restore_payload = crate::models::cursor::CursorImportPayload {
                            email: old.email,
                            auth_id: old.auth_id,
                            name: old.name,
                            access_token: old.access_token,
                            refresh_token: old.refresh_token,
                            membership_type: old.membership_type,
                            subscription_status: old.subscription_status,
                            sign_up_type: old.sign_up_type,
                            cursor_auth_raw: old.cursor_auth_raw,
                            cursor_usage_raw: old.cursor_usage_raw,
                            status: old.status,
                            status_reason: old.status_reason,
                        };
                        let _ = cursor_account::upsert_account(restore_payload);
                    } else {
                        let _ = cursor_account::remove_account(&id_to_rollback);
                    }
                })
                .await;
                return PlatformCookieImportItemResult {
                    index,
                    status: PlatformCookieItemStatus::Expired,
                    email: None,
                    account_id: None,
                    plan_type: None,
                    saved_cookies_dpapi: false,
                    message: "Cookies Cursor đã hết hạn hoặc bị thu hồi, hãy đăng nhập lại cursor.com rồi xuất lại."
                        .to_string(),
                };
            }
            upserted
        }
    };

    let mut saved_dpapi = false;
    if save_cookies_dpapi {
        let acc_id = final_acc.id.clone();
        let email_hint = final_acc.email.clone();
        let b_clone = bundle.clone();
        saved_dpapi = tauri::async_runtime::spawn_blocking(move || {
            vault_save_bundle(
                SupportedCookiePlatform::Cursor.vault_file(),
                &acc_id,
                Some(&email_hint),
                &b_clone,
                CURSOR_HOSTS,
            )
            .unwrap_or(false)
        })
        .await
        .unwrap_or(false);
    }

    PlatformCookieImportItemResult {
        index,
        status: PlatformCookieItemStatus::Imported,
        email: Some(final_acc.email),
        account_id: Some(final_acc.id),
        plan_type: final_acc.membership_type,
        saved_cookies_dpapi: saved_dpapi,
        message: "Đã nhập thành công tài khoản Cursor từ J2TEAM Cookies.".to_string(),
    }
}

async fn import_single_claude_bundle(
    bundle: &SharedJ2TeamBundle,
    save_cookies_dpapi: bool,
    index: usize,
) -> PlatformCookieImportItemResult {
    let now = Utc::now().timestamp() as f64;
    let valid_cookies = filter_valid_cookies_for_roots(bundle, CLAUDE_HOSTS, now);
    let has_session_key = valid_cookies.iter().any(|c| {
        matches!(
            c.name.trim(),
            "sessionKey" | "sessionKeyV2" | "sessionKeyV3"
        )
    });
    if !has_session_key {
        return PlatformCookieImportItemResult {
            index,
            status: PlatformCookieItemStatus::Error,
            email: None,
            account_id: None,
            plan_type: None,
            saved_cookies_dpapi: false,
            message: "File không có cookie đăng nhập Claude (thiếu sessionKey hoặc cookie đã hết hạn)."
                .to_string(),
        };
    }

    let tuples: Vec<claude_account::J2TeamClaudeCookieInput> = valid_cookies
        .iter()
        .map(|c| claude_account::J2TeamClaudeCookieInput {
            name: c.name.trim().to_string(),
            value: c.value.trim().to_string(),
            domain: c.domain.trim().to_string(),
            path: c.path.clone().unwrap_or_else(|| "/".to_string()),
            secure: c.secure.unwrap_or(true),
            http_only: c.http_only.unwrap_or(true),
            expiration_date: c.expiration_date,
            same_site: c.same_site.clone(),
        })
        .collect();

    match claude_account::import_desktop_account_from_j2team_cookies(tuples).await {
        Ok(account) => {
            let mut saved_dpapi = false;
            if save_cookies_dpapi {
                let acc_id = account.id.clone();
                let email_hint = account.email.clone();
                let b_clone = bundle.clone();
                saved_dpapi = tauri::async_runtime::spawn_blocking(move || {
                    vault_save_bundle(
                        SupportedCookiePlatform::Claude.vault_file(),
                        &acc_id,
                        Some(&email_hint),
                        &b_clone,
                        CLAUDE_HOSTS,
                    )
                    .unwrap_or(false)
                })
                .await
                .unwrap_or(false);
            }
            PlatformCookieImportItemResult {
                index,
                status: PlatformCookieItemStatus::Imported,
                email: Some(account.email),
                account_id: Some(account.id),
                plan_type: account.plan_type,
                saved_cookies_dpapi: saved_dpapi,
                message: "Đã nhập thành công tài khoản Claude từ J2TEAM Cookies (phiên Web)."
                    .to_string(),
            }
        }
        Err(err) => {
            let status = classify_error_status(&err);
            PlatformCookieImportItemResult {
                index,
                status,
                email: None,
                account_id: None,
                plan_type: None,
                saved_cookies_dpapi: false,
                message: err,
            }
        }
    }
}

/// Extracts and normalizes HTTP `Cookie` header from a Muse (`muse.ai` / `metaaivm.com`) J2TEAM bundle.
pub fn extract_muse_cookie_header_from_bundle(
    bundle: &SharedJ2TeamBundle,
    now_epoch_secs: f64,
) -> Result<String, SharedCookieError> {
    let valid_cookies = filter_valid_cookies_for_roots(bundle, MUSE_HOSTS, now_epoch_secs);
    let mut merged: BTreeMap<String, String> = BTreeMap::new();
    for c in valid_cookies {
        let name = c.name.trim();
        let val = c.value.trim();
        if !name.is_empty() && !val.is_empty() {
            merged.insert(name.to_string(), val.to_string());
        }
    }
    if merged.is_empty() {
        return Err(SharedCookieError::new(
            SharedCookieErrorKind::MissingRequiredCookie,
            "File không có cookie đăng nhập hợp lệ của muse.ai (hoặc toàn bộ cookie đã hết hạn).",
        ));
    }
    Ok(merged
        .into_iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("; "))
}

async fn import_single_muse_bundle(
    bundle: &SharedJ2TeamBundle,
    save_cookies_dpapi: bool,
    index: usize,
) -> PlatformCookieImportItemResult {
    let now = Utc::now().timestamp() as f64;
    let cookie_header = match extract_muse_cookie_header_from_bundle(bundle, now) {
        Ok(header) => header,
        Err(err) => {
            return PlatformCookieImportItemResult {
                index,
                status: PlatformCookieItemStatus::Error,
                email: None,
                account_id: None,
                plan_type: None,
                saved_cookies_dpapi: false,
                message: err.message,
            };
        }
    };

    let sess = match muse_client::check_session(&cookie_header, None).await {
        Ok(s) => s,
        Err(err) => {
            let status = classify_error_status(&err);
            return PlatformCookieImportItemResult {
                index,
                status,
                email: None,
                account_id: None,
                plan_type: None,
                saved_cookies_dpapi: false,
                message: err,
            };
        }
    };

    if sess.status != "assigned" {
        return PlatformCookieImportItemResult {
            index,
            status: PlatformCookieItemStatus::Expired,
            email: None,
            account_id: None,
            plan_type: None,
            saved_cookies_dpapi: false,
            message: format!(
                "Phiên Muse chưa sẵn sàng hoặc đã hết hạn (status={}). Hãy đăng nhập lại muse.ai rồi xuất lại.",
                if sess.status.trim().is_empty() {
                    "empty"
                } else {
                    sess.status.as_str()
                }
            ),
        };
    }

    let vm_id_opt = sess.vm_id.clone();
    let cookie_header_clone = cookie_header.clone();
    let saved_acc = match tauri::async_runtime::spawn_blocking(move || {
        let conn = muse_db::open_db()?;
        let existing_list = muse_db::list_accounts(&conn)?;
        if let Some(ref vid) = vm_id_opt {
            if let Some(existing) = existing_list
                .iter()
                .find(|a| a.vm_id.as_deref() == Some(vid.as_str()))
            {
                return muse_account::update_account_cookies(&existing.id, &cookie_header_clone);
            }
        }

        let base_alias = match vm_id_opt.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(vid) => {
                let short: String = vid.chars().take(8).collect();
                format!("Muse ({short})")
            }
            None => "Muse".to_string(),
        };
        let used_keys: std::collections::HashSet<String> = existing_list
            .iter()
            .map(|a| a.alias.trim().to_ascii_lowercase())
            .collect();
        let mut candidate = base_alias.clone();
        let mut seq = 2usize;
        while used_keys.contains(&candidate.to_ascii_lowercase()) {
            candidate = format!("{base_alias}-{seq}");
            seq += 1;
        }
        muse_account::create_account(candidate, None, Some(cookie_header_clone), None, None)
    })
    .await
    {
        Ok(Ok(acc)) => acc,
        Ok(Err(err)) => {
            return PlatformCookieImportItemResult {
                index,
                status: PlatformCookieItemStatus::Error,
                email: None,
                account_id: None,
                plan_type: None,
                saved_cookies_dpapi: false,
                message: format!("Lưu tài khoản Muse thất bại: {}", err),
            };
        }
        Err(_) => {
            return PlatformCookieImportItemResult {
                index,
                status: PlatformCookieItemStatus::Error,
                email: None,
                account_id: None,
                plan_type: None,
                saved_cookies_dpapi: false,
                message: "Lỗi tác vụ nền khi lưu tài khoản Muse.".to_string(),
            };
        }
    };

    let final_acc = match muse_account::check_and_sync_account(&saved_acc.id, true).await {
        Ok(synced) => synced,
        Err(err) => {
            logger::log_warn(&format!(
                "[MuseCookieImport] Đồng bộ phiên sau khi nhập thất bại: {}",
                err
            ));
            saved_acc
        }
    };

    let mut saved_dpapi = false;
    if save_cookies_dpapi {
        let acc_id = final_acc.id.clone();
        let alias_hint = final_acc.alias.clone();
        let b_clone = bundle.clone();
        saved_dpapi = tauri::async_runtime::spawn_blocking(move || {
            vault_save_bundle(
                SupportedCookiePlatform::Muse.vault_file(),
                &acc_id,
                Some(&alias_hint),
                &b_clone,
                MUSE_HOSTS,
            )
            .unwrap_or(false)
        })
        .await
        .unwrap_or(false);
    }

    PlatformCookieImportItemResult {
        index,
        status: PlatformCookieItemStatus::Imported,
        email: Some(final_acc.alias),
        account_id: Some(final_acc.id),
        plan_type: final_acc.vm_state,
        saved_cookies_dpapi: saved_dpapi,
        message: "Đã nhập thành công tài khoản Muse từ J2TEAM Cookies.".to_string(),
    }
}

pub async fn import_batch(
    app: AppHandle,
    platform_raw: String,
    payload: String,
    save_cookies_dpapi: bool,
) -> Result<PlatformCookieBatchResult, SharedCookieError> {
    let platform = SupportedCookiePlatform::parse(&platform_raw)?;
    if payload.len() > MAX_COOKIE_PAYLOAD_BYTES {
        return Err(SharedCookieError::new(
            SharedCookieErrorKind::EncryptedOrInvalidJson,
            "Dữ liệu cookies vượt quá giới hạn tối đa 10 MB.",
        ));
    }
    let allowed_roots = platform.allowed_roots();
    let label = platform.label();
    let bundles = tauri::async_runtime::spawn_blocking(move || {
        parse_j2team_export_for_roots(&payload, allowed_roots, label)
    })
    .await
    .map_err(|_| {
        SharedCookieError::new(
            SharedCookieErrorKind::ImportFailed,
            "Lỗi tác vụ nền khi phân tích tệp cookies.",
        )
    })??;

    let job_id = uuid::Uuid::new_v4().to_string();
    let cancel_flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut map) = ACTIVE_JOBS.lock() {
        map.insert(job_id.clone(), cancel_flag.clone());
    }

    let total = bundles.len();
    let mut items = Vec::with_capacity(total);
    let mut imported_count = 0usize;
    let mut expired_count = 0usize;
    let mut blocked_count = 0usize;
    let mut error_count = 0usize;
    let mut cancelled = false;
    let mut last_req: Option<Instant> = None;

    for (idx, bundle) in bundles.into_iter().enumerate() {
        if cancel_flag.load(Ordering::SeqCst) {
            cancelled = true;
            break;
        }
        if let Some(prev) = last_req {
            let elapsed = prev.elapsed();
            if elapsed < BATCH_MIN_INTERVAL {
                tokio::time::sleep(BATCH_MIN_INTERVAL - elapsed).await;
            }
        }
        if cancel_flag.load(Ordering::SeqCst) {
            cancelled = true;
            break;
        }
        last_req = Some(Instant::now());

        let item = match platform {
            SupportedCookiePlatform::Cursor => {
                import_single_cursor_bundle(&bundle, save_cookies_dpapi, idx).await
            }
            SupportedCookiePlatform::Claude => {
                import_single_claude_bundle(&bundle, save_cookies_dpapi, idx).await
            }
            SupportedCookiePlatform::Muse => {
                import_single_muse_bundle(&bundle, save_cookies_dpapi, idx).await
            }
        };

        match item.status {
            PlatformCookieItemStatus::Imported => imported_count += 1,
            PlatformCookieItemStatus::Expired => expired_count += 1,
            PlatformCookieItemStatus::Blocked => blocked_count += 1,
            PlatformCookieItemStatus::Error => error_count += 1,
        }

        items.push(item.clone());
        let _ = app.emit(
            PLATFORM_COOKIE_IMPORT_PROGRESS_EVENT,
            PlatformCookieProgressEvent {
                platform: platform_raw.clone(),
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
            PLATFORM_COOKIE_IMPORT_PROGRESS_EVENT,
            PlatformCookieProgressEvent {
                platform: platform_raw.clone(),
                job_id: job_id.clone(),
                current: items.len(),
                total,
                done: true,
                cancelled: true,
                item: None,
            },
        );
    }

    if imported_count > 0 {
        let _ = crate::modules::tray::update_tray_menu(&app);
    }

    Ok(PlatformCookieBatchResult {
        platform: platform_raw,
        job_id,
        total,
        imported_count,
        expired_count,
        blocked_count,
        error_count,
        cancelled,
        items,
    })
}

pub fn list_saved_accounts(platform_raw: &str) -> Result<Vec<SharedSavedCookieMeta>, SharedCookieError> {
    let platform = SupportedCookiePlatform::parse(platform_raw)?;
    Ok(vault_list(platform.vault_file()))
}

pub fn delete_saved_account(platform_raw: &str, account_id: &str) -> Result<bool, SharedCookieError> {
    let platform = SupportedCookiePlatform::parse(platform_raw)?;
    vault_delete(platform.vault_file(), account_id)
        .map_err(|e| SharedCookieError::new(SharedCookieErrorKind::VaultUnavailable, e))
}

pub async fn refresh_from_saved(
    app: &AppHandle,
    platform_raw: &str,
    account_id: &str,
) -> Result<PlatformCookieImportItemResult, SharedCookieError> {
    let platform = SupportedCookiePlatform::parse(platform_raw)?;
    let vault_file = platform.vault_file().to_string();
    let acc_id_owned = account_id.to_string();
    let bundle = tauri::async_runtime::spawn_blocking(move || {
        vault_load_bundle(&vault_file, &acc_id_owned)
    })
    .await
    .map_err(|_| {
        SharedCookieError::new(
            SharedCookieErrorKind::VaultUnavailable,
            "Lỗi đọc kho cookies DPAPI.",
        )
    })??;

    let item = match platform {
        SupportedCookiePlatform::Cursor => import_single_cursor_bundle(&bundle, true, 0).await,
        SupportedCookiePlatform::Claude => import_single_claude_bundle(&bundle, true, 0).await,
        SupportedCookiePlatform::Muse => import_single_muse_bundle(&bundle, true, 0).await,
    };

    if item.status == PlatformCookieItemStatus::Imported {
        let _ = crate::modules::tray::update_tray_menu(app);
    }
    Ok(item)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_supported_platforms_cleanly() {
        assert_eq!(
            SupportedCookiePlatform::parse("cursor").unwrap(),
            SupportedCookiePlatform::Cursor
        );
        assert_eq!(
            SupportedCookiePlatform::parse("claude").unwrap(),
            SupportedCookiePlatform::Claude
        );
        assert_eq!(
            SupportedCookiePlatform::parse("claude_manager").unwrap(),
            SupportedCookiePlatform::Claude
        );
        assert_eq!(
            SupportedCookiePlatform::parse("muse").unwrap(),
            SupportedCookiePlatform::Muse
        );
        assert!(SupportedCookiePlatform::parse("antigravity").is_err());
        let info = get_platform_cookie_support("gemini");
        assert!(!info.supported);
        assert!(info.reason.is_some());
        let muse_info = get_platform_cookie_support("muse");
        assert!(muse_info.supported);
    }

    #[test]
    fn extracts_muse_cookie_header_cleanly() {
        let raw = r#"{"url":"https://muse.ai/","cookies":[{"domain":".muse.ai","name":"session","value":"abc","session":true},{"domain":".example.com","name":"bad","value":"xyz","session":true}]}"#;
        let bundles = parse_j2team_export_for_roots(raw, MUSE_HOSTS, "Muse").unwrap();
        let header = extract_muse_cookie_header_from_bundle(&bundles[0], 1_800_000_000.0).unwrap();
        assert_eq!(header, "session=abc");
    }

    #[test]
    fn rejects_cursor_bundle_without_workos_cookie() {
        let raw = r#"{"url":"https://cursor.com/","cookies":[{"domain":".cursor.com","name":"foo","value":"bar","session":true}]}"#;
        let bundles = parse_j2team_export_for_roots(raw, CURSOR_HOSTS, "Cursor").unwrap();
        let err = extract_cursor_access_token_from_bundle(&bundles[0], 1_800_000_000.0).unwrap_err();
        assert_eq!(err.kind, SharedCookieErrorKind::MissingRequiredCookie);
    }
}
