//! Native Built-in Free Claude Proxy Server (100% nhúng sẵn trong AMD+).
//!
//! Thay thế hoàn toàn việc cài đặt ngoài `uv` / Python / `fcc-server`:
//! - Chạy trực tiếp trên `axum` + `reqwest` bên trong tiến trình AMD+.
//! - Đọc cấu hình động từ `~/.fcc/.env` (API keys của 61 provider, `BIG_MODEL`, `MIDDLE_MODEL`,
//!   `SMALL_MODEL`, `FALLBACK_MODELS`, `REASONING_EFFORT`, `HOST`, `PORT`, `FCC_PROXY_API_KEY`).
//! - Hỗ trợ đầy đủ Anthropic Messages API (`/v1/messages`, `/v1/messages/count_tokens` — cả JSON & SSE),
//!   OpenAI Chat Completions (`/v1/chat/completions`), `/v1/models` và `/health`.

use std::collections::{BTreeMap, VecDeque};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use futures_util::StreamExt;
use serde_json::{json, Value};
use tokio::sync::oneshot;

use super::free_claude;

struct BuiltInServerHandle {
    shutdown_tx: Option<oneshot::Sender<()>>,
    bind_addr: String,
    running: bool,
}

static SERVER_STATE: LazyLock<Mutex<BuiltInServerHandle>> = LazyLock::new(|| {
    Mutex::new(BuiltInServerHandle {
        shutdown_tx: None,
        bind_addr: "127.0.0.1:8082".to_string(),
        running: false,
    })
});

static SERVER_LOGS: LazyLock<Mutex<VecDeque<String>>> =
    LazyLock::new(|| Mutex::new(VecDeque::with_capacity(100)));

static KEY_ROTATOR: AtomicUsize = AtomicUsize::new(0);

#[derive(Clone)]
struct AppRouterState {
    http: reqwest::Client,
}

fn push_log(msg: impl Into<String>) {
    let ts = Utc::now().format("%H:%M:%S");
    let line = format!("[{ts}] {}", msg.into());
    if let Ok(mut logs) = SERVER_LOGS.lock() {
        if logs.len() >= 100 {
            logs.pop_front();
        }
        logs.push_back(line);
    }
}

pub fn is_built_in_running() -> bool {
    SERVER_STATE.lock().map(|s| s.running).unwrap_or(false)
}

pub fn built_in_bind_addr() -> String {
    SERVER_STATE
        .lock()
        .map(|s| s.bind_addr.clone())
        .unwrap_or_else(|_| "127.0.0.1:8082".to_string())
}

pub fn get_server_logs() -> Vec<String> {
    SERVER_LOGS
        .lock()
        .map(|logs| logs.iter().cloned().collect())
        .unwrap_or_default()
}

pub async fn start_built_in_server() -> Result<String, String> {
    if is_built_in_running() {
        return Ok(format!("http://{}", built_in_bind_addr()));
    }

    let env_map = free_claude::load_current_env_map();
    let host = env_map
        .get("HOST")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("127.0.0.1");
    let port: u16 = env_map
        .get("PORT")
        .and_then(|s| s.trim().parse::<u16>().ok())
        .unwrap_or(8082);
    let bind_str = format!("{host}:{port}");
    let addr: SocketAddr = bind_str
        .parse()
        .map_err(|e| format!("Địa chỉ HOST:PORT không hợp lệ (`{bind_str}`): {e}"))?;

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("Không thể mở cổng {bind_str} (có thể đang được dùng): {e}"))?;

    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("Không khởi tạo được HTTP client: {e}"))?;

    let state = AppRouterState { http };
    let app = Router::new()
        .route("/health", get(handle_health))
        .route("/v1/models", get(handle_models))
        .route("/models", get(handle_models))
        .route("/v1/messages", post(handle_anthropic_messages))
        .route("/v1/messages/count_tokens", post(handle_count_tokens))
        .route("/v1/chat/completions", post(handle_openai_chat))
        .route("/v1/responses", post(handle_openai_responses))
        .with_state(state);

    let (tx, rx) = oneshot::channel::<()>();
    {
        let mut guard = SERVER_STATE
            .lock()
            .map_err(|_| "Không khóa được trạng thái server.".to_string())?;
        guard.shutdown_tx = Some(tx);
        guard.bind_addr = bind_str.clone();
        guard.running = true;
    }

    push_log(format!("Free Claude Server nội bộ đang chạy tại http://{bind_str}"));

    let bind_for_task = bind_str.clone();
    tokio::spawn(async move {
        let server = axum::serve(listener, app).with_graceful_shutdown(async move {
            let _ = rx.await;
        });
        if let Err(err) = server.await {
            push_log(format!("Lỗi server ({bind_for_task}): {err}"));
        }
        if let Ok(mut guard) = SERVER_STATE.lock() {
            guard.running = false;
            guard.shutdown_tx = None;
        }
        push_log("Free Claude Server nội bộ đã dừng.");
    });

    Ok(format!("http://{bind_str}"))
}

pub async fn stop_built_in_server() -> Result<(), String> {
    let tx = {
        let mut guard = SERVER_STATE
            .lock()
            .map_err(|_| "Không khóa được trạng thái server.".to_string())?;
        guard.running = false;
        guard.shutdown_tx.take()
    };
    if let Some(sender) = tx {
        let _ = sender.send(());
        push_log("Đã gửi tín hiệu dừng Free Claude Server nội bộ.");
    }
    Ok(())
}

