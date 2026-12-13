use base64::engine::general_purpose::{URL_SAFE, URL_SAFE_NO_PAD};
use base64::Engine;
use rand::rngs::OsRng;
use rsa::pkcs1::{DecodeRsaPrivateKey, EncodeRsaPrivateKey, EncodeRsaPublicKey};
use rsa::{Oaep, Pkcs1v15Encrypt, RsaPrivateKey, RsaPublicKey};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use url::Url;
use uuid::Uuid;

use crate::models::zed::{ZedAccount, ZedOAuthStartResponse};
use crate::modules::{logger, oauth_pending_state, zed_account};

const OAUTH_PENDING_FILE: &str = "zed_oauth_pending.json";
const OAUTH_TIMEOUT_SECONDS: i64 = 600;
const OAUTH_POLL_INTERVAL_MS: u64 = 1000;
const CALLBACK_HOST: &str = "127.0.0.1";
const ZED_NATIVE_SIGNIN_URL: &str = "https://zed.dev/native_app_signin";

static PENDING_OAUTH_STATE: std::sync::LazyLock<Arc<Mutex<Option<PendingOAuthState>>>> =
    std::sync::LazyLock::new(|| Arc::new(Mutex::new(None)));

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PendingOAuthState {
    login_id: String,
    verification_uri: String,
    callback_url: String,
    port: u16,
    public_key_b64: String,
    private_key_der_b64: String,
    expires_at: i64,
    cancelled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    completed_user_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    completed_access_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CallbackQuery {
    #[serde(default)]
    user_id: Option<String>,
    #[serde(default)]
    access_token: Option<String>,
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    error_description: Option<String>,
}

fn now_timestamp() -> i64 {
    chrono::Utc::now().timestamp()
}

fn generate_login_id() -> String {
    format!("zed_{}", Uuid::new_v4().simple())
}

fn pending_state_to_response(state: &PendingOAuthState) -> ZedOAuthStartResponse {
    ZedOAuthStartResponse {
        login_id: state.login_id.clone(),
        verification_uri: state.verification_uri.clone(),
        expires_in: OAUTH_TIMEOUT_SECONDS as u64,
        interval_seconds: OAUTH_POLL_INTERVAL_MS / 1000 + 1,
        callback_url: Some(state.callback_url.clone()),
    }
}

fn load_pending_state_from_disk() -> Result<Option<PendingOAuthState>, String> {
    oauth_pending_state::load(OAUTH_PENDING_FILE)
}

fn persist_pending_state(state: Option<&PendingOAuthState>) -> Result<(), String> {
    match state {
        Some(value) => oauth_pending_state::save(OAUTH_PENDING_FILE, value),
        None => oauth_pending_state::clear(OAUTH_PENDING_FILE),
    }
}

fn replace_pending_state(next: Option<PendingOAuthState>) -> Result<(), String> {
    let mut guard = PENDING_OAUTH_STATE
        .lock()
        .map_err(|_| "Lấy khóa trạng thái Zed OAuth thất bại".to_string())?;
    *guard = next.clone();
    persist_pending_state(next.as_ref())
}

fn active_pending_state() -> Option<PendingOAuthState> {
    let Ok(guard) = PENDING_OAUTH_STATE.lock() else {
        return None;
    };
    guard.clone()
}

fn html_success() -> &'static str {
    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n\r\n\
<!DOCTYPE html><html lang='vi'><head><meta charset='UTF-8'><title>AMD+ - Đăng nhập Zed thành công</title></head>\
<body style='font-family:\"Segoe UI\",sans-serif;background:#0f172a;color:#e2e8f0;padding:32px;text-align:center;'>\
<h2 style='color:#22c55e;'>✅ Đăng nhập Zed đã hoàn tất!</h2>\
<p>Bạn có thể đóng cửa sổ này và quay lại AMD+.</p>\
<script>setTimeout(function(){ window.close(); }, 1200);</script>\
</body></html>"
}

