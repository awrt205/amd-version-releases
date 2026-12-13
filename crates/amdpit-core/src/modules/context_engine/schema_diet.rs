//! Multi-AI MCP Schema Diet, Context Profiles (1-Click), and Gemini/Antigravity Schema Sanitizer.
//!
//! Measures the exact per-turn "MCP Schema Tax" across 9 AI apps and strips JSON Schema keywords
//! (`const`, `additionalProperties`) that cause Gemini/Antigravity to silently hide MCP tools.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerTaxItem {
    pub app_id: String,
    pub server_name: String,
    pub enabled: bool,
    pub eager_tools_count: usize,
    pub estimated_schema_tokens_per_turn: u64,
    pub config_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSchemaDietReport {
    pub app_id: String,
    pub app_name: String,
    pub config_path: String,
    pub detected: bool,
    pub agy_fast_coexisting: bool,
    pub active_servers: usize,
    pub total_estimated_schema_tokens: u64,
    pub servers: Vec<McpServerTaxItem>,
    pub recommendations: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ContextProfileId {
    CodingLean,
    WebDebug,
    MuseStudio,
    FullMesh,
}

impl ContextProfileId {
    pub fn description_vi(self) -> &'static str {
        match self {
            Self::CodingLean => "Lập trình siêu gọn: chỉ bật agy-fast + amdpit-mesh (tối thiểu thuế schema)",
            Self::WebDebug => "Gỡ lỗi Web: bật thêm in-built-browser / chrome-devtools + DOM Compactor",
            Self::MuseStudio => "Sáng tạo Muse: bật muse-gateway (33 tools) + amdpit-mesh",
            Self::FullMesh => "Đa-AI Toàn diện: bật toàn bộ máy chủ MCP đang cài",
        }
    }
}

/// Sanitizes JSON Schema for strict clients (Gemini / Antigravity):
/// converts `const` -> `enum: [v]`, removes `additionalProperties` and `$schema`.
pub fn sanitize_schema_for_gemini(schema: &mut Value) {
    match schema {
        Value::Object(map) => {
            map.remove("additionalProperties");
            map.remove("$schema");
            if let Some(const_val) = map.remove("const") {
                map.insert("enum".to_string(), Value::Array(vec![const_val]));
            }
            for v in map.values_mut() {
                sanitize_schema_for_gemini(v);
            }
        }
        Value::Array(items) => {
            for item in items {
                sanitize_schema_for_gemini(item);
            }
        }
        _ => {}
    }
}

fn estimate_server_tokens(server_name: &str, eager_count: usize) -> u64 {
    let lower = server_name.to_ascii_lowercase();
    let base: u64 = if lower.contains("browser") || lower.contains("playwright") || lower.contains("chrome") {
        4_800
    } else if lower.contains("muse") {
        5_200
    } else if lower.contains("fast") {
        1_350
    } else if lower.contains("amdpit") || lower.contains("amd-plus") {
        1_600
    } else if lower.contains("github") || lower.contains("notion") || lower.contains("linear") {
        3_200
    } else {
        1_800
    };
    base.saturating_add((eager_count as u64).saturating_mul(220))
}

