//! Module quản lý Free Claude Code (FCC — github.com/Alishahryar1/free-claude-code) trong AMD+.
//!
//! Hỗ trợ phát hiện môi trường (`uv`, `python`, `fcc-server`, 12 harness launchers),
//! đọc/ghi nguyên tử cấu hình `~/.fcc/.env`, kiểm tra trạng thái server cục bộ (mặc định :8082),
//! lấy danh sách model đang hoạt động và kiểm tra kết nối từng provider.

use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use super::atomic_write;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FccBinaryStatus {
    pub id: String,
    pub label: String,
    pub command: String,
    pub installed: bool,
    pub path: Option<String>,
    pub install_command: String,
    pub install_hint: String,
    pub requires_runtime: Option<String>,
    pub docs_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FreeClaudeStatus {
    pub uv_installed: bool,
    pub uv_path: Option<String>,
    pub fcc_installed: bool,
    pub fcc_server_path: Option<String>,
    pub claude_cli_installed: bool,
    pub claude_cli_path: Option<String>,
    pub server_running: bool,
    pub built_in_server_running: bool,
    pub server_url: String,
    pub admin_url: String,
    pub env_file_path: String,
    pub env_values: BTreeMap<String, String>,
    pub live_models: Vec<String>,
    pub server_logs: Vec<String>,
    pub harnesses: Vec<FccBinaryStatus>,
    pub install_command: String,
    pub update_command: String,
    pub uninstall_command: String,
    pub voice_local_install_command: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FccProbeResult {
    pub ok: bool,
    pub status_code: Option<u16>,
    pub latency_ms: u64,
    pub endpoint: String,
    pub models: Vec<String>,
    pub message: String,
}

fn fcc_env_path() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or("Không xác định được thư mục người dùng.")?;
    Ok(home.join(".fcc").join(".env"))
}

fn search_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(path_os) = env::var_os("PATH") {
        dirs.extend(env::split_paths(&path_os));
    }
    if let Some(home) = dirs::home_dir() {
        for rel in [
            ".local/bin",
            ".cargo/bin",
            ".uv/bin",
            "AppData/Roaming/npm",
            ".fcc/bin",
        ] {
            dirs.push(home.join(rel));
        }
    }
    #[cfg(target_os = "windows")]
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        let l = PathBuf::from(local);
        dirs.push(l.join("Programs").join("uv"));
        dirs.push(l.join("Microsoft").join("WindowsApps"));
    }
    #[cfg(not(target_os = "windows"))]
    for p in ["/usr/local/bin", "/opt/homebrew/bin", "/usr/bin"] {
        dirs.push(PathBuf::from(p));
    }
    dirs
}

fn find_bin(base: &str) -> Option<PathBuf> {
    let names: Vec<String> = if cfg!(windows) {
        vec![
            format!("{base}.exe"),
            format!("{base}.cmd"),
            format!("{base}.bat"),
            base.to_string(),
        ]
    } else {
        vec![base.to_string()]
    };
    for dir in search_dirs() {
        for name in &names {
            let p = dir.join(name);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

pub fn parse_env_content(raw: &str) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            let key = k.trim();
            if key.is_empty() {
                continue;
            }
            let mut val = v.trim().to_string();
            if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
                || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
            {
                val = val[1..val.len() - 1].to_string();
            }
            map.insert(key.to_string(), val);
        }
    }
    map
}

fn format_env_value(val: &str) -> String {
    if val.is_empty() {
        return String::new();
    }
    if val.chars().any(|c| c.is_whitespace() || c == '#' || c == '"' || c == '\'') {
        format!("\"{}\"", val.replace('\\', "\\\\").replace('"', "\\\""))
    } else {
        val.to_string()
    }
}

pub fn merge_env_content(existing: &str, updates: &BTreeMap<String, String>) -> String {
    let mut remaining = updates.clone();
    let mut out_lines: Vec<String> = Vec::new();

    for line in existing.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty() && !trimmed.starts_with('#') {
            if let Some((k, _)) = trimmed.split_once('=') {
                let key = k.trim();
                if let Some(new_val) = remaining.remove(key) {
                    if !new_val.trim().is_empty() {
                        out_lines.push(format!("{key}={}", format_env_value(new_val.trim())));
                    }
                    continue;
                }
            }
        }
        out_lines.push(line.to_string());
    }

    for (k, v) in remaining {
        let trimmed_key = k.trim();
        let trimmed_val = v.trim();
        if !trimmed_key.is_empty() && !trimmed_val.is_empty() {
            out_lines.push(format!("{trimmed_key}={}", format_env_value(trimmed_val)));
        }
    }

    let mut joined = out_lines.join("\n");
    if !joined.is_empty() && !joined.ends_with('\n') {
        joined.push('\n');
    }
    joined
}

