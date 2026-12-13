//! Bộ nén ngữ cảnh Hybrid cho tính năng Bàn giao liên ứng dụng của AMD+Pit (tác giả: AMD+).
//!
//! Tầng 1 (Trích xuất cục bộ bằng Rust — 0 token, ~5–30ms):
//!   - Đọc transcript chỉ-đọc (read-only) từ Antigravity, Codex, Claude Code và các phiên JSONL.
//!   - Kiểm tra nhanh nhánh Git, `git status --short` và `git diff --stat`.
//!   - Tạo bản nén Markdown Handoff Capsule siêu gọn (~1.5–4 KB).
//!
//! Tầng 2 (Tùy chọn tóm tắt sâu bằng LLM):
//!   - Khi `compression_mode == "hybrid"` và người dùng bật Codex API Service hoặc endpoint ngoài,
//!     tự động tinh gọn bản nén Tầng 1; tự fallback về Tầng 1 nếu có lỗi hoặc hết thời gian chờ.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use chrono::Utc;
use serde_json::{json, Value};
use uuid::Uuid;

use super::handoff_mesh_store::{
    self, estimate_tokens_from_text, normalize_app_id, normalize_workspace_key,
    HandoffMeshSettings, HandoffSnapshot,
};

const MAX_CAPSULE_CHARS: usize = 6_000;

#[derive(Debug, Default, Clone)]
pub struct CreateSnapshotRequest {
    pub workspace_path: String,
    pub source_app: String,
    pub source_session_id: Option<String>,
    pub trigger_reason: String,
    pub source_context_tokens: u64,
    pub source_context_limit: u64,
    pub source_context_percent: f64,
    pub goal: Option<String>,
    pub summary: Option<String>,
    pub completed_work: Vec<String>,
    pub next_steps: Vec<String>,
    pub active_files: Vec<String>,
    pub use_transcript_extractor: bool,
}

#[derive(Debug, Default, Clone)]
struct ExtractedTranscript {
    goal: String,
    user_prompts: Vec<String>,
    assistant_highlights: Vec<String>,
    completed_work: Vec<String>,
    next_steps: Vec<String>,
    active_files: Vec<String>,
    context_tokens: u64,
    context_limit: u64,
    model_name: Option<String>,
}

#[derive(Debug, Default, Clone)]
struct GitWorkspaceState {
    branch: Option<String>,
    status_short: String,
    diff_stat: String,
    changed_files: Vec<String>,
}

fn truncate_chars(text: &str, max_chars: usize) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= max_chars {
        return trimmed.to_string();
    }
    let prefix: String = trimmed.chars().take(max_chars.saturating_sub(3)).collect();
    format!("{prefix}...")
}

fn clean_single_line(text: &str, max_chars: usize) -> String {
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    truncate_chars(&collapsed, max_chars)
}

fn push_unique(target: &mut Vec<String>, seen: &mut HashSet<String>, value: String, max_len: usize) {
    if target.len() >= max_len {
        return;
    }
    let clean = value.trim().to_string();
    if clean.is_empty() {
        return;
    }
    let key = clean.to_ascii_lowercase();
    if seen.insert(key) {
        target.push(clean);
    }
}

fn run_git_capture(workspace: &Path, args: &[&str]) -> Option<String> {
    if !workspace.is_dir() {
        return None;
    }
    let mut cmd = Command::new("git");
    cmd.current_dir(workspace).args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let output =
        super::process_timeout::output_with_timeout(&mut cmd, Duration::from_secs(2)).ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    (!text.is_empty()).then_some(text)
}

fn inspect_git_state(workspace_path: &str) -> GitWorkspaceState {
    let path = Path::new(workspace_path.trim());
    if !path.is_dir() {
        return GitWorkspaceState::default();
    }
    let branch = run_git_capture(path, &["rev-parse", "--abbrev-ref", "HEAD"]);
    let status_short = run_git_capture(path, &["status", "--short"]).unwrap_or_default();
    let diff_stat = run_git_capture(path, &["diff", "--stat"]).unwrap_or_default();
    let mut changed_files = Vec::new();
    let mut seen = HashSet::new();
    for line in status_short.lines().take(25) {
        let file = line.get(3..).unwrap_or(line).trim();
        if let Some((_, renamed)) = file.split_once(" -> ") {
            push_unique(&mut changed_files, &mut seen, renamed.to_string(), 20);
        } else {
            push_unique(&mut changed_files, &mut seen, file.to_string(), 20);
        }
    }
    GitWorkspaceState {
        branch,
        status_short: truncate_chars(&status_short, 900),
        diff_stat: truncate_chars(&diff_stat, 600),
        changed_files,
    }
}