fn verify_local_auth(headers: &HeaderMap, env_map: &BTreeMap<String, String>) -> bool {
    let expected = env_map
        .get("FCC_PROXY_API_KEY")
        .or_else(|| env_map.get("PROXY_API_KEY"))
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    let Some(secret) = expected else {
        return true;
    };
    if let Some(val) = headers.get("x-api-key").and_then(|v| v.to_str().ok()) {
        if val.trim() == secret {
            return true;
        }
    }
    if let Some(val) = headers.get("authorization").and_then(|v| v.to_str().ok()) {
        let stripped = val.trim().strip_prefix("Bearer ").unwrap_or(val.trim());
        if stripped.trim() == secret {
            return true;
        }
    }
    false
}

struct ProviderEndpoint {
    id: &'static str,
    env_key: &'static str,
    base_url_env: Option<&'static str>,
    default_base_url: &'static str,
    default_model: &'static str,
}

const KNOWN_PROVIDERS: &[ProviderEndpoint] = &[
    ProviderEndpoint {
        id: "nvidia_nim",
        env_key: "NVIDIA_NIM_API_KEY",
        base_url_env: Some("NVIDIA_NIM_BASE_URL"),
        default_base_url: "https://integrate.api.nvidia.com/v1",
        default_model: "meta/llama-3.3-70b-instruct",
    },
    ProviderEndpoint {
        id: "openrouter",
        env_key: "OPENROUTER_API_KEY",
        base_url_env: Some("OPENROUTER_BASE_URL"),
        default_base_url: "https://openrouter.ai/api/v1",
        default_model: "deepseek/deepseek-r1:free",
    },
    ProviderEndpoint {
        id: "groq",
        env_key: "GROQ_API_KEY",
        base_url_env: Some("GROQ_BASE_URL"),
        default_base_url: "https://api.groq.com/openai/v1",
        default_model: "llama-3.3-70b-versatile",
    },
    ProviderEndpoint {
        id: "cerebras",
        env_key: "CEREBRAS_API_KEY",
        base_url_env: Some("CEREBRAS_BASE_URL"),
        default_base_url: "https://api.cerebras.ai/v1",
        default_model: "llama-3.3-70b",
    },
    ProviderEndpoint {
        id: "gemini",
        env_key: "GEMINI_API_KEY",
        base_url_env: Some("GEMINI_BASE_URL"),
        default_base_url: "https://generativelanguage.googleapis.com/v1beta/openai",
        default_model: "gemini-2.5-flash",
    },
    ProviderEndpoint {
        id: "deepseek",
        env_key: "DEEPSEEK_API_KEY",
        base_url_env: Some("DEEPSEEK_BASE_URL"),
        default_base_url: "https://api.deepseek.com/v1",
        default_model: "deepseek-chat",
    },
    ProviderEndpoint {
        id: "mistral",
        env_key: "MISTRAL_API_KEY",
        base_url_env: Some("MISTRAL_BASE_URL"),
        default_base_url: "https://api.mistral.ai/v1",
        default_model: "mistral-large-latest",
    },
    ProviderEndpoint {
        id: "together",
        env_key: "TOGETHER_API_KEY",
        base_url_env: Some("TOGETHER_BASE_URL"),
        default_base_url: "https://api.together.xyz/v1",
        default_model: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    },
    ProviderEndpoint {
        id: "fireworks",
        env_key: "FIREWORKS_API_KEY",
        base_url_env: Some("FIREWORKS_BASE_URL"),
        default_base_url: "https://api.fireworks.ai/inference/v1",
        default_model: "accounts/fireworks/models/deepseek-v3",
    },
    ProviderEndpoint {
        id: "sambanova",
        env_key: "SAMBANOVA_API_KEY",
        base_url_env: Some("SAMBANOVA_BASE_URL"),
        default_base_url: "https://api.sambanova.ai/v1",
        default_model: "Meta-Llama-3.3-70B-Instruct",
    },
    ProviderEndpoint {
        id: "xai",
        env_key: "XAI_API_KEY",
        base_url_env: Some("XAI_BASE_URL"),
        default_base_url: "https://api.x.ai/v1",
        default_model: "grok-2-latest",
    },
    ProviderEndpoint {
        id: "siliconflow",
        env_key: "SILICONFLOW_API_KEY",
        base_url_env: Some("SILICONFLOW_BASE_URL"),
        default_base_url: "https://api.siliconflow.cn/v1",
        default_model: "deepseek-ai/DeepSeek-V3",
    },
    ProviderEndpoint {
        id: "chutes",
        env_key: "CHUTES_API_KEY",
        base_url_env: Some("CHUTES_BASE_URL"),
        default_base_url: "https://llm.chutes.ai/v1",
        default_model: "deepseek-ai/DeepSeek-V3-0324",
    },
    ProviderEndpoint {
        id: "huggingface",
        env_key: "HUGGINGFACE_API_KEY",
        base_url_env: Some("HUGGINGFACE_BASE_URL"),
        default_base_url: "https://router.huggingface.co/v1",
        default_model: "Qwen/Qwen2.5-Coder-32B-Instruct",
    },
    ProviderEndpoint {
        id: "openai",
        env_key: "OPENAI_API_KEY",
        base_url_env: Some("OPENAI_BASE_URL"),
        default_base_url: "https://api.openai.com/v1",
        default_model: "gpt-4o-mini",
    },
    ProviderEndpoint {
        id: "ollama",
        env_key: "OLLAMA_API_KEY",
        base_url_env: Some("OLLAMA_BASE_URL"),
        default_base_url: "http://127.0.0.1:11434/v1",
        default_model: "qwen2.5-coder:latest",
    },
    ProviderEndpoint {
        id: "lmstudio",
        env_key: "LMSTUDIO_API_KEY",
        base_url_env: Some("LMSTUDIO_BASE_URL"),
        default_base_url: "http://127.0.0.1:1234/v1",
        default_model: "local-model",
    },
    ProviderEndpoint {
        id: "custom",
        env_key: "CUSTOM_API_KEY",
        base_url_env: Some("CUSTOM_BASE_URL"),
        default_base_url: "http://127.0.0.1:8000/v1",
        default_model: "default",
    },
];