fn decode_url_safe_base64(value: &str) -> Result<Vec<u8>, String> {
    URL_SAFE_NO_PAD
        .decode(value.as_bytes())
        .or_else(|_| URL_SAFE.decode(value.as_bytes()))
        .map_err(|e| format!("Phân tích Base64 cho Zed OAuth thất bại: {}", e))
}

fn build_key_pair() -> Result<(String, String), String> {
    let private_key = RsaPrivateKey::new(&mut OsRng, 2048)
        .map_err(|e| format!("Tạo khóa riêng tư RSA cho Zed thất bại: {}", e))?;
    let public_key = RsaPublicKey::from(&private_key);

    let private_der = private_key
        .to_pkcs1_der()
        .map_err(|e| format!("Mã hóa khóa riêng RSA của Zed thất bại: {}", e))?;
    let public_der = public_key
        .to_pkcs1_der()
        .map_err(|e| format!("Mã hóa khóa công khai RSA của Zed thất bại: {}", e))?;

    Ok((
        URL_SAFE_NO_PAD.encode(private_der.as_bytes()),
        URL_SAFE_NO_PAD.encode(public_der.as_bytes()),
    ))
}

fn decrypt_access_token(
    private_key_der_b64: &str,
    encrypted_token: &str,
) -> Result<String, String> {
    let private_key_der = decode_url_safe_base64(private_key_der_b64)?;
    let private_key = RsaPrivateKey::from_pkcs1_der(&private_key_der)
        .map_err(|e| format!("Phân tích khóa riêng RSA của Zed thất bại: {}", e))?;
    let encrypted = decode_url_safe_base64(encrypted_token)?;

    let decrypted = private_key
        .decrypt(Oaep::new::<Sha256>(), &encrypted)
        .or_else(|_| private_key.decrypt(Pkcs1v15Encrypt, &encrypted))
        .map_err(|e| format!("Giải mã access_token của Zed thất bại: {}", e))?;

    String::from_utf8(decrypted).map_err(|e| format!("access_token của Zed không phải UTF-8 hợp lệ: {}", e))
}

fn read_http_request(stream: &mut TcpStream) -> Result<String, String> {
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .map_err(|e| format!("Đặt thời gian chờ đọc callback OAuth của Zed thất bại: {}", e))?;

    let mut buffer = [0u8; 8192];
    let read = stream
        .read(&mut buffer)
        .map_err(|e| format!("Đọc callback OAuth của Zed thất bại: {}", e))?;
    if read == 0 {
        return Err("Nội dung callback OAuth của Zed trống".to_string());
    }

    Ok(String::from_utf8_lossy(&buffer[..read]).into_owned())
}

fn parse_query_from_request(request: &str, port: u16) -> Result<CallbackQuery, String> {
    let request_line = request
        .lines()
        .next()
        .ok_or_else(|| "Callback OAuth của Zed thiếu dòng yêu cầu".to_string())?;
    let mut parts = request_line.split_whitespace();
    let _method = parts
        .next()
        .ok_or_else(|| "Callback OAuth của Zed thiếu method".to_string())?;
    let target = parts
        .next()
        .ok_or_else(|| "Callback OAuth của Zed thiếu target".to_string())?;
    let url = if target.starts_with("http://") || target.starts_with("https://") {
        target.to_string()
    } else {
        format!("http://{}:{}{}", CALLBACK_HOST, port, target)
    };
    let parsed =
        url::Url::parse(&url).map_err(|e| format!("Phân tích URL callback Zed OAuth thất bại: {}", e))?;
    let query = parsed.query().unwrap_or_default();
    serde_urlencoded::from_str::<CallbackQuery>(query)
        .map_err(|e| format!("Phân tích tham số callback Zed OAuth thất bại: {}", e))
}

