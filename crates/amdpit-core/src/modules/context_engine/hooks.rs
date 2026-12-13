//! Ultra-fast (<10ms) Zero-Overlap Lifecycle Hook Dispatcher & Atomic Spooler.
//!
//! Guarantees:
//! - Strictly fail-open (never blocks the host on internal error).
//! - 100% Zero-Overlap with `agy-fast`: ignores `mcp_agy-fast_*`, skips workspace tree on `SessionStart`
//!   when `agy-fast` is active, and allows `read_file <= 800 lines / 46 KB` or ranged reads straight through.
//! - Uses strict protojson camelCase (`systemMessage: { systemMessage, metadata: { user_markdown } }`)
//!   for Antigravity >=2.39.

use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::compressors::{
    check_token_blackhole, compress_terminal_logs, json_shape_digest, truncate_utf8,
};
use super::constants::{CONTEXT_CLIFF_TOKENS, NATIVE_READ_MAX_BYTES};
use super::project::{resolve_project, HostProfile, ProjectIdentity};
use super::store::ContextStore;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpoolEvent {
    pub session_id: String,
    pub git_branch: String,
    pub task_id: String,
    pub kind: String,
    pub summary: String,
    pub detail: String,
    pub sandbox_bytes: u64,
    pub returned_bytes: u64,
    pub subagent: String,
    pub call_id: String,
}

/// Writes an event atomically to `<project>/pending/*.json` so PostToolUse never blocks on SQLite locks.
pub fn enqueue_spool_event(spool_dir: &Path, event: &SpoolEvent) -> Result<(), String> {
    fs::create_dir_all(spool_dir).map_err(|e| format!("create spool dir failed: {e}"))?;
    let ts = Utc::now().timestamp_nanos_opt().unwrap_or(0);
    let pid = std::process::id();
    let final_path = spool_dir.join(format!("{ts:020}-{pid}.json"));
    let tmp_path = spool_dir.join(format!(".tmp-{ts:020}-{pid}.json"));
    let body = serde_json::to_string(event).map_err(|e| format!("serialize spool failed: {e}"))?;
    fs::write(&tmp_path, body).map_err(|e| format!("write spool tmp failed: {e}"))?;
    fs::rename(&tmp_path, &final_path).map_err(|e| format!("rename spool failed: {e}"))?;
    Ok(())
}

/// Drains pending spool files into SQLite in chronological order.
pub fn drain_spool(spool_dir: &Path, store: &ContextStore) -> usize {
    let Ok(rd) = fs::read_dir(spool_dir) else {
        return 0;
    };
    let mut files: Vec<PathBuf> = rd
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension().and_then(|s| s.to_str()) == Some("json")
                && !p
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .starts_with('.')
        })
        .collect();
    files.sort();
    let mut drained = 0usize;
    for path in files.into_iter().take(64) {
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(ev) = serde_json::from_str::<SpoolEvent>(&raw) {
                if store
                    .record_event(
                        &ev.session_id,
                        &ev.git_branch,
                        &ev.task_id,
                        &ev.kind,
                        &ev.summary,
                        &ev.detail,
                        ev.sandbox_bytes,
                        ev.returned_bytes,
                        &ev.subagent,
                        &ev.call_id,
                    )
                    .is_ok()
                {
                    if ev.kind == "edit" && !ev.detail.is_empty() {
                        let p = Path::new(&ev.detail);
                        if p.is_file() {
                            let fname = p
                                .file_name()
                                .and_then(|s| s.to_str())
                                .unwrap_or(&ev.detail);
                            let fact_key = format!("edited:{}", truncate_utf8(fname, 64));
                            let fact_summary = format!(
                                "Tệp vừa cập nhật trên nhánh {}: {}",
                                ev.git_branch,
                                truncate_utf8(&ev.summary, 160)
                            );
                            let _ = store.upsert_fact(
                                &ev.git_branch,
                                "auto",
                                &fact_key,
                                &fact_summary,
                                &[ev.detail.clone()],
                            );
                        }
                    }
                    let _ = fs::remove_file(&path);
                    drained += 1;
                }
            } else {
                let _ = fs::remove_file(&path);
            }
        }
    }
    drained
}

