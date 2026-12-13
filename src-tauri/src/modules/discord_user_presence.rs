//! Discord User Token Gateway Rich Presence Client (Rust native via tokio-tungstenite).
//! Kết nối trực tiếp tới Discord Gateway (`wss://gateway.discord.gg/?v=10&encoding=json`)
//! bằng User Token cục bộ của người dùng để gắn trạng thái hoạt động trực tiếp lên Profile Discord.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::oneshot;
use tokio_tungstenite::tungstenite::{protocol::WebSocketConfig, Message};

const DISCORD_GATEWAY_URL: &str = "wss://gateway.discord.gg/?v=10&encoding=json";
/// Public Discord RPC Application ID used to proxy external artwork (`mp:external/...`)
/// while `activities[0].name` overrides the displayed app name to "Antigravity".
const DEFAULT_DISCORD_APP_ID: &str = "383226320970055681";
const DEFAULT_ANTIGRAVITY_ICON_URLS: &[&str] = &[
    "https://raw.githubusercontent.com/YashjitPal/BetterGravity/main/community/plugins/gemini-app/assets/antigravity-mark.png",
    "https://antigravity.google/assets/image/antigravity-logo.png",
];

static EXTERNAL_ASSET_CACHE: LazyLock<Mutex<HashMap<String, String>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Debug, Deserialize)]
struct GatewayEnvelope {
    op: u64,
    #[serde(default)]
    s: Option<u64>,
    #[serde(default)]
    t: Option<String>,
    #[serde(default)]
    d: Option<GatewayDispatchData>,
}

#[derive(Debug, Default, Deserialize)]
struct GatewayDispatchData {
    #[serde(default)]
    heartbeat_interval: Option<u64>,
    #[serde(default)]
    user: Option<GatewayReadyUser>,
}

#[derive(Debug, Default, Deserialize)]
struct GatewayReadyUser {
    #[serde(default)]
    username: Option<String>,
    #[serde(default)]
    global_name: Option<String>,
    #[serde(default)]
    id: Option<String>,
}

fn build_discord_tls_connector() -> Result<tokio_tungstenite::Connector, String> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let mut root_store = rustls::RootCertStore::empty();
    let native = rustls_native_certs::load_native_certs();
    for cert in native.certs {
        let _ = root_store.add(cert);
    }
    let tls_config = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .map_err(|e| format!("Lỗi khởi tạo TLS version: {e}"))?
    .with_root_certificates(root_store)
    .with_no_client_auth();
    Ok(tokio_tungstenite::Connector::Rustls(Arc::new(tls_config)))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordPresenceConfig {
    pub user_token: String,
    pub activity_name: String,
    pub details: String,
    pub state: String,
    /// 0 = Playing, 2 = Listening, 3 = Watching, 5 = Competing
    pub activity_type: u8,
    /// "online" | "idle" | "dnd"
    pub online_status: String,
    pub auto_connect: bool,
    #[serde(default)]
    pub application_id: Option<String>,
    #[serde(default)]
    pub large_image_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordPresenceStatus {
    pub connected: bool,
    pub connecting: bool,
    pub username: Option<String>,
    pub global_name: Option<String>,
    pub user_id: Option<String>,
    pub activity_name: Option<String>,
    pub details: Option<String>,
    pub state: Option<String>,
    pub online_status: Option<String>,
    pub error: Option<String>,
}

impl Default for DiscordPresenceStatus {
    fn default() -> Self {
        Self {
            connected: false,
            connecting: false,
            username: None,
            global_name: None,
            user_id: None,
            activity_name: None,
            details: None,
            state: None,
            online_status: None,
            error: None,
        }
    }
}

struct ActiveGateway {
    shutdown_tx: Option<oneshot::Sender<()>>,
    status: DiscordPresenceStatus,
}

static GATEWAY_STATE: LazyLock<Mutex<ActiveGateway>> = LazyLock::new(|| {
    Mutex::new(ActiveGateway {
        shutdown_tx: None,
        status: DiscordPresenceStatus::default(),
    })
});

pub fn get_status() -> DiscordPresenceStatus {
    GATEWAY_STATE
        .lock()
        .map(|g| g.status.clone())
        .unwrap_or_default()
}

pub async fn disconnect() -> DiscordPresenceStatus {
    let tx = {
        if let Ok(mut g) = GATEWAY_STATE.lock() {
            g.status = DiscordPresenceStatus::default();
            g.shutdown_tx.take()
        } else {
            None
        }
    };
    if let Some(sender) = tx {
        let _ = sender.send(());
    }
    get_status()
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn resolve_app_id(cfg: &DiscordPresenceConfig) -> String {
    cfg.application_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit()))
        .unwrap_or(DEFAULT_DISCORD_APP_ID)
        .to_string()
}

