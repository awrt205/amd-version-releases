//! Trình cài đặt Cầu nối MCP 1-Click & Skill cho các ứng dụng AI Desktop/CLI (AMD+Pit — Tác giả: AMD+).
//!
//! Tự động tạo bản sao lưu `.amd-backup` trước khi sửa, chỉ gộp mục `amdpit-mesh` (`amdpit-cli mcp`)
//! vào tệp cấu hình JSON/TOML gốc và bảo toàn toàn bộ máy chủ MCP cũng như chú thích cũ của người dùng.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant, UNIX_EPOCH};

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use toml_edit::{Array, Document, Item, Table, Value as TomlValue};

use super::atomic_write;
use super::config;

pub const MCP_SERVER_KEY: &str = "amdpit-mesh";
const SKILL_DIR_NAME: &str = "amd-handoff-mesh";
const HANDOFF_MESH_SKILL_MD: &str = include_str!("../../../skills/amd-handoff-mesh/SKILL.md");
const AMD_PLUS_APP_ICON_PNG: &[u8] = include_bytes!("../../icons/128x128.png");

fn build_amd_plus_logo_svg() -> String {
    let b64 = base64::engine::general_purpose::STANDARD.encode(AMD_PLUS_APP_ICON_PNG);
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 128 128\" width=\"128\" height=\"128\"><image href=\"data:image/png;base64,{b64}\" width=\"128\" height=\"128\" preserveAspectRatio=\"xMidYMid meet\"/></svg>\n"
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ConfigKind {
    JsonMcpServers,
    TomlCodexMcpServers,
}

struct BridgeTargetSpec {
    id: &'static str,
    name: &'static str,
    kind: ConfigKind,
    detect_root: PathBuf,
    config_path: PathBuf,
    skill_path: Option<PathBuf>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpBridgeTargetStatus {
    pub id: String,
    pub name: String,
    pub detected_on_disk: bool,
    pub mcp_configured: bool,
    pub skill_installed: bool,
    pub config_path: String,
    pub skill_path: Option<String>,
    pub config_format: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpBridgeOverview {
    pub cli_installed: bool,
    pub cli_path: Option<String>,
    pub host_ready: bool,
    pub targets: Vec<McpBridgeTargetStatus>,
}

fn claude_desktop_config_path(home: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Some(roaming) = dirs::config_dir() {
            return roaming.join("Claude").join("claude_desktop_config.json");
        }
        home.join("AppData")
            .join("Roaming")
            .join("Claude")
            .join("claude_desktop_config.json")
    }
    #[cfg(target_os = "macos")]
    {
        home.join("Library")
            .join("Application Support")
            .join("Claude")
            .join("claude_desktop_config.json")
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        home.join(".config")
            .join("Claude")
            .join("claude_desktop_config.json")
    }
}

fn build_target_specs(home: &Path) -> Vec<BridgeTargetSpec> {
    let claude_desktop_cfg = claude_desktop_config_path(home);
    let claude_desktop_root = claude_desktop_cfg
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| home.join(".claude"));

    vec![
        BridgeTargetSpec {
            id: "antigravity",
            name: "Antigravity (Desktop / IDE)",
            kind: ConfigKind::JsonMcpServers,
            detect_root: home.join(".gemini").join("antigravity"),
            config_path: home
                .join(".gemini")
                .join("antigravity")
                .join("mcp_config.json"),
            skill_path: Some(
                home.join(".gemini")
                    .join("config")
                    .join("skills")
                    .join(SKILL_DIR_NAME)
                    .join("SKILL.md"),
            ),
        },
        BridgeTargetSpec {
            id: "codex",
            name: "Codex (Desktop & CLI)",
            kind: ConfigKind::TomlCodexMcpServers,
            detect_root: home.join(".codex"),
            config_path: home.join(".codex").join("config.toml"),
            skill_path: Some(
                home.join(".codex")
                    .join("skills")
                    .join(SKILL_DIR_NAME)
                    .join("SKILL.md"),
            ),
        },
        BridgeTargetSpec {
            id: "claude_code",
            name: "Claude Code",
            kind: ConfigKind::JsonMcpServers,
            detect_root: home.join(".claude"),
            config_path: home.join(".claude.json"),
            skill_path: Some(
                home.join(".claude")
                    .join("skills")
                    .join(SKILL_DIR_NAME)
                    .join("SKILL.md"),
            ),
        },
        BridgeTargetSpec {
            id: "claude_desktop",
            name: "Claude Desktop",
            kind: ConfigKind::JsonMcpServers,
            detect_root: claude_desktop_root,
            config_path: claude_desktop_cfg,
            skill_path: None,
        },
        BridgeTargetSpec {
            id: "cursor",
            name: "Cursor",
            kind: ConfigKind::JsonMcpServers,
            detect_root: home.join(".cursor"),
            config_path: home.join(".cursor").join("mcp.json"),
            skill_path: Some(
                home.join(".cursor")
                    .join("skills")
                    .join(SKILL_DIR_NAME)
                    .join("SKILL.md"),
            ),
        },
        BridgeTargetSpec {
            id: "windsurf",
            name: "Windsurf",
            kind: ConfigKind::JsonMcpServers,
            detect_root: home.join(".codeium").join("windsurf"),
            config_path: home
                .join(".codeium")
                .join("windsurf")
                .join("mcp_config.json"),
            skill_path: Some(
                home.join(".codeium")
                    .join("windsurf")
                    .join("skills")
                    .join(SKILL_DIR_NAME)
                    .join("SKILL.md"),
            ),
        },
        BridgeTargetSpec {
            id: "gemini_cli",
            name: "Gemini CLI",
            kind: ConfigKind::JsonMcpServers,
            detect_root: home.join(".gemini"),
            config_path: home.join(".gemini").join("settings.json"),
            skill_path: Some(
                home.join(".gemini")
                    .join("skills")
                    .join(SKILL_DIR_NAME)
                    .join("SKILL.md"),
            ),
        },
        BridgeTargetSpec {
            id: "copilot",
            name: "GitHub Copilot CLI",
            kind: ConfigKind::JsonMcpServers,
            detect_root: home.join(".copilot"),
            config_path: home.join(".copilot").join("mcp-config.json"),
            skill_path: Some(
                home.join(".copilot")
                    .join("skills")
                    .join(SKILL_DIR_NAME)
                    .join("SKILL.md"),
            ),
        },
        BridgeTargetSpec {
            id: "kiro",
            name: "Kiro",
            kind: ConfigKind::JsonMcpServers,
            detect_root: home.join(".kiro"),
            config_path: home.join(".kiro").join("settings").join("mcp.json"),
            skill_path: Some(
                home.join(".kiro")
                    .join("skills")
                    .join(SKILL_DIR_NAME)
                    .join("SKILL.md"),
            ),
        },
        BridgeTargetSpec {
            id: "opencode",
            name: "OpenCode",
            kind: ConfigKind::JsonMcpServers,
            detect_root: home.join(".config").join("opencode"),
            config_path: home.join(".config").join("opencode").join("opencode.json"),
            skill_path: Some(
                home.join(".config")
                    .join("opencode")
                    .join("skills")
                    .join(SKILL_DIR_NAME)
                    .join("SKILL.md"),
            ),
        },
    ]
}

const AMD_CONTEXT_V2_RULE_MD: &str = r#"---
trigger: always_on
---
# AMD+ Context Engine V2.0 (Zero-Overlap with agy-fast)

- Keep `agy-fast` (`batch_search`, `quick_outline`, `read_slices`, `apply_edits`, `run_checks`) and built-in `read_file <= 800 lines` for local code tasks.
- Use `amdpit-mesh` `ctx_index` + `ctx_search` for heavy data outside `agy-fast`: web URLs (SSRF-safe HTML->MD), large logs/JSON/CSV, Playwright/DOM snapshots (`mode: "dom"`), lockfiles, and `agy-fast` spill files (`NO-LOSSY-CUT` handles `s1..sN`).
- Use `ctx_task_scope` to read/save verified branch facts (auto-stale via SHA-256) and `ctx_resume` after `/compact` instead of re-reading unchanged files.
- At >=150k tokens: delegate screenshot/media/bulk-log audits to a lightweight subagent returning text-only summaries (<=1 KB) to protect KV-cache and avoid 3-7x TTFT cliffs.
"#;

/// Installs or updates the native Antigravity `amd-plus` V2.0.0 plugin bundle
/// (`plugin.json`, `mcp_config.json`, narrow Zero-Overlap `hooks.json`, compact rule <=2.2KB)
/// and clears stale Antigravity CLI MCP schema caches.
pub fn install_amd_plus_v2_antigravity_plugin(home: &Path, cli_cmd: &str) -> Result<PathBuf, String> {
    let plugin_dir = home
        .join(".gemini")
        .join("config")
        .join("plugins")
        .join("amd-plus");
    fs::create_dir_all(plugin_dir.join("rules")).map_err(|e| e.to_string())?;
    fs::create_dir_all(plugin_dir.join("assets")).map_err(|e| e.to_string())?;
    fs::create_dir_all(plugin_dir.join("skills").join(SKILL_DIR_NAME))
        .map_err(|e| e.to_string())?;

    let _ = fs::write(plugin_dir.join("assets").join("logo.png"), AMD_PLUS_APP_ICON_PNG);
    atomic_write::write_string_atomic(
        &plugin_dir.join("assets").join("logo.svg"),
        &build_amd_plus_logo_svg(),
    )?;

    let agy_fast = amdpit_core::modules::context_engine::project::detect_agy_fast_in_home(home);
    let eager_tools =
        amdpit_core::modules::context_engine::schema_diet::build_amdpit_mcp_eager_config(agy_fast);

    let plugin_json = json!({
        "name": "amd-plus",
        "displayName": "AMD+ Context & Mesh V2.0.0",
        "version": "2.0.0",
        "logo": "assets/logo.svg",
        "description": "Zero-Overlap Context Engine V2.0 (FTS5 NO-LOSSY-CUT, Post-Compact Rehydration, Duplicate-Read Guard, Multi-AI Handoff Mesh & Cache Telemetry) — designed to co-exist cleanly with agy-fast.",
        "author": { "name": "AMD+" },
        "keywords": ["context", "cache", "fts5", "handoff", "mcp", "amd-plus"]
    });
    atomic_write::write_string_atomic(
        &plugin_dir.join("plugin.json"),
        &serde_json::to_string_pretty(&plugin_json).map_err(|e| e.to_string())?,
    )?;

    let mcp_json = json!({
        "mcpServers": {
            MCP_SERVER_KEY: {
                "command": cli_cmd,
                "args": ["mcp"],
                "tools": eager_tools
            }
        }
    });
    atomic_write::write_string_atomic(
        &plugin_dir.join("mcp_config.json"),
        &serde_json::to_string_pretty(&mcp_json).map_err(|e| e.to_string())?,
    )?;

    let quoted_cli = if cli_cmd.contains(' ') {
        format!("\"{cli_cmd}\"")
    } else {
        cli_cmd.to_string()
    };

    // Antigravity hooks.json contract (docs/hooks.md):
    // - SessionStart / PreInvocation: flat array of handler objects
    // - PreToolUse / PostToolUse: grouped `{ matcher, hooks: [...] }` wrapper!
    // Narrow matchers strictly exclude 100% of mcp_agy-fast_* tools (Zero-Overlap).
    let hooks_json = json!({
        "amd-plus-context-v2": {
            "SessionStart": [{
                "type": "command",
                "command": format!("{quoted_cli} hook SessionStart --host antigravity"),
                "timeout": 4
            }],
            "PreToolUse": [{
                "matcher": "read_file|view_file|run_command|web_fetch|read_url_content",
                "hooks": [{
                    "type": "command",
                    "command": format!("{quoted_cli} hook PreToolUse --host antigravity"),
                    "timeout": 4
                }]
            }],
            "PostToolUse": [{
                "matcher": "edit_file|write_file|run_command|read_file",
                "hooks": [{
                    "type": "command",
                    "command": format!("{quoted_cli} hook PostToolUse --host antigravity"),
                    "timeout": 4
                }]
            }],
            "PreInvocation": [{
                "type": "command",
                "command": format!("{quoted_cli} hook PreInvocation --host antigravity"),
                "timeout": 5
            }]
        }
    });
    atomic_write::write_string_atomic(
        &plugin_dir.join("hooks.json"),
        &serde_json::to_string_pretty(&hooks_json).map_err(|e| e.to_string())?,
    )?;

    atomic_write::write_string_atomic(
        &plugin_dir.join("rules").join("amd-context-v2.md"),
        AMD_CONTEXT_V2_RULE_MD,
    )?;
    atomic_write::write_string_atomic(
        &plugin_dir.join("skills").join(SKILL_DIR_NAME).join("SKILL.md"),
        HANDOFF_MESH_SKILL_MD,
    )?;

    let _ = amdpit_core::modules::context_engine::schema_diet::clear_stale_antigravity_cli_schema_cache(home);
    Ok(plugin_dir)
}

fn current_profile_env() -> BTreeMap<String, String> {
    ["AMDPIT_TOOLS_PROFILE", "AMDPIT_TOOLS_DATA_DIR"]
        .into_iter()
        .filter_map(|key| {
            std::env::var(key)
                .ok()
                .filter(|v| !v.trim().is_empty())
                .map(|v| (key.to_string(), v))
        })
        .collect()
}

fn backup_once_before_edit(path: &Path) {
    if !path.is_file() {
        return;
    }
    let backup = PathBuf::from(format!("{}.amd-backup", path.to_string_lossy()));
    if !backup.exists() {
        let _ = fs::copy(path, backup);
    }
}

pub(crate) fn is_json_mcp_configured(path: &Path) -> bool {
    let Ok(raw) = fs::read_to_string(path) else {
        return false;
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return false;
    };
    val.get("mcpServers")
        .and_then(Value::as_object)
        .is_some_and(|servers| servers.contains_key(MCP_SERVER_KEY))
}

pub(crate) fn is_toml_mcp_configured(path: &Path) -> bool {
    let Ok(raw) = fs::read_to_string(path) else {
        return false;
    };
    let Ok(doc) = raw.parse::<Document>() else {
        return false;
    };
    doc.get("mcp_servers")
        .and_then(Item::as_table_like)
        .is_some_and(|servers| servers.get(MCP_SERVER_KEY).is_some())
}

pub(crate) fn upsert_json_mcp_entry(
    path: &Path,
    command: &str,
    env_map: &BTreeMap<String, String>,
) -> Result<(), String> {
    backup_once_before_edit(path);
    let mut root: Value = if path.is_file() {
        let raw = fs::read_to_string(path)
            .map_err(|err| format!("Failed to read {}: {err}", path.display()))?;
        if raw.trim().is_empty() {
            json!({})
        } else {
            serde_json::from_str::<Value>(&raw)
                .map_err(|err| format!("Invalid JSON in {}: {err}", path.display()))?
        }
    } else {
        json!({})
    };

    if !root.is_object() {
        return Err(format!("Root of {} is not a JSON object", path.display()));
    }
    let root_obj = root.as_object_mut().unwrap();
    if !root_obj.get("mcpServers").is_some_and(Value::is_object) {
        root_obj.insert("mcpServers".to_string(), Value::Object(Map::new()));
    }
    let servers = root_obj
        .get_mut("mcpServers")
        .and_then(Value::as_object_mut)
        .unwrap();

    let mut entry = json!({
        "command": command,
        "args": ["mcp"],
    });
    if !env_map.is_empty() {
        entry["env"] = json!(env_map);
    }
    servers.insert(MCP_SERVER_KEY.to_string(), entry);

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    let rendered = serde_json::to_string_pretty(&root).map_err(|err| err.to_string())?;
    atomic_write::write_string_atomic(path, &rendered)
}

pub(crate) fn remove_json_mcp_entry(path: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Ok(());
    }
    let raw = fs::read_to_string(path).map_err(|err| err.to_string())?;
    let mut root: Value = serde_json::from_str(&raw).map_err(|err| err.to_string())?;
    if let Some(servers) = root.get_mut("mcpServers").and_then(Value::as_object_mut) {
        if servers.remove(MCP_SERVER_KEY).is_some() {
            let rendered = serde_json::to_string_pretty(&root).map_err(|err| err.to_string())?;
            atomic_write::write_string_atomic(path, &rendered)?;
        }
    }
    Ok(())
}

