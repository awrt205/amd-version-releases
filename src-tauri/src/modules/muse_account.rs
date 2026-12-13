//! Muse Account Manager, DPAPI Cookie/Proxy Secret Protection, Isolated WebView2 Login/Takeover,
//! Quota DOM Parser & Smart Rotation Scheduler.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::Value;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Rect, WebviewBuilder, WebviewUrl};
use uuid::Uuid;

use crate::models::muse::{MuseAccount, MuseProxy, MuseQuota, MuseQuotaTier};
use crate::modules::muse_db::{self, now_ms};
use crate::modules::muse_gateway::client::{check_session, wake_vm, MUSE_ORIGIN};

static GLOBAL_HTTP_CIRCUIT_OPEN: AtomicBool = AtomicBool::new(false);
static OPEN_MUSE_TAB_ACCOUNTS: LazyLock<Mutex<Vec<String>>> = LazyLock::new(|| Mutex::new(Vec::new()));

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseBrowserBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

fn muse_tab_label(account_id: &str) -> String {
    format!("muse-tab-{}", account_id.replace('_', "-"))
}

pub fn is_circuit_breaker_open() -> bool {
    GLOBAL_HTTP_CIRCUIT_OPEN.load(Ordering::Relaxed)
}

pub fn set_circuit_breaker_open(open: bool) {
    GLOBAL_HTTP_CIRCUIT_OPEN.store(open, Ordering::Relaxed);
}

/// Protects secrets (cookies, proxy passwords) using Windows DPAPI on Windows, or base64 marker on other OS.
pub fn protect_secret(plain: &str) -> Result<String, String> {
    if plain.is_empty() {
        return Ok(String::new());
    }
    #[cfg(windows)]
    {
        use windows::Win32::Security::Cryptography::{
            CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        };
        unsafe {
            let mut input = CRYPT_INTEGER_BLOB {
                cbData: plain.len() as u32,
                pbData: plain.as_ptr() as *mut u8,
            };
            let mut output = CRYPT_INTEGER_BLOB::default();
            if CryptProtectData(
                &mut input,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
            .is_ok()
            {
                let slice = std::slice::from_raw_parts(output.pbData, output.cbData as usize);
                let b64 = base64::engine::general_purpose::STANDARD.encode(slice);
                let _ = windows::Win32::Foundation::LocalFree(
                    windows::Win32::Foundation::HLOCAL(output.pbData as _),
                );
                return Ok(format!("dpapi:{b64}"));
            }
        }
    }
    let b64 = base64::engine::general_purpose::STANDARD.encode(plain.as_bytes());
    Ok(format!("b64:{b64}"))
}

pub fn unprotect_secret(stored: &str) -> Result<String, String> {
    let trimmed = stored.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if let Some(b64) = trimmed.strip_prefix("dpapi:") {
        #[cfg(windows)]
        {
            use windows::Win32::Security::Cryptography::{
                CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
            };
            let raw = base64::engine::general_purpose::STANDARD
                .decode(b64)
                .map_err(|e| format!("Giải mã base64 DPAPI lỗi: {e}"))?;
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
                .map_err(|e| format!("DPAPI unprotect lỗi: {e}"))?;
                let slice = std::slice::from_raw_parts(output.pbData, output.cbData as usize);
                let text = String::from_utf8_lossy(slice).into_owned();
                let _ = windows::Win32::Foundation::LocalFree(
                    windows::Win32::Foundation::HLOCAL(output.pbData as _),
                );
                return Ok(text);
            }
        }
        #[cfg(not(windows))]
        {
            let _ = b64;
            return Err("Dữ liệu DPAPI chỉ giải mã được trên Windows.".to_string());
        }
    }
    if let Some(b64) = trimmed.strip_prefix("b64:") {
        let raw = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map_err(|e| format!("Giải mã b64 lỗi: {e}"))?;
        return Ok(String::from_utf8_lossy(&raw).into_owned());
    }
    Ok(trimmed.to_string())
}