fn split_keys(raw: &str) -> Vec<String> {
    raw.split(|c| c == ',' || c == '\n' || c == ';')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

fn pick_key(keys: &[String]) -> Option<String> {
    if keys.is_empty() {
        return None;
    }
    let idx = KEY_ROTATOR.fetch_add(1, Ordering::Relaxed) % keys.len();
    Some(keys[idx].clone())
}

#[derive(Debug, Clone)]
struct ResolvedRoute {
    provider_id: String,
    base_url: String,
    api_keys: Vec<String>,
    model: String,
}

fn resolve_provider_route(
    spec: &str,
    env_map: &BTreeMap<String, String>,
) -> Option<ResolvedRoute> {
    let trimmed = spec.trim();
    if trimmed.is_empty() {
        return None;
    }

    // 1. Explicit "<provider>/<model>" prefix
    if let Some((prefix, rest)) = trimmed.split_once('/') {
        let p_norm = prefix.trim().to_ascii_lowercase().replace('-', "_");
        if let Some(p) = KNOWN_PROVIDERS.iter().find(|p| p.id == p_norm) {
            let base_url = p
                .base_url_env
                .and_then(|k| env_map.get(k))
                .map(|s| s.trim().trim_end_matches('/').to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| p.default_base_url.to_string());
            let keys = env_map
                .get(p.env_key)
                .map(|s| split_keys(s))
                .unwrap_or_default();
            return Some(ResolvedRoute {
                provider_id: p.id.to_string(),
                base_url,
                api_keys: keys,
                model: rest.trim().to_string(),
            });
        }
        // Generic provider prefix via <PREFIX>_API_KEY + <PREFIX>_BASE_URL
        let upper = p_norm.to_ascii_uppercase();
        let key_env = format!("{upper}_API_KEY");
        let url_env = format!("{upper}_BASE_URL");
        if let Some(url) = env_map.get(&url_env).filter(|s| !s.trim().is_empty()) {
            let keys = env_map
                .get(&key_env)
                .map(|s| split_keys(s))
                .unwrap_or_default();
            return Some(ResolvedRoute {
                provider_id: p_norm,
                base_url: url.trim().trim_end_matches('/').to_string(),
                api_keys: keys,
                model: rest.trim().to_string(),
            });
        }
    }

    // 2. Fallback: first configured provider with an API key (or Ollama if OLLAMA_BASE_URL set)
    for p in KNOWN_PROVIDERS {
        let keys = env_map
            .get(p.env_key)
            .map(|s| split_keys(s))
            .unwrap_or_default();
        let has_ollama_url = p.id == "ollama"
            && env_map
                .get("OLLAMA_BASE_URL")
                .is_some_and(|s| !s.trim().is_empty());
        if !keys.is_empty() || has_ollama_url {
            let base_url = p
                .base_url_env
                .and_then(|k| env_map.get(k))
                .map(|s| s.trim().trim_end_matches('/').to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| p.default_base_url.to_string());
            return Some(ResolvedRoute {
                provider_id: p.id.to_string(),
                base_url,
                api_keys: keys,
                model: if trimmed.starts_with("claude-") {
                    p.default_model.to_string()
                } else {
                    trimmed.to_string()
                },
            });
        }
    }

    None
}

fn resolve_candidate_routes(
    requested_model: &str,
    env_map: &BTreeMap<String, String>,
) -> Vec<ResolvedRoute> {
    let mut specs: Vec<String> = Vec::new();
    let low = requested_model.to_ascii_lowercase();

    if low.contains("opus") {
        if let Some(m) = env_map
            .get("MODEL_OPUS")
            .or_else(|| env_map.get("BIG_MODEL"))
            .or_else(|| env_map.get("MODEL"))
            .filter(|s| !s.trim().is_empty())
        {
            specs.push(m.clone());
        }
    } else if low.contains("haiku") {
        if let Some(m) = env_map
            .get("MODEL_HAIKU")
            .or_else(|| env_map.get("SMALL_MODEL"))
            .or_else(|| env_map.get("MODEL"))
            .filter(|s| !s.trim().is_empty())
        {
            specs.push(m.clone());
        }
    } else if low.contains("sonnet") || low.starts_with("claude") {
        if let Some(m) = env_map
            .get("MODEL_SONNET")
            .or_else(|| env_map.get("MIDDLE_MODEL"))
            .or_else(|| env_map.get("MODEL"))
            .or_else(|| env_map.get("BIG_MODEL"))
            .filter(|s| !s.trim().is_empty())
        {
            specs.push(m.clone());
        }
    }

    if specs.is_empty() {
        if let Some(m) = env_map.get("MODEL").filter(|s| !s.trim().is_empty()) {
            specs.push(m.clone());
        } else {
            specs.push(requested_model.to_string());
        }
    }

    if let Some(fb) = env_map.get("FALLBACK_MODELS") {
        for item in fb.split(',').map(str::trim).filter(|s| !s.is_empty()) {
            specs.push(item.to_string());
        }
    }

    // Add tier backups if not already queued
    for key in [
        "MODEL",
        "MODEL_OPUS",
        "MODEL_SONNET",
        "MODEL_HAIKU",
        "BIG_MODEL",
        "MIDDLE_MODEL",
        "SMALL_MODEL",
    ] {
        if let Some(m) = env_map.get(key).filter(|s| !s.trim().is_empty()) {
            if !specs.contains(m) {
                specs.push(m.clone());
            }
        }
    }

    let mut routes = Vec::new();
    for spec in specs {
        if let Some(route) = resolve_provider_route(&spec, env_map) {
            routes.push(route);
        }
    }
    routes
}

async fn handle_health() -> impl IntoResponse {
    Json(json!({
        "status": "ok",
        "engine": "amd-plus-native-fcc",
        "bind": built_in_bind_addr(),
    }))
}

async fn handle_models(headers: HeaderMap) -> Response {
    let env_map = free_claude::load_current_env_map();
    if !verify_local_auth(&headers, &env_map) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": { "message": "Invalid FCC_PROXY_API_KEY" } })),
        )
            .into_response();
    }

    let mut ids: Vec<String> = Vec::new();
    for key in [
        "MODEL",
        "MODEL_OPUS",
        "MODEL_SONNET",
        "MODEL_HAIKU",
        "BIG_MODEL",
        "MIDDLE_MODEL",
        "SMALL_MODEL",
    ] {
        if let Some(v) = env_map.get(key).map(|s| s.trim()).filter(|s| !s.is_empty()) {
            if !ids.contains(&v.to_string()) {
                ids.push(v.to_string());
            }
        }
    }
    if let Some(fb) = env_map.get("FALLBACK_MODELS") {
        for item in fb.split(',').map(str::trim).filter(|s| !s.is_empty()) {
            if !ids.contains(&item.to_string()) {
                ids.push(item.to_string());
            }
        }
    }
    for p in KNOWN_PROVIDERS {
        let has_key = env_map
            .get(p.env_key)
            .is_some_and(|s| !s.trim().is_empty());
        if has_key {
            let full = format!("{}/{}", p.id, p.default_model);
            if !ids.contains(&full) {
                ids.push(full);
            }
        }
    }
    if ids.is_empty() {
        ids.push("claude-sonnet-4-5".to_string());
        ids.push("claude-opus-4-5".to_string());
        ids.push("claude-haiku-4-5".to_string());
    }

    let data: Vec<Value> = ids
        .into_iter()
        .map(|id| {
            json!({
                "id": id,
                "object": "model",
                "owned_by": "amd-plus-fcc"
            })
        })
        .collect();

    Json(json!({ "object": "list", "data": data })).into_response()
}