pub(crate) fn upsert_toml_mcp_entry(
    path: &Path,
    command: &str,
    env_map: &BTreeMap<String, String>,
) -> Result<(), String> {
    backup_once_before_edit(path);
    let raw = if path.is_file() {
        fs::read_to_string(path).map_err(|err| err.to_string())?
    } else {
        String::new()
    };
    let mut doc: Document = raw
        .parse()
        .map_err(|err| format!("Invalid TOML in {}: {err}", path.display()))?;

    if doc.get("mcp_servers").is_none() {
        let mut t = Table::new();
        t.set_implicit(true);
        doc["mcp_servers"] = Item::Table(t);
    }
    let mcp_servers = doc["mcp_servers"]
        .as_table_like_mut()
        .ok_or_else(|| "mcp_servers in Codex config.toml is not a table".to_string())?;

    let mut server_table = Table::new();
    server_table["command"] = toml_edit::value(command);
    let mut args = Array::new();
    args.push("mcp");
    server_table["args"] = Item::Value(TomlValue::Array(args));
    if !env_map.is_empty() {
        let mut env_table = Table::new();
        for (k, v) in env_map {
            env_table[k.as_str()] = toml_edit::value(v.as_str());
        }
        server_table["env"] = Item::Table(env_table);
    }
    mcp_servers.insert(MCP_SERVER_KEY, Item::Table(server_table));

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    atomic_write::write_string_atomic(path, &doc.to_string())
}