fn parse_callback_url(callback_url: &str, port: u16) -> Result<Url, String> {
    let trimmed = callback_url.trim();
    if trimmed.is_empty() {
        return Err("Địa chỉ callback không được để trống".to_string());
    }

    let normalized = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else if trimmed.starts_with('/') {
        format!("http://{}:{}{}", CALLBACK_HOST, port, trimmed)
    } else {
        format!("http://{}:{}/{}", CALLBACK_HOST, port, trimmed)
    };

    let parsed =
        Url::parse(&normalized).map_err(|e| format!("Phân tích URL callback Zed OAuth thất bại: {}", e))?;
    let parsed_port = parsed
        .port_or_known_default()
        .ok_or_else(|| "Địa chỉ callback thiếu cổng".to_string())?;
    if parsed_port != port {
        return Err(format!("Cổng địa chỉ callback không khớp, kỳ vọng {}", port));
    }

    let host = parsed.host_str().unwrap_or_default();
    if host != CALLBACK_HOST && host != "localhost" {
        return Err("Máy chủ địa chỉ callback phải là 127.0.0.1 hoặc localhost".to_string());
    }

    Ok(parsed)
}

fn validate_callback_query(query: &CallbackQuery) -> Result<(), String> {
    if let Some(error) = query
        .error
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let description = query
            .error_description
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .unwrap_or_default();
        if description.is_empty() {
            return Err(format!("Ủy quyền thất bại: {}", error));
        }
        return Err(format!("Ủy quyền thất bại: {} ({})", error, description));
    }
    Ok(())
}

fn write_response(stream: &mut TcpStream, payload: &str) {
    let _ = stream.write_all(payload.as_bytes());
    let _ = stream.flush();
}

fn update_completed_credentials(
    login_id: &str,
    user_id: String,
    access_token: String,
) -> Result<(), String> {
    let mut guard = PENDING_OAUTH_STATE
        .lock()
        .map_err(|_| "Lấy khóa trạng thái Zed OAuth thất bại".to_string())?;
    let Some(state) = guard.as_mut() else {
        return Err("Trạng thái Zed OAuth không tồn tại".to_string());
    };
    if state.login_id != login_id {
        return Err("Zed OAuth login_id không khớp".to_string());
    }

    state.completed_user_id = Some(user_id);
    state.completed_access_token = Some(access_token);
    persist_pending_state(guard.as_ref())
}

fn handle_callback_stream(
    mut stream: TcpStream,
    login_id: &str,
    port: u16,
    private_key_der_b64: &str,
) -> Result<(), String> {
    let request = read_http_request(&mut stream)?;
    let query = parse_query_from_request(&request, port)?;
    validate_callback_query(&query)?;

    let user_id = query
        .user_id
        .and_then(|value| {
            let trimmed = value.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        })
        .ok_or_else(|| "Callback OAuth của Zed thiếu user_id".to_string())?;
    let encrypted_token = query
        .access_token
        .and_then(|value| {
            let trimmed = value.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        })
        .ok_or_else(|| "Callback OAuth của Zed thiếu access_token".to_string())?;

    let access_token = decrypt_access_token(private_key_der_b64, &encrypted_token)?;
    update_completed_credentials(login_id, user_id, access_token)?;
    write_response(&mut stream, html_success());
    Ok(())
}

fn spawn_listener(listener: TcpListener, login_id: String, port: u16, private_key_der_b64: String) {
    thread::spawn(move || {
        if let Err(err) = listener.set_nonblocking(true) {
            logger::log_warn(&format!(
                "[Zed OAuth] Đặt trình lắng nghe cục bộ sang chế độ nonblocking thất bại: login_id={}, err={}",
                login_id, err
            ));
            return;
        }

        loop {
            let Some(state) = active_pending_state() else {
                break;
            };
            if state.login_id != login_id {
                break;
            }
            if state.cancelled || now_timestamp() > state.expires_at {
                break;
            }
            if state.completed_user_id.is_some() && state.completed_access_token.is_some() {
                break;
            }

            match listener.accept() {
                Ok((stream, _addr)) => {
                    match handle_callback_stream(stream, &login_id, port, &private_key_der_b64) {
                        Ok(()) => logger::log_info(&format!(
                            "[Zed OAuth] Đã nhận callback từ trình duyệt: login_id={}",
                            login_id
                        )),
                        Err(err) => logger::log_warn(&format!(
                            "[Zed OAuth] Xử lý callback từ trình duyệt thất bại: login_id={}, err={}",
                            login_id, err
                        )),
                    }
                    break;
                }
                Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(200));
                }
                Err(err) => {
                    logger::log_warn(&format!(
                        "[Zed OAuth] Trình lắng nghe cục bộ accept thất bại: login_id={}, err={}",
                        login_id, err
                    ));
                    break;
                }
            }
        }
    });
}

