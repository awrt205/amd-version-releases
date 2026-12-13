//! Bộ bàn giao & mở tiếp phiên làm việc sang ứng dụng AI đích của AMD+Pit (tác giả: AMD+).
//!
//! - Tùy chọn đồng bộ `.amd-handoff/LATEST.md` trong thư mục dự án (ghi nguyên tử).
//! - Tùy chọn tự thêm `.amd-handoff/` vào `.git/info/exclude` (không sửa `.gitignore` chung).
//! - Tạo Resume Prompt gọn và mở nhanh phiên trên Codex CLI / Claude CLI / Clipboard.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(any(target_os = "windows", test))]
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use serde::Serialize;

use super::atomic_write;
use super::handoff_mesh_store::{normalize_app_id, HandoffSnapshot};

const WORKSPACE_HANDOFF_DIR: &str = ".amd-handoff";
const WORKSPACE_HANDOFF_FILE: &str = "LATEST.md";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContinueInAppResult {
    pub snapshot_id: String,
    pub target_app: String,
    pub launch_mode: String,
    pub launched: bool,
    pub resume_prompt: String,
    pub workspace_file_path: Option<String>,
    pub resolved_cli_path: Option<String>,
    pub terminal_session_id: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ResolvedHandoffCli {
    executable: PathBuf,
    node_path: Option<PathBuf>,
}

pub fn sync_workspace_handoff_file(
    snapshot: &HandoffSnapshot,
    auto_git_exclude: bool,
) -> Result<PathBuf, String> {
    let ws = Path::new(snapshot.workspace_path.trim());
    if !ws.is_dir() {
        return Err("Workspace directory does not exist on disk.".to_string());
    }
    let dir = ws.join(WORKSPACE_HANDOFF_DIR);
    fs::create_dir_all(&dir)
        .map_err(|err| format!("Failed to create {WORKSPACE_HANDOFF_DIR}: {err}"))?;
    let latest_path = dir.join(WORKSPACE_HANDOFF_FILE);
    atomic_write::write_string_atomic(&latest_path, &snapshot.markdown_capsule)?;

    if auto_git_exclude {
        let _ = ensure_git_local_exclude(ws);
    }
    Ok(latest_path)
}

/// Adds `.amd-handoff/` to `.git/info/exclude` so the local bridge file never
/// dirties `git status` or modifies `.gitignore`.
pub fn ensure_git_local_exclude(workspace: &Path) -> Result<bool, String> {
    let git_dir = workspace.join(".git");
    if !git_dir.is_dir() {
        return Ok(false);
    }
    let info_dir = git_dir.join("info");
    fs::create_dir_all(&info_dir).map_err(|err| err.to_string())?;
    let exclude_path = info_dir.join("exclude");
    let existing = fs::read_to_string(&exclude_path).unwrap_or_default();
    let already_present = existing
        .lines()
        .any(|line| matches!(line.trim(), ".amd-handoff" | ".amd-handoff/"));
    if already_present {
        return Ok(false);
    }
    let mut updated = existing;
    if !updated.is_empty() && !updated.ends_with('\n') {
        updated.push('\n');
    }
    updated.push_str("# AMD+ local cross-app handoff bridge\n.amd-handoff/\n");
    atomic_write::write_string_atomic(&exclude_path, &updated)?;
    Ok(true)
}

pub fn build_resume_prompt(snapshot: &HandoffSnapshot, target_app: &str) -> String {
    let target = normalize_app_id(target_app);
    let mut prompt = String::with_capacity(1024);
    prompt.push_str(&format!(
        "Continue unfinished work handed off from `{}` via AMD+ Handoff (`{}`).\n",
        snapshot.source_app, snapshot.id
    ));
    prompt.push_str(&format!(
        "1. If the `amd-plus-mesh` MCP server is connected, call `handoff_claim_snapshot(snapshotId: \"{}\", consumerApp: \"{}\")` and `mesh_poll_tasks(workspacePath: \"{}\", targetApp: \"{}\")`.\n",
        snapshot.id, target, snapshot.workspace_path, target
    ));
    prompt.push_str(
        "2. Otherwise read `.amd-handoff/LATEST.md` or use the compact summary below and continue directly:\n\n",
    );
    prompt.push_str(&snapshot.markdown_capsule);
    prompt
}

fn collect_common_extra_cli_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(home) = dirs::home_dir() {
        for rel in [
            ".local/bin",
            ".bun/bin",
            ".volta/bin",
            ".cargo/bin",
            "scoop/shims",
        ] {
            dirs.push(home.join(rel));
        }
    }
    #[cfg(target_os = "windows")]
    if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(
            PathBuf::from(local_app_data)
                .join("Microsoft")
                .join("WindowsApps"),
        );
    }
    dirs
}