async fn resolve_external_asset(
    user_token: &str,
    app_id: &str,
    custom_url: Option<&str>,
) -> Option<String> {
    let mut candidates: Vec<String> = Vec::new();
    if let Some(raw) = custom_url.map(str::trim).filter(|s| !s.is_empty()) {
        if raw.starts_with("mp:") || !raw.starts_with("http") {
            return Some(raw.to_string());
        }
        candidates.push(raw.to_string());
    }
    for url in DEFAULT_ANTIGRAVITY_ICON_URLS {
        if !candidates.iter().any(|c| c == url) {
            candidates.push((*url).to_string());
        }
    }

    for url in &candidates {
        let cache_key = format!("{app_id}|{url}");
        if let Ok(guard) = EXTERNAL_ASSET_CACHE.lock() {
            if let Some(hit) = guard.get(&cache_key) {
                return Some(hit.clone());
            }
        }
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .ok()?;
    let endpoint = format!("https://discord.com/api/v9/applications/{app_id}/external-assets");

    for url in candidates {
        let resp = client
            .post(&endpoint)
            .header("Authorization", user_token)
            .header("Content-Type", "application/json")
            .json(&json!({ "urls": [url] }))
            .send()
            .await;

        let Ok(resp) = resp else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(body) = resp.json::<Value>().await else {
            continue;
        };
        let ext_path = body
            .as_array()
            .and_then(|arr| arr.first())
            .and_then(|item| item.get("external_asset_path"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty());

        if let Some(path) = ext_path {
            let asset = if path.starts_with("mp:") {
                path.to_string()
            } else {
                format!("mp:{path}")
            };
            let cache_key = format!("{app_id}|{url}");
            if let Ok(mut guard) = EXTERNAL_ASSET_CACHE.lock() {
                guard.insert(cache_key, asset.clone());
            }
            return Some(asset);
        }
    }

    None
}

fn build_presence_payload(
    cfg: &DiscordPresenceConfig,
    started_ms: u64,
    app_id: &str,
    large_image: Option<&str>,
) -> Value {
    let name = if cfg.activity_name.trim().is_empty() {
        "Antigravity"
    } else {
        cfg.activity_name.trim()
    };
    let status = match cfg.online_status.trim().to_ascii_lowercase().as_str() {
        "idle" => "idle",
        "dnd" => "dnd",
        _ => "online",
    };
    let mut act = json!({
        "name": name,
        "type": cfg.activity_type,
        "application_id": app_id,
        "timestamps": { "start": started_ms }
    });
    if let Some(obj) = act.as_object_mut() {
        if !cfg.details.trim().is_empty() {
            obj.insert("details".to_string(), json!(cfg.details.trim()));
        }
        if !cfg.state.trim().is_empty() {
            obj.insert("state".to_string(), json!(cfg.state.trim()));
        }
        if let Some(img) = large_image.map(str::trim).filter(|s| !s.is_empty()) {
            obj.insert(
                "assets".to_string(),
                json!({
                    "large_image": img,
                    "large_text": name
                }),
            );
        }
    }
    json!({
        "since": started_ms,
        "activities": [act],
        "status": status,
        "afk": false
    })
}

pub async fn connect(cfg: DiscordPresenceConfig) -> Result<DiscordPresenceStatus, String> {
    let clean_token = cfg
        .user_token
        .trim()
        .trim_matches('"')
        .trim_matches('\'')
        .to_string();
    if clean_token.is_empty() {
        return Err("Vui lòng nhập Discord User Token trước khi kết nối.".to_string());
    }

    // Stop any previous connection cleanly
    disconnect().await;

    let (ready_tx, ready_rx) = oneshot::channel::<Result<DiscordPresenceStatus, String>>();
    let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();

    let initial_status = DiscordPresenceStatus {
        connected: false,
        connecting: true,
        activity_name: Some(cfg.activity_name.clone()),
        details: Some(cfg.details.clone()),
        state: Some(cfg.state.clone()),
        online_status: Some(cfg.online_status.clone()),
        ..Default::default()
    };

    if let Ok(mut g) = GATEWAY_STATE.lock() {
        g.shutdown_tx = Some(shutdown_tx);
        g.status = initial_status;
    }

    let mut cfg_for_task = cfg.clone();
    cfg_for_task.user_token = clean_token;

    tokio::spawn(async move {
        let mut ready_notifier = Some(ready_tx);
        let notify_err = |notifier: &mut Option<oneshot::Sender<Result<DiscordPresenceStatus, String>>>,
                          msg: String| {
            if let Ok(mut g) = GATEWAY_STATE.lock() {
                g.status.connected = false;
                g.status.connecting = false;
                g.status.error = Some(msg.clone());
            }
            if let Some(tx) = notifier.take() {
                let _ = tx.send(Err(msg));
            }
        };

        let app_id = resolve_app_id(&cfg_for_task);
        let resolved_large_image = resolve_external_asset(
            &cfg_for_task.user_token,
            &app_id,
            cfg_for_task.large_image_url.as_deref(),
        )
        .await;

        let connector = match build_discord_tls_connector() {
            Ok(c) => c,
            Err(e) => {
                notify_err(&mut ready_notifier, e);
                return;
            }
        };

        // Remove tungstenite's default 16 MiB frame / 64 MiB message limit so large
        // Discord accounts (READY payloads > 20 MiB) never hit Space limit exceeded.
        let ws_config = WebSocketConfig::default()
            .max_message_size(None)
            .max_frame_size(None);

        let ws_res = tokio::time::timeout(
            Duration::from_secs(15),
            tokio_tungstenite::connect_async_tls_with_config(
                DISCORD_GATEWAY_URL,
                Some(ws_config),
                false,
                Some(connector),
            ),
        )
        .await;

        let (mut ws_stream, _) = match ws_res {
            Ok(Ok(pair)) => pair,
            Ok(Err(e)) => {
                notify_err(&mut ready_notifier, format!("Không kết nối được Discord Gateway: {e}"));
                return;
            }
            Err(_) => {
                notify_err(&mut ready_notifier, "Hết thời gian kết nối Discord Gateway.".to_string());
                return;
            }
        };

        // 1. Wait for op: 10 Hello
        let mut heartbeat_ms: u64 = 41250;
        let hello_ok = tokio::time::timeout(Duration::from_secs(10), async {
            while let Some(Ok(msg)) = ws_stream.next().await {
                if let Message::Text(txt) = msg {
                    if let Ok(env) = serde_json::from_str::<GatewayEnvelope>(&txt) {
                        if env.op == 10 {
                            if let Some(hb) = env.d.and_then(|d| d.heartbeat_interval) {
                                heartbeat_ms = hb.max(5000);
                            }
                            return true;
                        }
                    }
                }
            }
            false
        })
        .await
        .unwrap_or(false);

        if !hello_ok {
            notify_err(
                &mut ready_notifier,
                "Không nhận được gói Hello từ Discord Gateway.".to_string(),
            );
            return;
        }

        // 2. Send op: 2 Identify with User Token + Rich Presence
        let started_ms = now_epoch_ms();
        let presence = build_presence_payload(
            &cfg_for_task,
            started_ms,
            &app_id,
            resolved_large_image.as_deref(),
        );
        let identify = json!({
            "op": 2,
            "d": {
                "token": cfg_for_task.user_token,
                "capabilities": 16381,
                "properties": {
                    "os": std::env::consts::OS,
                    "browser": "Chrome",
                    "device": ""
                },
                "presence": presence,
                "compress": false
            }
        });

        if let Err(e) = ws_stream.send(Message::Text(identify.to_string().into())).await {
            notify_err(&mut ready_notifier, format!("Lỗi gửi Identify lên Discord: {e}"));
            return;
        }

        let mut seq: Option<u64> = None;
        let mut hb_interval = tokio::time::interval(Duration::from_millis(heartbeat_ms));
        hb_interval.tick().await; // consume immediate first tick

        loop {
            tokio::select! {
                _ = &mut shutdown_rx => {
                    let _ = ws_stream.close(None).await;
                    break;
                }
                _ = hb_interval.tick() => {
                    let hb = json!({ "op": 1, "d": seq });
                    if ws_stream.send(Message::Text(hb.to_string().into())).await.is_err() {
                        break;
                    }
                }
                incoming = ws_stream.next() => {
                    match incoming {
                        Some(Ok(Message::Text(txt))) => {
                            let Ok(env) = serde_json::from_str::<GatewayEnvelope>(&txt) else { continue };
                            if let Some(s) = env.s {
                                seq = Some(s);
                            }
                            let op = env.op;
                            if op == 1 {
                                let hb = json!({ "op": 1, "d": seq });
                                let _ = ws_stream.send(Message::Text(hb.to_string().into())).await;
                            } else if op == 9 {
                                notify_err(
                                    &mut ready_notifier,
                                    "Token User Discord không hợp lệ hoặc đã hết hạn (Invalid Session).".to_string(),
                                );
                                break;
                            } else if op == 0 {
                                let event_name = env.t.as_deref().unwrap_or("");
                                if event_name == "READY" {
                                    let user = env.d.and_then(|d| d.user);
                                    let username = user.as_ref().and_then(|u| u.username.clone());
                                    let global_name = user.as_ref().and_then(|u| u.global_name.clone());
                                    let user_id = user.as_ref().and_then(|u| u.id.clone());

                                    // Also push explicit op: 3 presence update right after READY
                                    let upd = json!({
                                        "op": 3,
                                        "d": build_presence_payload(
                                            &cfg_for_task,
                                            started_ms,
                                            &app_id,
                                            resolved_large_image.as_deref(),
                                        )
                                    });
                                    let _ = ws_stream.send(Message::Text(upd.to_string().into())).await;

                                    let ready_status = DiscordPresenceStatus {
                                        connected: true,
                                        connecting: false,
                                        username,
                                        global_name,
                                        user_id,
                                        activity_name: Some(cfg_for_task.activity_name.clone()),
                                        details: Some(cfg_for_task.details.clone()),
                                        state: Some(cfg_for_task.state.clone()),
                                        online_status: Some(cfg_for_task.online_status.clone()),
                                        error: None,
                                    };
                                    if let Ok(mut g) = GATEWAY_STATE.lock() {
                                        g.status = ready_status.clone();
                                    }
                                    if let Some(tx) = ready_notifier.take() {
                                        let _ = tx.send(Ok(ready_status));
                                    }
                                }
                            }
                        }
                        Some(Ok(Message::Close(frame))) => {
                            let reason = frame
                                .as_ref()
                                .map(|f| format!("Code {}: {}", f.code, f.reason))
                                .unwrap_or_else(|| "Đóng kết nối".to_string());
                            notify_err(
                                &mut ready_notifier,
                                format!("Discord Gateway đã ngắt kết nối ({reason}). Kiểm tra lại User Token."),
                            );
                            break;
                        }
                        Some(Err(e)) => {
                            notify_err(&mut ready_notifier, format!("Lỗi WebSocket Discord: {e}"));
                            break;
                        }
                        None => {
                            notify_err(&mut ready_notifier, "Mất kết nối tới Discord Gateway.".to_string());
                            break;
                        }
                        _ => {}
                    }
                }
            }
        }

        if let Ok(mut g) = GATEWAY_STATE.lock() {
            g.status.connected = false;
            g.status.connecting = false;
            g.shutdown_tx = None;
        }
    });

    match tokio::time::timeout(Duration::from_secs(25), ready_rx).await {
        Ok(Ok(Ok(st))) => Ok(st),
        Ok(Ok(Err(err))) => Err(err),
        Ok(Err(_)) => Err("Kết nối Discord Gateway bị hủy trước khi xác thực.".to_string()),
        Err(_) => Err("Hết thời gian chờ xác thực từ Discord Gateway (kiểm tra mạng hoặc User Token).".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_large_21mb_ready_payload_without_full_dom() {
        let padding = "x".repeat(21 * 1024 * 1024);
        let payload = format!(
            r#"{{"op":0,"s":1,"t":"READY","d":{{"guilds":["{padding}"],"user":{{"id":"12345","username":"antigravity_dev","global_name":"Antigravity Dev"}}}}}}"#
        );
        assert!(payload.len() > 21_075_373);
        let env: GatewayEnvelope = serde_json::from_str(&payload).expect("should parse >21MB READY");
        assert_eq!(env.op, 0);
        assert_eq!(env.t.as_deref(), Some("READY"));
        let user = env.d.and_then(|d| d.user).expect("user present");
        assert_eq!(user.id.as_deref(), Some("12345"));
        assert_eq!(user.username.as_deref(), Some("antigravity_dev"));
        assert_eq!(user.global_name.as_deref(), Some("Antigravity Dev"));
    }

    #[test]
    fn presence_payload_includes_application_id_and_antigravity_icon() {
        let cfg = DiscordPresenceConfig {
            user_token: "tok".to_string(),
            activity_name: "Antigravity".to_string(),
            details: "Đang lập trình cùng AI".to_string(),
            state: "AMD+ Workspace".to_string(),
            activity_type: 0,
            online_status: "online".to_string(),
            auto_connect: true,
            application_id: None,
            large_image_url: None,
        };
        let payload = build_presence_payload(
            &cfg,
            1_700_000_000_000,
            DEFAULT_DISCORD_APP_ID,
            Some("mp:external/abc/https/raw.githubusercontent.com/icon.png"),
        );
        let act = &payload["activities"][0];
        assert_eq!(act["name"], "Antigravity");
        assert_eq!(act["application_id"], DEFAULT_DISCORD_APP_ID);
        assert_eq!(
            act["assets"]["large_image"],
            "mp:external/abc/https/raw.githubusercontent.com/icon.png"
        );
        assert_eq!(act["assets"]["large_text"], "Antigravity");
    }
}