fn bind_listener(port: u16) -> Result<TcpListener, String> {
    TcpListener::bind((CALLBACK_HOST, port))
        .map_err(|e| format!("Gắn cổng cục bộ Zed OAuth thất bại ({}): {}", port, e))
}

fn build_pending_state(listener: &TcpListener) -> Result<PendingOAuthState, String> {
    let port = listener
        .local_addr()
        .map_err(|e| format!("Lấy cổng cục bộ Zed OAuth thất bại: {}", e))?
        .port();
    let login_id = generate_login_id();
    let (private_key_der_b64, public_key_b64) = build_key_pair()?;
    let verification_uri = format!(
        "{}?native_app_port={}&native_app_public_key={}",
        ZED_NATIVE_SIGNIN_URL, port, public_key_b64
    );
    let callback_url = format!("http://{}:{}/", CALLBACK_HOST, port);

    Ok(PendingOAuthState {
        login_id,
        verification_uri,
        callback_url,
        port,
        public_key_b64,
        private_key_der_b64,
        expires_at: now_timestamp() + OAUTH_TIMEOUT_SECONDS,
        cancelled: false,
        completed_user_id: None,
        completed_access_token: None,
    })
}

pub async fn start_login() -> Result<ZedOAuthStartResponse, String> {
    let listener = bind_listener(0)?;
    let state = build_pending_state(&listener)?;
    replace_pending_state(Some(state.clone()))?;

    spawn_listener(
        listener,
        state.login_id.clone(),
        state.port,
        state.private_key_der_b64.clone(),
    );

    logger::log_info(&format!(
        "[Zed OAuth] Đã khởi động đăng nhập: login_id={}, port={}",
        state.login_id, state.port
    ));
    Ok(pending_state_to_response(&state))
}

pub fn peek_pending_login() -> Option<ZedOAuthStartResponse> {
    let state = active_pending_state().or_else(|| load_pending_state_from_disk().ok().flatten())?;
    if state.cancelled || now_timestamp() > state.expires_at {
        let _ = replace_pending_state(None);
        return None;
    }
    let _ = replace_pending_state(Some(state.clone()));
    Some(pending_state_to_response(&state))
}

pub async fn complete_login(login_id: &str) -> Result<ZedAccount, String> {
    loop {
        let state =
            active_pending_state().or_else(|| load_pending_state_from_disk().ok().flatten());
        let Some(state) = state else {
            return Err("Không có yêu cầu đăng nhập Zed nào đang chờ".to_string());
        };

        if state.login_id != login_id {
            return Err("Zed OAuth login_id không khớp".to_string());
        }
        if state.cancelled {
            let _ = replace_pending_state(None);
            return Err("Đã hủy đăng nhập Zed".to_string());
        }
        if now_timestamp() > state.expires_at {
            let _ = replace_pending_state(None);
            return Err("Hết thời gian chờ đăng nhập Zed".to_string());
        }

        if let (Some(user_id), Some(access_token)) = (
            state.completed_user_id.clone(),
            state.completed_access_token.clone(),
        ) {
            match zed_account::upsert_account_from_credentials(&user_id, &access_token).await {
                Ok(account) => {
                    let _ = replace_pending_state(None);
                    return Ok(account);
                }
                Err(err) => return Err(err),
            }
        }

        tokio::time::sleep(Duration::from_millis(OAUTH_POLL_INTERVAL_MS)).await;
    }
}

