//! Bộ kiểm tra cài đặt IDE, CLI AI và công cụ nền phục vụ Bàn giao ngữ cảnh & Hướng dẫn cài đặt.
//!
//! Xác định rõ ứng dụng đích nào đã cài IDE/CLI thật trên đĩa để:
//! - Khóa nút chuyển trực tiếp khi thiếu IDE/CLI (chỉ cho phép Nén ngay).
//! - Hiển thị hướng dẫn & lệnh cài đặt 1-Click ngay trong AMD+.

use std::env;
use std::path::PathBuf;
use std::sync::{OnceLock, RwLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

struct RuntimeCache {
    tools: Vec<AiToolInstallStatus>,
    prerequisites: Vec<SystemPrerequisiteStatus>,
    updated_at: Option<Instant>,
}

static RUNTIME_CACHE: OnceLock<RwLock<RuntimeCache>> = OnceLock::new();

fn runtime_cache() -> &'static RwLock<RuntimeCache> {
    RUNTIME_CACHE.get_or_init(|| {
        RwLock::new(RuntimeCache {
            tools: Vec::new(),
            prerequisites: Vec::new(),
            updated_at: None,
        })
    })
}

pub fn refresh_runtime_cache() -> (Vec<AiToolInstallStatus>, Vec<SystemPrerequisiteStatus>) {
    let tools = detect_all_tools();
    let prerequisites = detect_prerequisites();
    if let Ok(mut guard) = runtime_cache().write() {
        guard.tools = tools.clone();
        guard.prerequisites = prerequisites.clone();
        guard.updated_at = Some(Instant::now());
    }
    (tools, prerequisites)
}