fn read_env_map(path: &Path) -> BTreeMap<String, String> {
    fs::read_to_string(path)
        .map(|raw| parse_env_content(&raw))
        .unwrap_or_default()
}

pub fn load_current_env_map() -> BTreeMap<String, String> {
    fcc_env_path()
        .map(|p| read_env_map(&p))
        .unwrap_or_default()
}

pub fn save_env_updates(updates: BTreeMap<String, String>) -> Result<BTreeMap<String, String>, String> {
    let path = fcc_env_path()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("Không thể tạo thư mục ~/.fcc: {err}"))?;
    }
    let existing = fs::read_to_string(&path).unwrap_or_default();
    let merged = merge_env_content(&existing, &updates);
    atomic_write::write_string_atomic(&path, &merged)?;
    Ok(read_env_map(&path))
}

fn resolve_server_urls(env_map: &BTreeMap<String, String>) -> (String, String) {
    let raw_host = env_map
        .get("HOST")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("127.0.0.1");
    let host = match raw_host {
        "0.0.0.0" | "::" | "[::]" => "127.0.0.1",
        other => other,
    };
    let port = env_map
        .get("PORT")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("8082");
    let root = format!("http://{host}:{port}");
    let admin = format!("{root}/admin");
    (root, admin)
}

pub async fn fetch_live_models_from_server(
    server_url: &str,
    bearer_token: Option<&str>,
) -> (bool, Vec<String>) {
    // Fast 120ms TCP pre-check so offline local server returns immediately (<5ms on localhost)
    if let Ok(parsed) = url::Url::parse(server_url) {
        if let (Some(host), Some(port)) = (parsed.host_str(), parsed.port_or_known_default()) {
            let addr = format!("{host}:{port}");
            let tcp_ok = tokio::time::timeout(
                Duration::from_millis(120),
                tokio::net::TcpStream::connect(&addr),
            )
            .await
            .is_ok_and(|res| res.is_ok());
            if !tcp_ok {
                return (false, Vec::new());
            }
        }
    }

    let client = match reqwest::Client::builder()
        .timeout(Duration::from_millis(1200))
        .no_proxy()
        .build()
    {
        Ok(c) => c,
        Err(_) => return (false, Vec::new()),
    };

    let url = format!("{}/v1/models?view=messages", server_url.trim_end_matches('/'));
    let mut req = client.get(&url);
    if let Some(tok) = bearer_token.map(str::trim).filter(|s| !s.is_empty()) {
        req = req.bearer_auth(tok);
    }

    match req.send().await {
        Ok(resp) => {
            let status = resp.status();
            let running = status.is_success() || status.as_u16() == 401;
            let mut models = Vec::new();
            if status.is_success() {
                if let Ok(json) = resp.json::<serde_json::Value>().await {
                    if let Some(arr) = json.get("data").and_then(|d| d.as_array()) {
                        for item in arr {
                            if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                                models.push(id.to_string());
                            }
                        }
                    }
                }
            }
            (running, models)
        }
        Err(_) => (false, Vec::new()),
    }
}

pub async fn get_status() -> Result<FreeClaudeStatus, String> {
    get_status_with_options(false, false).await
}