pub fn cancel_login(login_id: Option<&str>) -> Result<(), String> {
    let pending = active_pending_state().or_else(|| load_pending_state_from_disk().ok().flatten());
    let Some(state) = pending else {
        return Ok(());
    };

    if let Some(expected) = login_id {
        if state.login_id != expected {
            return Err("Zed OAuth login_id không khớp".to_string());
        }
    }

    replace_pending_state(None)?;
    logger::log_info(&format!(
        "[Zed OAuth] Đã hủy đăng nhập: login_id={}",
        state.login_id
    ));
    Ok(())
}

pub fn submit_callback_url(login_id: &str, callback_url: &str) -> Result<(), String> {
    let state = active_pending_state().or_else(|| load_pending_state_from_disk().ok().flatten());
    let Some(state) = state else {
        return Err("Quy trình đăng nhập đã bị hủy, vui lòng khởi tạo lại ủy quyền".to_string());
    };
    if state.login_id != login_id {
        return Err("Zed OAuth login_id không khớp".to_string());
    }
    if state.cancelled {
        return Err("Đã hủy đăng nhập Zed".to_string());
    }
    if now_timestamp() > state.expires_at {
        return Err("Hết thời gian chờ đăng nhập Zed".to_string());
    }

    let parsed = parse_callback_url(callback_url, state.port)?;
    let query = serde_urlencoded::from_str::<CallbackQuery>(parsed.query().unwrap_or_default())
        .map_err(|e| format!("Phân tích tham số callback Zed OAuth thất bại: {}", e))?;
    validate_callback_query(&query)?;

    let user_id = query
        .user_id
        .and_then(|value| {
            let trimmed = value.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        })
        .ok_or_else(|| "Liên kết callback thiếu tham số user_id".to_string())?;
    let encrypted_token = query
        .access_token
        .and_then(|value| {
            let trimmed = value.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        })
        .ok_or_else(|| "Liên kết callback thiếu tham số access_token".to_string())?;

    let access_token = decrypt_access_token(&state.private_key_der_b64, &encrypted_token)?;
    update_completed_credentials(login_id, user_id, access_token)?;
    logger::log_info(&format!(
        "[Zed OAuth] Đã nhận liên kết callback thủ công: login_id={}",
        login_id
    ));
    Ok(())
}

pub fn restore_pending_oauth_listener() {
    let restored = match load_pending_state_from_disk() {
        Ok(state) => state,
        Err(err) => {
            logger::log_warn(&format!("[Zed OAuth] Khôi phục trạng thái pending thất bại: {}", err));
            return;
        }
    };
    let Some(state) = restored else {
        return;
    };

    if state.cancelled || now_timestamp() > state.expires_at {
        let _ = replace_pending_state(None);
        return;
    }

    if let Err(err) = replace_pending_state(Some(state.clone())) {
        logger::log_warn(&format!("[Zed OAuth] Khôi phục trạng thái bộ nhớ thất bại: {}", err));
        return;
    }

    if state.completed_user_id.is_some() && state.completed_access_token.is_some() {
        logger::log_info(&format!(
            "[Zed OAuth] Đã khôi phục trạng thái đăng nhập đã hoàn tất nhưng chưa tiêu thụ: login_id={}",
            state.login_id
        ));
        return;
    }

    match bind_listener(state.port) {
        Ok(listener) => {
            spawn_listener(
                listener,
                state.login_id.clone(),
                state.port,
                state.private_key_der_b64.clone(),
            );
            logger::log_info(&format!(
                "[Zed OAuth] Đã khôi phục trình lắng nghe cục bộ: login_id={}, port={}",
                state.login_id, state.port
            ));
        }
        Err(err) => {
            logger::log_warn(&format!(
                "[Zed OAuth] Khôi phục trình lắng nghe cục bộ thất bại: login_id={}, port={}, err={}",
                state.login_id, state.port, err
            ));
        }
    }
}
