//! Project identification, git branch/worktree resolution, boundary checks,
//! and host / `agy-fast` coexistence detection.

use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectIdentity {
    pub workspace_root: PathBuf,
    pub project_key: String,
    pub git_branch: String,
    pub worktree_id: String,
    pub db_path: PathBuf,
    pub spool_dir: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HostProfile {
    AntigravityWithAgyFast,
    AntigravityStandalone,
    ClaudeCode,
    Codex,
    Cursor,
    GeminiCli,
    Windsurf,
    Copilot,
    Kiro,
    OpenCode,
    Generic,
}

impl HostProfile {
    pub fn from_host_id(host: &str, agy_fast_present: bool) -> Self {
        match host.trim().to_ascii_lowercase().as_str() {
            "antigravity" | "antigravity-cli" | "agy" => {
                if agy_fast_present {
                    Self::AntigravityWithAgyFast
                } else {
                    Self::AntigravityStandalone
                }
            }
            "claude" | "claude-code" | "claude_code" => Self::ClaudeCode,
            "codex" => Self::Codex,
            "cursor" => Self::Cursor,
            "gemini" | "gemini-cli" | "gemini_cli" => Self::GeminiCli,
            "windsurf" => Self::Windsurf,
            "copilot" | "copilot-cli" | "github-copilot" | "vscode" => Self::Copilot,
            "kiro" => Self::Kiro,
            "opencode" | "trae" => Self::OpenCode,
            _ => Self::Generic,
        }
    }

    pub fn supports_post_tool_replace(self) -> bool {
        matches!(
            self,
            Self::ClaudeCode | Self::GeminiCli | Self::Copilot | Self::OpenCode
        )
    }

    pub fn is_antigravity(self) -> bool {
        matches!(
            self,
            Self::AntigravityWithAgyFast | Self::AntigravityStandalone
        )
    }

    pub fn defer_code_ops_to_agy_fast(self) -> bool {
        self == Self::AntigravityWithAgyFast
    }
}

/// Detects whether `agy-fast` plugin is installed and enabled for Antigravity.
pub fn detect_agy_fast_installed() -> bool {
    let Some(home) = dirs::home_dir() else {
        return false;
    };
    detect_agy_fast_in_home(&home)
}

pub fn detect_agy_fast_in_home(home: &Path) -> bool {
    let plugin_dir = home
        .join(".gemini")
        .join("config")
        .join("plugins")
        .join("agy-fast");
    if !plugin_dir.join("plugin.json").is_file() {
        return false;
    }
    if plugin_dir.join(".amd_disabled").exists() {
        return false;
    }
    let cfg_path = home
        .join(".gemini")
        .join("config")
        .join("plugins_config.json");
    if let Ok(raw) = std::fs::read_to_string(&cfg_path) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
            if val
                .get("plugins")
                .and_then(|p| p.get("agy-fast"))
                .and_then(|e| e.get("enabled"))
                .and_then(|b| b.as_bool())
                == Some(false)
            {
                return false;
            }
        }
    }
    true
}

pub fn context_root_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("AMD_CONTEXT_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".amd-plus")
        .join("context")
}

fn run_git_short(dir: &Path, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new("git");
    cmd.current_dir(dir).args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let output = crate::modules::process_timeout::output_with_timeout(
        &mut cmd,
        Duration::from_millis(600),
    )
    .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    (!text.is_empty()).then_some(text)
}

fn sha256_prefix16(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(16);
    for b in &digest[..8] {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{:02x}", b);
    }
    hex
}

pub fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

pub fn canonical_or_lexical(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| normalize_lexical(path))
}

/// Checks whether `target` stays strictly inside `root` (blocks traversal & symlink escape).
pub fn is_inside_project(root: &Path, target: &Path) -> bool {
    let root_c = canonical_or_lexical(root);
    let target_c = canonical_or_lexical(target);
    #[cfg(windows)]
    {
        let r = root_c
            .to_string_lossy()
            .replace('\\', "/")
            .to_ascii_lowercase();
        let t = target_c
            .to_string_lossy()
            .replace('\\', "/")
            .to_ascii_lowercase();
        if t == r {
            return true;
        }
        let prefix = if r.ends_with('/') {
            r
        } else {
            format!("{r}/")
        };
        t.starts_with(&prefix)
    }
    #[cfg(not(windows))]
    {
        target_c.starts_with(&root_c)
    }
}

pub fn resolve_project(workspace: &Path) -> ProjectIdentity {
    let resolved_ws = canonical_or_lexical(workspace);
    let git_common = run_git_short(&resolved_ws, &["rev-parse", "--git-common-dir"])
        .map(|rel| {
            let p = PathBuf::from(&rel);
            if p.is_absolute() {
                canonical_or_lexical(&p)
            } else {
                canonical_or_lexical(&resolved_ws.join(p))
            }
        })
        .unwrap_or_else(|| resolved_ws.clone());

    let branch = run_git_short(&resolved_ws, &["rev-parse", "--abbrev-ref", "HEAD"])
        .unwrap_or_else(|| "default".to_string());

    let key_input = git_common
        .to_string_lossy()
        .replace('\\', "/")
        .to_ascii_lowercase();
    let project_key = sha256_prefix16(&key_input);

    let wt_input = resolved_ws
        .to_string_lossy()
        .replace('\\', "/")
        .to_ascii_lowercase();
    let worktree_id = sha256_prefix16(&wt_input);

    let project_dir = context_root_dir().join("projects").join(&project_key);
    let db_path = project_dir.join("context.db");
    let spool_dir = project_dir.join("pending");

    ProjectIdentity {
        workspace_root: resolved_ws,
        project_key,
        git_branch: branch,
        worktree_id,
        db_path,
        spool_dir,
    }
}