async fn handle_count_tokens(headers: HeaderMap, Json(body): Json<Value>) -> Response {
    let env_map = free_claude::load_current_env_map();
    if !verify_local_auth(&headers, &env_map) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": { "type": "authentication_error", "message": "Unauthorized" } })),
        )
            .into_response();
    }
    let approx = (body.to_string().len() / 4).max(1);
    Json(json!({ "input_tokens": approx })).into_response()
}

fn anthropic_to_openai_request(body: &Value, target_model: &str, stream: bool) -> Value {
    let mut oai_messages: Vec<Value> = Vec::new();

    // System prompt
    if let Some(sys) = body.get("system") {
        let sys_text = if let Some(s) = sys.as_str() {
            s.to_string()
        } else if let Some(arr) = sys.as_array() {
            arr.iter()
                .filter_map(|blk| blk.get("text").and_then(|t| t.as_str()))
                .collect::<Vec<_>>()
                .join("\n\n")
        } else {
            String::new()
        };
        if !sys_text.trim().is_empty() {
            oai_messages.push(json!({ "role": "system", "content": sys_text }));
        }
    }

    // Conversation messages
    if let Some(msgs) = body.get("messages").and_then(|m| m.as_array()) {
        for msg in msgs {
            let role = msg.get("role").and_then(|r| r.as_str()).unwrap_or("user");
            let content = msg.get("content");
            if let Some(text) = content.and_then(|c| c.as_str()) {
                oai_messages.push(json!({ "role": role, "content": text }));
                continue;
            }
            if let Some(blocks) = content.and_then(|c| c.as_array()) {
                let mut text_parts: Vec<String> = Vec::new();
                let mut tool_calls: Vec<Value> = Vec::new();
                let mut tool_results: Vec<Value> = Vec::new();

                for blk in blocks {
                    let btype = blk.get("type").and_then(|t| t.as_str()).unwrap_or("text");
                    match btype {
                        "text" => {
                            if let Some(t) = blk.get("text").and_then(|v| v.as_str()) {
                                text_parts.push(t.to_string());
                            }
                        }
                        "tool_use" => {
                            let id = blk
                                .get("id")
                                .and_then(|v| v.as_str())
                                .unwrap_or("call_1");
                            let name = blk
                                .get("name")
                                .and_then(|v| v.as_str())
                                .unwrap_or("tool");
                            let args = blk
                                .get("input")
                                .map(|v| v.to_string())
                                .unwrap_or_else(|| "{}".to_string());
                            tool_calls.push(json!({
                                "id": id,
                                "type": "function",
                                "function": { "name": name, "arguments": args }
                            }));
                        }
                        "tool_result" => {
                            let tid = blk
                                .get("tool_use_id")
                                .and_then(|v| v.as_str())
                                .unwrap_or("call_1");
                            let out = match blk.get("content") {
                                Some(Value::String(s)) => s.clone(),
                                Some(Value::Array(arr)) => arr
                                    .iter()
                                    .filter_map(|x| x.get("text").and_then(|t| t.as_str()))
                                    .collect::<Vec<_>>()
                                    .join("\n"),
                                Some(other) => other.to_string(),
                                None => String::new(),
                            };
                            tool_results.push(json!({
                                "role": "tool",
                                "tool_call_id": tid,
                                "content": out
                            }));
                        }
                        _ => {}
                    }
                }

                if role == "assistant" && !tool_calls.is_empty() {
                    oai_messages.push(json!({
                        "role": "assistant",
                        "content": if text_parts.is_empty() { Value::Null } else { json!(text_parts.join("\n")) },
                        "tool_calls": tool_calls
                    }));
                } else if !text_parts.is_empty() {
                    oai_messages.push(json!({ "role": role, "content": text_parts.join("\n") }));
                }
                for tr in tool_results {
                    oai_messages.push(tr);
                }
            }
        }
    }

    let mut req = json!({
        "model": target_model,
        "messages": oai_messages,
        "stream": stream,
    });

    if let Some(obj) = req.as_object_mut() {
        if let Some(mt) = body.get("max_tokens").and_then(|v| v.as_u64()) {
            obj.insert("max_tokens".to_string(), json!(mt));
        }
        if let Some(temp) = body.get("temperature") {
            obj.insert("temperature".to_string(), temp.clone());
        }
        if let Some(top_p) = body.get("top_p") {
            obj.insert("top_p".to_string(), top_p.clone());
        }
        if let Some(stops) = body.get("stop_sequences") {
            obj.insert("stop".to_string(), stops.clone());
        }
        if let Some(tools) = body.get("tools").and_then(|t| t.as_array()) {
            let mut converted: Vec<Value> = tools
                .iter()
                .filter_map(|t| {
                    let name = t.get("name")?.as_str()?;
                    let desc = t.get("description").and_then(|d| d.as_str()).unwrap_or("");
                    let params = t
                        .get("input_schema")
                        .cloned()
                        .unwrap_or_else(|| json!({ "type": "object", "properties": {} }));
                    Some(json!({
                        "type": "function",
                        "function": {
                            "name": name,
                            "description": desc,
                            "parameters": params
                        }
                    }))
                })
                .collect();
            // AMD+ V2.0.0 Prefix Canonicalizer: keep deterministic tool ordering for KV-cache hits
            converted.sort_by(|a, b| {
                let na = a.pointer("/function/name").and_then(|v| v.as_str()).unwrap_or("");
                let nb = b.pointer("/function/name").and_then(|v| v.as_str()).unwrap_or("");
                na.cmp(nb)
            });
            if !converted.is_empty() {
                obj.insert("tools".to_string(), json!(converted));
            }
        }
    }

    // AMD+ V2.0.0 Anthropic / OpenRouter 4-Breakpoint Prompt Caching (up to 90% cached input savings)
    apply_anthropic_cache_breakpoints(&mut req, target_model);

    req
}