pub(crate) fn remove_toml_mcp_entry(path: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Ok(());
    }
    let raw = fs::read_to_string(path).map_err(|err| err.to_string())?;
    let mut doc: Document = raw.parse().map_err(|err: toml_edit::TomlError| err.to_string())?;
    if let Some(mcp_servers) = doc
        .get_mut("mcp_servers")
        .and_then(Item::as_table_like_mut)
    {
        if mcp_servers.remove(MCP_SERVER_KEY).is_some() {
            atomic_write::write_string_atomic(path, &doc.to_string())?;
        }
    }
    Ok(())
}

fn check_host_ready() -> bool {
    let Ok(status_path) = config::get_server_status_path() else {
        return false;
    };
    let Ok(raw) = fs::read_to_string(status_path) else {
        return false;
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return false;
    };
    val.get("ws_port").and_then(Value::as_u64).unwrap_or(0) > 0
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct FileStamp {
    exists: bool,
    len: u64,
    mtime_ns: u128,
}

impl FileStamp {
    fn from_path(path: &Path) -> Self {
        match fs::metadata(path) {
            Ok(meta) => {
                let mtime_ns = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_nanos())
                    .unwrap_or(0);
                Self {
                    exists: true,
                    len: meta.len(),
                    mtime_ns,
                }
            }
            Err(_) => Self {
                exists: false,
                len: 0,
                mtime_ns: 0,
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct TargetStamp {
    id: &'static str,
    detect_root_exists: bool,
    config_sig: FileStamp,
    skill_is_file: bool,
}

#[derive(Debug, Clone)]
struct McpOverviewCacheKey {
    home: PathBuf,
    cli_path: Option<String>,
    cli_sig: FileStamp,
    server_status_sig: FileStamp,
    target_sigs: Vec<TargetStamp>,
}

impl PartialEq for McpOverviewCacheKey {
    fn eq(&self, other: &Self) -> bool {
        let Self {
            home,
            cli_path,
            cli_sig,
            server_status_sig,
            target_sigs,
        } = self;
        home == &other.home
            && cli_path == &other.cli_path
            && cli_sig == &other.cli_sig
            && server_status_sig == &other.server_status_sig
            && target_sigs == &other.target_sigs
    }
}

impl Eq for McpOverviewCacheKey {}

struct McpOverviewCacheEntry {
    key: McpOverviewCacheKey,
    cached_at: Instant,
    overview: McpBridgeOverview,
}

const MCP_OVERVIEW_CACHE_TTL: Duration = Duration::from_secs(30);

static MCP_OVERVIEW_CACHE: LazyLock<Mutex<Option<McpOverviewCacheEntry>>> =
    LazyLock::new(|| Mutex::new(None));

pub(crate) fn invalidate_overview_cache() {
    if let Ok(mut guard) = MCP_OVERVIEW_CACHE.lock() {
        *guard = None;
    }
}

fn build_overview_cache_key(
    home: &Path,
    cli_path: &Option<String>,
    specs: &[BridgeTargetSpec],
) -> McpOverviewCacheKey {
    let cli_sig = cli_path
        .as_deref()
        .map(|p| FileStamp::from_path(Path::new(p)))
        .unwrap_or(FileStamp {
            exists: false,
            len: 0,
            mtime_ns: 0,
        });
    let server_status_sig = config::get_server_status_path()
        .ok()
        .map(|p| FileStamp::from_path(&p))
        .unwrap_or(FileStamp {
            exists: false,
            len: 0,
            mtime_ns: 0,
        });
    let target_sigs = specs
        .iter()
        .map(|spec| TargetStamp {
            id: spec.id,
            detect_root_exists: spec.detect_root.exists(),
            config_sig: FileStamp::from_path(&spec.config_path),
            skill_is_file: spec.skill_path.as_ref().is_some_and(|p| p.is_file()),
        })
        .collect();
    McpOverviewCacheKey {
        home: home.to_path_buf(),
        cli_path: cli_path.clone(),
        cli_sig,
        server_status_sig,
        target_sigs,
    }
}

fn read_overview_cache(key: &McpOverviewCacheKey) -> Option<McpBridgeOverview> {
    let guard = MCP_OVERVIEW_CACHE.lock().ok()?;
    let entry = guard.as_ref()?;
    if entry.cached_at.elapsed() >= MCP_OVERVIEW_CACHE_TTL {
        return None;
    }
    if entry.key == *key {
        return Some(entry.overview.clone());
    }
    None
}

fn write_overview_cache(key: McpOverviewCacheKey, overview: &McpBridgeOverview) {
    if let Ok(mut guard) = MCP_OVERVIEW_CACHE.lock() {
        *guard = Some(McpOverviewCacheEntry {
            key,
            cached_at: Instant::now(),
            overview: overview.clone(),
        });
    }
}

pub fn get_overview() -> Result<McpBridgeOverview, String> {
    let home = dirs::home_dir().ok_or("Không xác định được thư mục người dùng.")?;
    let (cli_path, cli_installed) =
        match crate::commands::desktop_cli::ensure_installed_cli_path(false) {
            Ok((path, ok)) => (Some(path.to_string_lossy().to_string()), ok),
            Err(_) => (None, false),
        };
    let specs = build_target_specs(&home);
    let cache_key = build_overview_cache_key(&home, &cli_path, &specs);
    if let Some(cached) = read_overview_cache(&cache_key) {
        if cached.cli_installed == cli_installed {
            return Ok(cached);
        }
    }

    let host_ready = check_host_ready();
    let targets = specs
        .into_iter()
        .map(|spec| {
            let detected = spec.detect_root.exists() || spec.config_path.is_file();
            let mcp_configured = match spec.kind {
                ConfigKind::JsonMcpServers => is_json_mcp_configured(&spec.config_path),
                ConfigKind::TomlCodexMcpServers => is_toml_mcp_configured(&spec.config_path),
            };
            let skill_installed = spec
                .skill_path
                .as_ref()
                .is_some_and(|p| p.is_file());
            McpBridgeTargetStatus {
                id: spec.id.to_string(),
                name: spec.name.to_string(),
                detected_on_disk: detected,
                mcp_configured,
                skill_installed,
                config_path: spec.config_path.to_string_lossy().to_string(),
                skill_path: spec
                    .skill_path
                    .map(|p| p.to_string_lossy().to_string()),
                config_format: match spec.kind {
                    ConfigKind::JsonMcpServers => "json".to_string(),
                    ConfigKind::TomlCodexMcpServers => "toml".to_string(),
                },
            }
        })
        .collect();

    let overview = McpBridgeOverview {
        cli_installed,
        cli_path,
        host_ready,
        targets,
    };
    write_overview_cache(cache_key, &overview);
    Ok(overview)
}

pub fn connect_target(target_id: &str) -> Result<McpBridgeOverview, String> {
    let home = dirs::home_dir().ok_or("Không xác định được thư mục người dùng.")?;
    let specs = build_target_specs(&home);
    let spec = specs
        .iter()
        .find(|s| s.id == target_id)
        .ok_or_else(|| format!("Không hỗ trợ target MCP: {target_id}"))?;

    let (cli_path, _installed) = crate::commands::desktop_cli::ensure_installed_cli_path(true)?;
    let cmd = cli_path.to_string_lossy().to_string();
    let env_map = current_profile_env();

    match spec.kind {
        ConfigKind::JsonMcpServers => upsert_json_mcp_entry(&spec.config_path, &cmd, &env_map)?,
        ConfigKind::TomlCodexMcpServers => {
            upsert_toml_mcp_entry(&spec.config_path, &cmd, &env_map)?
        }
    }

    if let Some(ref skill_path) = spec.skill_path {
        if let Some(parent) = skill_path.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        atomic_write::write_string_atomic(skill_path, HANDOFF_MESH_SKILL_MD)?;
    }

    if target_id == "antigravity" {
        let _ = install_amd_plus_v2_antigravity_plugin(&home, &cmd);
    }

    invalidate_overview_cache();
    super::handoff_mesh_store::emit_mesh_updated("bridge");
    get_overview()
}

pub fn disconnect_target(target_id: &str) -> Result<McpBridgeOverview, String> {
    let home = dirs::home_dir().ok_or("Không xác định được thư mục người dùng.")?;
    let specs = build_target_specs(&home);
    let spec = specs
        .iter()
        .find(|s| s.id == target_id)
        .ok_or_else(|| format!("Không hỗ trợ target MCP: {target_id}"))?;

    match spec.kind {
        ConfigKind::JsonMcpServers => remove_json_mcp_entry(&spec.config_path)?,
        ConfigKind::TomlCodexMcpServers => remove_toml_mcp_entry(&spec.config_path)?,
    }

    if let Some(ref skill_path) = spec.skill_path {
        if let Some(dir) = skill_path.parent() {
            if dir.is_dir()
                && dir
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n == SKILL_DIR_NAME)
            {
                let _ = fs::remove_dir_all(dir);
            }
        }
    }

    invalidate_overview_cache();
    super::handoff_mesh_store::emit_mesh_updated("bridge");
    get_overview()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_merge_and_remove_preserves_existing_servers() {
        let dir = tempfile::tempdir().unwrap();
        let cfg = dir.path().join("mcp_config.json");
        fs::write(
            &cfg,
            r#"{"theme":"dark","mcpServers":{"existing":{"command":"npx","args":["-y","demo"]}}}"#,
        )
        .unwrap();

        let env = BTreeMap::new();
        upsert_json_mcp_entry(&cfg, "C:\\AMD+\\amdpit-cli.exe", &env).unwrap();
        assert!(is_json_mcp_configured(&cfg));
        let parsed: Value = serde_json::from_str(&fs::read_to_string(&cfg).unwrap()).unwrap();
        assert_eq!(parsed["theme"], "dark");
        assert!(parsed["mcpServers"]["existing"].is_object());
        assert_eq!(parsed["mcpServers"][MCP_SERVER_KEY]["args"][0], "mcp");

        remove_json_mcp_entry(&cfg).unwrap();
        assert!(!is_json_mcp_configured(&cfg));
        let after: Value = serde_json::from_str(&fs::read_to_string(&cfg).unwrap()).unwrap();
        assert!(after["mcpServers"]["existing"].is_object());
    }

    #[test]
    fn toml_merge_and_remove_preserves_comments_and_other_servers() {
        let dir = tempfile::tempdir().unwrap();
        let cfg = dir.path().join("config.toml");
        fs::write(
            &cfg,
            "# user comment\nmodel = \"gpt-5.4\"\n\n[mcp_servers.other]\ncommand = \"node\"\nargs = [\"app.js\"]\n",
        )
        .unwrap();

        let env = BTreeMap::new();
        upsert_toml_mcp_entry(&cfg, "C:\\AMD+\\amdpit-cli.exe", &env).unwrap();
        assert!(is_toml_mcp_configured(&cfg));
        let text = fs::read_to_string(&cfg).unwrap();
        assert!(text.contains("# user comment"));
        assert!(text.contains("[mcp_servers.other]"));
        assert!(text.contains(MCP_SERVER_KEY));

        remove_toml_mcp_entry(&cfg).unwrap();
        assert!(!is_toml_mcp_configured(&cfg));
        let after = fs::read_to_string(&cfg).unwrap();
        assert!(after.contains("# user comment"));
        assert!(after.contains("[mcp_servers.other]"));
    }

    #[test]
    fn overview_cache_respects_file_stamp_ttl_and_invalidate() {
        let dir = tempfile::tempdir().unwrap();
        let cfg_path = dir.path().join("mcp_config.json");
        fs::write(&cfg_path, r#"{"mcpServers":{}}"#).unwrap();

        let spec = BridgeTargetSpec {
            id: "test_target",
            name: "Test Target",
            kind: ConfigKind::JsonMcpServers,
            detect_root: dir.path().to_path_buf(),
            config_path: cfg_path.clone(),
            skill_path: None,
        };

        invalidate_overview_cache();
        let key1 = build_overview_cache_key(dir.path(), &None, std::slice::from_ref(&spec));
        let overview = McpBridgeOverview {
            cli_installed: true,
            cli_path: None,
            host_ready: true,
            targets: Vec::new(),
        };
        write_overview_cache(key1.clone(), &overview);
        assert!(read_overview_cache(&key1).is_some());

        fs::write(&cfg_path, r#"{"mcpServers":{"amdpit-mesh":{"command":"x"}}}"#).unwrap();
        let key2 = build_overview_cache_key(dir.path(), &None, std::slice::from_ref(&spec));
        assert_ne!(key1, key2);
        assert!(read_overview_cache(&key2).is_none());

        {
            let mut guard = MCP_OVERVIEW_CACHE.lock().unwrap();
            *guard = Some(McpOverviewCacheEntry {
                key: key2.clone(),
                cached_at: Instant::now() - MCP_OVERVIEW_CACHE_TTL - Duration::from_secs(1),
                overview: overview.clone(),
            });
        }
        assert!(read_overview_cache(&key2).is_none());

        write_overview_cache(key2.clone(), &overview);
        assert!(read_overview_cache(&key2).is_some());
        invalidate_overview_cache();
        assert!(read_overview_cache(&key2).is_none());
    }
}