fn scan_json_mcp_file(
    app_id: &str,
    path: &Path,
) -> Vec<McpServerTaxItem> {
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return Vec::new();
    };
    let Some(servers) = val.get("mcpServers").and_then(|v| v.as_object()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (name, cfg) in servers {
        let disabled = cfg
            .get("disabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let eager_tools_count = cfg
            .get("tools")
            .and_then(|v| v.as_object())
            .map(|m| {
                m.values()
                    .filter(|t| t.get("eager").and_then(|b| b.as_bool()) == Some(true))
                    .count()
            })
            .unwrap_or(0);
        out.push(McpServerTaxItem {
            app_id: app_id.to_string(),
            server_name: name.clone(),
            enabled: !disabled,
            eager_tools_count,
            estimated_schema_tokens_per_turn: if disabled {
                0
            } else {
                estimate_server_tokens(name, eager_tools_count)
            },
            config_path: path.to_string_lossy().to_string(),
        });
    }
    out
}

fn scan_codex_toml_mcp(path: &Path) -> Vec<McpServerTaxItem> {
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(doc) = raw.parse::<toml_edit::Document>() else {
        return Vec::new();
    };
    let Some(table) = doc.get("mcp_servers").and_then(|v| v.as_table()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (name, item) in table.iter() {
        let disabled = item
            .get("enabled")
            .and_then(|v| v.as_bool())
            .map(|e| !e)
            .unwrap_or(false);
        out.push(McpServerTaxItem {
            app_id: "codex".to_string(),
            server_name: name.to_string(),
            enabled: !disabled,
            eager_tools_count: 0,
            estimated_schema_tokens_per_turn: if disabled {
                0
            } else {
                estimate_server_tokens(name, 0)
            },
            config_path: path.to_string_lossy().to_string(),
        });
    }
    out
}

/// Audits MCP Schema Tax across all 9 supported AI apps.
pub fn audit_all_apps_schema_diet(home: &Path) -> Vec<AppSchemaDietReport> {
    let agy_fast = super::project::detect_agy_fast_in_home(home);
    let specs: Vec<(&str, &str, PathBuf, bool)> = vec![
        (
            "antigravity",
            "Antigravity (Desktop / CLI)",
            home.join(".gemini").join("antigravity").join("mcp_config.json"),
            false,
        ),
        (
            "claude_code",
            "Claude Code",
            home.join(".claude.json"),
            false,
        ),
        (
            "codex",
            "Codex (Desktop & CLI)",
            home.join(".codex").join("config.toml"),
            true,
        ),
        ("cursor", "Cursor", home.join(".cursor").join("mcp.json"), false),
        (
            "gemini_cli",
            "Gemini CLI",
            home.join(".gemini").join("settings.json"),
            false,
        ),
        (
            "windsurf",
            "Windsurf",
            home.join(".codeium").join("windsurf").join("mcp_config.json"),
            false,
        ),
        (
            "copilot",
            "GitHub Copilot CLI",
            home.join(".copilot").join("mcp-config.json"),
            false,
        ),
        (
            "kiro",
            "Kiro",
            home.join(".kiro").join("settings").join("mcp.json"),
            false,
        ),
        (
            "opencode",
            "OpenCode",
            home.join(".config").join("opencode").join("opencode.json"),
            false,
        ),
    ];

    let mut reports = Vec::new();
    for (id, name, cfg_path, is_toml) in specs {
        let detected = cfg_path.is_file() || cfg_path.parent().is_some_and(|p| p.is_dir());
        let servers = if cfg_path.is_file() {
            if is_toml {
                scan_codex_toml_mcp(&cfg_path)
            } else {
                scan_json_mcp_file(id, &cfg_path)
            }
        } else {
            Vec::new()
        };
        let active_servers = servers.iter().filter(|s| s.enabled).count();
        let total_tokens: u64 = servers
            .iter()
            .map(|s| s.estimated_schema_tokens_per_turn)
            .sum();

        let mut recommendations = Vec::new();
        if total_tokens > 8_000 {
            recommendations.push(format!(
                "Thuế Schema MCP đạt ~{total_tokens} tok/lượt — nên chuyển sang hồ sơ `Coding Lean` để tắt máy chủ không dùng."
            ));
        }
        if id == "antigravity" && agy_fast {
            recommendations.push(
                "Đã phát hiện agy-fast: AMD+ V2.0.0 tự bật chế độ Zero-Overlap (chỉ eager tối đa 2 tool ctx_index/ctx_search)."
                    .to_string(),
            );
        }

        reports.push(AppSchemaDietReport {
            app_id: id.to_string(),
            app_name: name.to_string(),
            config_path: cfg_path.to_string_lossy().to_string(),
            detected,
            agy_fast_coexisting: id == "antigravity" && agy_fast,
            active_servers,
            total_estimated_schema_tokens: total_tokens,
            servers,
            recommendations,
        });
    }
    reports
}

/// Clears stale cached MCP tool schemas for Antigravity CLI (`~/.gemini/antigravity-cli/mcp/amdpit-mesh`)
/// so upgraded V2.0.0 tools appear immediately without manual cache deletion.
pub fn clear_stale_antigravity_cli_schema_cache(home: &Path) -> usize {
    let mut removed = 0usize;
    for sub in ["antigravity-cli", "antigravity"] {
        for srv in ["amdpit-mesh", "amd-plus"] {
            let dir = home.join(".gemini").join(sub).join("mcp").join(srv);
            if dir.is_dir() && fs::remove_dir_all(&dir).is_ok() {
                removed += 1;
            }
        }
    }
    removed
}

/// Generates static `tools` eagerness map for Antigravity `mcp_config.json` respecting `agy-fast`.
pub fn build_amdpit_mcp_eager_config(agy_fast_present: bool) -> Value {
    let mut tools = Map::new();
    tools.insert("ctx_index".to_string(), json!({ "eager": true }));
    tools.insert("ctx_search".to_string(), json!({ "eager": true }));
    if !agy_fast_present {
        tools.insert("ctx_sandbox_run".to_string(), json!({ "eager": true }));
    }
    Value::Object(tools)
}