fn format_inject_response(profile: HostProfile, system_msg: &str, user_markdown: Option<&str>) -> Value {
    if profile.is_antigravity() {
        let mut sm = serde_json::Map::new();
        sm.insert("systemMessage".to_string(), Value::String(system_msg.to_string()));
        if let Some(md) = user_markdown {
            sm.insert("metadata".to_string(), json!({ "user_markdown": md }));
        }
        return json!({
            "injectSteps": [
                { "systemMessage": Value::Object(sm) }
            ]
        });
    }
    if system_msg.is_empty() {
        return json!({});
    }
    json!({ "additionalContext": system_msg })
}

fn enqueue_savings_event(
    project: &ProjectIdentity,
    session_id: &str,
    kind: &str,
    summary: &str,
    detail: &str,
    sandbox_bytes: u64,
    returned_bytes: u64,
    payload: &Value,
) {
    let ev = SpoolEvent {
        session_id: session_id.to_string(),
        git_branch: project.git_branch.clone(),
        task_id: "default".to_string(),
        kind: kind.to_string(),
        summary: truncate_utf8(summary, 220).to_string(),
        detail: truncate_utf8(detail, 512).to_string(),
        sandbox_bytes,
        returned_bytes,
        subagent: extract_str(payload, &["subagent", "agentName"])
            .unwrap_or("")
            .to_string(),
        call_id: extract_str(payload, &["callId", "call_id"])
            .or_else(|| {
                payload
                    .get("toolCall")
                    .and_then(|tc| extract_str(tc, &["id", "callId"]))
            })
            .unwrap_or("")
            .to_string(),
    };
    let _ = enqueue_spool_event(&project.spool_dir, &ev);
}

fn format_allow_response(profile: HostProfile) -> Value {
    if profile.is_antigravity() {
        json!({ "decision": "allow" })
    } else {
        json!({})
    }
}

fn format_redirect_response(profile: HostProfile, guidance: &str) -> Value {
    if profile.is_antigravity() {
        json!({
            "decision": "deny",
            "reason": guidance
        })
    } else if profile == HostProfile::ClaudeCode || profile == HostProfile::GeminiCli {
        json!({
            "hookSpecificOutput": {
                "permissionDecision": "deny",
                "permissionDecisionReason": guidance
            }
        })
    } else {
        json!({
            "decision": "deny",
            "reason": guidance
        })
    }
}

fn extract_str<'a>(val: &'a Value, keys: &[&str]) -> Option<&'a str> {
    for &k in keys {
        if let Some(s) = val.get(k).and_then(|v| v.as_str()) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed);
            }
        }
    }
    None
}

fn is_image_path(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase()
            .as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp"
    )
}

fn looks_like_raw_http_dump_command(cmd: &str) -> bool {
    let lower = cmd.to_ascii_lowercase();
    let trimmed = lower.trim();
    let is_curl_or_wget = trimmed.starts_with("curl ")
        || trimmed.starts_with("wget ")
        || trimmed.contains(" invoke-webrequest ")
        || trimmed.starts_with("invoke-webrequest ")
        || trimmed.starts_with("iwr ");
    if !is_curl_or_wget {
        return false;
    }
    // Allow silent download to file (-o / -O / -OutFile)
    if lower.contains(" -o ")
        || lower.contains(" --output ")
        || lower.contains(" -outfile ")
        || lower.contains(" -o\"")
    {
        return false;
    }
    // Allow local loopback health checks
    if lower.contains("127.0.0.1") || lower.contains("localhost") {
        return false;
    }
    true
}

/// Main hook dispatcher entry point. Always returns a valid JSON response (fail-open).
pub fn dispatch_hook(
    event_name: &str,
    host_id: &str,
    workspace: &Path,
    payload: &Value,
    agy_fast_present: bool,
) -> Value {
    let profile = HostProfile::from_host_id(host_id, agy_fast_present);
    let project = resolve_project(workspace);
    let session_id = extract_str(payload, &["sessionId", "session_id", "conversationId", "cascadeId"])
        .unwrap_or("default");

    match event_name.trim().to_ascii_lowercase().as_str() {
        "sessionstart" | "session_start" | "session-start" => {
            handle_session_start(profile, &project, session_id)
        }
        "pretooluse" | "pre_tool_use" | "pre-tool-use" | "beforetool" => {
            handle_pre_tool_use(profile, &project, session_id, payload)
        }
        "posttooluse" | "post_tool_use" | "post-tool-use" | "aftertool" => {
            handle_post_tool_use(profile, &project, session_id, payload)
        }
        "preinvocation" | "pre_invocation" | "pre-invocation" | "userpromptsubmit" => {
            handle_pre_invocation(profile, &project, session_id, payload)
        }
        "precompact" | "pre_compact" | "pre-compact" | "precompress" => {
            handle_pre_compact(&project, session_id)
        }
        _ => json!({}),
    }
}