fn find_antigravity_transcript_file(session_id: &str) -> Option<(PathBuf, PathBuf)> {
    let home = dirs::home_dir()?;
    let mut roots = Vec::new();
    if let Ok(env_dir) = std::env::var("ANTIGRAVITY_APP_DATA_DIR") {
        let trimmed = env_dir.trim();
        if !trimmed.is_empty() {
            roots.push(PathBuf::from(trimmed).join("brain"));
        }
    }
    roots.push(home.join(".gemini").join("antigravity").join("brain"));
    roots.push(home.join(".gemini").join("antigravity-ide").join("brain"));
    roots.push(home.join(".gemini").join("antigravity-cli").join("brain"));

    for root in roots {
        let brain_dir = root.join(session_id);
        let tr = brain_dir
            .join(".system_generated")
            .join("logs")
            .join("transcript.jsonl");
        if tr.is_file() {
            return Some((brain_dir, tr));
        }
    }
    None
}

fn find_matching_jsonl_file(root: &Path, session_id: Option<&str>, workspace_key: &str) -> Option<PathBuf> {
    if !root.is_dir() {
        return None;
    }
    let mut files: Vec<(PathBuf, i64)> = Vec::new();
    collect_jsonl_files(root, 5, &mut files);
    files.sort_by(|a, b| b.1.cmp(&a.1));

    if let Some(sid) = session_id.filter(|s| !s.trim().is_empty()) {
        if let Some((path, _)) = files.iter().find(|(p, _)| {
            p.file_stem()
                .and_then(|s| s.to_str())
                .is_some_and(|stem| stem == sid || stem.contains(sid))
        }) {
            return Some(path.clone());
        }
    }

    if !workspace_key.is_empty() {
        for (path, _) in files.iter().take(20) {
            if let Ok(content) = fs::read_to_string(path) {
                let head: String = content.chars().take(4096).collect();
                let normalized_head = head.replace("\\\\", "/").replace('\\', "/").to_ascii_lowercase();
                if normalized_head.contains(&workspace_key.to_ascii_lowercase()) {
                    return Some(path.clone());
                }
            }
        }
    }

    files.first().map(|(p, _)| p.clone())
}

fn collect_jsonl_files(dir: &Path, depth: usize, out: &mut Vec<(PathBuf, i64)>) {
    if depth == 0 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_dir() {
            collect_jsonl_files(&path, depth - 1, out);
        } else if meta.is_file()
            && path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("jsonl"))
        {
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            out.push((path, mtime));
        }
    }
}