fn apply_anthropic_cache_breakpoints(req: &mut Value, target_model: &str) {
    let lower = target_model.to_ascii_lowercase();
    if !lower.contains("claude") && !lower.contains("anthropic") {
        return;
    }
    let ephemeral = json!({ "type": "ephemeral" });
    let mut breakpoints_used = 0usize;

    // Breakpoint 1: static system prompt (when >= 1024 chars)
    if let Some(msgs) = req.get_mut("messages").and_then(Value::as_array_mut) {
        if let Some(first) = msgs.first_mut() {
            if first.get("role").and_then(Value::as_str) == Some("system") {
                if let Some(txt) = first.get("content").and_then(Value::as_str).map(str::to_string) {
                    if txt.len() >= 1024 {
                        first["content"] = json!([{
                            "type": "text",
                            "text": txt,
                            "cache_control": ephemeral
                        }]);
                        breakpoints_used += 1;
                    }
                }
            }
        }

        // Breakpoint 2 & 3: sliding window on the penultimate user/assistant turn
        let len = msgs.len();
        if len >= 3 && breakpoints_used < 3 {
            let target_idx = len - 2;
            if let Some(prev_msg) = msgs.get_mut(target_idx) {
                if let Some(txt) = prev_msg.get("content").and_then(Value::as_str).map(str::to_string) {
                    if txt.len() >= 512 {
                        prev_msg["content"] = json!([{
                            "type": "text",
                            "text": txt,
                            "cache_control": ephemeral
                        }]);
                        breakpoints_used += 1;
                    }
                }
            }
        }
    }

    // Breakpoint 4: last sorted tool definition
    if breakpoints_used < 4 {
        if let Some(tools) = req.get_mut("tools").and_then(Value::as_array_mut) {
            if let Some(last_tool) = tools.last_mut().and_then(Value::as_object_mut) {
                last_tool.insert("cache_control".to_string(), ephemeral);
            }
        }
    }
}