#[cfg(target_os = "windows")]
fn detect_codex_extension_cli() -> Option<PathBuf> {
    let home = dirs::home_dir()?;
    let arch_dir = if cfg!(target_arch = "aarch64") {
        "windows-arm64"
    } else {
        "windows-x86_64"
    };
    let extension_roots = [
        home.join(".antigravity").join("extensions"),
        home.join(".vscode").join("extensions"),
        home.join(".cursor").join("extensions"),
    ];
    let mut candidates: Vec<PathBuf> = Vec::new();
    for root in extension_roots {
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name_str) = name.to_str() else {
                continue;
            };
            let lower = name_str.to_ascii_lowercase();
            if lower == "openai.chatgpt" || lower.starts_with("openai.chatgpt-") {
                let candidate = entry
                    .path()
                    .join("bin")
                    .join(arch_dir)
                    .join("codex.exe");
                if crate::commands::cli_launch_path::executable_file(&candidate) {
                    candidates.push(candidate);
                }
            }
        }
    }
    candidates.sort();
    candidates.pop()
}

fn resolve_codex_cli() -> Option<ResolvedHandoffCli> {
    if let Ok(runtime) = crate::modules::codex_wakeup::resolve_cli_runtime() {
        let executable = PathBuf::from(&runtime.binary_path);
        if executable.is_file() {
            return Some(ResolvedHandoffCli {
                executable,
                node_path: runtime.node_path.map(PathBuf::from),
            });
        }
    }

    let names: &[&str] = if cfg!(windows) {
        &["codex.exe", "codex.cmd", "codex.bat"]
    } else {
        &["codex"]
    };
    if let Some(found) = collect_common_extra_cli_dirs()
        .into_iter()
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|file| crate::commands::cli_launch_path::executable_file(file))
    {
        return Some(ResolvedHandoffCli {
            executable: found,
            node_path: None,
        });
    }

    #[cfg(target_os = "windows")]
    if let Some(found) = detect_codex_extension_cli() {
        return Some(ResolvedHandoffCli {
            executable: found,
            node_path: None,
        });
    }

    None
}

fn resolve_claude_cli() -> Option<ResolvedHandoffCli> {
    crate::commands::cli_launch_path::resolve_claude_cli()
        .ok()
        .map(|executable| ResolvedHandoffCli {
            executable,
            node_path: None,
        })
}

fn resolve_gemini_cli() -> Option<ResolvedHandoffCli> {
    let mut dirs = crate::modules::codex_wakeup::collect_runtime_search_dirs();
    dirs.extend(collect_common_extra_cli_dirs());
    let names: &[&str] = if cfg!(windows) {
        &["gemini.cmd", "gemini.exe", "gemini.bat"]
    } else {
        &["gemini"]
    };
    dirs.into_iter()
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|file| crate::commands::cli_launch_path::executable_file(file))
        .map(|executable| ResolvedHandoffCli {
            executable,
            node_path: None,
        })
}

fn resolve_target_cli(target: &str) -> Option<ResolvedHandoffCli> {
    match target {
        "codex" => resolve_codex_cli(),
        "claude" => resolve_claude_cli(),
        "gemini_cli" => resolve_gemini_cli(),
        _ => None,
    }
}

fn target_cli_display_label(target: &str) -> &'static str {
    match target {
        "codex" => "Codex CLI",
        "claude" => "Claude Code CLI",
        "gemini_cli" => "Gemini CLI",
        _ => "AI CLI",
    }
}