pub fn get_cached_tools_and_prerequisites() -> (Vec<AiToolInstallStatus>, Vec<SystemPrerequisiteStatus>) {
    let stale_ttl = Duration::from_secs(45);
    if let Ok(guard) = runtime_cache().read() {
        if let Some(ts) = guard.updated_at {
            if !guard.tools.is_empty() && !guard.prerequisites.is_empty() {
                if ts.elapsed() > stale_ttl {
                    std::thread::spawn(|| {
                        let _ = refresh_runtime_cache();
                    });
                }
                return (guard.tools.clone(), guard.prerequisites.clone());
            }
        }
    }
    refresh_runtime_cache()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiToolInstallStatus {
    pub id: String,
    pub name: String,
    pub cli_name: Option<String>,
    pub cli_installed: bool,
    pub cli_path: Option<String>,
    pub ide_installed: bool,
    pub ide_path: Option<String>,
    pub can_direct_handoff: bool,
    pub direct_handoff_mode: String,
    pub missing_reason: Option<String>,
    pub install_cli_command: Option<String>,
    pub install_ide_command: Option<String>,
    pub download_url: String,
    pub docs_url: String,
    pub notes_vi: String,
    pub notes_en: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemPrerequisiteStatus {
    pub id: String,
    pub name: String,
    pub installed: bool,
    pub path: Option<String>,
    pub install_command: Option<String>,
    pub download_url: String,
}

fn extra_bin_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(path_os) = env::var_os("PATH") {
        dirs.extend(env::split_paths(&path_os));
    }
    if let Some(home) = dirs::home_dir() {
        for rel in [
            ".local/bin",
            ".bun/bin",
            ".volta/bin",
            ".cargo/bin",
            "scoop/shims",
            ".npm-global/bin",
            "AppData/Roaming/npm",
            "AppData/Local/Programs/Antigravity/bin",
            "AppData/Local/Programs/cursor/resources/app/bin",
            "AppData/Local/Programs/Windsurf/bin",
        ] {
            dirs.push(home.join(rel));
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(local) = env::var_os("LOCALAPPDATA") {
            let l = PathBuf::from(local);
            dirs.push(l.join("Microsoft").join("WindowsApps"));
            dirs.push(l.join("Programs").join("nodejs"));
            dirs.push(l.join("Programs").join("Microsoft VS Code").join("bin"));
        }
        if let Some(pf) = env::var_os("ProgramFiles") {
            let p = PathBuf::from(pf);
            dirs.push(p.join("nodejs"));
            dirs.push(p.join("Git").join("cmd"));
        }
        if let Some(roaming) = env::var_os("APPDATA") {
            dirs.push(PathBuf::from(roaming).join("npm"));
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        for p in ["/usr/local/bin", "/opt/homebrew/bin", "/usr/bin"] {
            dirs.push(PathBuf::from(p));
        }
    }
    dirs
}

fn find_binary_in_dirs(names: &[&str]) -> Option<PathBuf> {
    for dir in extra_bin_dirs() {
        for name in names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

#[cfg(target_os = "macos")]
fn first_existing_file(candidates: Vec<PathBuf>) -> Option<PathBuf> {
    candidates.into_iter().find(|p| p.is_file() || p.is_dir())
}

fn detect_ide_binary(id: &str) -> Option<PathBuf> {
    let home = dirs::home_dir();
    #[cfg(target_os = "windows")]
    {
        let local = env::var_os("LOCALAPPDATA").map(PathBuf::from);
        let pf = env::var_os("ProgramFiles").map(PathBuf::from);
        let mut candidates = Vec::new();
        match id {
            "antigravity" => {
                if let Some(ref l) = local {
                    candidates.push(l.join("Programs").join("Antigravity").join("Antigravity.exe"));
                    candidates.push(l.join("Programs").join("antigravity").join("Antigravity.exe"));
                    candidates.push(l.join("Antigravity").join("Antigravity.exe"));
                }
                if let Some(ref p) = pf {
                    candidates.push(p.join("Antigravity").join("Antigravity.exe"));
                }
            }
            "cursor" => {
                if let Some(ref l) = local {
                    candidates.push(l.join("Programs").join("cursor").join("Cursor.exe"));
                    candidates.push(l.join("Programs").join("Cursor").join("Cursor.exe"));
                }
                if let Some(ref p) = pf {
                    candidates.push(p.join("Cursor").join("Cursor.exe"));
                }
            }
            "windsurf" => {
                if let Some(ref l) = local {
                    candidates.push(l.join("Programs").join("Windsurf").join("Windsurf.exe"));
                    candidates.push(l.join("Programs").join("windsurf").join("Windsurf.exe"));
                }
                if let Some(ref p) = pf {
                    candidates.push(p.join("Windsurf").join("Windsurf.exe"));
                }
            }
            "claude" => {
                if let Some(ref l) = local {
                    candidates.push(l.join("AnthropicClaude").join("claude.exe"));
                    candidates.push(l.join("Programs").join("claude-desktop").join("Claude.exe"));
                }
                // Check WindowsApps for Store Claude Desktop
                if let Some(ref l) = local {
                    let wa = l.join("Microsoft").join("WindowsApps");
                    if wa.join("claude.exe").is_file() {
                        candidates.push(wa.join("claude.exe"));
                    }
                }
            }
            "codex" => {
                if let Some(ref l) = local {
                    let wa = l.join("Microsoft").join("WindowsApps");
                    if let Ok(entries) = std::fs::read_dir(&wa) {
                        for entry in entries.flatten() {
                            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
                            if name.starts_with("openai.codex") {
                                let exe = entry.path().join("Codex.exe");
                                if exe.is_file() {
                                    candidates.push(exe);
                                }
                            }
                        }
                    }
                    candidates.push(l.join("Programs").join("Codex").join("Codex.exe"));
                }
            }
            _ => {}
        }
        let _ = home;
        candidates
            .into_iter()
            .find(|p| p.is_file())
            .or_else(|| crate::modules::cli_discovery::detect_ide_extra(id))
    }
    #[cfg(target_os = "macos")]
    {
        let mut candidates = Vec::new();
        let app_names: &[&str] = match id {
            "antigravity" => &["Antigravity.app"],
            "cursor" => &["Cursor.app"],
            "windsurf" => &["Windsurf.app"],
            "claude" => &["Claude.app"],
            "codex" => &["Codex.app"],
            _ => &[],
        };
        for name in app_names {
            candidates.push(PathBuf::from("/Applications").join(name));
            if let Some(ref h) = home {
                candidates.push(h.join("Applications").join(name));
            }
        }
        first_existing_file(candidates)
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let _ = home;
        match id {
            "antigravity" => find_binary_in_dirs(&["antigravity"]),
            "cursor" => find_binary_in_dirs(&["cursor"]),
            "windsurf" => find_binary_in_dirs(&["windsurf"]),
            "claude" => find_binary_in_dirs(&["claude-desktop"]),
            "codex" => find_binary_in_dirs(&["codex-desktop"]),
            _ => None,
        }
    }
}

fn detect_cli_binary(id: &str) -> Option<PathBuf> {
    let lookup_id = if id == "antigravity" { "agy" } else { id };
    if let Some(found) = crate::modules::cli_discovery::detect_binary(lookup_id) {
        return Some(found);
    }
    match id {
        "codex" => {
            if let Ok(rt) = crate::modules::codex_wakeup::resolve_cli_runtime() {
                let p = PathBuf::from(rt.binary_path);
                if p.is_file() {
                    return Some(p);
                }
            }
            if cfg!(windows) {
                find_binary_in_dirs(&["codex.exe", "codex.cmd", "codex.bat"])
            } else {
                find_binary_in_dirs(&["codex"])
            }
        }
        "claude" => crate::commands::cli_launch_path::resolve_claude_cli()
            .ok()
            .or_else(|| {
                if cfg!(windows) {
                    find_binary_in_dirs(&["claude.exe", "claude.cmd", "claude.bat"])
                } else {
                    find_binary_in_dirs(&["claude"])
                }
            }),
        "gemini_cli" => {
            if cfg!(windows) {
                find_binary_in_dirs(&["gemini.cmd", "gemini.exe", "gemini.bat"])
            } else {
                find_binary_in_dirs(&["gemini"])
            }
        }
        "antigravity" => {
            if cfg!(windows) {
                find_binary_in_dirs(&["agy.exe", "agy.cmd", "antigravity.cmd", "antigravity.exe"])
            } else {
                find_binary_in_dirs(&["agy", "antigravity"])
            }
        }
        "cursor" => {
            if cfg!(windows) {
                find_binary_in_dirs(&["cursor.cmd", "cursor.exe"])
            } else {
                find_binary_in_dirs(&["cursor"])
            }
        }
        "windsurf" => {
            if cfg!(windows) {
                find_binary_in_dirs(&["windsurf.cmd", "windsurf.exe"])
            } else {
                find_binary_in_dirs(&["windsurf"])
            }
        }
        _ => None,
    }
}

pub fn detect_single_tool(id: &str) -> Option<AiToolInstallStatus> {
    detect_all_tools().into_iter().find(|t| t.id == id)
}

pub fn detect_all_tools() -> Vec<AiToolInstallStatus> {
    let specs: Vec<(
        &str,
        &str,
        Option<&str>,
        &str,
        Option<&str>,
        Option<&str>,
        &str,
        &str,
        &str,
        &str,
    )> = vec![
        (
            "antigravity",
            "Antigravity",
            Some("agy"),
            "ide_or_cli",
            None,
            None,
            "https://antigravity.google/download",
            "https://antigravity.google/docs/getting-started/",
            "Cài Antigravity IDE hoặc CLI `agy` để bàn giao trực tiếp & dùng MCP Mesh.",
            "Install Antigravity IDE or `agy` CLI for direct handoff and MCP Mesh.",
        ),
        (
            "codex",
            "Codex (CLI & Desktop)",
            Some("codex"),
            "cli",
            Some("npm install -g @openai/codex"),
            None,
            "https://openai.com/codex/",
            "https://github.com/openai/codex",
            "Cài Codex CLI qua npm để chạy trực tiếp ngay trong AMD+ In-App Terminal.",
            "Install Codex CLI via npm to run directly inside AMD+ In-App Terminal.",
        ),
        (
            "claude",
            "Claude Code & Desktop",
            Some("claude"),
            "cli",
            Some("npm install -g @anthropic-ai/claude-code"),
            if cfg!(windows) {
                Some("winget install Anthropic.Claude")
            } else {
                None
            },
            "https://claude.ai/download",
            "https://code.claude.com/docs/en/overview",
            "Cài Claude Code CLI để chạy phiên bàn giao trực tiếp trong app (có thể kết hợp Free Claude).",
            "Install Claude Code CLI for direct in-app handoff (works with Free Claude too).",
        ),
        (
            "gemini_cli",
            "Gemini CLI",
            Some("gemini"),
            "cli",
            Some("npm install -g @google/gemini-cli"),
            None,
            "https://github.com/google-gemini/gemini-cli",
            "https://github.com/google-gemini/gemini-cli",
            "Cài Google Gemini CLI qua npm để tiếp nhận bản nén trực tiếp trong In-App Terminal.",
            "Install Google Gemini CLI via npm to resume capsules inside In-App Terminal.",
        ),
        (
            "cursor",
            "Cursor IDE",
            Some("cursor"),
            "ide",
            None,
            if cfg!(windows) {
                Some("winget install Anysphere.Cursor")
            } else {
                None
            },
            "https://www.cursor.com/downloads",
            "https://docs.cursor.com/",
            "Cài Cursor IDE để mở dự án trực tiếp và kích hoạt MCP Mesh 1-Click.",
            "Install Cursor IDE to launch workspaces directly and use 1-Click MCP Mesh.",
        ),
        (
            "windsurf",
            "Windsurf IDE",
            Some("windsurf"),
            "ide",
            None,
            if cfg!(windows) {
                Some("winget install Codeium.Windsurf")
            } else {
                None
            },
            "https://windsurf.com/download",
            "https://docs.windsurf.com/",
            "Cài Windsurf IDE để đồng bộ ngữ cảnh bàn giao và mở dự án trực tiếp.",
            "Install Windsurf IDE to sync handoff capsules and open workspaces directly.",
        ),
    ];

    specs
        .into_iter()
        .map(
            |(
                id,
                name,
                cli_name,
                mode,
                install_cli,
                install_ide,
                download_url,
                docs_url,
                notes_vi,
                notes_en,
            )| {
                let cli_path = detect_cli_binary(id);
                let ide_path = detect_ide_binary(id);
                let cli_installed = cli_path.is_some();
                let ide_installed = ide_path.is_some();

                let can_direct_handoff = match mode {
                    "cli" => cli_installed,
                    "ide" => ide_installed || cli_installed,
                    _ => ide_installed || cli_installed,
                };

                let missing_reason = if can_direct_handoff {
                    None
                } else {
                    Some(match mode {
                        "cli" => format!(
                            "Chưa cài đặt {} CLI — hiện chỉ có thể bấm 'Nén ngay'. Hãy vào tab Hướng dẫn & Cài đặt để cài.",
                            name
                        ),
                        _ => format!(
                            "Chưa cài đặt {} — hiện chỉ có thể bấm 'Nén ngay'. Hãy vào tab Hướng dẫn & Cài đặt để cài.",
                            name
                        ),
                    })
                };

                AiToolInstallStatus {
                    id: id.to_string(),
                    name: name.to_string(),
                    cli_name: cli_name.map(str::to_string),
                    cli_installed,
                    cli_path: cli_path.map(|p| p.to_string_lossy().to_string()),
                    ide_installed,
                    ide_path: ide_path.map(|p| p.to_string_lossy().to_string()),
                    can_direct_handoff,
                    direct_handoff_mode: mode.to_string(),
                    missing_reason,
                    install_cli_command: install_cli.map(str::to_string),
                    install_ide_command: install_ide.map(str::to_string),
                    download_url: download_url.to_string(),
                    docs_url: docs_url.to_string(),
                    notes_vi: notes_vi.to_string(),
                    notes_en: notes_en.to_string(),
                }
            },
        )
        .collect()
}

pub fn detect_prerequisites() -> Vec<SystemPrerequisiteStatus> {
    let node_path = if cfg!(windows) {
        find_binary_in_dirs(&["node.exe"])
    } else {
        find_binary_in_dirs(&["node"])
    };
    let npm_path = if cfg!(windows) {
        find_binary_in_dirs(&["npm.cmd", "npm.exe"])
    } else {
        find_binary_in_dirs(&["npm"])
    };
    let git_path = if cfg!(windows) {
        find_binary_in_dirs(&["git.exe"])
    } else {
        find_binary_in_dirs(&["git"])
    };
    let uv_path = if cfg!(windows) {
        find_binary_in_dirs(&["uv.exe"])
    } else {
        find_binary_in_dirs(&["uv"])
    };
    let amdpit_cli_path = crate::commands::desktop_cli::ensure_installed_cli_path(false)
        .ok()
        .filter(|(_, ok)| *ok)
        .map(|(p, _)| p);

    vec![
        SystemPrerequisiteStatus {
            id: "node".to_string(),
            name: "Node.js".to_string(),
            installed: node_path.is_some(),
            path: node_path.map(|p| p.to_string_lossy().to_string()),
            install_command: if cfg!(windows) {
                Some("winget install OpenJS.NodeJS.LTS".to_string())
            } else {
                Some("brew install node".to_string())
            },
            download_url: "https://nodejs.org/".to_string(),
        },
        SystemPrerequisiteStatus {
            id: "npm".to_string(),
            name: "npm".to_string(),
            installed: npm_path.is_some(),
            path: npm_path.map(|p| p.to_string_lossy().to_string()),
            install_command: None,
            download_url: "https://nodejs.org/".to_string(),
        },
        SystemPrerequisiteStatus {
            id: "git".to_string(),
            name: "Git".to_string(),
            installed: git_path.is_some(),
            path: git_path.map(|p| p.to_string_lossy().to_string()),
            install_command: if cfg!(windows) {
                Some("winget install Git.Git".to_string())
            } else {
                Some("brew install git".to_string())
            },
            download_url: "https://git-scm.com/downloads".to_string(),
        },
        SystemPrerequisiteStatus {
            id: "uv".to_string(),
            name: "uv (Python / Free Claude)".to_string(),
            installed: uv_path.is_some(),
            path: uv_path.map(|p| p.to_string_lossy().to_string()),
            install_command: if cfg!(windows) {
                Some("powershell -ExecutionPolicy ByPass -c \"irm https://astral.sh/uv/install.ps1 | iex\"".to_string())
            } else {
                Some("curl -LsSf https://astral.sh/uv/install.sh | sh".to_string())
            },
            download_url: "https://docs.astral.sh/uv/".to_string(),
        },
        SystemPrerequisiteStatus {
            id: "amdpit_cli".to_string(),
            name: "amdpit-cli V2.0.0 (MCP Mesh)".to_string(),
            installed: amdpit_cli_path.is_some(),
            path: amdpit_cli_path.map(|p| p.to_string_lossy().to_string()),
            install_command: None,
            download_url: String::new(),
        },
    ]
}

pub fn check_direct_handoff_allowed(target_app: &str) -> Result<AiToolInstallStatus, String> {
    let norm = crate::modules::handoff_mesh_store::normalize_app_id(target_app);
    let status = detect_single_tool(&norm)
        .ok_or_else(|| format!("Không hỗ trợ ứng dụng đích: {target_app}"))?;
    if !status.can_direct_handoff {
        return Err(status.missing_reason.clone().unwrap_or_else(|| {
            format!(
                "{} chưa được cài đặt trên máy — chỉ có thể nén ngữ cảnh (Nén ngay).",
                status.name
            )
        }));
    }
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_all_expected_ai_tools_metadata() {
        let tools = detect_all_tools();
        let ids: Vec<&str> = tools.iter().map(|t| t.id.as_str()).collect();
        assert!(ids.contains(&"antigravity"));
        assert!(ids.contains(&"codex"));
        assert!(ids.contains(&"claude"));
        assert!(ids.contains(&"gemini_cli"));
        assert!(ids.contains(&"cursor"));
        assert!(ids.contains(&"windsurf"));
    }

    #[test]
    fn missing_tool_provides_clear_reason_when_cannot_direct_handoff() {
        for tool in detect_all_tools() {
            if !tool.can_direct_handoff {
                assert!(tool.missing_reason.is_some());
            } else {
                assert!(tool.missing_reason.is_none());
            }
        }
    }

    #[test]
    fn detects_prerequisites_list() {
        let prereqs = detect_prerequisites();
        assert_eq!(prereqs.len(), 5);
        assert!(prereqs.iter().any(|p| p.id == "node"));
        assert!(prereqs.iter().any(|p| p.id == "uv"));
    }
}
