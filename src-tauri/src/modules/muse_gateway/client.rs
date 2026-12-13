//! Pure-Rust Meta Muse Direct Channel Client (`https://muse.ai` + `wss://hatch.metaaivm.com/v1/noise`).
//!
//! Executes the exact session -> wake -> token -> notary -> WebSocket -> Noise_XX -> HTTP-over-Protobuf
//! flow with per-account fixed proxy (no direct fallback) and zero hidden Electron windows.

use std::collections::HashMap;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::time::timeout;
use tokio_tungstenite::{connect_async, tungstenite::Message};

use super::noise::{NoiseInitiator, NoiseTransport};
use super::proto::{
    decode_fields, encode_http_request_envelope, field_bytes, get_bytes, get_num, get_str,
    is_server_challenge, split_transport_chunks, SERVICE_DAEMON,
};

pub const MUSE_ORIGIN: &str = "https://muse.ai";
pub const MUSE_GATEWAY_WS: &str = "wss://hatch.metaaivm.com/v1/noise";
pub const APP_ID: &str = "hatch-web";
pub const CHAT_CAPABILITIES: &[&str] = &[
    "chat_cancel",
    "delta_stream",
    "custom_reactions",
    "custom_reactions_facebook_thumbs_up_v1",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseSessionInfo {
    pub status: String,
    pub vm_id: Option<String>,
    pub endpoint_url: Option<String>,
    pub vm_state: Option<String>,
}

#[derive(Debug, Clone)]
pub struct TunnelHttpResponse {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

pub fn build_http_client(cookie_header: &str, proxy_url: Option<&str>) -> Result<reqwest::Client, String> {
    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert(
        "x-app-id",
        reqwest::header::HeaderValue::from_static(APP_ID),
    );
    headers.insert(
        reqwest::header::ORIGIN,
        reqwest::header::HeaderValue::from_static(MUSE_ORIGIN),
    );
    headers.insert(
        reqwest::header::REFERER,
        reqwest::header::HeaderValue::from_static("https://muse.ai/"),
    );
    headers.insert(
        reqwest::header::ACCEPT,
        reqwest::header::HeaderValue::from_static("application/json, text/plain, */*"),
    );
    headers.insert(
        "sec-fetch-site",
        reqwest::header::HeaderValue::from_static("same-origin"),
    );
    headers.insert(
        "sec-fetch-mode",
        reqwest::header::HeaderValue::from_static("cors"),
    );
    headers.insert(
        "sec-fetch-dest",
        reqwest::header::HeaderValue::from_static("empty"),
    );
    if !cookie_header.trim().is_empty() {
        let val = reqwest::header::HeaderValue::from_str(cookie_header.trim())
            .map_err(|e| format!("Cookie header không hợp lệ: {e}"))?;
        headers.insert(reqwest::header::COOKIE, val);
    }

    let mut builder = reqwest::Client::builder()
        .default_headers(headers)
        .timeout(Duration::from_secs(30))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36");

    if let Some(p) = proxy_url.map(str::trim).filter(|s| !s.is_empty()) {
        let proxy = reqwest::Proxy::all(p).map_err(|e| format!("Proxy URL không hợp lệ `{p}`: {e}"))?;
        builder = builder.proxy(proxy);
    }

    builder
        .build()
        .map_err(|e| format!("Không khởi tạo được HTTP client cho Muse: {e}"))
}

pub fn vm_is_disabled(vm_state: Option<&str>) -> bool {
    vm_state
        .map(|s| s.trim().eq_ignore_ascii_case("DISABLED"))
        .unwrap_or(false)
}

pub fn vm_is_running(vm_state: Option<&str>) -> bool {
    match vm_state.map(|s| s.trim().to_ascii_uppercase()) {
        Some(ref s) if matches!(s.as_str(), "RUNNING" | "LIVE" | "READY" | "") => true,
        None => true,
        _ => false,
    }
}

pub fn vm_connect_first(vm_state: Option<&str>) -> bool {
    vm_is_running(vm_state)
        || vm_state.is_some_and(|s| s.trim().eq_ignore_ascii_case("UNKNOWN"))
}

pub async fn check_session(
    cookie_header: &str,
    proxy_url: Option<&str>,
) -> Result<MuseSessionInfo, String> {
    let client = build_http_client(cookie_header, proxy_url)?;
    let resp = client
        .get(format!("{MUSE_ORIGIN}/api/session?vm_state=live"))
        .send()
        .await
        .map_err(|e| format!("Không kết nối được tới Muse qua mạng/proxy của tài khoản: {e}"))?;
    let status_code = resp.status();
    if status_code == reqwest::StatusCode::UNAUTHORIZED || status_code == reqwest::StatusCode::FORBIDDEN {
        return Err("NEEDS_LOGIN: Phiên đăng nhập Muse đã hết hạn (401/403).".to_string());
    }
    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("Phản hồi /api/session không phải JSON hợp lệ: {e}"))?;

    let status = val
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let endpoint_url = val
        .get("endpoint_url")
        .or_else(|| val.get("endpointUrl"))
        .and_then(Value::as_str)
        .map(str::to_string);
    let mut vm_id = val
        .get("vm_id")
        .or_else(|| val.get("vmId"))
        .and_then(Value::as_str)
        .map(str::to_string);
    if vm_id.is_none() {
        if let Some(ref ep) = endpoint_url {
            if let Ok(u) = url::Url::parse(ep) {
                if let Some(host) = u.host_str() {
                    if host.ends_with(".metaaivm.com") {
                        vm_id = host.split('.').next().map(str::to_string);
                    }
                }
            }
        }
    }
    let vm_state = val
        .get("vm_state")
        .and_then(Value::as_str)
        .map(str::to_string);

    Ok(MuseSessionInfo {
        status,
        vm_id,
        endpoint_url,
        vm_state,
    })
}

pub async fn wake_vm(
    cookie_header: &str,
    proxy_url: Option<&str>,
    vm_id: &str,
    retry_count: u32,
) -> Result<(), String> {
    let client = build_http_client(cookie_header, proxy_url)?;
    let _ = client
        .post(format!("{MUSE_ORIGIN}/api/hatch/vm/wake"))
        .json(&json!({ "vm_id": vm_id, "retry_count": retry_count }))
        .send()
        .await
        .map_err(|e| format!("Gửi lệnh đánh thức VM thất bại: {e}"))?;
    Ok(())
}

/// Opens an authenticated, Noise_XX-encrypted tunnel to a Muse account's VM daemon.
pub struct MuseDirectTunnel {
    ws: tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    tx: NoiseTransport,
    next_stream_id: u64,
}

impl MuseDirectTunnel {
    pub async fn connect(
        cookie_header: &str,
        proxy_url: Option<&str>,
        allow_wake: bool,
    ) -> Result<(Self, MuseSessionInfo), String> {
        let mut sess = check_session(cookie_header, proxy_url).await?;
        if vm_is_disabled(sess.vm_state.as_deref()) {
            return Err("CHECKPOINT: Muse đã ngắt tài khoản này (VM DISABLED) — mở Takeover để khôi phục.".to_string());
        }
        let endpoint = sess
            .endpoint_url
            .clone()
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "NEEDS_LOGIN: Muse chưa cấp máy chạy (endpoint_url rỗng).".to_string())?;
        let vm_id = sess
            .vm_id
            .clone()
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "NEEDS_LOGIN: Không xác định được vm_id của tài khoản Muse.".to_string())?;

        if !vm_connect_first(sess.vm_state.as_deref()) {
            if !allow_wake {
                return Err("VM_ASLEEP: Máy chạy Muse đang ngủ.".to_string());
            }
            for attempt in 0..6u32 {
                let _ = wake_vm(cookie_header, proxy_url, &vm_id, attempt).await;
                tokio::time::sleep(Duration::from_secs(4)).await;
                if let Ok(next) = check_session(cookie_header, proxy_url).await {
                    sess = next;
                    if vm_connect_first(sess.vm_state.as_deref()) {
                        break;
                    }
                }
            }
        } else if !vm_is_running(sess.vm_state.as_deref()) && allow_wake {
            let _ = wake_vm(cookie_header, proxy_url, &vm_id, 0).await;
        }

        // 1. Exchange cookies for gateway auth_token & optional notary_token (with retry + wake on transient VM/CSRF errors)
        let client = build_http_client(cookie_header, proxy_url)?;
        let mut auth_token_opt: Option<String> = None;
        let mut notary = String::new();
        let mut last_token_err = String::new();

        for attempt in 0..3u32 {
            let tok_res = client
                .post(format!("{MUSE_ORIGIN}/api/hatch/token"))
                .json(&json!({ "vmAddress": endpoint, "vmName": vm_id }))
                .send()
                .await
                .map_err(|e| format!("Không lấy được token kết nối Muse: {e}"))?;
            let tok_status = tok_res.status();
            let tok_text = tok_res
                .text()
                .await
                .map_err(|e| format!("Lỗi đọc phản hồi /api/hatch/token: {e}"))?;

            if tok_status == reqwest::StatusCode::UNAUTHORIZED
                || tok_status == reqwest::StatusCode::FORBIDDEN
            {
                let snippet: String = tok_text.trim().chars().take(180).collect();
                return Err(format!(
                    "NEEDS_LOGIN: Phiên Muse bị từ chối khi lấy token (HTTP {}). Hãy mở tab Trình duyệt Muse, tải lại trang và bấm Đồng bộ Cookie. {}",
                    tok_status.as_u16(),
                    snippet
                ));
            }

            if let Ok(tok_json) = serde_json::from_str::<Value>(&tok_text) {
                let extracted = tok_json
                    .get("token")
                    .or_else(|| tok_json.get("auth_token"))
                    .or_else(|| tok_json.get("authToken"))
                    .or_else(|| tok_json.get("access_token"))
                    .or_else(|| tok_json.get("data").and_then(|d| d.get("token")))
                    .or_else(|| tok_json.get("data").and_then(|d| d.get("auth_token")))
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);

                if let Some(tok) = extracted {
                    notary = tok_json
                        .get("notary_token")
                        .or_else(|| tok_json.get("notaryToken"))
                        .or_else(|| tok_json.get("data").and_then(|d| d.get("notary_token")))
                        .or_else(|| tok_json.get("data").and_then(|d| d.get("notaryToken")))
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    auth_token_opt = Some(tok);
                    break;
                }

                let server_err = tok_json
                    .get("error")
                    .or_else(|| tok_json.get("message"))
                    .or_else(|| tok_json.get("detail"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
                    .unwrap_or_else(|| tok_text.trim().chars().take(200).collect());
                last_token_err = format!(
                    "HTTP {} từ /api/hatch/token: {}",
                    tok_status.as_u16(),
                    if server_err.is_empty() {
                        "thiếu trường `token`".to_string()
                    } else {
                        server_err
                    }
                );
            } else {
                let snippet: String = tok_text.trim().chars().take(180).collect();
                if snippet.contains("<!DOCTYPE") || snippet.contains("<html") {
                    return Err(format!(
                        "NEEDS_LOGIN: Máy chủ Muse trả về trang đăng nhập HTML (HTTP {}). Hãy đăng nhập lại trong tab Trình duyệt Muse và bấm Đồng bộ Cookie.",
                        tok_status.as_u16()
                    ));
                }
                last_token_err = format!(
                    "HTTP {} từ /api/hatch/token không phải JSON hợp lệ: {}",
                    tok_status.as_u16(),
                    snippet
                );
            }

            // Nếu VM đang khởi động hoặc lỗi tạm thời (409/429/5xx) -> thử đánh thức VM và gọi lại
            if attempt < 2 && allow_wake {
                let _ = wake_vm(cookie_header, proxy_url, &vm_id, attempt + 1).await;
                tokio::time::sleep(Duration::from_secs(3)).await;
                if let Ok(next_sess) = check_session(cookie_header, proxy_url).await {
                    sess = next_sess;
                }
            }
        }

        let auth_token = auth_token_opt.ok_or_else(|| {
            if last_token_err.is_empty() {
                "Không lấy được trường `token` từ /api/hatch/token. Hãy mở tab Trình duyệt Muse và bấm Đồng bộ Cookie.".to_string()
            } else {
                last_token_err
            }
        })?;

        if let Ok(nr) = client
            .post(format!("{MUSE_ORIGIN}/api/hatch/noise-notary-token"))
            .json(&json!({ "vmName": vm_id }))
            .send()
            .await
        {
            if let Ok(nv) = nr.json::<Value>().await {
                if let Some(nt) = nv
                    .get("notaryToken")
                    .or_else(|| nv.get("notary_token"))
                    .and_then(Value::as_str)
                {
                    if !nt.trim().is_empty() {
                        notary = nt.trim().to_string();
                    }
                }
            }
        }

        // 2. Open WebSocket to wss://hatch.metaaivm.com/v1/noise
        let mut ws_url = url::Url::parse(MUSE_GATEWAY_WS).map_err(|e| e.to_string())?;
        {
            let mut pairs = ws_url.query_pairs_mut();
            pairs.append_pair("vm_id", &vm_id);
            pairs.append_pair("auth_token", &auth_token);
            if !notary.is_empty() {
                pairs.append_pair("notary_token", &notary);
            }
            pairs.append_pair("app_id", APP_ID);
            pairs.append_pair("request_id", &uuid::Uuid::new_v4().to_string());
        }

        let (mut ws, _resp) = timeout(Duration::from_secs(20), connect_async(ws_url.as_str()))
            .await
            .map_err(|_| "Hết thời gian mở kết nối WebSocket tới Muse Gateway.".to_string())?
            .map_err(|e| format!("Mở WebSocket tới Muse thất bại: {e}"))?;

        // 3. Noise_XX_25519_AESGCM_SHA256 handshake
        let mut rand32 = [0u8; 32];
        rand::rngs::OsRng.fill_bytes(&mut rand32);
        let payload1 = field_bytes(1, &rand32);
        let (initiator, msg1) = NoiseInitiator::start(&payload1)?;

        ws.send(Message::Binary(msg1.into()))
            .await
            .map_err(|e| format!("Gửi Noise msg1 thất bại: {e}"))?;

        let msg2 = timeout(Duration::from_secs(20), async {
            while let Some(item) = ws.next().await {
                match item {
                    Ok(Message::Binary(b)) => return Ok(b.to_vec()),
                    Ok(Message::Ping(p)) => {
                        let _ = ws.send(Message::Pong(p)).await;
                    }
                    Ok(Message::Close(_)) => return Err("Server đóng kết nối trong khi bắt tay Noise.".to_string()),
                    Err(e) => return Err(format!("Lỗi đọc Noise msg2: {e}")),
                    _ => {}
                }
            }
            Err("WebSocket kết thúc trước khi nhận Noise msg2.".to_string())
        })
        .await
        .map_err(|_| "Timeout chờ Noise msg2 từ Muse Gateway.".to_string())??;

        let (payload2, msg3, tx) = initiator.finish(&msg2)?;
        if is_server_challenge(&payload2) {
            return Err("CHECKPOINT: Muse yêu cầu xác minh thêm (Noise challenge).".to_string());
        }
        ws.send(Message::Binary(msg3.into()))
            .await
            .map_err(|e| format!("Gửi Noise msg3 thất bại: {e}"))?;

        Ok((
            Self {
                ws,
                tx,
                next_stream_id: 1,
            },
            sess,
        ))
    }

    /// Executes one HTTP-over-Protobuf request over the encrypted Noise tunnel.
    pub async fn request(
        &mut self,
        method: &str,
        path: &str,
        body: Option<&Value>,
        timeout_secs: u64,
    ) -> Result<TunnelHttpResponse, String> {
        let sid = self.next_stream_id;
        self.next_stream_id += 1;

        let body_bytes = match body {
            Some(v) => serde_json::to_vec(v).map_err(|e| e.to_string())?,
            None => Vec::new(),
        };
        let mut hdrs: Vec<(&str, &str)> = vec![("x-app-id", APP_ID), ("accept-encoding", "identity")];
        if !body_bytes.is_empty() {
            hdrs.push(("content-type", "application/json"));
        }

        let env = encode_http_request_envelope(SERVICE_DAEMON, sid, method, path, &hdrs, &body_bytes);
        let cid = rand::rngs::OsRng.next_u64() & ((1u64 << 63) - 1);
        for chunk in split_transport_chunks(cid, &env) {
            let ct = self.tx.send.encrypt(&[], &chunk)?;
            self.ws
                .send(Message::Binary(ct.into()))
                .await
                .map_err(|e| format!("Gửi frame Noise thất bại: {e}"))?;
        }

        let mut status = 0u16;
        let mut resp_headers: Vec<(String, String)> = Vec::new();
        let mut resp_body: Vec<u8> = Vec::new();
        let mut assembling: HashMap<u64, (usize, HashMap<usize, Vec<u8>>)> = HashMap::new();

        timeout(Duration::from_secs(timeout_secs), async {
            while let Some(item) = self.ws.next().await {
                let raw = match item {
                    Ok(Message::Binary(b)) => b.to_vec(),
                    Ok(Message::Ping(p)) => {
                        let _ = self.ws.send(Message::Pong(p)).await;
                        continue;
                    }
                    Ok(Message::Close(_)) => {
                        if status != 0 {
                            break;
                        }
                        return Err("Muse tunnel bị đóng giữa chừng.".to_string());
                    }
                    Err(e) => return Err(format!("Lỗi đọc frame từ Muse tunnel: {e}")),
                    _ => continue,
                };

                let pt = self.tx.recv.decrypt(&[], &raw)?;
                let outer = decode_fields(&pt)?;
                let rcid = get_num(&outer, 1, 0);
                let idx = get_num(&outer, 2, 0) as usize;
                let total = get_num(&outer, 3, 1).max(1) as usize;
                let part = get_bytes(&outer, 4).unwrap_or(&[]).to_vec();

                let whole = if total == 1 {
                    part
                } else {
                    let entry = assembling.entry(rcid).or_insert_with(|| (total, HashMap::new()));
                    entry.1.insert(idx, part);
                    if entry.1.len() < entry.0 {
                        continue;
                    }
                    let (t, parts) = assembling.remove(&rcid).unwrap();
                    let mut joined = Vec::new();
                    for i in 0..t {
                        if let Some(p) = parts.get(&i) {
                            joined.extend_from_slice(p);
                        }
                    }
                    joined
                };

                let sr = decode_fields(&whole)?;
                let Some(inner) = get_bytes(&sr, 1) else {
                    continue;
                };
                let frame = decode_fields(inner)?;
                let f_sid = get_num(&frame, 1, 0);
                if f_sid != sid {
                    continue;
                }

                let mut end = false;
                if let Some(head) = get_bytes(&frame, 3) {
                    let r = decode_fields(head)?;
                    status = get_num(&r, 1, 200) as u16;
                    if let Some(hdr_vals) = r.get(&2) {
                        for hv in hdr_vals {
                            if let super::proto::FieldValue::Bytes(hb) = hv {
                                if let Ok(hf) = decode_fields(hb) {
                                    resp_headers.push((get_str(&hf, 1), get_str(&hf, 2)));
                                }
                            }
                        }
                    }
                    if let Some(d) = get_bytes(&r, 3) {
                        resp_body.extend_from_slice(d);
                    }
                    end = get_num(&r, 4, 0) == 1;
                } else if let Some(body_part) = get_bytes(&frame, 4) {
                    let b = decode_fields(body_part)?;
                    if let Some(d) = get_bytes(&b, 1) {
                        resp_body.extend_from_slice(d);
                    }
                    end = get_num(&b, 2, 0) == 1;
                } else if let Some(rst) = get_bytes(&frame, 5) {
                    let r = decode_fields(rst)?;
                    return Err(format!(
                        "Muse stream reset (code={}): {}",
                        get_num(&r, 1, 0),
                        get_str(&r, 2)
                    ));
                }

                if end {
                    break;
                }
            }
            Ok(())
        })
        .await
        .map_err(|_| format!("Timeout ({timeout_secs}s) khi gọi `{method} {path}` qua Muse tunnel."))??;

        Ok(TunnelHttpResponse {
            status,
            headers: resp_headers,
            body: resp_body,
        })
    }

    pub async fn chat_stream(
        &mut self,
        session_id: &str,
        prompt: &str,
        timeout_secs: u64,
    ) -> Result<TunnelHttpResponse, String> {
        let body = json!({
            "items": [{ "type": "text", "text": prompt }],
            "node_id": "amdplus-muse",
            "capabilities": CHAT_CAPABILITIES,
            "session_id": session_id,
            "timezone": "UTC"
        });
        self.request("POST", "/chat/stream", Some(&body), timeout_secs).await
    }

    pub async fn chat_history(&mut self, session_id: &str) -> Result<Value, String> {
        let path = format!(
            "/chat/history?session_id={}&limit=200",
            urlencoding::encode(session_id)
        );
        let resp = self.request("GET", &path, None, 30).await?;
        serde_json::from_slice(&resp.body)
            .map_err(|e| format!("Parse /chat/history JSON thất bại (HTTP {}): {e}", resp.status))
    }

    pub async fn session_list(&mut self, limit: u32) -> Result<Value, String> {
        let path = format!("/api/session/list?limit={}", limit.clamp(1, 100));
        let resp = self.request("GET", &path, None, 30).await?;
        serde_json::from_slice(&resp.body)
            .map_err(|e| format!("Parse /api/session/list JSON thất bại (HTTP {}): {e}", resp.status))
    }

    pub async fn fs_raw_get(&mut self, remote_path: &str) -> Result<Vec<u8>, String> {
        let cleaned = normalize_workspace_path(remote_path);
        let rel = cleaned.trim_start_matches('/');
        let encoded = rel
            .split('/')
            .filter(|s| !s.is_empty())
            .map(|seg| urlencoding::encode(seg).into_owned())
            .collect::<Vec<_>>()
            .join("/");
        if encoded.is_empty() {
            return Err("Đường dẫn tệp Muse rỗng.".to_string());
        }
        let resp = self
            .request("GET", &format!("/fs/raw/{encoded}"), None, 90)
            .await?;
        if resp.status < 400 && !resp.body.is_empty() {
            return Ok(resp.body);
        }
        // Fallback sang /media/raw/ nếu VM phục vụ media qua đường dẫn này
        let resp2 = self
            .request("GET", &format!("/media/raw/{encoded}"), None, 90)
            .await?;
        if resp2.status < 400 && !resp2.body.is_empty() {
            return Ok(resp2.body);
        }
        Err(format!(
            "Không tải được tệp `{cleaned}` (fs/raw HTTP {}, media/raw HTTP {})",
            resp.status, resp2.status
        ))
    }

    pub async fn fs_list(&mut self, dir: &str) -> Result<Value, String> {
        let resp = self
            .request("POST", "/fs/list", Some(&json!({ "path": dir })), 30)
            .await?;
        serde_json::from_slice(&resp.body)
            .map_err(|e| format!("Parse /fs/list thất bại (HTTP {}): {e}", resp.status))
    }

    pub async fn fs_write_chunked(&mut self, remote_path: &str, bytes: &[u8]) -> Result<(), String> {
        use base64::Engine;
        const CHUNK_SIZE: usize = 256 * 1024;
        if bytes.is_empty() {
            let resp = self
                .request(
                    "POST",
                    "/fs/write",
                    Some(&json!({ "path": remote_path, "content_base64": "", "append": false })),
                    30,
                )
                .await?;
            if resp.status >= 400 {
                return Err(format!("POST /fs/write `{remote_path}` trả HTTP {}", resp.status));
            }
            return Ok(());
        }
        for (idx, chunk) in bytes.chunks(CHUNK_SIZE).enumerate() {
            let b64 = base64::engine::general_purpose::STANDARD.encode(chunk);
            let resp = self
                .request(
                    "POST",
                    "/fs/write",
                    Some(&json!({
                        "path": remote_path,
                        "content_base64": b64,
                        "append": idx > 0
                    })),
                    30,
                )
                .await?;
            if resp.status >= 400 {
                return Err(format!(
                    "POST /fs/write chunk {idx} `{remote_path}` trả HTTP {}",
                    resp.status
                ));
            }
        }
        Ok(())
    }

    pub async fn fs_delete(&mut self, remote_path: &str) -> Result<(), String> {
        let resp = self
            .request("POST", "/fs/delete", Some(&json!({ "path": remote_path })), 20)
            .await?;
        if resp.status >= 400 && resp.status != 404 {
            return Err(format!("POST /fs/delete `{remote_path}` trả HTTP {}", resp.status));
        }
        Ok(())
    }
}

/// Chuẩn hóa đường dẫn tệp trên VM Muse (`sandbox://...`, `/fs/raw/...`, `/media/raw/...` -> `/workspace/...`).
pub fn normalize_workspace_path(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    if let Some((_, after)) = s.rsplit_once("sandbox://") {
        s = after.to_string();
    }
    if let Some((before_q, _)) = s.split_once('?') {
        s = before_q.to_string();
    }
    for prefix in ["/fs/raw/", "/media/raw/", "fs/raw/", "media/raw/"] {
        if let Some((_, after)) = s.split_once(prefix) {
            s = after.to_string();
        }
    }
    if let Ok(decoded) = urlencoding::decode(&s) {
        s = decoded.into_owned();
    }
    let trimmed = s.trim_start_matches('/');
    if trimmed.is_empty() {
        String::new()
    } else {
        format!("/{trimmed}")
    }
}