#[cfg(any(target_os = "windows", test))]
fn ps_single_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

#[cfg(any(target_os = "windows", test))]
fn build_windows_powershell_script(
    workspace: &Path,
    cli: &ResolvedHandoffCli,
    prompt: &str,
) -> String {
    let mut lines = Vec::new();
    lines.push(format!(
        "Set-Location -LiteralPath {}",
        ps_single_quote(&workspace.to_string_lossy())
    ));

    let mut path_prefixes: Vec<String> = Vec::new();
    if let Some(node) = &cli.node_path {
        if let Some(parent) = node.parent() {
            let text = parent.to_string_lossy().to_string();
            if !text.is_empty() && !path_prefixes.contains(&text) {
                path_prefixes.push(text);
            }
        }
    }
    if let Some(parent) = cli.executable.parent() {
        let text = parent.to_string_lossy().to_string();
        if !text.is_empty() && !path_prefixes.contains(&text) {
            path_prefixes.push(text);
        }
    }
    if !path_prefixes.is_empty() {
        let prefix = path_prefixes.join(";");
        lines.push(format!(
            "$env:PATH = {} + ';' + $env:PATH",
            ps_single_quote(&prefix)
        ));
    }

    if let Some(node) = &cli.node_path {
        lines.push(format!(
            "& {} {} {}",
            ps_single_quote(&node.to_string_lossy()),
            ps_single_quote(&cli.executable.to_string_lossy()),
            ps_single_quote(prompt)
        ));
    } else {
        lines.push(format!(
            "& {} {}",
            ps_single_quote(&cli.executable.to_string_lossy()),
            ps_single_quote(prompt)
        ));
    }

    lines.join("; ")
}

#[cfg(any(target_os = "windows", test))]
fn encode_powershell_utf16le_base64(script: &str) -> String {
    let utf16_bytes: Vec<u8> = script
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect();
    BASE64_STANDARD.encode(utf16_bytes)
}

#[cfg(any(target_os = "macos", test))]
fn sh_single_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\"'\"'"))
}

fn spawn_terminal_with_cli(
    workspace: &Path,
    cli: &ResolvedHandoffCli,
    prompt: &str,
) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        let ps_script = build_windows_powershell_script(workspace, cli, prompt);
        let encoded = encode_powershell_utf16le_base64(&ps_script);
        Command::new("cmd")
            .args([
                "/C",
                "start",
                "AMD+ Handoff Resume",
                "powershell.exe",
                "-NoExit",
                "-EncodedCommand",
                &encoded,
            ])
            .spawn()
            .map_err(|err| format!("Failed to open Windows terminal: {err}"))?;
        Ok(true)
    }
    #[cfg(target_os = "macos")]
    {
        let cd_cmd = format!("cd {}", sh_single_quote(&workspace.to_string_lossy()));
        let run_cmd = if let Some(node) = &cli.node_path {
            format!(
                "{} {} {}",
                sh_single_quote(&node.to_string_lossy()),
                sh_single_quote(&cli.executable.to_string_lossy()),
                sh_single_quote(prompt)
            )
        } else {
            format!(
                "{} {}",
                sh_single_quote(&cli.executable.to_string_lossy()),
                sh_single_quote(prompt)
            )
        };
        let shell_line = format!("{cd_cmd} && {run_cmd}")
            .replace('\\', "\\\\")
            .replace('"', "\\\"");
        let apple_script = format!("tell application \"Terminal\" to do script \"{shell_line}\"");
        Command::new("osascript")
            .args(["-e", &apple_script])
            .spawn()
            .map_err(|err| format!("Failed to open macOS Terminal: {err}"))?;
        Ok(true)
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let _ = (workspace, cli, prompt);
        Ok(false)
    }
}