fn openai_to_anthropic_response(oai: &Value, requested_model: &str) -> Value {
    let choice = oai
        .get("choices")
        .and_then(|c| c.as_array())
        .and_then(|a| a.first());
    let msg = choice.and_then(|c| c.get("message"));

    let mut content_blocks: Vec<Value> = Vec::new();
    if let Some(thinking) = msg
        .and_then(|m| m.get("reasoning_content"))
        .and_then(|v| v.as_str())
    {
        if !thinking.is_empty() {
            content_blocks.push(json!({ "type": "thinking", "thinking": thinking }));
        }
    }
    if let Some(text) = msg.and_then(|m| m.get("content")).and_then(|v| v.as_str()) {
        if !text.is_empty() {
            content_blocks.push(json!({ "type": "text", "text": text }));
        }
    }
    let mut has_tool_use = false;
    if let Some(tcs) = msg
        .and_then(|m| m.get("tool_calls"))
        .and_then(|v| v.as_array())
    {
        for tc in tcs {
            has_tool_use = true;
            let id = tc.get("id").and_then(|v| v.as_str()).unwrap_or("toolu_1");
            let func = tc.get("function");
            let name = func
                .and_then(|f| f.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("tool");
            let input: Value = func
                .and_then(|f| f.get("arguments"))
                .and_then(|v| v.as_str())
                .and_then(|s| serde_json::from_str(s).ok())
                .unwrap_or_else(|| json!({}));
            content_blocks.push(json!({
                "type": "tool_use",
                "id": id,
                "name": name,
                "input": input
            }));
        }
    }
    if content_blocks.is_empty() {
        content_blocks.push(json!({ "type": "text", "text": "" }));
    }

    let finish = choice
        .and_then(|c| c.get("finish_reason"))
        .and_then(|v| v.as_str())
        .unwrap_or("stop");
    let stop_reason = if has_tool_use || finish == "tool_calls" {
        "tool_use"
    } else if finish == "length" {
        "max_tokens"
    } else {
        "end_turn"
    };

    let usage = oai.get("usage");
    let input_tokens = usage
        .and_then(|u| u.get("prompt_tokens"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let output_tokens = usage
        .and_then(|u| u.get("completion_tokens"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);

    let id = oai
        .get("id")
        .and_then(|v| v.as_str())
        .map(|s| format!("msg_{}", s.trim_start_matches("chatcmpl-")))
        .unwrap_or_else(|| format!("msg_{}", uuid::Uuid::new_v4().simple()));

    json!({
        "id": id,
        "type": "message",
        "role": "assistant",
        "model": requested_model,
        "content": content_blocks,
        "stop_reason": stop_reason,
        "stop_sequence": Value::Null,
        "usage": {
            "input_tokens": input_tokens,
            "output_tokens": output_tokens
        }
    })
}

async fn send_upstream_with_fallback(
    http: &reqwest::Client,
    routes: &[ResolvedRoute],
    payload_builder: impl Fn(&ResolvedRoute) -> Value,
) -> Result<(ResolvedRoute, reqwest::Response), (StatusCode, String)> {
    if routes.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            "Chưa cấu hình API Key nào cho Free Claude. Hãy vào tab 61 Providers nhập ít nhất 1 API Key rồi Lưu.".to_string(),
        ));
    }

    let mut last_err = String::from("Không kết nối được provider nào.");
    let mut last_status = StatusCode::BAD_GATEWAY;

    for route in routes {
        let url = format!("{}/chat/completions", route.base_url.trim_end_matches('/'));
        let key_opt = pick_key(&route.api_keys);
        let payload = payload_builder(route);

        let mut req = http
            .post(&url)
            .header("Content-Type", "application/json")
            .json(&payload);
        if let Some(ref k) = key_opt {
            req = req.bearer_auth(k);
        }
        if route.provider_id == "openrouter" {
            req = req
                .header("HTTP-Referer", "https://amd-plus.local")
                .header("X-Title", "AMD+ Free Claude");
        }

        match req.send().await {
            Ok(resp) if resp.status().is_success() => {
                push_log(format!(
                    "OK -> {}/{} ({})",
                    route.provider_id,
                    route.model,
                    resp.status()
                ));
                return Ok((route.clone(), resp));
            }
            Ok(resp) => {
                let sc = resp.status();
                let txt = resp.text().await.unwrap_or_default();
                let snippet: String = txt.chars().take(240).collect();
                push_log(format!(
                    "FALLBACK {}/{} -> HTTP {}: {}",
                    route.provider_id, route.model, sc, snippet
                ));
                last_status = StatusCode::from_u16(sc.as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
                last_err = format!("{}/{} HTTP {}: {}", route.provider_id, route.model, sc, snippet);
            }
            Err(err) => {
                push_log(format!(
                    "ERR {}/{} -> {}",
                    route.provider_id, route.model, err
                ));
                last_err = format!("{}/{}: {}", route.provider_id, route.model, err);
            }
        }
    }

    Err((last_status, last_err))
}

async fn handle_openai_chat(
    State(state): State<AppRouterState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let env_map = free_claude::load_current_env_map();
    if !verify_local_auth(&headers, &env_map) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": { "message": "Unauthorized" } })),
        )
            .into_response();
    }

    let requested_model = body
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or("claude-sonnet-4-5")
        .to_string();
    let stream = body.get("stream").and_then(|v| v.as_bool()).unwrap_or(false);
    let routes = resolve_candidate_routes(&requested_model, &env_map);

    let res = send_upstream_with_fallback(&state.http, &routes, |route| {
        let mut cloned = body.clone();
        if let Some(obj) = cloned.as_object_mut() {
            obj.insert("model".to_string(), json!(route.model));
        }
        cloned
    })
    .await;

    match res {
        Ok((_route, resp)) => {
            if stream {
                let byte_stream = resp.bytes_stream();
                Response::builder()
                    .status(StatusCode::OK)
                    .header("Content-Type", "text/event-stream")
                    .header("Cache-Control", "no-cache")
                    .body(Body::from_stream(byte_stream))
                    .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
            } else {
                match resp.json::<Value>().await {
                    Ok(v) => Json(v).into_response(),
                    Err(e) => (
                        StatusCode::BAD_GATEWAY,
                        Json(json!({ "error": { "message": format!("Lỗi đọc JSON upstream: {e}") } })),
                    )
                        .into_response(),
                }
            }
        }
        Err((status, msg)) => (
            status,
            Json(json!({ "error": { "message": msg } })),
        )
            .into_response(),
    }
}

/// Convert OpenAI Responses API payload (`/v1/responses` used by modern Codex CLI)
/// into a standard Chat Completions payload for upstream providers.
fn responses_to_chat_request(body: &Value, upstream_model: &str, stream: bool) -> Value {
    let mut messages: Vec<Value> = Vec::new();
    if let Some(instructions) = body.get("instructions").and_then(|v| v.as_str()) {
        if !instructions.trim().is_empty() {
            messages.push(json!({ "role": "system", "content": instructions }));
        }
    }
    if let Some(input) = body.get("input") {
        if let Some(s) = input.as_str() {
            messages.push(json!({ "role": "user", "content": s }));
        } else if let Some(arr) = input.as_array() {
            for item in arr {
                if let Some(s) = item.as_str() {
                    messages.push(json!({ "role": "user", "content": s }));
                    continue;
                }
                let role = item.get("role").and_then(|v| v.as_str()).unwrap_or("user");
                if let Some(content) = item.get("content") {
                    if let Some(txt) = content.as_str() {
                        messages.push(json!({ "role": role, "content": txt }));
                    } else if let Some(parts) = content.as_array() {
                        let text_joined: String = parts
                            .iter()
                            .filter_map(|p| {
                                p.get("text")
                                    .and_then(|v| v.as_str())
                                    .or_else(|| p.get("input_text").and_then(|v| v.as_str()))
                            })
                            .collect::<Vec<_>>()
                            .join("\n");
                        messages.push(json!({ "role": role, "content": text_joined }));
                    }
                }
            }
        }
    }
    if messages.is_empty() {
        messages.push(json!({ "role": "user", "content": "" }));
    }

    let mut payload = json!({
        "model": upstream_model,
        "messages": messages,
        "stream": stream,
    });
    if let Some(max_tok) = body.get("max_output_tokens").and_then(|v| v.as_u64()) {
        payload["max_tokens"] = json!(max_tok);
    }
    if let Some(temp) = body.get("temperature") {
        payload["temperature"] = temp.clone();
    }
    payload
}