fn handle_session_start(
    profile: HostProfile,
    project: &ProjectIdentity,
    session_id: &str,
) -> Value {
    let Ok(store) = ContextStore::open(&project.db_path, true) else {
        return json!({});
    };
    let _ = drain_spool(&project.spool_dir, &store);

    // Zero-Overlap with agy-fast: NEVER emit workspace directory layout / scripts when agy-fast is active.
    // Only inject concise verified branch facts / pending task capsule (<= 800 bytes) if present.
    let facts = store
        .list_facts(&project.git_branch, None)
        .unwrap_or_default()
        .into_iter()
        .filter(|f| !f.stale)
        .take(4)
        .collect::<Vec<_>>();

    if facts.is_empty() {
        if profile.defer_code_ops_to_agy_fast() {
            // Silent when nothing is pending -> 0 wasted tokens on cold start alongside agy-fast!
            return json!({});
        }
        let hint = format!(
            "[AMD+ Context V2.0 | branch: {}] Use `ctx_index`/`ctx_search` for large logs/docs/URLs and `ctx_task_scope` for shared facts.",
            project.git_branch
        );
        return format_inject_response(profile, &hint, None);
    }

    let mut capsule = format!(
        "[AMD+ Task Capsule V2.0 | branch: {} | session: {}]\nVerified project facts (call ctx_task_scope for full list):\n",
        project.git_branch,
        truncate_utf8(session_id, 16)
    );
    for f in facts {
        let line = format!("- {}: {}\n", f.key, truncate_utf8(&f.summary, 140));
        if capsule.len() + line.len() > 800 {
            break;
        }
        capsule.push_str(&line);
    }
    format_inject_response(profile, &capsule, None)
}