pub async fn get_status_with_options(
    force_refresh: bool,
    deep_scan: bool,
) -> Result<FreeClaudeStatus, String> {
    let env_path = fcc_env_path()?;
    let env_values = read_env_map(&env_path);
    let (server_url, admin_url) = resolve_server_urls(&env_values);
    let bearer = env_values
        .get("FCC_PROXY_API_KEY")
        .or_else(|| env_values.get("PROXY_API_KEY"))
        .map(String::as_str);

    let built_in_running = super::free_claude_server::is_built_in_running();
    let (probe_running, live_models) = fetch_live_models_from_server(&server_url, bearer).await;
    let server_running = built_in_running || probe_running;

    let server_url_owned = server_url.clone();
    let auth_key_owned = bearer.unwrap_or("amd-free-claude-local").to_string();

    // Run filesystem/Registry/multi-drive discovery off the Tokio async worker pool
    let (uv_path, claude_cli_path, harnesses) = tokio::task::spawn_blocking(move || {
        if deep_scan {
            let _ = super::cli_discovery::run_full_deep_scan();
        } else if force_refresh {
            super::cli_discovery::invalidate_cache();
        }

        let uv_path = super::cli_discovery::detect_binary("uv").or_else(|| find_bin("uv"));
        let claude_cli_path = super::cli_discovery::detect_binary("claude")
            .or_else(|| crate::commands::cli_launch_path::resolve_claude_cli().ok())
            .or_else(|| find_bin("claude"));

        let harness_meta: [(&str, &str, &str); 6] = [
            ("claude", "Claude Code", "claude"),
            ("codex", "Codex CLI", "codex"),
            ("agy", "Antigravity CLI", "agy"),
            ("opencode", "OpenCode", "opencode"),
            ("aider", "Aider", "aider"),
            ("cline", "Cline CLI", "cline"),
        ];

        let harnesses: Vec<FccBinaryStatus> = harness_meta
            .into_iter()
            .map(|(id, label, bin_name)| {
                let p = if id == "claude" {
                    claude_cli_path.clone()
                } else {
                    super::cli_discovery::detect_binary(id).or_else(|| find_bin(bin_name))
                };
                let exe = super::cli_discovery::format_executable_for_shell(bin_name, p.as_deref());
                let (install_command, install_hint, requires_runtime, docs_url) =
                    super::cli_discovery::smart_install_command(id);
                let launch_cmd = match id {
                    "claude" | "cline" => {
                        if cfg!(windows) {
                            format!("$env:ANTHROPIC_BASE_URL='{server_url_owned}'; $env:ANTHROPIC_AUTH_TOKEN='{auth_key_owned}'; {exe}")
                        } else {
                            format!("ANTHROPIC_BASE_URL='{server_url_owned}' ANTHROPIC_AUTH_TOKEN='{auth_key_owned}' {exe}")
                        }
                    }
                    "codex" => {
                        if cfg!(windows) {
                            format!("$env:OPENAI_BASE_URL='{server_url_owned}/v1'; $env:OPENAI_API_KEY='{auth_key_owned}'; {exe}")
                        } else {
                            format!("OPENAI_BASE_URL='{server_url_owned}/v1' OPENAI_API_KEY='{auth_key_owned}' {exe}")
                        }
                    }
                    "aider" => {
                        if cfg!(windows) {
                            format!("$env:OPENAI_API_BASE='{server_url_owned}/v1'; $env:OPENAI_API_KEY='{auth_key_owned}'; {exe}")
                        } else {
                            format!("OPENAI_API_BASE='{server_url_owned}/v1' OPENAI_API_KEY='{auth_key_owned}' {exe}")
                        }
                    }
                    _ => {
                        if cfg!(windows) {
                            format!("$env:ANTHROPIC_BASE_URL='{server_url_owned}'; $env:OPENAI_BASE_URL='{server_url_owned}/v1'; $env:OPENAI_API_KEY='{auth_key_owned}'; {exe}")
                        } else {
                            format!("ANTHROPIC_BASE_URL='{server_url_owned}' OPENAI_BASE_URL='{server_url_owned}/v1' OPENAI_API_KEY='{auth_key_owned}' {exe}")
                        }
                    }
                };
                FccBinaryStatus {
                    id: id.to_string(),
                    label: label.to_string(),
                    command: launch_cmd,
                    installed: p.is_some(),
                    path: p.map(|x| x.to_string_lossy().to_string()),
                    install_command,
                    install_hint,
                    requires_runtime,
                    docs_url,
                }
            })
            .collect();

        (uv_path, claude_cli_path, harnesses)
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok(FreeClaudeStatus {
        uv_installed: uv_path.is_some(),
        uv_path: uv_path.map(|p| p.to_string_lossy().to_string()),
        fcc_installed: true,
        fcc_server_path: Some("Tích hợp sẵn trong AMD+ (Native Rust)".to_string()),
        claude_cli_installed: claude_cli_path.is_some(),
        claude_cli_path: claude_cli_path.map(|p| p.to_string_lossy().to_string()),
        server_running,
        built_in_server_running: built_in_running,
        server_url,
        admin_url,
        env_file_path: env_path.to_string_lossy().to_string(),
        env_values,
        live_models,
        server_logs: super::free_claude_server::get_server_logs(),
        harnesses,
        install_command: String::new(),
        update_command: String::new(),
        uninstall_command: String::new(),
        voice_local_install_command: String::new(),
    })
}

pub async fn probe_provider(
    provider_id: &str,
    base_url: &str,
    api_key: Option<&str>,
) -> FccProbeResult {
    let clean_base = base_url.trim().trim_end_matches('/');
    let endpoint = if provider_id == "ollama" {
        format!("{clean_base}/api/tags")
    } else if clean_base.ends_with("/models") {
        clean_base.to_string()
    } else {
        format!("{clean_base}/models")
    };

    let started = Instant::now();
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
    {
        Ok(c) => c,
        Err(err) => {
            return FccProbeResult {
                ok: false,
                status_code: None,
                latency_ms: 0,
                endpoint,
                models: Vec::new(),
                message: format!("Không tạo được HTTP client: {err}"),
            };
        }
    };

    let mut req = client.get(&endpoint);
    if let Some(k) = api_key.map(str::trim).filter(|s| !s.is_empty()) {
        if provider_id == "anthropic" {
            req = req
                .header("x-api-key", k)
                .header("anthropic-version", "2023-06-01");
        } else if provider_id == "gemini" {
            req = req.query(&[("key", k)]);
        } else {
            req = req.bearer_auth(k);
        }
    }

    match req.send().await {
        Ok(resp) => {
            let status = resp.status();
            let code = status.as_u16();
            let latency_ms = started.elapsed().as_millis() as u64;
            let body_text = resp.text().await.unwrap_or_default();
            let mut models = Vec::new();
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&body_text) {
                if let Some(arr) = json.get("data").and_then(|v| v.as_array()) {
                    for item in arr.iter().take(40) {
                        if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                            models.push(id.to_string());
                        }
                    }
                } else if let Some(arr) = json.get("models").and_then(|v| v.as_array()) {
                    for item in arr.iter().take(40) {
                        if let Some(name) = item.get("name").and_then(|v| v.as_str()) {
                            models.push(name.to_string());
                        }
                    }
                }
            }

            let ok = status.is_success();
            let message = if ok {
                format!(
                    "Kết nối thành công (HTTP {code} · {latency_ms}ms · phát hiện {} model).",
                    models.len()
                )
            } else {
                format!("Endpoint phản hồi HTTP {code} ({latency_ms}ms). Kiểm tra lại API key hoặc Base URL.")
            };

            FccProbeResult {
                ok,
                status_code: Some(code),
                latency_ms,
                endpoint,
                models,
                message,
            }
        }
        Err(err) => FccProbeResult {
            ok: false,
            status_code: None,
            latency_ms: started.elapsed().as_millis() as u64,
            endpoint,
            models: Vec::new(),
            message: format!("Không thể kết nối: {err}"),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_merges_env_preserving_comments() {
        let original = "# Free Claude Code config\nMODEL=nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b\nPORT=8082\n";
        let mut updates = BTreeMap::new();
        updates.insert("MODEL".to_string(), "open_router/openrouter/free".to_string());
        updates.insert("NVIDIA_NIM_API_KEY".to_string(), "nvapi-secret-123".to_string());

        let merged = merge_env_content(original, &updates);
        assert!(merged.contains("# Free Claude Code config"));
        assert!(merged.contains("MODEL=open_router/openrouter/free"));
        assert!(merged.contains("PORT=8082"));
        assert!(merged.contains("NVIDIA_NIM_API_KEY=nvapi-secret-123"));

        let parsed = parse_env_content(&merged);
        assert_eq!(
            parsed.get("MODEL").map(String::as_str),
            Some("open_router/openrouter/free")
        );
        assert_eq!(
            parsed.get("NVIDIA_NIM_API_KEY").map(String::as_str),
            Some("nvapi-secret-123")
        );
    }

    #[test]
    fn resolves_loopback_server_url() {
        let mut map = BTreeMap::new();
        map.insert("HOST".to_string(), "0.0.0.0".to_string());
        map.insert("PORT".to_string(), "9090".to_string());
        let (root, admin) = resolve_server_urls(&map);
        assert_eq!(root, "http://127.0.0.1:9090");
        assert_eq!(admin, "http://127.0.0.1:9090/admin");
    }
}