async fn handle_openai_responses(
    State(state): State<AppRouterState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let env_map = free_claude::load_current_env_map();
    if !verify_local_auth(&headers, &env_map) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": { "message": "Unauthorized" } })),
        )
            .into_response();
    }

    let requested_model = body
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or("gpt-5")
        .to_string();
    let stream = body.get("stream").and_then(|v| v.as_bool()).unwrap_or(false);
    let routes = resolve_candidate_routes(&requested_model, &env_map);

    let res = send_upstream_with_fallback(&state.http, &routes, |route| {
        responses_to_chat_request(&body, &route.model, stream)
    })
    .await;

    match res {
        Ok((_route, resp)) => {
            let resp_id = format!("resp_{}", uuid::Uuid::new_v4().simple());
            let item_id = format!("msg_{}", uuid::Uuid::new_v4().simple());
            if !stream {
                match resp.json::<Value>().await {
                    Ok(oai) => {
                        let text = oai
                            .get("choices")
                            .and_then(|c| c.as_array())
                            .and_then(|a| a.first())
                            .and_then(|c| c.get("message"))
                            .and_then(|m| m.get("content"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        Json(json!({
                            "id": resp_id,
                            "object": "response",
                            "status": "completed",
                            "model": requested_model,
                            "output": [{
                                "id": item_id,
                                "type": "message",
                                "role": "assistant",
                                "status": "completed",
                                "content": [{
                                    "type": "output_text",
                                    "text": text
                                }]
                            }],
                            "output_text": text
                        }))
                        .into_response()
                    }
                    Err(e) => (
                        StatusCode::BAD_GATEWAY,
                        Json(json!({ "error": { "message": format!("Lỗi đọc JSON upstream: {e}") } })),
                    )
                        .into_response(),
                }
            } else {
                let mut upstream_stream = resp.bytes_stream();
                let (tx, rx) = tokio::sync::mpsc::channel::<Result<axum::body::Bytes, std::io::Error>>(64);
                let model_clone = requested_model.clone();
                tokio::spawn(async move {
                    let created = json!({
                        "type": "response.created",
                        "response": { "id": resp_id, "object": "response", "status": "in_progress", "model": model_clone }
                    });
                    if tx
                        .send(Ok(axum::body::Bytes::from(format!(
                            "event: response.created\ndata: {created}\n\n"
                        ))))
                        .await
                        .is_err()
                    {
                        return;
                    }

                    let mut buf = String::new();
                    let mut full_text = String::new();
                    while let Some(chunk_res) = upstream_stream.next().await {
                        let Ok(chunk) = chunk_res else { break };
                        buf.push_str(&String::from_utf8_lossy(&chunk));
                        while let Some(pos) = buf.find('\n') {
                            let line = buf[..pos].trim().to_string();
                            buf.drain(..=pos);
                            let Some(data) = line.strip_prefix("data:") else { continue };
                            let data = data.trim();
                            if data.is_empty() || data == "[DONE]" {
                                continue;
                            }
                            let Ok(val) = serde_json::from_str::<Value>(data) else { continue };
                            if let Some(txt) = val
                                .get("choices")
                                .and_then(|c| c.as_array())
                                .and_then(|a| a.first())
                                .and_then(|c| c.get("delta"))
                                .and_then(|d| d.get("content"))
                                .and_then(|v| v.as_str())
                            {
                                if !txt.is_empty() {
                                    full_text.push_str(txt);
                                    let delta_ev = json!({
                                        "type": "response.output_text.delta",
                                        "item_id": item_id,
                                        "output_index": 0,
                                        "content_index": 0,
                                        "delta": txt
                                    });
                                    if tx
                                        .send(Ok(axum::body::Bytes::from(format!(
                                            "event: response.output_text.delta\ndata: {delta_ev}\n\n"
                                        ))))
                                        .await
                                        .is_err()
                                    {
                                        return;
                                    }
                                }
                            }
                        }
                    }

                    let completed = json!({
                        "type": "response.completed",
                        "response": {
                            "id": resp_id,
                            "object": "response",
                            "status": "completed",
                            "model": model_clone,
                            "output": [{
                                "id": item_id,
                                "type": "message",
                                "role": "assistant",
                                "status": "completed",
                                "content": [{ "type": "output_text", "text": full_text }]
                            }],
                            "output_text": full_text
                        }
                    });
                    let _ = tx
                        .send(Ok(axum::body::Bytes::from(format!(
                            "event: response.completed\ndata: {completed}\n\n"
                        ))))
                        .await;
                });

                let out_stream = futures_util::stream::unfold(rx, |mut rx| async move {
                    rx.recv().await.map(|item| (item, rx))
                });
                Response::builder()
                    .status(StatusCode::OK)
                    .header("Content-Type", "text/event-stream")
                    .header("Cache-Control", "no-cache")
                    .body(Body::from_stream(out_stream))
                    .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
            }
        }
        Err((status, msg)) => (
            status,
            Json(json!({ "error": { "message": msg } })),
        )
            .into_response(),
    }
}

async fn handle_anthropic_messages(
    State(state): State<AppRouterState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let env_map = free_claude::load_current_env_map();
    if !verify_local_auth(&headers, &env_map) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({
                "type": "error",
                "error": { "type": "authentication_error", "message": "Invalid API Key" }
            })),
        )
            .into_response();
    }

    let requested_model = body
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or("claude-sonnet-4-5")
        .to_string();
    let stream = body.get("stream").and_then(|v| v.as_bool()).unwrap_or(false);
    let routes = resolve_candidate_routes(&requested_model, &env_map);

    let res = send_upstream_with_fallback(&state.http, &routes, |route| {
        anthropic_to_openai_request(&body, &route.model, stream)
    })
    .await;

    match res {
        Ok((_route, resp)) => {
            if !stream {
                match resp.json::<Value>().await {
                    Ok(v) => Json(openai_to_anthropic_response(&v, &requested_model)).into_response(),
                    Err(e) => (
                        StatusCode::BAD_GATEWAY,
                        Json(json!({
                            "type": "error",
                            "error": { "type": "api_error", "message": format!("Upstream JSON error: {e}") }
                        })),
                    )
                        .into_response(),
                }
            } else {
                let msg_id = format!("msg_{}", uuid::Uuid::new_v4().simple());
                let model_clone = requested_model.clone();
                let mut upstream_stream = resp.bytes_stream();
                let (tx, rx) = tokio::sync::mpsc::channel::<Result<axum::body::Bytes, std::io::Error>>(32);

                tokio::spawn(async move {
                    let start_evt = json!({
                        "type": "message_start",
                        "message": {
                            "id": msg_id,
                            "type": "message",
                            "role": "assistant",
                            "model": model_clone,
                            "content": [],
                            "stop_reason": Value::Null,
                            "stop_sequence": Value::Null,
                            "usage": { "input_tokens": 0, "output_tokens": 0 }
                        }
                    });
                    if tx
                        .send(Ok(axum::body::Bytes::from(format!(
                            "event: message_start\ndata: {start_evt}\n\n"
                        ))))
                        .await
                        .is_err()
                    {
                        return;
                    }

                    let block_start = json!({
                        "type": "content_block_start",
                        "index": 0,
                        "content_block": { "type": "text", "text": "" }
                    });
                    if tx
                        .send(Ok(axum::body::Bytes::from(format!(
                            "event: content_block_start\ndata: {block_start}\n\n"
                        ))))
                        .await
                        .is_err()
                    {
                        return;
                    }

                    let mut buf = String::new();
                    let mut stop_reason = "end_turn".to_string();
                    let mut out_tokens: u64 = 0;

                    while let Some(chunk_res) = upstream_stream.next().await {
                        let Ok(chunk) = chunk_res else { break };
                        buf.push_str(&String::from_utf8_lossy(&chunk));
                        while let Some(pos) = buf.find('\n') {
                            let line = buf[..pos].trim().to_string();
                            buf.drain(..=pos);
                            let Some(data) = line.strip_prefix("data:") else { continue };
                            let data = data.trim();
                            if data.is_empty() || data == "[DONE]" {
                                continue;
                            }
                            let Ok(val) = serde_json::from_str::<Value>(data) else { continue };
                            if let Some(choice) = val
                                .get("choices")
                                .and_then(|c| c.as_array())
                                .and_then(|a| a.first())
                            {
                                if let Some(fr) = choice.get("finish_reason").and_then(|v| v.as_str()) {
                                    if fr == "length" {
                                        stop_reason = "max_tokens".to_string();
                                    } else if fr == "tool_calls" {
                                        stop_reason = "tool_use".to_string();
                                    }
                                }
                                if let Some(delta) = choice.get("delta") {
                                    if let Some(txt) = delta.get("content").and_then(|v| v.as_str()) {
                                        if !txt.is_empty() {
                                            out_tokens += (txt.len() / 4).max(1) as u64;
                                            let ev = json!({
                                                "type": "content_block_delta",
                                                "index": 0,
                                                "delta": { "type": "text_delta", "text": txt }
                                            });
                                            if tx
                                                .send(Ok(axum::body::Bytes::from(format!(
                                                    "event: content_block_delta\ndata: {ev}\n\n"
                                                ))))
                                                .await
                                                .is_err()
                                            {
                                                return;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    let block_stop = json!({ "type": "content_block_stop", "index": 0 });
                    let _ = tx
                        .send(Ok(axum::body::Bytes::from(format!(
                            "event: content_block_stop\ndata: {block_stop}\n\n"
                        ))))
                        .await;

                    let msg_delta = json!({
                        "type": "message_delta",
                        "delta": { "stop_reason": stop_reason, "stop_sequence": Value::Null },
                        "usage": { "output_tokens": out_tokens }
                    });
                    let _ = tx
                        .send(Ok(axum::body::Bytes::from(format!(
                            "event: message_delta\ndata: {msg_delta}\n\n"
                        ))))
                        .await;

                    let _ = tx
                        .send(Ok(axum::body::Bytes::from(
                            "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n",
                        )))
                        .await;
                });

                let out_stream = futures_util::stream::unfold(rx, |mut rx| async move {
                    rx.recv().await.map(|item| (item, rx))
                });

                Response::builder()
                    .status(StatusCode::OK)
                    .header("Content-Type", "text/event-stream")
                    .header("Cache-Control", "no-cache")
                    .body(Body::from_stream(out_stream))
                    .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
            }
        }
        Err((status, msg)) => (
            status,
            Json(json!({
                "type": "error",
                "error": { "type": "api_error", "message": msg }
            })),
        )
            .into_response(),
    }
}