pub fn continue_in_target_app(
    app: Option<tauri::AppHandle>,
    snapshot: &HandoffSnapshot,
    target_app: &str,
    launch_mode: &str,
) -> Result<ContinueInAppResult, String> {
    let target = normalize_app_id(target_app);
    let settings = super::handoff_mesh_store::get_settings().unwrap_or_default();
    let ws = Path::new(snapshot.workspace_path.trim());

    let workspace_file_path = if ws.is_dir() && settings.sync_workspace_file {
        sync_workspace_handoff_file(snapshot, settings.auto_git_exclude)
            .ok()
            .map(|p| p.to_string_lossy().to_string())
    } else {
        None
    };

    let resume_prompt = build_resume_prompt(snapshot, &target);
    let mut launched = false;
    let mut resolved_cli_path: Option<String> = None;
    let mut terminal_session_id: Option<String> = None;
    let mut message = format!(
        "Đã chuẩn bị bản bàn giao `{}` cho `{target}`. Resume prompt đã sẵn sàng để dán hoặc tự nạp qua MCP.",
        snapshot.id
    );

    // Chặn chuyển trực tiếp khi thiếu IDE/CLI (chỉ cho phép copy/nén capsule)
    if matches!(launch_mode, "cli" | "in_app" | "ide") {
        let tool_status = super::handoff_runtime::check_direct_handoff_allowed(&target)?;
        let label = target_cli_display_label(&target);
        let short_cli_prompt = format!(
            "Continue AMD+ handoff {} from {}. Call handoff_get_snapshot(snapshotId: \"{}\") or read .amd-handoff/LATEST.md and proceed.",
            snapshot.id, snapshot.source_app, snapshot.id
        );

        if launch_mode == "ide" || matches!(target.as_str(), "antigravity" | "cursor" | "windsurf") {
            let ws_arg = if ws.is_dir() {
                Some(snapshot.workspace_path.as_str())
            } else {
                None
            };
            match super::in_app_terminal::launch_ide_app(&target, ws_arg) {
                Ok(msg) => {
                    launched = true;
                    resolved_cli_path = tool_status.ide_path.or(tool_status.cli_path);
                    message = format!("{msg} Resume prompt đã được sao chép vào Clipboard & lưu .amd-handoff/LATEST.md.");
                }
                Err(err) => {
                    return Err(err);
                }
            }
        } else if !ws.is_dir() {
            message = format!(
                "Thư mục dự án không tồn tại trên đĩa (`{}`). Resume prompt đã được sao chép vào Clipboard để bạn dán thủ công.",
                snapshot.workspace_path
            );
        } else if matches!(target.as_str(), "codex" | "claude" | "gemini_cli") {
            match resolve_target_cli(&target) {
                Some(cli) => {
                    let exe_display = cli.executable.to_string_lossy().to_string();
                    resolved_cli_path = Some(exe_display.clone());
                    if launch_mode == "in_app" {
                        if let Some(app_handle) = app {
                            let (program, args) = if let Some(node) = &cli.node_path {
                                (
                                    node.to_string_lossy().to_string(),
                                    vec![exe_display.clone(), short_cli_prompt.clone()],
                                )
                            } else {
                                (exe_display.clone(), vec![short_cli_prompt.clone()])
                            };
                            let req = super::in_app_terminal::CreateTerminalSessionRequest {
                                title: format!("{label} · {}", snapshot.id),
                                app_kind: target.clone(),
                                program: Some(program),
                                args,
                                initial_command: None,
                                cwd: Some(snapshot.workspace_path.clone()),
                                env: std::collections::HashMap::new(),
                                cols: Some(110),
                                rows: Some(28),
                            };
                            match super::in_app_terminal::create_session(app_handle, req) {
                                Ok(info) => {
                                    launched = true;
                                    terminal_session_id = Some(info.session_id);
                                    message = format!(
                                        "Đã mở {label} trực tiếp trong In-App Runner của AMD+ (`{exe_display}`)!"
                                    );
                                }
                                Err(err) => {
                                    return Err(format!("Không thể mở {label} trong In-App Runner: {err}"));
                                }
                            }
                        } else {
                            return Err("Thiếu ngữ cảnh AppHandle để mở In-App Terminal.".to_string());
                        }
                    } else {
                        match spawn_terminal_with_cli(ws, &cli, &short_cli_prompt) {
                            Ok(true) => {
                                launched = true;
                                message = format!(
                                    "Đã mở terminal {label} (`{exe_display}`) kèm lệnh tiếp nhận Handoff!"
                                );
                            }
                            Ok(false) => {
                                message = format!(
                                    "Hệ điều hành hiện tại chưa hỗ trợ tự mở terminal {label}. Resume prompt đã được sao chép vào Clipboard & lưu tại .amd-handoff/LATEST.md."
                                );
                            }
                            Err(err) => {
                                message = format!(
                                    "Không thể mở terminal {label} ({err}). Resume prompt đã được sao chép vào Clipboard & lưu tại .amd-handoff/LATEST.md."
                                );
                            }
                        }
                    }
                }
                None => {
                    return Err(format!(
                        "Không tìm thấy {label} trên máy — chỉ có thể Nén ngay. Vui lòng vào tab Hướng dẫn & Cài đặt để cài trước."
                    ));
                }
            }
        }
    }

    Ok(ContinueInAppResult {
        snapshot_id: snapshot.id.clone(),
        target_app: target,
        launch_mode: launch_mode.to_string(),
        launched,
        resume_prompt,
        workspace_file_path,
        resolved_cli_path,
        terminal_session_id,
        message,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_handoff_dir_to_git_local_exclude_idempotently() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join(".git").join("info")).unwrap();
        assert!(ensure_git_local_exclude(dir.path()).unwrap());
        assert!(!ensure_git_local_exclude(dir.path()).unwrap());
        let text = fs::read_to_string(dir.path().join(".git/info/exclude")).unwrap();
        assert!(text.contains(".amd-handoff/"));
    }

    #[test]
    fn builds_and_encodes_windows_powershell_script_safely() {
        let cli = ResolvedHandoffCli {
            executable: PathBuf::from(r"C:\Program Files\WindowsApps\OpenAI.Codex\app\resources\codex.exe"),
            node_path: None,
        };
        let ws = Path::new(r"C:\Users\Admin\O'Reilly Projects\amd+");
        let prompt = "Continue AMD+ handoff snap-1 from antigravity. Call handoff_get_snapshot(snapshotId: \"snap-1\") & proceed with $env.";
        let script = build_windows_powershell_script(ws, &cli, prompt);

        assert!(script.contains("Set-Location -LiteralPath 'C:\\Users\\Admin\\O''Reilly Projects\\amd+'"));
        assert!(script.contains("$env:PATH = 'C:\\Program Files\\WindowsApps\\OpenAI.Codex\\app\\resources' + ';' + $env:PATH"));
        assert!(script.contains("& 'C:\\Program Files\\WindowsApps\\OpenAI.Codex\\app\\resources\\codex.exe' 'Continue AMD+ handoff snap-1"));

        let encoded = encode_powershell_utf16le_base64(&script);
        let decoded_bytes = BASE64_STANDARD.decode(&encoded).unwrap();
        assert_eq!(decoded_bytes.len() % 2, 0);
        let utf16: Vec<u16> = decoded_bytes
            .chunks_exact(2)
            .map(|chunk| u16::from_le_bytes([chunk[0], chunk[1]]))
            .collect();
        let decoded_script = String::from_utf16(&utf16).unwrap();
        assert_eq!(decoded_script, script);
    }

    #[test]
    fn builds_windows_powershell_script_with_node_wrapper() {
        let cli = ResolvedHandoffCli {
            executable: PathBuf::from(r"C:\Users\Admin\AppData\Roaming\npm\node_modules\@openai\codex\bin\codex.js"),
            node_path: Some(PathBuf::from(r"C:\Program Files\nodejs\node.exe")),
        };
        let ws = Path::new(r"C:\Work\demo");
        let script = build_windows_powershell_script(ws, &cli, "Resume work");
        assert!(script.contains("& 'C:\\Program Files\\nodejs\\node.exe' 'C:\\Users\\Admin\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js' 'Resume work'"));
    }

    #[test]
    fn resolve_target_cli_returns_none_for_unknown_target() {
        assert!(resolve_target_cli("unknown_app").is_none());
    }

    #[test]
    fn quotes_posix_shell_arguments_safely() {
        assert_eq!(sh_single_quote("/tmp/my app/o'reilly"), "'/tmp/my app/o'\"'\"'reilly'");
    }
}