pub fn build_proxy_url_for_account(conn: &rusqlite::Connection, proxy_id: Option<&str>) -> Option<String> {
    let pid = proxy_id?.trim();
    if pid.is_empty() {
        return None;
    }
    let row: Option<(String, String, i64, Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT scheme, host, port, username, password_enc FROM muse_proxies WHERE id = ?1",
            params![pid],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .optional()
        .ok()
        .flatten();
    let (scheme, host, port, username, pwd_enc) = row?;
    let auth = match (username.filter(|u| !u.is_empty()), pwd_enc.filter(|p| !p.is_empty())) {
        (Some(u), Some(p)) => {
            let plain = unprotect_secret(&p).unwrap_or_default();
            format!("{}:{}@", urlencoding::encode(&u), urlencoding::encode(&plain))
        }
        (Some(u), None) => format!("{}@", urlencoding::encode(&u)),
        _ => String::new(),
    };
    Some(format!("{scheme}://{auth}{host}:{port}"))
}

pub fn load_account_credentials(account_id: &str) -> Result<(String, Option<String>), String> {
    let conn = muse_db::open_db()?;
    let row: Option<(Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT cookies_enc, proxy_id FROM muse_accounts WHERE id = ?1",
            params![account_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let (cookies_enc, proxy_id) = row.ok_or_else(|| format!("Không tìm thấy tài khoản Muse `{account_id}`"))?;
    let cookies = match cookies_enc {
        Some(ref c) if !c.trim().is_empty() => unprotect_secret(c)?,
        _ => return Err("Tài khoản Muse chưa có phiên đăng nhập (Cookies trống).".to_string()),
    };
    let proxy = build_proxy_url_for_account(&conn, proxy_id.as_deref());
    Ok((cookies, proxy))
}

pub fn create_proxy(
    label: String,
    scheme: String,
    host: String,
    port: u16,
    username: Option<String>,
    password: Option<String>,
) -> Result<MuseProxy, String> {
    let scheme_norm = scheme.trim().to_ascii_lowercase();
    if !matches!(scheme_norm.as_str(), "http" | "https" | "socks5") {
        return Err("Giao thức proxy chỉ hỗ trợ http, https hoặc socks5.".to_string());
    }
    let host_clean = host.trim().to_string();
    if host_clean.is_empty() || port == 0 {
        return Err("Host và cổng proxy không hợp lệ.".to_string());
    }
    let id = format!("prx_{}", Uuid::new_v4().simple());
    let pwd_enc = match password.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => Some(protect_secret(p)?),
        None => None,
    };
    let now = now_ms();
    let conn = muse_db::open_db()?;
    conn.execute(
        "INSERT INTO muse_proxies(id, label, scheme, host, port, username, password_enc, health, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'unknown', ?8)",
        params![
            id,
            if label.trim().is_empty() { format!("{host_clean}:{port}") } else { label.trim().to_string() },
            scheme_norm,
            host_clean,
            port as i64,
            username.filter(|s| !s.trim().is_empty()),
            pwd_enc,
            now
        ],
    )
    .map_err(|e| format!("Lưu proxy Muse thất bại: {e}"))?;
    muse_db::list_proxies(&conn)?
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "Không đọc lại được proxy vừa tạo".to_string())
}

pub fn delete_proxy(proxy_id: &str) -> Result<bool, String> {
    let conn = muse_db::open_db()?;
    let _ = conn.execute(
        "UPDATE muse_accounts SET proxy_id = NULL WHERE proxy_id = ?1",
        params![proxy_id],
    );
    let n = conn
        .execute("DELETE FROM muse_proxies WHERE id = ?1", params![proxy_id])
        .map_err(|e| e.to_string())?;
    Ok(n > 0)
}

fn mask_ip(ip: &str) -> String {
    let parts: Vec<&str> = ip.trim().split('.').collect();
    if parts.len() == 4 {
        format!("{}.{}.*.*", parts[0], parts[1])
    } else if ip.len() > 8 {
        format!("{}***", &ip[..8])
    } else {
        ip.to_string()
    }
}

pub async fn test_proxy(proxy_id: &str) -> Result<MuseProxy, String> {
    let proxy_url = {
        let conn = muse_db::open_db()?;
        build_proxy_url_for_account(&conn, Some(proxy_id))
            .ok_or_else(|| "Không tìm thấy proxy.".to_string())?
    };
    let started = Instant::now();
    let proxy = reqwest::Proxy::all(&proxy_url).map_err(|e| format!("Proxy URL lỗi: {e}"))?;
    let client = reqwest::Client::builder()
        .proxy(proxy)
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;
    let now = now_ms();
    let conn = muse_db::open_db()?;
    match client.get("https://api.ipify.org?format=json").send().await {
        Ok(resp) if resp.status().is_success() => {
            let latency = started.elapsed().as_millis() as i64;
            let ip = resp
                .json::<Value>()
                .await
                .ok()
                .and_then(|v| v.get("ip").and_then(Value::as_str).map(str::to_string))
                .unwrap_or_default();
            let masked = (!ip.is_empty()).then(|| mask_ip(&ip));
            let _ = conn.execute(
                "UPDATE muse_proxies SET health='ok', exit_ip_masked=?1, latency_ms=?2, last_tested_at_ms=?3, last_error=NULL WHERE id=?4",
                params![masked, latency, now, proxy_id],
            );
        }
        Ok(resp) => {
            let err = format!("HTTP {}", resp.status());
            let _ = conn.execute(
                "UPDATE muse_proxies SET health='error', last_tested_at_ms=?1, last_error=?2 WHERE id=?3",
                params![now, err, proxy_id],
            );
        }
        Err(e) => {
            let err = e.to_string();
            let _ = conn.execute(
                "UPDATE muse_proxies SET health='error', last_tested_at_ms=?1, last_error=?2 WHERE id=?3",
                params![now, err, proxy_id],
            );
        }
    }
    muse_db::list_proxies(&conn)?
        .into_iter()
        .find(|p| p.id == proxy_id)
        .ok_or_else(|| "Không tìm thấy proxy sau khi kiểm tra".to_string())
}

pub fn create_account(
    alias: String,
    proxy_id: Option<String>,
    cookies_raw: Option<String>,
    max_concurrent: Option<u32>,
    tags: Option<Vec<String>>,
) -> Result<MuseAccount, String> {
    let clean_alias = alias.trim().to_string();
    if clean_alias.is_empty() {
        return Err("Tên gợi nhớ (alias) tài khoản Muse không được trống.".to_string());
    }
    let alias_key = clean_alias.to_ascii_lowercase();
    let id = format!("macc_{}", Uuid::new_v4().simple());
    let now = now_ms();
    let avatar = (now.abs() % 8) as i64;
    let cookies_enc = match cookies_raw.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(c) => Some(protect_secret(c)?),
        None => None,
    };
    let initial_state = if cookies_enc.is_some() { "ready" } else { "needs_login" };
    let tags_json = serde_json::to_string(&tags.unwrap_or_default()).unwrap_or_else(|_| "[]".to_string());
    let conn = muse_db::open_db()?;
    conn.execute(
        "INSERT INTO muse_accounts(id, alias, alias_key, avatar, state, proxy_id, cookies_enc, max_concurrent, tags_json, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            id,
            clean_alias,
            alias_key,
            avatar,
            initial_state,
            proxy_id.filter(|s| !s.trim().is_empty()),
            cookies_enc,
            max_concurrent.unwrap_or(10).clamp(1, 20) as i64,
            tags_json,
            now
        ],
    )
    .map_err(|e| format!("Tạo tài khoản Muse thất bại (trùng tên?): {e}"))?;
    muse_db::list_accounts(&conn)?
        .into_iter()
        .find(|a| a.id == id)
        .ok_or_else(|| "Không đọc lại được tài khoản vừa tạo".to_string())
}