pub(crate) fn extract_from_antigravity_jsonl(content: &str) -> ExtractedTranscript {
    let mut out = ExtractedTranscript::default();
    let mut seen_files = HashSet::new();
    let mut seen_completed = HashSet::new();

    for raw_line in content.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(obj) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        let row_type = obj.get("type").and_then(Value::as_str).unwrap_or("");
        match row_type {
            "USER_INPUT" | "USER_MESSAGE" => {
                if let Some(text) = obj
                    .get("user_input")
                    .or_else(|| obj.get("text"))
                    .or_else(|| obj.get("content"))
                    .and_then(Value::as_str)
                {
                    let clean = clean_single_line(text, 260);
                    if !clean.is_empty() {
                        if out.goal.is_empty() {
                            out.goal = clean.clone();
                        }
                        out.user_prompts.push(clean);
                    }
                }
            }
            "PLANNER_RESPONSE" => {
                if let Some(model) = obj.get("model").and_then(Value::as_str) {
                    if !model.trim().is_empty() {
                        out.model_name = Some(model.trim().to_string());
                    }
                }
                let in_tok = obj.get("input_tokens").and_then(Value::as_u64).unwrap_or(0);
                let cache_r = obj
                    .get("cache_read_tokens")
                    .and_then(Value::as_u64)
                    .unwrap_or(0);
                let cache_w = obj
                    .get("cache_write_tokens")
                    .and_then(Value::as_u64)
                    .unwrap_or(0);
                let ctx = in_tok.saturating_add(cache_r).saturating_add(cache_w);
                if ctx > 0 {
                    out.context_tokens = ctx;
                }

                if let Some(resp) = obj
                    .get("response")
                    .or_else(|| obj.get("text"))
                    .and_then(Value::as_str)
                {
                    let clean = clean_single_line(resp, 320);
                    if !clean.is_empty() {
                        out.assistant_highlights.push(clean);
                    }
                }

                if let Some(tcs) = obj.get("tool_calls").and_then(Value::as_array) {
                    for tc in tcs {
                        let name = tc
                            .get("name")
                            .or_else(|| tc.get("tool_name"))
                            .and_then(Value::as_str)
                            .unwrap_or("");
                        if let Some(args) = tc.get("args").or_else(|| tc.get("arguments")) {
                            for path_key in ["Path", "path", "TargetFile", "file_path"] {
                                if let Some(p) = args.get(path_key).and_then(Value::as_str) {
                                    push_unique(&mut out.active_files, &mut seen_files, p.to_string(), 15);
                                    if matches!(
                                        name,
                                        "edit_file" | "write_file" | "mcp_agy-fast_fast_apply_edits"
                                    ) {
                                        let basename = Path::new(p)
                                            .file_name()
                                            .and_then(|s| s.to_str())
                                            .unwrap_or(p);
                                        push_unique(
                                            &mut out.completed_work,
                                            &mut seen_completed,
                                            format!("Modified `{basename}`"),
                                            10,
                                        );
                                    }
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }

    if let Some(model) = out.model_name.as_deref() {
        out.context_limit = super::antigravity_token_usage::models::resolve_model_context_limit(model);
    }
    if out.user_prompts.len() > 4 {
        let first = out.user_prompts[0].clone();
        let tail = out.user_prompts[out.user_prompts.len() - 3..].to_vec();
        out.user_prompts = std::iter::once(first).chain(tail).collect();
    }
    if out.assistant_highlights.len() > 3 {
        out.assistant_highlights =
            out.assistant_highlights[out.assistant_highlights.len() - 3..].to_vec();
    }
    out
}

pub(crate) fn extract_from_codex_or_claude_jsonl(content: &str) -> ExtractedTranscript {
    let mut out = ExtractedTranscript::default();
    let mut seen_files = HashSet::new();
    let mut seen_completed = HashSet::new();

    for raw_line in content.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(obj) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };

        // Claude Code format: { type: "user" | "assistant", message: { role, content, model, usage } }
        let top_type = obj.get("type").and_then(Value::as_str).unwrap_or("");
        if let Some(msg) = obj.get("message") {
            let role = msg
                .get("role")
                .and_then(Value::as_str)
                .unwrap_or(top_type);
            if let Some(model) = msg.get("model").and_then(Value::as_str) {
                out.model_name = Some(model.to_string());
            }
            if let Some(usage) = msg.get("usage") {
                let ctx = usage
                    .get("input_tokens")
                    .and_then(Value::as_u64)
                    .unwrap_or(0)
                    + usage
                        .get("cache_read_input_tokens")
                        .and_then(Value::as_u64)
                        .unwrap_or(0)
                    + usage
                        .get("cache_creation_input_tokens")
                        .and_then(Value::as_u64)
                        .unwrap_or(0);
                if ctx > 0 {
                    out.context_tokens = ctx;
                }
            }
            extract_message_content_blocks(
                role,
                msg.get("content"),
                &mut out,
                &mut seen_files,
                &mut seen_completed,
            );
            continue;
        }

        // Codex rollout format: { type: "response_item" | "event_msg", payload: { ... } }
        if let Some(payload) = obj.get("payload") {
            let p_type = payload.get("type").and_then(Value::as_str).unwrap_or("");
            if p_type == "token_count" {
                if let Some(info) = payload.get("info") {
                    if let Some(limit) = info.get("model_context_window").and_then(Value::as_u64) {
                        out.context_limit = limit;
                    }
                    if let Some(last) = info.get("last_token_usage") {
                        let ctx = last
                            .get("input_tokens")
                            .and_then(Value::as_u64)
                            .unwrap_or(0)
                            + last
                                .get("cached_input_tokens")
                                .and_then(Value::as_u64)
                                .unwrap_or(0);
                        if ctx > 0 {
                            out.context_tokens = ctx;
                        }
                    }
                }
            } else if p_type == "message" {
                let role = payload.get("role").and_then(Value::as_str).unwrap_or("");
                extract_message_content_blocks(
                    role,
                    payload.get("content"),
                    &mut out,
                    &mut seen_files,
                    &mut seen_completed,
                );
            } else if p_type == "function_call" || p_type == "custom_tool_call" {
                let name = payload.get("name").and_then(Value::as_str).unwrap_or("");
                if let Some(args_str) = payload.get("arguments").and_then(Value::as_str) {
                    if let Ok(args_val) = serde_json::from_str::<Value>(args_str) {
                        for key in ["path", "file_path", "target_file"] {
                            if let Some(p) = args_val.get(key).and_then(Value::as_str) {
                                push_unique(&mut out.active_files, &mut seen_files, p.to_string(), 15);
                                if name.contains("edit") || name.contains("write") || name.contains("patch") {
                                    push_unique(
                                        &mut out.completed_work,
                                        &mut seen_completed,
                                        format!("Updated `{p}`"),
                                        10,
                                    );
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if out.context_limit == 0 {
        out.context_limit = match out.model_name.as_deref() {
            Some(m) if m.to_ascii_lowercase().contains("codex") || m.contains("gpt-5") => 272_000,
            Some(m) if m.to_ascii_lowercase().contains("gemini") => 1_000_000,
            _ => 200_000,
        };
    }
    if out.user_prompts.len() > 4 {
        let first = out.user_prompts[0].clone();
        let tail = out.user_prompts[out.user_prompts.len() - 3..].to_vec();
        out.user_prompts = std::iter::once(first).chain(tail).collect();
    }
    if out.assistant_highlights.len() > 3 {
        out.assistant_highlights =
            out.assistant_highlights[out.assistant_highlights.len() - 3..].to_vec();
    }
    out
}

fn extract_message_content_blocks(
    role: &str,
    content: Option<&Value>,
    out: &mut ExtractedTranscript,
    seen_files: &mut HashSet<String>,
    seen_completed: &mut HashSet<String>,
) {
    let Some(content) = content else {
        return;
    };
    if let Some(text) = content.as_str() {
        let clean = clean_single_line(text, 280);
        if !clean.is_empty() {
            if role == "user" {
                if out.goal.is_empty() {
                    out.goal = clean.clone();
                }
                out.user_prompts.push(clean);
            } else if role == "assistant" {
                out.assistant_highlights.push(clean);
            }
        }
        return;
    }
    if let Some(arr) = content.as_array() {
        for block in arr {
            let b_type = block.get("type").and_then(Value::as_str).unwrap_or("");
            if matches!(b_type, "text" | "input_text" | "output_text") {
                if let Some(text) = block.get("text").and_then(Value::as_str) {
                    let clean = clean_single_line(text, 280);
                    if !clean.is_empty() {
                        if role == "user" {
                            if out.goal.is_empty() {
                                out.goal = clean.clone();
                            }
                            out.user_prompts.push(clean);
                        } else if role == "assistant" {
                            out.assistant_highlights.push(clean);
                        }
                    }
                }
            } else if b_type == "tool_use" {
                let name = block.get("name").and_then(Value::as_str).unwrap_or("");
                if let Some(input) = block.get("input") {
                    for key in ["file_path", "path", "Path", "TargetFile"] {
                        if let Some(p) = input.get(key).and_then(Value::as_str) {
                            push_unique(&mut out.active_files, seen_files, p.to_string(), 15);
                            if matches!(name, "Edit" | "Write" | "MultiEdit" | "edit_file" | "write_file") {
                                let basename = Path::new(p)
                                    .file_name()
                                    .and_then(|s| s.to_str())
                                    .unwrap_or(p);
                                push_unique(
                                    &mut out.completed_work,
                                    seen_completed,
                                    format!("Edited `{basename}`"),
                                    10,
                                );
                            }
                        }
                    }
                }
            }
        }
    }
}

fn extract_transcript_for_source(
    source_app: &str,
    session_id: Option<&str>,
    workspace_key: &str,
) -> ExtractedTranscript {
    let app = normalize_app_id(source_app);
    let Some(home) = dirs::home_dir() else {
        return ExtractedTranscript::default();
    };

    if app == "antigravity" {
        if let Some(sid) = session_id {
            if let Some((brain_dir, tr_path)) = find_antigravity_transcript_file(sid) {
                if let Ok(raw) = fs::read_to_string(&tr_path) {
                    let mut extracted = extract_from_antigravity_jsonl(&raw);
                    let plan_path = brain_dir.join("implementation_plan.md");
                    if plan_path.is_file() {
                        extracted
                            .active_files
                            .push(plan_path.to_string_lossy().to_string());
                    }
                    let task_path = brain_dir.join("task.md");
                    if let Ok(task_md) = fs::read_to_string(&task_path) {
                        for line in task_md.lines() {
                            let l = line.trim();
                            if l.starts_with("- [ ]") || l.starts_with("- [/]") {
                                extracted.next_steps.push(clean_single_line(l, 180));
                            }
                        }
                        extracted.next_steps.truncate(6);
                    }
                    return extracted;
                }
            }
        }
        return ExtractedTranscript::default();
    }

    let root = match app.as_str() {
        "codex" => home.join(".codex").join("sessions"),
        "claude" => home.join(".claude").join("projects"),
        "cursor" => home.join(".cursor").join("projects"),
        "windsurf" => home.join(".codeium").join("windsurf").join("cascade"),
        _ => return ExtractedTranscript::default(),
    };

    if let Some(file) = find_matching_jsonl_file(&root, session_id, workspace_key) {
        if let Ok(raw) = fs::read_to_string(&file) {
            return extract_from_codex_or_claude_jsonl(&raw);
        }
    }

    ExtractedTranscript::default()
}

fn render_markdown_capsule(
    snapshot_id: &str,
    source_app: &str,
    workspace_path: &str,
    trigger_reason: &str,
    goal: &str,
    completed_work: &[String],
    key_findings: &str,
    next_steps: &[String],
    active_files: &[String],
    git: &GitWorkspaceState,
) -> String {
    let mut md = String::with_capacity(2048);
    md.push_str(&format!(
        "# AMD+ Context Handoff Capsule (`{snapshot_id}`)\n\n"
    ));
    md.push_str(&format!(
        "- **Source App:** `{source_app}` | **Trigger:** `{trigger_reason}`\n"
    ));
    md.push_str(&format!("- **Workspace:** `{workspace_path}`\n"));
    if let Some(ref branch) = git.branch {
        md.push_str(&format!("- **Git Branch:** `{branch}`\n"));
    }
    md.push('\n');

    md.push_str("## 1. Goal & User Intent\n");
    if goal.trim().is_empty() {
        md.push_str("- Continue unfinished work in this workspace.\n\n");
    } else {
        md.push_str(&format!("{}\n\n", goal.trim()));
    }

    md.push_str("## 2. Completed Work\n");
    if completed_work.is_empty() {
        md.push_str("- (See git status and key findings below)\n\n");
    } else {
        for item in completed_work.iter().take(12) {
            md.push_str(&format!("- {item}\n"));
        }
        md.push('\n');
    }

    if !key_findings.trim().is_empty() {
        md.push_str("## 3. Key Findings & Decisions\n");
        md.push_str(&format!("{}\n\n", truncate_chars(key_findings, 1800)));
    }

    md.push_str("## 4. Remaining / Next Steps\n");
    if next_steps.is_empty() {
        md.push_str("- Inspect active files and continue directly from the latest state.\n\n");
    } else {
        for step in next_steps.iter().take(10) {
            md.push_str(&format!("- {step}\n"));
        }
        md.push('\n');
    }

    if !active_files.is_empty() {
        md.push_str("## 5. Active Files\n");
        for file in active_files.iter().take(15) {
            md.push_str(&format!("- `{file}`\n"));
        }
        md.push('\n');
    }

    if !git.status_short.is_empty() || !git.diff_stat.is_empty() {
        md.push_str("## 6. Live Git Snapshot\n");
        if !git.status_short.is_empty() {
            md.push_str("```text\n");
            md.push_str(&git.status_short);
            md.push_str("\n```\n");
        }
        if !git.diff_stat.is_empty() {
            md.push_str("```text\n");
            md.push_str(&git.diff_stat);
            md.push_str("\n```\n");
        }
    }

    truncate_chars(&md, MAX_CAPSULE_CHARS)
}

fn resolve_local_codex_api_service_port() -> Option<u16> {
    let data_dir = super::config::get_data_dir().ok()?;
    let path = data_dir.join("codex_local_access.json");
    let raw = fs::read_to_string(path).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    let enabled = val.get("enabled").and_then(Value::as_bool).unwrap_or(false);
    if !enabled {
        return None;
    }
    val.get("port")
        .and_then(Value::as_u64)
        .and_then(|p| u16::try_from(p).ok())
        .filter(|&p| p > 0)
}

fn try_refine_capsule_with_llm(
    settings: &HandoffMeshSettings,
    draft_capsule: &str,
) -> Option<String> {
    if settings.compression_mode != "hybrid" {
        return None;
    }

    let endpoint = if !settings.llm_endpoint.trim().is_empty() {
        settings.llm_endpoint.trim().to_string()
    } else if settings.use_local_codex_api_service {
        let port = resolve_local_codex_api_service_port()?;
        format!("http://127.0.0.1:{port}/v1/chat/completions")
    } else {
        return None;
    };

    let model = if settings.llm_model.trim().is_empty() {
        "gpt-4.1-mini"
    } else {
        settings.llm_model.trim()
    };

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .ok()?;
    let mut req = client.post(&endpoint).json(&json!({
        "model": model,
        "temperature": 0.1,
        "max_tokens": 900,
        "messages": [
            {
                "role": "system",
                "content": "You compress coding-agent session handoff notes into a dense, ultra-clear Markdown capsule (< 2500 chars) preserving exact file paths, decisions, completed work, git changes, and concrete next steps. Output Markdown only."
            },
            {
                "role": "user",
                "content": draft_capsule
            }
        ]
    }));

    if !settings.llm_api_key.trim().is_empty() {
        req = req.bearer_auth(settings.llm_api_key.trim());
    }

    let resp = req.send().ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let body: Value = resp.json().ok()?;
    let content = body
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(Value::as_str)?
        .trim();
    if content.len() < 80 {
        return None;
    }
    Some(truncate_chars(content, MAX_CAPSULE_CHARS))
}

/// Builds, optionally LLM-refines, persists, and syncs a compressed Handoff Snapshot.
pub fn create_and_persist_snapshot(req: CreateSnapshotRequest) -> Result<HandoffSnapshot, String> {
    let settings = handoff_mesh_store::get_settings().unwrap_or_default();
    let workspace_path = req.workspace_path.trim().to_string();
    let workspace_key = normalize_workspace_key(&workspace_path);
    let source_app = normalize_app_id(&req.source_app);

    let extracted = if req.use_transcript_extractor {
        extract_transcript_for_source(&source_app, req.source_session_id.as_deref(), &workspace_key)
    } else {
        ExtractedTranscript::default()
    };

    let git = inspect_git_state(&workspace_path);

    let goal = req
        .goal
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| {
            if !extracted.goal.is_empty() {
                extracted.goal.clone()
            } else {
                format!("Continue unfinished work from {source_app}")
            }
        });

    let mut completed_work = Vec::new();
    let mut seen_completed = HashSet::new();
    for item in req.completed_work.into_iter().chain(extracted.completed_work) {
        push_unique(&mut completed_work, &mut seen_completed, item, 15);
    }

    let mut next_steps = Vec::new();
    let mut seen_next = HashSet::new();
    for item in req.next_steps.into_iter().chain(extracted.next_steps) {
        push_unique(&mut next_steps, &mut seen_next, item, 12);
    }

    let mut active_files = Vec::new();
    let mut seen_files = HashSet::new();
    for item in req
        .active_files
        .into_iter()
        .chain(git.changed_files.clone())
        .chain(extracted.active_files)
    {
        push_unique(&mut active_files, &mut seen_files, item, 20);
    }

    let mut findings_parts = Vec::new();
    if let Some(summary) = req.summary.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        findings_parts.push(summary.to_string());
    }
    if !extracted.user_prompts.is_empty() {
        findings_parts.push(format!(
            "Recent user prompts:\n{}",
            extracted
                .user_prompts
                .iter()
                .map(|p| format!("- {p}"))
                .collect::<Vec<_>>()
                .join("\n")
        ));
    }
    if !extracted.assistant_highlights.is_empty() {
        findings_parts.push(format!(
            "Latest agent outputs:\n{}",
            extracted
                .assistant_highlights
                .iter()
                .map(|h| format!("- {h}"))
                .collect::<Vec<_>>()
                .join("\n")
        ));
    }
    let key_findings = findings_parts.join("\n\n");

    let snapshot_id = format!("hnd_{}", Uuid::new_v4().simple());
    let draft_capsule = render_markdown_capsule(
        &snapshot_id,
        &source_app,
        &workspace_path,
        &req.trigger_reason,
        &goal,
        &completed_work,
        &key_findings,
        &next_steps,
        &active_files,
        &git,
    );

    let (markdown_capsule, effective_mode) =
        if let Some(refined) = try_refine_capsule_with_llm(&settings, &draft_capsule) {
            (refined, "hybrid_llm".to_string())
        } else {
            (draft_capsule, "local_0token".to_string())
        };

    let source_context_tokens = if req.source_context_tokens > 0 {
        req.source_context_tokens
    } else {
        extracted.context_tokens
    };
    let source_context_limit = if req.source_context_limit > 0 {
        req.source_context_limit
    } else {
        extracted.context_limit
    };
    let source_context_percent = if req.source_context_percent > 0.0 {
        req.source_context_percent
    } else if source_context_limit > 0 && source_context_tokens > 0 {
        ((source_context_tokens as f64 / source_context_limit as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    let snapshot = HandoffSnapshot {
        id: snapshot_id,
        workspace_key,
        workspace_path: workspace_path.clone(),
        source_app,
        source_session_id: req.source_session_id,
        trigger_reason: if req.trigger_reason.trim().is_empty() {
            "manual".to_string()
        } else {
            req.trigger_reason
        },
        source_context_tokens,
        source_context_limit,
        source_context_percent,
        compressed_tokens_est: estimate_tokens_from_text(&markdown_capsule),
        compression_mode: effective_mode,
        goal,
        completed_work,
        key_findings,
        next_steps,
        active_files,
        git_branch: git.branch,
        git_status_summary: git.status_short,
        markdown_capsule,
        status: "pending".to_string(),
        claimed_by_app: None,
        claimed_at: None,
        created_at: Utc::now().timestamp_millis(),
    };

    let saved = handoff_mesh_store::insert_snapshot(&snapshot)?;
    if settings.sync_workspace_file {
        let _ = super::handoff_delivery::sync_workspace_handoff_file(
            &saved,
            settings.auto_git_exclude,
        );
    }
    Ok(saved)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_compact_handoff_from_antigravity_transcript() {
        let fixture = r#"{"type":"USER_INPUT","user_input":"Build cross-app MCP handoff for AMD+"}
{"type":"PLANNER_RESPONSE","model":"gemini-3-pro","input_tokens":120000,"cache_read_tokens":45000,"response":"Created SQLite store and compressor.","tool_calls":[{"name":"edit_file","args":{"Path":"src/store.rs"}}]}"#;
        let extracted = extract_from_antigravity_jsonl(fixture);
        assert_eq!(extracted.goal, "Build cross-app MCP handoff for AMD+");
        assert_eq!(extracted.context_tokens, 165_000);
        assert!(extracted.active_files.iter().any(|p| p == "src/store.rs"));
        assert!(extracted.completed_work.iter().any(|w| w.contains("store.rs")));
    }

    #[test]
    fn extracts_compact_handoff_from_claude_jsonl() {
        let fixture = r#"{"type":"user","message":{"role":"user","content":"Fix login race condition"}}
{"type":"assistant","message":{"role":"assistant","model":"claude-sonnet-4-5","usage":{"input_tokens":90000,"cache_read_input_tokens":75000},"content":[{"type":"text","text":"Located race in auth.ts"},{"type":"tool_use","name":"Edit","input":{"file_path":"src/auth.ts"}}]}}"#;
        let extracted = extract_from_codex_or_claude_jsonl(fixture);
        assert_eq!(extracted.goal, "Fix login race condition");
        assert_eq!(extracted.context_tokens, 165_000);
        assert!(extracted.active_files.iter().any(|p| p == "src/auth.ts"));
    }
}