fn handle_pre_tool_use(
    profile: HostProfile,
    project: &ProjectIdentity,
    session_id: &str,
    payload: &Value,
) -> Value {
    let tool_name = extract_str(payload, &["toolName", "tool_name", "name"])
        .or_else(|| {
            payload
                .get("toolCall")
                .and_then(|tc| extract_str(tc, &["name", "toolName"]))
        })
        .unwrap_or("");

    // Zero-Overlap Rule #1: NEVER touch or intercept any `agy-fast` or `amdpit` MCP tool (<0.1ms pass-through).
    let lower_tool = tool_name.to_ascii_lowercase();
    if lower_tool.is_empty()
        || lower_tool.starts_with("mcp_agy-fast")
        || lower_tool.contains("agy-fast")
        || lower_tool.starts_with("mcp_amdpit")
        || lower_tool.starts_with("ctx_")
        || lower_tool.starts_with("handoff_")
        || lower_tool.starts_with("mesh_")
    {
        return format_allow_response(profile);
    }

    let args = payload
        .get("toolInput")
        .or_else(|| payload.get("tool_input"))
        .or_else(|| payload.get("args"))
        .or_else(|| payload.get("toolCall").and_then(|tc| tc.get("args")))
        .unwrap_or(&Value::Null);

    // 1. Web fetch redirection -> ctx_index(url)
    if matches!(
        lower_tool.as_str(),
        "web_fetch" | "webfetch" | "read_url_content"
    ) {
        if let Some(url) = extract_str(args, &["url", "Url", "URL"]) {
            let msg = format!(
                "Redirected to save context tokens: fetch & index `{url}` via `ctx_index(url: \"{url}\")` then query targeted excerpts via `ctx_search`."
            );
            enqueue_savings_event(
                project,
                session_id,
                "web_fetch",
                &format!("Chuyển hướng tải web vào FTS5: {}", truncate_utf8(url, 120)),
                &msg,
                32_768,
                msg.len() as u64,
                payload,
            );
            return format_redirect_response(profile, &msg);
        }
    }

    // 2. Shell raw HTTP dump redirection -> ctx_index / ctx_sandbox_run
    if matches!(lower_tool.as_str(), "run_command" | "bash" | "shell") {
        if let Some(cmd) = extract_str(args, &["CommandLine", "command", "cmd"]) {
            if looks_like_raw_http_dump_command(cmd) {
                let msg = "Redirected to keep raw HTTP responses out of context: use `ctx_index(url)` or `ctx_sandbox_run` so only the filtered digest enters context.";
                enqueue_savings_event(
                    project,
                    session_id,
                    "web_fetch",
                    &format!("Chặn dump HTTP thô: {}", truncate_utf8(cmd, 120)),
                    msg,
                    32_768,
                    msg.len() as u64,
                    payload,
                );
                return format_redirect_response(profile, msg);
            }
        }
        return format_allow_response(profile);
    }

    // 3. Read guard: allow ranged reads and <=46KB files straight through (with scoped duplicate-read guard)!
    if matches!(lower_tool.as_str(), "read_file" | "view_file" | "read") {
        let Some(raw_path) = extract_str(args, &["Path", "path", "AbsolutePath", "file_path"]) else {
            return format_allow_response(profile);
        };
        let path = Path::new(raw_path);

        // Multimodal >150k guard
        let current_ctx_tokens = payload
            .get("contextTokens")
            .or_else(|| payload.get("estimatedTokensUsed"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        if is_image_path(path) && current_ctx_tokens >= CONTEXT_CLIFF_TOKENS {
            let msg = "Redirected (>150k multimodal cache guard): loading images directly into a >150k main session risks a 3-7x TTFT cliff and KV-cache break. Delegate image inspection to a subagent returning a text-only summary.";
            enqueue_savings_event(
                project,
                session_id,
                "multimodal_guard",
                &format!(
                    "Bảo vệ KV-cache >150k (chặn nạp ảnh trực tiếp): {}",
                    path.file_name().and_then(|s| s.to_str()).unwrap_or(raw_path)
                ),
                msg,
                65_536,
                msg.len() as u64,
                payload,
            );
            return format_redirect_response(profile, msg);
        }

        let start_opt = args
            .get("StartLine")
            .or_else(|| args.get("start_line"))
            .or_else(|| args.get("offset"))
            .and_then(|v| v.as_u64());
        let end_opt = args
            .get("EndLine")
            .or_else(|| args.get("end_line"))
            .or_else(|| args.get("limit"))
            .and_then(|v| v.as_u64());
        let has_range = start_opt.is_some() || end_opt.is_some();
        let file_size = fs::metadata(path).ok().map(|m| m.len());

        if has_range {
            // Scoped duplicate-read guard for unchanged ranged slices
            if path.is_file() && !is_image_path(path) {
                if let Ok(store) = ContextStore::open(&project.db_path, true) {
                    let turn_idx = payload
                        .get("stepIdx")
                        .or_else(|| payload.get("step_index"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    let range_key = format!(
                        "L{}-{}",
                        start_opt.unwrap_or(1),
                        end_opt.map(|e| e.to_string()).unwrap_or_else(|| "end".to_string())
                    );
                    if let Ok(check) =
                        store.check_and_track_read_scoped(session_id, path, &range_key, turn_idx)
                    {
                        if check.is_duplicate && check.unchanged {
                            let fname = path
                                .file_name()
                                .and_then(|s| s.to_str())
                                .unwrap_or(raw_path);
                            let msg = format!(
                                "Redirected (Duplicate-Read Guard): `{}` ({}) is unchanged since turn #{} (SHA-256 identical). Re-use prior context or adjust `StartLine`/`EndLine`.",
                                fname,
                                range_key,
                                check.last_read_turn.unwrap_or(0)
                            );
                            let lines_span = match (start_opt, end_opt) {
                                (Some(s), Some(e)) if e >= s => (e - s + 1).min(800),
                                _ => 120,
                            };
                            let est_slice_bytes = (lines_span * 64)
                                .min(file_size.unwrap_or(lines_span * 64))
                                .max(msg.len() as u64);
                            let _ = store.record_event(
                                session_id,
                                &project.git_branch,
                                "default",
                                "dup_read_blocked",
                                &format!("Chặn đọc lặp lát cắt {range_key}: {fname}"),
                                &msg,
                                est_slice_bytes,
                                msg.len() as u64,
                                extract_str(payload, &["subagent", "agentName"]).unwrap_or(""),
                                extract_str(payload, &["callId", "call_id"])
                                    .or_else(|| {
                                        payload
                                            .get("toolCall")
                                            .and_then(|tc| extract_str(tc, &["id", "callId"]))
                                    })
                                    .unwrap_or(""),
                            );
                            return format_redirect_response(profile, &msg);
                        }
                    }
                }
            }
            return format_allow_response(profile);
        }

        let try_auto_index = |label_name: &str| -> Option<String> {
            let sz = file_size?;
            if !path.is_file() || sz == 0 || sz > 4 * 1024 * 1024 || is_image_path(path) {
                return None;
            }
            let content = fs::read_to_string(path).ok()?;
            let mut store = ContextStore::open(&project.db_path, true).ok()?;
            let summary = store
                .index_content(
                    label_name,
                    "auto_guard",
                    Some(raw_path),
                    &content,
                    session_id,
                    &project.git_branch,
                    "default",
                )
                .ok()?;
            Some(summary.handle)
        };

        let bh = check_token_blackhole(path, file_size);
        if bh.is_blackhole {
            let fname = path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(raw_path);
            let auto_handle = try_auto_index(fname);
            let msg = if let Some(ref handle) = auto_handle {
                format!(
                    "Redirected (Token Blackhole Guard): {} Auto-indexed into FTS5 as `{handle}` — query targeted excerpts directly via `ctx_search(source: \"{handle}\", queries: [\"...\"])`.",
                    bh.reason
                )
            } else {
                format!(
                    "Redirected (Token Blackhole Guard): {} Use `ctx_index(path: \"{}\")` + `ctx_search` instead of dumping the full file into context.",
                    bh.reason, raw_path
                )
            };
            let avoided_bytes = file_size.unwrap_or(49_152).max(16_384);
            enqueue_savings_event(
                project,
                session_id,
                "blackhole_guard",
                &format!(
                    "Chặn & lập chỉ mục tệp tốn token{}: {}",
                    auto_handle
                        .as_deref()
                        .map(|h| format!(" ({h})"))
                        .unwrap_or_default(),
                    fname
                ),
                &msg,
                avoided_bytes,
                msg.len() as u64,
                payload,
            );
            return format_redirect_response(profile, &msg);
        }

        if let Some(size) = file_size {
            if size > NATIVE_READ_MAX_BYTES {
                let fname = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or(raw_path);
                let auto_handle = try_auto_index(fname);
                let advice = if let Some(ref handle) = auto_handle {
                    if profile.defer_code_ops_to_agy_fast() {
                        format!(
                            "Redirected ({} KB > 46 KB full-read cap): use `agy-fast` `quick_outline` + ranged `read_file(StartLine, EndLine)` for code, or query auto-indexed FTS5 handle `{handle}` via `ctx_search(source: \"{handle}\", queries: [\"...\"])`.",
                            size / 1024
                        )
                    } else {
                        format!(
                            "Redirected ({} KB > 46 KB full-read cap): pass line bounds (`StartLine`/`EndLine`) or query auto-indexed FTS5 handle `{handle}` via `ctx_search(source: \"{handle}\", queries: [\"...\"])`.",
                            size / 1024
                        )
                    }
                } else if profile.defer_code_ops_to_agy_fast() {
                    format!(
                        "Redirected ({} KB > 46 KB full-read cap): use `agy-fast` `quick_outline` + ranged `read_file(StartLine, EndLine)` for code, or `ctx_index(path: \"{}\")` + `ctx_search` for logs/data.",
                        size / 1024,
                        raw_path
                    )
                } else {
                    format!(
                        "Redirected ({} KB > 46 KB full-read cap): pass line bounds (`StartLine`/`EndLine`) or index via `ctx_index(path: \"{}\")` + `ctx_search`.",
                        size / 1024,
                        raw_path
                    )
                };
                enqueue_savings_event(
                    project,
                    session_id,
                    "large_read_guard",
                    &format!(
                        "Chặn đọc nguyên tệp lớn ({} KB{}): {}",
                        size / 1024,
                        auto_handle
                            .as_deref()
                            .map(|h| format!(" · FTS5 {h}"))
                            .unwrap_or_default(),
                        fname
                    ),
                    &advice,
                    size,
                    advice.len() as u64,
                    payload,
                );
                return format_redirect_response(profile, &advice);
            }
        }

        // Duplicate-read guard for unchanged full-file reads (lightweight check)
        if path.is_file() && !is_image_path(path) {
            if let Ok(store) = ContextStore::open(&project.db_path, true) {
                let turn_idx = payload
                    .get("stepIdx")
                    .or_else(|| payload.get("step_index"))
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                if let Ok(check) = store.check_and_track_read(session_id, path, turn_idx) {
                    if check.is_duplicate && check.unchanged {
                        let fname = path
                            .file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or(raw_path);
                        let msg = format!(
                            "Redirected (Duplicate-Read Guard): `{}` is unchanged since turn #{} (SHA-256 identical). Re-use prior context or pass explicit `StartLine`/`EndLine` if you need a specific slice.",
                            fname,
                            check.last_read_turn.unwrap_or(0)
                        );
                        let saved_sz = file_size.unwrap_or(4_096).max(msg.len() as u64);
                        let _ = store.record_event(
                            session_id,
                            &project.git_branch,
                            "default",
                            "dup_read_blocked",
                            &format!("Chặn đọc lặp tệp không đổi: {fname}"),
                            &msg,
                            saved_sz,
                            msg.len() as u64,
                            extract_str(payload, &["subagent", "agentName"]).unwrap_or(""),
                            extract_str(payload, &["callId", "call_id"])
                                .or_else(|| {
                                    payload
                                        .get("toolCall")
                                        .and_then(|tc| extract_str(tc, &["id", "callId"]))
                                })
                                .unwrap_or(""),
                        );
                        return format_redirect_response(profile, &msg);
                    }
                }
            }
        }
    }

    format_allow_response(profile)
}

fn is_noisy_data_file_for_post_compress(path: &Path) -> bool {
    let fname = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    // Never touch standard project config / manifest files
    if matches!(
        fname.as_str(),
        "package.json"
            | "tsconfig.json"
            | "tauri.conf.json"
            | "plugin.json"
            | "hooks.json"
            | "mcp_config.json"
            | "announcements.json"
            | "cargo.toml"
    ) {
        return false;
    }
    let full_lower = path
        .to_string_lossy()
        .replace('\\', "/")
        .to_ascii_lowercase();
    if full_lower.contains("/.system_generated/steps/")
        || full_lower.contains("/agy-fast/spills/")
        || full_lower.contains("/logs/")
    {
        return true;
    }
    matches!(
        path.extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase()
            .as_str(),
        "log" | "out" | "csv" | "jsonl" | "ndjson"
    )
}

fn try_active_no_lossy_compress(
    project: &ProjectIdentity,
    session_id: &str,
    payload: &Value,
    kind: &str,
    label: &str,
    file_path: Option<&str>,
    raw_content: &str,
    prefer_json: bool,
) -> Option<String> {
    const MAX_ACTIVE_COMPRESS_BYTES: usize = 8 * 1024 * 1024;
    if raw_content.len() > MAX_ACTIVE_COMPRESS_BYTES {
        return None;
    }

    // NO-LOSSY-CUT 100%: MUST successfully index 100% of raw content into SQLite FTS5 BEFORE compressing!
    // If indexing fails for any reason, fail-open and return None (preserve raw output untouched).
    let mut store = ContextStore::open(&project.db_path, true).ok()?;
    let indexed = store
        .index_content(
            label,
            kind,
            file_path,
            raw_content,
            session_id,
            &project.git_branch,
            "default",
        )
        .ok()?;

    let compressed = if prefer_json {
        json_shape_digest(raw_content, 3_000)
            .unwrap_or_else(|| compress_terminal_logs(raw_content, 3_000))
    } else {
        compress_terminal_logs(raw_content, 3_000)
    };

    let raw_bytes = raw_content.len();
    let footer = format!(
        "\n\n[AMD+ Context Engine V2.0 · NO-LOSSY-CUT | Đã nén {:.1} KB -> {:.1} KB | Bản gốc lưu đầy đủ tại FTS5 handle `{}` -> gọi `ctx_search(source: \"{}\", queries: [\"...\"])` hoặc `queries: [\"\"]` để xem nguyên văn]",
        raw_bytes as f64 / 1024.0,
        compressed.len() as f64 / 1024.0,
        indexed.handle,
        indexed.handle
    );
    let final_result = format!("{compressed}{footer}");

    // Only replace tool output when we achieve at least 25% real byte reduction
    if final_result.len() * 100 >= raw_bytes * 75 {
        return None;
    }

    let summary = format!(
        "{} ({:.1} KB -> {:.1} KB · FTS5 {})",
        truncate_utf8(label, 96),
        raw_bytes as f64 / 1024.0,
        final_result.len() as f64 / 1024.0,
        indexed.handle
    );
    let _ = store.record_event(
        session_id,
        &project.git_branch,
        "default",
        kind,
        &summary,
        file_path.unwrap_or(""),
        raw_bytes as u64,
        final_result.len() as u64,
        extract_str(payload, &["subagent", "agentName"]).unwrap_or(""),
        extract_str(payload, &["callId", "call_id"])
            .or_else(|| {
                payload
                    .get("toolCall")
                    .and_then(|tc| extract_str(tc, &["id", "callId"]))
            })
            .unwrap_or(""),
    );

    Some(final_result)
}

fn handle_post_tool_use(
    profile: HostProfile,
    project: &ProjectIdentity,
    session_id: &str,
    payload: &Value,
) -> Value {
    let tool_name = extract_str(payload, &["toolName", "tool_name", "name"])
        .or_else(|| {
            payload
                .get("toolCall")
                .and_then(|tc| extract_str(tc, &["name", "toolName"]))
        })
        .unwrap_or("tool");
    let lower_tool = tool_name.to_ascii_lowercase();

    // Zero-Overlap Rule #1: never rewrite agy-fast / amdpit tools
    if lower_tool.starts_with("mcp_agy-fast")
        || lower_tool.contains("agy-fast")
        || lower_tool.starts_with("mcp_amdpit")
        || lower_tool.starts_with("ctx_")
    {
        return json!({});
    }

    let args = payload
        .get("toolInput")
        .or_else(|| payload.get("tool_input"))
        .or_else(|| payload.get("args"))
        .or_else(|| payload.get("toolCall").and_then(|tc| tc.get("args")))
        .unwrap_or(&Value::Null);

    // Active Layer 1 (Antigravity): Compress large `run_command` outputs (> 4 KB) via `overwriteResult` with NO-LOSSY-CUT FTS5!
    if profile.is_antigravity() && matches!(lower_tool.as_str(), "run_command" | "bash" | "shell") {
        if let (Some(art_dir), Some(step_idx)) = (
            extract_str(payload, &["artifactDirectoryPath", "artifact_directory_path"]),
            payload
                .get("stepIdx")
                .or_else(|| payload.get("step_index"))
                .and_then(|v| v.as_u64()),
        ) {
            let out_path = Path::new(art_dir)
                .join(".system_generated")
                .join("steps")
                .join(step_idx.to_string())
                .join("output.txt");
            if let Ok(meta) = fs::metadata(&out_path) {
                if meta.is_file() && meta.len() > 4_096 && meta.len() <= 8 * 1024 * 1024 {
                    if let Ok(raw) = fs::read_to_string(&out_path) {
                        let cmd_label = extract_str(args, &["toolSummary", "CommandLine", "command"])
                            .unwrap_or("run_command");
                        let label = format!("cmd: {}", truncate_utf8(cmd_label, 80));
                        let out_str = out_path.to_string_lossy().to_string();
                        if let Some(overwritten) = try_active_no_lossy_compress(
                            project,
                            session_id,
                            payload,
                            "cmd_compress",
                            &label,
                            Some(&out_str),
                            &raw,
                            false,
                        ) {
                            return json!({ "overwriteResult": overwritten });
                        }
                    }
                }
            }
        }
    }

    // Active Layer 2 (Antigravity): Compress noisy data/log/spill reads (> 8 KB, NEVER source code files!)
    if profile.is_antigravity() && matches!(lower_tool.as_str(), "read_file" | "view_file" | "read") {
        let has_range = args.get("StartLine").is_some()
            || args.get("EndLine").is_some()
            || args.get("start_line").is_some()
            || args.get("offset").is_some()
            || args.get("limit").is_some();
        if !has_range {
            if let Some(raw_path) = extract_str(args, &["Path", "path", "AbsolutePath", "file_path"]) {
                let p = Path::new(raw_path);
                if p.is_file() && is_noisy_data_file_for_post_compress(p) {
                    if let Ok(meta) = fs::metadata(p) {
                        if meta.len() > 8_192 && meta.len() <= 4 * 1024 * 1024 {
                            if let Ok(raw) = fs::read_to_string(p) {
                                let fname = p
                                    .file_name()
                                    .and_then(|s| s.to_str())
                                    .unwrap_or(raw_path);
                                let prefer_json = p
                                    .extension()
                                    .and_then(|s| s.to_str())
                                    .is_some_and(|ext| ext.eq_ignore_ascii_case("json"));
                                if let Some(overwritten) = try_active_no_lossy_compress(
                                    project,
                                    session_id,
                                    payload,
                                    "data_compress",
                                    fname,
                                    Some(raw_path),
                                    &raw,
                                    prefer_json,
                                ) {
                                    return json!({ "overwriteResult": overwritten });
                                }
                            }
                        }
                    }
                }
            }
        }
        return json!({});
    }

    let kind = match lower_tool.as_str() {
        "edit_file" | "write_file" | "mcp_agy-fast_fast_apply_edits" => "edit",
        "run_command" | "bash" | "mcp_agy-fast_fast_run_checks" => "cmd",
        _ if payload.get("error").is_some_and(|e| !e.is_null()) => "toolerr",
        _ => "tool",
    };

    let summary = format!(
        "{tool_name} {}",
        extract_str(
            args,
            &["Path", "path", "AbsolutePath", "file_path", "CommandLine", "command", "toolSummary"]
        )
        .map(|s| truncate_utf8(s, 100))
        .unwrap_or("")
    )
    .trim()
    .to_string();

    let edited_path = if kind == "edit" {
        extract_str(args, &["Path", "path", "AbsolutePath", "file_path"])
            .unwrap_or("")
            .to_string()
    } else {
        String::new()
    };

    let ev = SpoolEvent {
        session_id: session_id.to_string(),
        git_branch: project.git_branch.clone(),
        task_id: "default".to_string(),
        kind: kind.to_string(),
        summary,
        detail: edited_path,
        sandbox_bytes: 0,
        returned_bytes: 0,
        subagent: extract_str(payload, &["subagent", "agentName"])
            .unwrap_or("")
            .to_string(),
        call_id: extract_str(payload, &["callId", "call_id"])
            .or_else(|| {
                payload
                    .get("toolCall")
                    .and_then(|tc| extract_str(tc, &["id", "callId"]))
            })
            .unwrap_or("")
            .to_string(),
    };
    let _ = enqueue_spool_event(&project.spool_dir, &ev);

    json!({})
}

fn handle_pre_invocation(
    profile: HostProfile,
    project: &ProjectIdentity,
    session_id: &str,
    payload: &Value,
) -> Value {
    // Only act on first invocation of a turn to avoid per-step latency overhead
    if let Some(inv) = payload.get("invocationNum").and_then(|v| v.as_u64()) {
        if inv > 0 {
            return json!({});
        }
    }

    let Ok(store) = ContextStore::open(&project.db_path, true) else {
        return json!({});
    };
    let _ = drain_spool(&project.spool_dir, &store);

    // Check if post-compact recall is requested
    let is_post_compact = payload
        .get("compacted")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    if is_post_compact {
        store.clear_read_tracker_for_session(session_id);
        let mut state_block = store
            .render_compaction_state(session_id, &project.git_branch)
            .unwrap_or_default();
        if let Some(prompt) = extract_str(payload, &["prompt", "userPrompt"]) {
            if let Ok(recalled) = store.recall_mmr(session_id, prompt, 4) {
                if !recalled.is_empty() {
                    state_block.push_str("\n<amd_mmr_recall>\n");
                    for item in recalled {
                        state_block.push_str("- ");
                        state_block.push_str(&item);
                        state_block.push('\n');
                    }
                    state_block.push_str("</amd_mmr_recall>");
                }
            }
        }
        if !state_block.is_empty() {
            return format_inject_response(
                profile,
                &state_block,
                Some("[AMD+ Context V2.0] Đã nạp lại ngữ cảnh sau `/compact` + MMR Recall."),
            );
        }
    }

    // 0-Token Context Pressure Warning on Antigravity (systemMessage="" -> 0 model tokens!)
    let ctx_tokens = payload
        .get("contextTokens")
        .or_else(|| payload.get("estimatedTokensUsed"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    if profile.is_antigravity() && ctx_tokens >= CONTEXT_CLIFF_TOKENS {
        let md = format!(
            "[AMD+ Context Guard V2.0] Ngữ cảnh đã đạt **{}k tokens** (≥150k). Nên chạy `/compact`, dùng **Clean Task Fork**, và không nạp ảnh trực tiếp vào luồng chính.",
            ctx_tokens / 1000
        );
        return format_inject_response(profile, "", Some(&md));
    }

    json!({})
}

fn handle_pre_compact(project: &ProjectIdentity, session_id: &str) -> Value {
    if let Ok(store) = ContextStore::open(&project.db_path, true) {
        let _ = drain_spool(&project.spool_dir, &store);
        store.clear_read_tracker_for_session(session_id);
        let _ = store.record_event(
            session_id,
            &project.git_branch,
            "default",
            "compaction",
            "PreCompact checkpoint captured",
            "",
            0,
            0,
            "",
            "",
        );
    }
    json!({})
}