pub fn update_account_cookies(account_id: &str, cookies_raw: &str) -> Result<MuseAccount, String> {
    let enc = protect_secret(cookies_raw.trim())?;
    let conn = muse_db::open_db()?;
    conn.execute(
        "UPDATE muse_accounts SET cookies_enc = ?1, state = 'ready', state_note = NULL, http_health = 'healthy' WHERE id = ?2",
        params![enc, account_id],
    )
    .map_err(|e| e.to_string())?;
    muse_db::list_accounts(&conn)?
        .into_iter()
        .find(|a| a.id == account_id)
        .ok_or_else(|| "Không tìm thấy tài khoản Muse".to_string())
}

pub fn update_account_settings(
    account_id: &str,
    alias: Option<String>,
    proxy_id: Option<String>,
    max_concurrent: Option<u32>,
    media_when_staffed: Option<bool>,
    paused: Option<bool>,
    tags: Option<Vec<String>>,
) -> Result<MuseAccount, String> {
    let conn = muse_db::open_db()?;
    if let Some(a) = alias.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        conn.execute(
            "UPDATE muse_accounts SET alias = ?1, alias_key = ?2 WHERE id = ?3",
            params![a, a.to_ascii_lowercase(), account_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(pid) = proxy_id {
        let val = (!pid.trim().is_empty()).then_some(pid);
        conn.execute(
            "UPDATE muse_accounts SET proxy_id = ?1 WHERE id = ?2",
            params![val, account_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(mc) = max_concurrent {
        conn.execute(
            "UPDATE muse_accounts SET max_concurrent = ?1 WHERE id = ?2",
            params![mc.clamp(1, 20) as i64, account_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(mws) = media_when_staffed {
        conn.execute(
            "UPDATE muse_accounts SET media_when_staffed = ?1 WHERE id = ?2",
            params![i64::from(mws), account_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(p) = paused {
        let next_state = if p { "paused" } else { "ready" };
        conn.execute(
            "UPDATE muse_accounts SET state = ?1 WHERE id = ?2",
            params![next_state, account_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(t) = tags {
        let tj = serde_json::to_string(&t).unwrap_or_else(|_| "[]".to_string());
        conn.execute(
            "UPDATE muse_accounts SET tags_json = ?1 WHERE id = ?2",
            params![tj, account_id],
        )
        .map_err(|e| e.to_string())?;
    }
    muse_db::list_accounts(&conn)?
        .into_iter()
        .find(|a| a.id == account_id)
        .ok_or_else(|| "Không tìm thấy tài khoản Muse".to_string())
}

pub fn delete_account(account_id: &str) -> Result<bool, String> {
    let conn = muse_db::open_db()?;
    let _ = conn.execute(
        "UPDATE muse_employees SET account_id = NULL WHERE account_id = ?1",
        params![account_id],
    );
    let n = conn
        .execute("DELETE FROM muse_accounts WHERE id = ?1", params![account_id])
        .map_err(|e| e.to_string())?;
    if let Ok(profiles) = muse_db::muse_profiles_dir() {
        let dir = profiles.join(account_id);
        let _ = std::fs::remove_dir_all(dir);
    }
    Ok(n > 0)
}

/// Checks live `/api/session?vm_state=live`, wakes sleeping VM when `wake = true`, and updates account state.
pub async fn check_and_sync_account(account_id: &str, wake: bool) -> Result<MuseAccount, String> {
    let (cookies, proxy_url) = load_account_credentials(account_id)?;
    let conn = muse_db::open_db()?;
    match check_session(&cookies, proxy_url.as_deref()).await {
        Ok(sess) => {
            if wake && sess.vm_state.as_deref().is_some_and(|s| s.eq_ignore_ascii_case("SUSPENDED")) {
                if let Some(ref vm_id) = sess.vm_id {
                    let _ = wake_vm(&cookies, proxy_url.as_deref(), vm_id, 0).await;
                }
            }
            let next_state = if sess.vm_state.as_deref().is_some_and(|s| s.eq_ignore_ascii_case("DISABLED")) {
                "checkpoint"
            } else if sess.status == "assigned" {
                "ready"
            } else {
                "needs_login"
            };
            let _ = conn.execute(
                "UPDATE muse_accounts SET state=?1, state_note=NULL, vm_id=?2, endpoint_url=?3, vm_state=?4, http_health='healthy', last_active_at_ms=?5 WHERE id=?6",
                params![next_state, sess.vm_id, sess.endpoint_url, sess.vm_state, now_ms(), account_id],
            );
        }
        Err(err) => {
            let next_state = if err.starts_with("NEEDS_LOGIN") {
                "needs_login"
            } else if err.starts_with("CHECKPOINT") {
                "checkpoint"
            } else {
                "proxy_error"
            };
            let _ = conn.execute(
                "UPDATE muse_accounts SET state=?1, state_note=?2, http_health='degraded' WHERE id=?3",
                params![next_state, err, account_id],
            );
        }
    }
    muse_db::list_accounts(&conn)?
        .into_iter()
        .find(|a| a.id == account_id)
        .ok_or_else(|| "Không tìm thấy tài khoản Muse".to_string())
}

/// Mở hoặc kích hoạt Tab WebView2 nhúng ngay trong cửa sổ chính AMD+ (dạng Tab Chrome).
/// Mỗi tài khoản có `data_directory` và `proxy_url` riêng biệt hoàn toàn, không tạo cửa sổ rời.
pub async fn open_embedded_browser_tab(
    app: &AppHandle,
    account_id: &str,
    takeover: bool,
    bounds: MuseBrowserBounds,
) -> Result<String, String> {
    let conn = muse_db::open_db()?;
    let row: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT alias, proxy_id FROM muse_accounts WHERE id = ?1",
            params![account_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let (_alias, proxy_id) = row.ok_or_else(|| "Không tìm thấy tài khoản Muse".to_string())?;
    let proxy_url = build_proxy_url_for_account(&conn, proxy_id.as_deref());

    let label = muse_tab_label(account_id);
    let profile_dir = muse_db::muse_profiles_dir()?.join(account_id);
    std::fs::create_dir_all(&profile_dir).map_err(|e| e.to_string())?;
    let url = url::Url::parse(MUSE_ORIGIN).map_err(|e| e.to_string())?;

    let other_labels: Vec<String> = {
        let mut guard = OPEN_MUSE_TAB_ACCOUNTS.lock().unwrap();
        if !guard.iter().any(|id| id == account_id) {
            guard.push(account_id.to_string());
        }
        guard
            .iter()
            .filter(|id| id.as_str() != account_id)
            .map(|id| muse_tab_label(id))
            .collect()
    };

    let app_for_main = app.clone();
    let label_for_main = label.clone();
    let x = bounds.x.max(0.0);
    let y = bounds.y.max(0.0);
    let w = bounds.width.max(200.0);
    let h = bounds.height.max(160.0);

    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    app.run_on_main_thread(move || {
        let res = (|| -> Result<(), String> {
            // Ẩn toàn bộ các tab tài khoản Muse khác để chỉ hiển thị tab hiện tại
            for other in &other_labels {
                if let Some(other_wv) = app_for_main.get_webview(other) {
                    let _ = other_wv.hide();
                }
            }

            if let Some(existing) = app_for_main.get_webview(&label_for_main) {
                let _ = existing.set_bounds(Rect {
                    position: LogicalPosition::new(x, y).into(),
                    size: LogicalSize::new(w, h).into(),
                });
                let _ = existing.show();
                let _ = existing.set_focus();
                return Ok(());
            }

            let main_win = app_for_main
                .get_window("main")
                .ok_or_else(|| "Không tìm thấy cửa sổ chính AMD+ để nhúng tab Muse.".to_string())?;

            let mut builder = WebviewBuilder::new(&label_for_main, WebviewUrl::External(url))
                .data_directory(profile_dir);
            if let Some(ref p) = proxy_url {
                if let Ok(pu) = url::Url::parse(p) {
                    builder = builder.proxy_url(pu);
                }
            }

            let child = main_win
                .add_child(
                    builder,
                    LogicalPosition::new(x, y),
                    LogicalSize::new(w, h),
                )
                .map_err(|e| format!("Không thể nhúng tab trình duyệt Muse vào cửa sổ chính: {e}"))?;
            let _ = child.show();
            let _ = child.set_focus();
            Ok(())
        })();
        let _ = tx.send(res);
    })
    .map_err(|e| format!("Lỗi điều phối main thread cho tab Muse: {e}"))?;

    rx.await
        .map_err(|_| "Tác vụ mở tab Muse bị hủy.".to_string())??;

    let _ = conn.execute(
        "UPDATE muse_accounts SET state = ?1 WHERE id = ?2 AND state IN ('new', 'needs_login', 'checkpoint', 'proxy_error')",
        params![if takeover { "takeover" } else { "logging_in" }, account_id],
    );

    Ok(label)
}

/// Cập nhật vị trí/kích thước hoặc ẩn/hiện tab WebView2 nhúng theo khung chứa DOM.
pub async fn set_embedded_browser_bounds(
    app: &AppHandle,
    account_id: &str,
    bounds: MuseBrowserBounds,
    visible: bool,
) -> Result<(), String> {
    let label = muse_tab_label(account_id);
    let other_labels: Vec<String> = {
        let guard = OPEN_MUSE_TAB_ACCOUNTS.lock().unwrap();
        guard
            .iter()
            .filter(|id| id.as_str() != account_id)
            .map(|id| muse_tab_label(id))
            .collect()
    };
    let app_for_main = app.clone();
    let x = bounds.x.max(0.0);
    let y = bounds.y.max(0.0);
    let w = bounds.width.max(120.0);
    let h = bounds.height.max(120.0);

    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    app.run_on_main_thread(move || {
        if visible {
            for other in &other_labels {
                if let Some(other_wv) = app_for_main.get_webview(other) {
                    let _ = other_wv.hide();
                }
            }
        }
        if let Some(wv) = app_for_main.get_webview(&label) {
            if visible {
                let _ = wv.set_bounds(Rect {
                    position: LogicalPosition::new(x, y).into(),
                    size: LogicalSize::new(w, h).into(),
                });
                let _ = wv.show();
            } else {
                let _ = wv.hide();
            }
        }
        let _ = tx.send(());
    })
    .map_err(|e| format!("Lỗi cập nhật kích thước tab Muse: {e}"))?;
    let _ = rx.await;
    Ok(())
}

/// Ẩn toàn bộ các tab trình duyệt Muse nhúng (khi chuyển tab khác, đổi trang hoặc mở hộp thoại).
pub async fn hide_all_embedded_browser_tabs(app: &AppHandle) -> Result<(), String> {
    let labels: Vec<String> = {
        let guard = OPEN_MUSE_TAB_ACCOUNTS.lock().unwrap();
        guard.iter().map(|id| muse_tab_label(id)).collect()
    };
    if labels.is_empty() {
        return Ok(());
    }
    let app_for_main = app.clone();
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    app.run_on_main_thread(move || {
        for label in &labels {
            if let Some(wv) = app_for_main.get_webview(label) {
                let _ = wv.hide();
            }
        }
        let _ = tx.send(());
    })
    .map_err(|e| format!("Lỗi ẩn các tab Muse: {e}"))?;
    let _ = rx.await;
    Ok(())
}

/// Đóng hẳn một tab trình duyệt Muse nhúng và giải phóng WebView2 của tài khoản đó.
pub async fn close_embedded_browser_tab(app: &AppHandle, account_id: &str) -> Result<(), String> {
    let label = muse_tab_label(account_id);
    {
        let mut guard = OPEN_MUSE_TAB_ACCOUNTS.lock().unwrap();
        guard.retain(|id| id != account_id);
    }
    let app_for_main = app.clone();
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    app.run_on_main_thread(move || {
        if let Some(wv) = app_for_main.get_webview(&label) {
            let _ = wv.close();
        }
        let _ = tx.send(());
    })
    .map_err(|e| format!("Lỗi đóng tab Muse: {e}"))?;
    let _ = rx.await;
    Ok(())
}

/// Điều hướng tab trình duyệt Muse nhúng (`reload`, `back`, `forward`, `home`).
pub async fn navigate_embedded_browser_tab(
    app: &AppHandle,
    account_id: &str,
    action: &str,
) -> Result<(), String> {
    let label = muse_tab_label(account_id);
    let act = action.trim().to_ascii_lowercase();
    let app_for_main = app.clone();
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    app.run_on_main_thread(move || {
        let res = if let Some(wv) = app_for_main.get_webview(&label) {
            match act.as_str() {
                "reload" => wv.eval("window.location.reload()").map_err(|e| e.to_string()),
                "back" => wv.eval("window.history.back()").map_err(|e| e.to_string()),
                "forward" => wv.eval("window.history.forward()").map_err(|e| e.to_string()),
                "home" => url::Url::parse(MUSE_ORIGIN)
                    .map_err(|e| e.to_string())
                    .and_then(|u| wv.navigate(u).map_err(|e| e.to_string())),
                _ => Ok(()),
            }
        } else {
            Err("Tab trình duyệt Muse này chưa được mở.".to_string())
        };
        let _ = tx.send(res);
    })
    .map_err(|e| format!("Lỗi điều hướng tab Muse: {e}"))?;
    rx.await
        .map_err(|_| "Tác vụ điều hướng bị hủy.".to_string())?
}

/// Đọc đầy đủ cookie HttpOnly của `muse.ai` (gộp `cookies_for_url` + toàn bộ `cookies()` domain muse.ai)
/// từ tab WebView2 nhúng (giữ tab mở), mã hóa DPAPI và tự động kiểm tra phiên + đánh thức VM ngay.
pub async fn sync_cookies_from_login_window(
    app: &AppHandle,
    account_id: &str,
) -> Result<MuseAccount, String> {
    let tab_lbl = muse_tab_label(account_id);
    let legacy_lbl = format!("muse-auth-{}", account_id.replace('_', "-"));
    let app_for_main = app.clone();

    let (tx, rx) = tokio::sync::oneshot::channel::<Result<String, String>>();
    app.run_on_main_thread(move || {
        let res = (|| -> Result<String, String> {
            let mut merged: BTreeMap<String, String> = BTreeMap::new();
            let urls = [
                url::Url::parse(MUSE_ORIGIN).map_err(|e| e.to_string())?,
                url::Url::parse("https://www.muse.ai").map_err(|e| e.to_string())?,
            ];

            let mut collect_from = |list: Vec<tauri::webview::Cookie<'static>>, filter_domain: bool| {
                for c in list {
                    if filter_domain {
                        let dom = c.domain().unwrap_or("").to_ascii_lowercase();
                        if !dom.contains("muse.ai") && !dom.contains("metaaivm.com") {
                            continue;
                        }
                    }
                    let name = c.name().trim();
                    let val = c.value().trim();
                    if !name.is_empty() && !val.is_empty() {
                        merged.insert(name.to_string(), val.to_string());
                    }
                }
            };

            if let Some(wv) = app_for_main.get_webview(&tab_lbl) {
                for u in &urls {
                    if let Ok(list) = wv.cookies_for_url(u.clone()) {
                        collect_from(list, false);
                    }
                }
                if let Ok(all) = wv.cookies() {
                    collect_from(all, true);
                }
            } else if let Some(win) = app_for_main.get_webview_window(&legacy_lbl) {
                for u in &urls {
                    if let Ok(list) = win.cookies_for_url(u.clone()) {
                        collect_from(list, false);
                    }
                }
                if let Ok(all) = win.cookies() {
                    collect_from(all, true);
                }
            } else {
                return Err(
                    "Tab trình duyệt Muse của tài khoản này chưa mở. Hãy bấm 'Đăng nhập' để mở tab trong app rồi thử Đồng bộ Cookie."
                        .to_string(),
                );
            }

            if merged.is_empty() {
                return Err(
                    "Chưa thấy cookie đăng nhập trên muse.ai. Hãy hoàn tất đăng nhập trong tab Trình duyệt Muse rồi bấm Đồng bộ Cookie lại."
                        .to_string(),
                );
            }

            let header = merged
                .into_iter()
                .map(|(k, v)| format!("{k}={v}"))
                .collect::<Vec<_>>()
                .join("; ");
            Ok(header)
        })();
        let _ = tx.send(res);
    })
    .map_err(|e| format!("Lỗi đọc cookie trên main thread: {e}"))?;

    let header = rx
        .await
        .map_err(|_| "Tác vụ đồng bộ cookie bị hủy.".to_string())??;

    let _saved = update_account_cookies(account_id, &header)?;
    // Xác thực phiên & đánh thức VM ngay sau khi đồng bộ cookie
    check_and_sync_account(account_id, true).await
}

/// Parses Muse Settings -> Usage dialog text into structured `MuseQuota` (supports EN & ZH labels).
pub fn parse_quota_dialog_text(raw_text: &str) -> MuseQuota {
    let mut q = MuseQuota {
        read_at_ms: Some(now_ms()),
        ..Default::default()
    };
    let lower = raw_text.to_ascii_lowercase();
    if lower.contains("pro plan") {
        q.plan = Some("Pro plan".to_string());
    } else if lower.contains("plus plan") {
        q.plan = Some("Plus plan".to_string());
    } else if lower.contains("free plan") {
        q.plan = Some("Free plan".to_string());
    }

    let pct_re = regex::Regex::new(r"(\d{1,3}(?:\.\d+)?)\s*%").ok();
    if let Some(re) = pct_re {
        let pcts: Vec<f64> = re
            .captures_iter(raw_text)
            .filter_map(|c| c.get(1)?.as_str().parse::<f64>().ok())
            .collect();
        if let Some(&w) = pcts.first() {
            q.weekly_used_percent = Some(w.clamp(0.0, 100.0));
        }
        if let Some(&a) = pcts.get(1) {
            q.additional_used_percent = Some(a.clamp(0.0, 100.0));
        }
    }
    if let Ok(reset_re) = regex::Regex::new(r"(?i)resets?\s+(?:on\s+)?([A-Za-z]{3,9}\s+\d{1,2}|\d{1,2}/\d{1,2})") {
        if let Some(c) = reset_re.captures(raw_text) {
            q.weekly_resets_on = c.get(1).map(|m| m.as_str().to_string());
        }
    }
    if let Ok(tok_re) = regex::Regex::new(r"(?i)(\d+(?:\.\d+)?)\s*([KMB])\s*tokens?\s*left") {
        if let Some(c) = tok_re.captures(raw_text) {
            let num: f64 = c.get(1).and_then(|m| m.as_str().parse().ok()).unwrap_or(0.0);
            let unit = c.get(2).map(|m| m.as_str().to_ascii_uppercase()).unwrap_or_default();
            let mult = match unit.as_str() {
                "K" => 1e3,
                "M" => 1e6,
                "B" => 1e9,
                _ => 1.0,
            };
            q.additional_remaining_label = Some(c.get(0).map(|m| m.as_str().to_string()).unwrap_or_default());
            q.additional_remaining_approx = Some(num * mult);
        }
    }
    q.tier = Some(q.compute_tier());
    q
}

pub fn save_parsed_quota(account_id: &str, quota: &MuseQuota) -> Result<MuseAccount, String> {
    let conn = muse_db::open_db()?;
    let mut next = quota.clone();
    next.tier = Some(next.compute_tier());
    let json_str = serde_json::to_string(&next).map_err(|e| e.to_string())?;
    let next_state_opt = if next.tier == Some(MuseQuotaTier::Exhausted) {
        Some("limit_reached")
    } else {
        None
    };
    if let Some(st) = next_state_opt {
        conn.execute(
            "UPDATE muse_accounts SET quota_json = ?1, state = ?2 WHERE id = ?3",
            params![json_str, st, account_id],
        )
        .map_err(|e| e.to_string())?;
    } else {
        conn.execute(
            "UPDATE muse_accounts SET quota_json = ?1 WHERE id = ?2",
            params![json_str, account_id],
        )
        .map_err(|e| e.to_string())?;
    }
    muse_db::list_accounts(&conn)?
        .into_iter()
        .find(|a| a.id == account_id)
        .ok_or_else(|| "Không tìm thấy tài khoản Muse".to_string())
}

/// Smart Rotation Scheduler (ported from `muse4ai/desktop/src/shared/scheduler.ts`):
/// Filters healthy + has_cookies + capacity available + unstaffed (unless `media_when_staffed`),
/// then sorts by: (1) HTTP healthy first -> (2) lowest load ratio -> (3) best QuotaTier -> (4) LRU -> (5) ID.
pub fn pick_best_account_for_job(accounts: &[MuseAccount], preferred_id: Option<&str>) -> Option<MuseAccount> {
    if let Some(pref) = preferred_id.filter(|s| !s.trim().is_empty()) {
        if let Some(acc) = accounts.iter().find(|a| a.id == pref) {
            if acc.has_cookies && matches!(acc.state.as_str(), "ready" | "busy") && acc.running_jobs < acc.max_concurrent {
                return Some(acc.clone());
            }
        }
    }

    let mut eligible: Vec<&MuseAccount> = accounts
        .iter()
        .filter(|a| {
            a.has_cookies
                && matches!(a.state.as_str(), "ready" | "busy")
                && a.http_health != "down"
                && a.running_jobs < a.max_concurrent
                && (a.employee_id.is_none() || a.media_when_staffed)
                && a.quota.tier != Some(MuseQuotaTier::Exhausted)
        })
        .collect();

    eligible.sort_by(|a, b| {
        let ha = u8::from(a.http_health != "healthy");
        let hb = u8::from(b.http_health != "healthy");
        let load_a = (a.running_jobs as f64) / (a.max_concurrent.max(1) as f64);
        let load_b = (b.running_jobs as f64) / (b.max_concurrent.max(1) as f64);
        let qa = a.quota.tier.unwrap_or(MuseQuotaTier::Unknown).rank();
        let qb = b.quota.tier.unwrap_or(MuseQuotaTier::Unknown).rank();
        let lru_a = a.last_active_at_ms.unwrap_or(0);
        let lru_b = b.last_active_at_ms.unwrap_or(0);

        ha.cmp(&hb)
            .then_with(|| load_a.partial_cmp(&load_b).unwrap_or(std::cmp::Ordering::Equal))
            .then_with(|| qa.cmp(&qb))
            .then_with(|| lru_a.cmp(&lru_b))
            .then_with(|| a.id.cmp(&b.id))
    });

    eligible.first().cloned().cloned()
}
