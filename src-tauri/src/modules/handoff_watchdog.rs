//! Watchdog nền giám sát Context Window & Quota trên các ứng dụng AI Desktop (AMD+Pit — Tác giả: AMD+).
//!
//! Quét chỉ-đọc các phiên đang chạy của Antigravity, Codex, Claude Code. Khi một phiên vượt ngưỡng
//! ngữ cảnh (mặc định 80%) hoặc hạn mức thấp (mặc định 10%), tự động gọi bộ nén Hybrid tạo Handoff Capsule.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::handoff_compressor::{self, CreateSnapshotRequest};
use super::handoff_mesh_store::{self, HandoffMeshSettings};
use super::logger;

const WATCHDOG_COOLDOWN_MS: i64 = 5 * 60 * 1000;
const ACTIVE_SESSION_WINDOW_MS: i64 = 24 * 60 * 60 * 1000;
const RUNNING_RECENCY_MS: i64 = 90 * 1000;
const INCREMENTAL_JSONL: bool = true;
const MAX_INCREMENTAL_BYTES: u64 = 32 * 1024 * 1024;
const DIR_FULL_SCAN_TTL: Duration = Duration::from_secs(5 * 60);
const CODEX_NUMERIC_SUBDIR_LIMIT: usize = 3;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveSessionInfo {
    pub app_kind: String,
    pub session_id: String,
    pub title: String,
    pub workspace_path: String,
    pub workspace_name: String,
    pub model: String,
    pub latest_context_tokens: u64,
    pub context_limit_tokens: u64,
    pub context_percent: f64,
    pub remaining_quota_percent: Option<f64>,
    pub turn_count: usize,
    pub status: String,
    pub health: String,
    pub last_active_at_ms: i64,
}

#[derive(Default)]
struct WatchdogFingerprint {
    turn_count: usize,
    last_snapshot_at_ms: i64,
}

static WATCHDOG_STARTED: OnceLock<()> = OnceLock::new();
static WATCHDOG_SEEN: OnceLock<Mutex<HashMap<String, WatchdogFingerprint>>> = OnceLock::new();
static LIVE_SESSIONS_CACHE: OnceLock<std::sync::RwLock<(Vec<LiveSessionInfo>, Option<std::time::Instant>)>> = OnceLock::new();
static LIVE_SCAN_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

struct LiveScanGuard;
impl Drop for LiveScanGuard {
    fn drop(&mut self) {
        LIVE_SCAN_IN_FLIGHT.store(false, Ordering::Release);
    }
}

fn try_acquire_live_scan() -> Option<LiveScanGuard> {
    LIVE_SCAN_IN_FLIGHT
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .ok()
        .map(|_| LiveScanGuard)
}

fn truncate_utf8_chars(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}

fn live_sessions_cache() -> &'static std::sync::RwLock<(Vec<LiveSessionInfo>, Option<std::time::Instant>)> {
    LIVE_SESSIONS_CACHE.get_or_init(|| std::sync::RwLock::new((Vec::new(), None)))
}

fn sessions_fingerprint(sessions: &[LiveSessionInfo]) -> String {
    let mut out = String::with_capacity(sessions.len() * 48);
    for s in sessions {
        use std::fmt::Write;
        let _ = write!(
            out,
            "{}:{}:{}:{:.1}:{}:{};",
            s.app_kind, s.session_id, s.turn_count, s.context_percent, s.status, s.health
        );
    }
    out
}

pub fn get_cached_live_sessions() -> Vec<LiveSessionInfo> {
    if let Ok(guard) = live_sessions_cache().read() {
        if let Some(ts) = guard.1 {
            if ts.elapsed() > Duration::from_secs(12) {
                if let Some(scan_guard) = try_acquire_live_scan() {
                    std::thread::spawn(move || {
                        let _guard = scan_guard;
                        super::thread_priority::lower_current_thread();
                        let _ = scan_live_sessions();
                    });
                } else {
                    super::perf_metrics::record_skip("handoff.scan");
                }
            }
            return guard.0.clone();
        }
    }
    if let Some(_scan_guard) = try_acquire_live_scan() {
        return scan_live_sessions();
    }
    super::perf_metrics::record_skip("handoff.scan");
    live_sessions_cache()
        .read()
        .map(|guard| guard.0.clone())
        .unwrap_or_default()
}

fn seen_map() -> &'static Mutex<HashMap<String, WatchdogFingerprint>> {
    WATCHDOG_SEEN.get_or_init(|| Mutex::new(HashMap::new()))
}

fn compute_health(
    context_percent: f64,
    remaining_quota_percent: Option<f64>,
    settings: &HandoffMeshSettings,
) -> String {
    let ctx_hit = context_percent >= settings.context_threshold_percent;
    let quota_hit = remaining_quota_percent.is_some_and(|q| q <= settings.quota_threshold_percent);
    if ctx_hit || quota_hit {
        return "critical".to_string();
    }
    let ctx_warn = context_percent >= (settings.context_threshold_percent - 15.0).max(50.0);
    let quota_warn =
        remaining_quota_percent.is_some_and(|q| q <= (settings.quota_threshold_percent + 10.0));
    if ctx_warn || quota_warn {
        "warning".to_string()
    } else {
        "ok".to_string()
    }
}

fn workspace_display_name(path: &str) -> String {
    Path::new(path.trim())
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("(Workspace)")
        .to_string()
}

fn round1(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}

fn read_antigravity_remaining_quota_percent() -> Option<f64> {
    let account = super::account::get_current_account().ok().flatten()?;
    let quota = account.quota?;
    let mut min_pct: Option<f64> = None;
    for model in quota.models {
        let pct = model.percentage as f64;
        min_pct = Some(min_pct.map_or(pct, |cur| cur.min(pct)));
    }
    min_pct
}

fn read_codex_remaining_quota_percent() -> Option<f64> {
    let account = super::codex_account::get_current_account()?;
    let quota = account.quota?;
    let h = quota.hourly_percentage as f64;
    let w = quota.weekly_percentage as f64;
    Some(h.min(w))
}

fn scan_antigravity_sessions(settings: &HandoffMeshSettings, now_ms: i64) -> Vec<LiveSessionInfo> {
    let Ok(bundle) = super::antigravity_token_usage::query_token_usage(None) else {
        return Vec::new();
    };
    let remaining_quota = read_antigravity_remaining_quota_percent();
    let mut sessions = Vec::new();

    for conv in bundle.conversations.items.into_iter().take(12) {
        let last_ms = chrono::DateTime::parse_from_rfc3339(&conv.last_modified_time)
            .map(|dt| dt.timestamp_millis())
            .unwrap_or(0);
        if last_ms > 0 && now_ms - last_ms > ACTIVE_SESSION_WINDOW_MS {
            continue;
        }
        if conv.workspace_path.trim().is_empty() {
            continue;
        }

        let mut latest_ctx = 0u64;
        let mut limit_ctx = super::antigravity_token_usage::models::resolve_model_context_limit(
            &conv.primary_model_id,
        );
        let mut ctx_pct = 0.0f64;

        if let Ok(detail_resp) =
            super::antigravity_token_usage::get_conversation_detail_arc(&conv.conversation_id)
        {
            let audit = &detail_resp.conversation.audit;
            latest_ctx = if audit.latest_context_tokens > 0 {
                audit.latest_context_tokens
            } else {
                audit.peak_context_tokens
            };
            if audit.context_limit_tokens > 0 {
                limit_ctx = audit.context_limit_tokens;
            }
            if limit_ctx > 0 && latest_ctx > 0 {
                ctx_pct = round1(((latest_ctx as f64 / limit_ctx as f64) * 100.0).min(100.0));
            } else {
                ctx_pct = audit.peak_context_percent;
            }
        }

        let status = if last_ms > 0 && now_ms - last_ms <= RUNNING_RECENCY_MS {
            "running".to_string()
        } else {
            "idle".to_string()
        };
        let health = compute_health(ctx_pct, remaining_quota, settings);

        sessions.push(LiveSessionInfo {
            app_kind: "antigravity".to_string(),
            session_id: conv.conversation_id,
            title: if conv.display_title.trim().is_empty() {
                conv.title
            } else {
                conv.display_title
            },
            workspace_name: if conv.workspace_name.trim().is_empty() {
                workspace_display_name(&conv.workspace_path)
            } else {
                conv.workspace_name
            },
            workspace_path: conv.workspace_path,
            model: conv.primary_model_display_name,
            latest_context_tokens: latest_ctx,
            context_limit_tokens: limit_ctx,
            context_percent: ctx_pct,
            remaining_quota_percent: remaining_quota,
            turn_count: conv.turn_count,
            status,
            health,
            last_active_at_ms: last_ms,
        });
    }

    sessions
}

#[derive(Clone, Debug)]
struct CodexParseState {
    offset: u64,
    cwd: String,
    model: String,
    title: String,
    latest_ctx: u64,
    limit_ctx: u64,
    turn_count: usize,
}

impl Default for CodexParseState {
    fn default() -> Self {
        Self {
            offset: 0,
            cwd: String::new(),
            model: "Codex".to_string(),
            title: String::new(),
            latest_ctx: 0,
            limit_ctx: 272_000,
            turn_count: 0,
        }
    }
}

#[derive(Clone, Debug)]
struct ClaudeParseState {
    offset: u64,
    cwd: String,
    model: String,
    title: String,
    latest_ctx: u64,
    turn_count: usize,
}

impl Default for ClaudeParseState {
    fn default() -> Self {
        Self {
            offset: 0,
            cwd: String::new(),
            model: "Claude".to_string(),
            title: String::new(),
            latest_ctx: 0,
            turn_count: 0,
        }
    }
}

static CODEX_PARSE_CACHE: LazyLock<Mutex<HashMap<PathBuf, (i64, u64, CodexParseState)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static CLAUDE_PARSE_CACHE: LazyLock<Mutex<HashMap<PathBuf, (i64, u64, ClaudeParseState)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static RECENT_FILES_CACHE: LazyLock<Mutex<HashMap<PathBuf, (Instant, Vec<(PathBuf, i64)>)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn evict_oldest_state_cache<T>(
    map: &mut HashMap<PathBuf, (i64, u64, T)>,
    max_entries: usize,
    keep_entries: usize,
) {
    if map.len() <= max_entries {
        return;
    }
    let mut keys: Vec<(PathBuf, i64)> = map
        .iter()
        .map(|(k, (mtime, _, _))| (k.clone(), *mtime))
        .collect();
    keys.sort_unstable_by_key(|(_, mtime)| *mtime);
    let remove_count = map.len().saturating_sub(keep_entries);
    for (key, _) in keys.into_iter().take(remove_count) {
        map.remove(&key);
    }
}

fn meta_mtime_ms(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn collect_recent_jsonl_bounded(
    dir: &Path,
    depth: usize,
    limit_numeric_subdirs: bool,
    out: &mut Vec<(PathBuf, i64)>,
) {
    if depth == 0 || !dir.is_dir() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut numeric_dirs: Vec<(String, PathBuf)> = Vec::new();
    let mut other_dirs: Vec<PathBuf> = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_dir() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if limit_numeric_subdirs
                && !name.is_empty()
                && name.bytes().all(|b| b.is_ascii_digit())
            {
                numeric_dirs.push((name, path));
            } else {
                other_dirs.push(path);
            }
        } else if meta.is_file()
            && path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("jsonl"))
        {
            out.push((path, meta_mtime_ms(&meta)));
        }
    }

    if !numeric_dirs.is_empty() {
        numeric_dirs.sort_by(|a, b| b.0.cmp(&a.0));
        for (_, sub) in numeric_dirs.into_iter().take(CODEX_NUMERIC_SUBDIR_LIMIT) {
            collect_recent_jsonl_bounded(&sub, depth - 1, limit_numeric_subdirs, out);
        }
    }
    for sub in other_dirs {
        collect_recent_jsonl_bounded(&sub, depth - 1, limit_numeric_subdirs, out);
    }
}

fn list_recent_jsonl_cached(
    root: &Path,
    depth: usize,
    limit_numeric_subdirs: bool,
    now_ms: i64,
) -> Vec<(PathBuf, i64)> {
    let cached = RECENT_FILES_CACHE
        .lock()
        .ok()
        .and_then(|guard| guard.get(root).cloned());

    if let Some((scanned_at, cached_files)) = cached {
        if scanned_at.elapsed() < DIR_FULL_SCAN_TTL {
            let mut refreshed: Vec<(PathBuf, i64)> = Vec::with_capacity(cached_files.len());
            let mut seen = std::collections::HashSet::with_capacity(cached_files.len());
            for (path, _) in cached_files {
                if let Ok(meta) = fs::metadata(&path) {
                    let mtime = meta_mtime_ms(&meta);
                    if now_ms - mtime <= ACTIVE_SESSION_WINDOW_MS && seen.insert(path.clone()) {
                        refreshed.push((path, mtime));
                    }
                }
            }
            // Cheaply inspect the single newest leaf directory for Codex so newly created
            // session files are detected immediately without a full tree walk.
            if limit_numeric_subdirs {
                let mut newest_leaf = root.to_path_buf();
                for _ in 0..depth {
                    let Ok(rd) = fs::read_dir(&newest_leaf) else {
                        break;
                    };
                    let mut best: Option<(String, PathBuf)> = None;
                    for entry in rd.flatten() {
                        let p = entry.path();
                        if p.is_dir() {
                            let name = entry.file_name().to_string_lossy().into_owned();
                            if !name.is_empty() && name.bytes().all(|b| b.is_ascii_digit()) {
                                if best.as_ref().is_none_or(|(b, _)| name > *b) {
                                    best = Some((name, p));
                                }
                            }
                        } else if p
                            .extension()
                            .and_then(|e| e.to_str())
                            .is_some_and(|ext| ext.eq_ignore_ascii_case("jsonl"))
                        {
                            if let Ok(meta) = entry.metadata() {
                                let mtime = meta_mtime_ms(&meta);
                                if now_ms - mtime <= ACTIVE_SESSION_WINDOW_MS
                                    && seen.insert(p.clone())
                                {
                                    refreshed.push((p, mtime));
                                }
                            }
                        }
                    }
                    if let Some((_, next)) = best {
                        newest_leaf = next;
                    } else {
                        break;
                    }
                }
            }
            refreshed.sort_by(|a, b| b.1.cmp(&a.1));
            if let Ok(mut guard) = RECENT_FILES_CACHE.lock() {
                guard.insert(root.to_path_buf(), (scanned_at, refreshed.clone()));
            }
            return refreshed;
        }
    }

    let mut files = Vec::new();
    collect_recent_jsonl_bounded(root, depth, limit_numeric_subdirs, &mut files);
    files.sort_by(|a, b| b.1.cmp(&a.1));
    let active_files: Vec<(PathBuf, i64)> = files
        .into_iter()
        .filter(|(_, mtime)| now_ms - *mtime <= ACTIVE_SESSION_WINDOW_MS)
        .take(32)
        .collect();
    if let Ok(mut guard) = RECENT_FILES_CACHE.lock() {
        guard.insert(root.to_path_buf(), (Instant::now(), active_files.clone()));
    }
    active_files
}

fn apply_codex_jsonl_line(state: &mut CodexParseState, trimmed: &str) {
    if trimmed.is_empty() || !trimmed.contains("\"payload\"") {
        return;
    }
    let Ok(obj) = serde_json::from_str::<Value>(trimmed) else {
        return;
    };
    let Some(payload) = obj.get("payload") else {
        return;
    };
    if state.cwd.is_empty() {
        if let Some(c) = payload.get("cwd").and_then(Value::as_str) {
            state.cwd = c.trim().to_string();
        }
    }
    if let Some(m) = payload.get("model").and_then(Value::as_str) {
        if !m.trim().is_empty() {
            state.model = m.trim().to_string();
        }
    }
    let p_type = payload.get("type").and_then(Value::as_str).unwrap_or("");
    if p_type == "token_count" {
        state.turn_count += 1;
        if let Some(info) = payload.get("info") {
            if let Some(lim) = info.get("model_context_window").and_then(Value::as_u64) {
                state.limit_ctx = lim;
            }
            if let Some(last) = info.get("last_token_usage") {
                let ctx = last.get("input_tokens").and_then(Value::as_u64).unwrap_or(0)
                    + last
                        .get("cached_input_tokens")
                        .and_then(Value::as_u64)
                        .unwrap_or(0);
                if ctx > 0 {
                    state.latest_ctx = ctx;
                }
            }
        }
    } else if p_type == "message" && state.title.is_empty() {
        if payload.get("role").and_then(Value::as_str) == Some("user") {
            if let Some(arr) = payload.get("content").and_then(Value::as_array) {
                if let Some(txt) = arr
                    .iter()
                    .find_map(|b| b.get("text").and_then(Value::as_str))
                {
                    state.title = truncate_utf8_chars(
                        &txt.split_whitespace().collect::<Vec<_>>().join(" "),
                        72,
                    );
                }
            }
        }
    }
}

fn parse_codex_jsonl_file(
    path: &Path,
    file_len: u64,
    prev_state: Option<CodexParseState>,
) -> Option<(CodexParseState, CodexParseState)> {
    let mut file = File::open(path).ok()?;
    let mut state = match prev_state {
        Some(prev)
            if INCREMENTAL_JSONL
                && file_len >= prev.offset
                && file_len - prev.offset <= MAX_INCREMENTAL_BYTES =>
        {
            if file.seek(SeekFrom::Start(prev.offset)).is_ok() {
                prev
            } else {
                let _ = file.seek(SeekFrom::Start(0));
                CodexParseState::default()
            }
        }
        _ => CodexParseState::default(),
    };

    let mut reader = BufReader::with_capacity(16 * 1024, file);
    let mut line_buf = String::new();
    let mut trailing_partial: Option<String> = None;
    loop {
        line_buf.clear();
        let Ok(n) = reader.read_line(&mut line_buf) else {
            break;
        };
        if n == 0 {
            break;
        }
        if !line_buf.ends_with('\n') {
            // Incomplete line (still being written or no trailing newline):
            // do NOT advance state.offset so the next incremental read re-parses it cleanly.
            trailing_partial = Some(line_buf.trim().to_string());
            break;
        }
        state.offset = state.offset.saturating_add(n as u64);
        apply_codex_jsonl_line(&mut state, line_buf.trim());
    }

    let mut effective = state.clone();
    if let Some(tail) = trailing_partial {
        apply_codex_jsonl_line(&mut effective, &tail);
    }
    Some((state, effective))
}

fn build_codex_live_session(
    path: &Path,
    mtime_ms: i64,
    now_ms: i64,
    remaining_quota: Option<f64>,
    settings: &HandoffMeshSettings,
    parsed: &CodexParseState,
) -> LiveSessionInfo {
    let session_id = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("codex-session")
        .to_string();
    let title = if parsed.title.is_empty() {
        format!("Codex · {}", truncate_utf8_chars(&session_id, 16))
    } else {
        parsed.title.clone()
    };
    let ctx_pct = if parsed.limit_ctx > 0 && parsed.latest_ctx > 0 {
        round1(((parsed.latest_ctx as f64 / parsed.limit_ctx as f64) * 100.0).min(100.0))
    } else {
        0.0
    };
    let status = if now_ms - mtime_ms <= RUNNING_RECENCY_MS {
        "running".to_string()
    } else {
        "idle".to_string()
    };
    let health = compute_health(ctx_pct, remaining_quota, settings);

    LiveSessionInfo {
        app_kind: "codex".to_string(),
        session_id,
        title,
        workspace_name: workspace_display_name(&parsed.cwd),
        workspace_path: parsed.cwd.clone(),
        model: parsed.model.clone(),
        latest_context_tokens: parsed.latest_ctx,
        context_limit_tokens: parsed.limit_ctx,
        context_percent: ctx_pct,
        remaining_quota_percent: remaining_quota,
        turn_count: parsed.turn_count,
        status,
        health,
        last_active_at_ms: mtime_ms,
    }
}

fn scan_codex_sessions(settings: &HandoffMeshSettings, now_ms: i64) -> Vec<LiveSessionInfo> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let root = home.join(".codex").join("sessions");
    let files = list_recent_jsonl_cached(&root, 5, true, now_ms);

    let remaining_quota = read_codex_remaining_quota_percent();
    let mut sessions = Vec::new();

    for (path, mtime_ms) in files.into_iter().take(8) {
        if now_ms - mtime_ms > ACTIVE_SESSION_WINDOW_MS {
            continue;
        }
        let file_len = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        let cached_entry = CODEX_PARSE_CACHE
            .lock()
            .ok()
            .and_then(|guard| guard.get(&path).cloned());

        if let Some((cached_mtime, cached_len, ref cached_state)) = cached_entry {
            if cached_mtime == mtime_ms && cached_len == file_len {
                sessions.push(build_codex_live_session(
                    &path,
                    mtime_ms,
                    now_ms,
                    remaining_quota,
                    settings,
                    cached_state,
                ));
                continue;
            }
        }

        let prev_state = cached_entry.map(|(_, _, st)| st);
        let Some((persisted_state, effective_state)) =
            parse_codex_jsonl_file(&path, file_len, prev_state)
        else {
            continue;
        };

        let info = build_codex_live_session(
            &path,
            mtime_ms,
            now_ms,
            remaining_quota,
            settings,
            &effective_state,
        );
        if let Ok(mut guard) = CODEX_PARSE_CACHE.lock() {
            evict_oldest_state_cache(&mut guard, 64, 48);
            guard.insert(path, (mtime_ms, file_len, persisted_state));
        }
        sessions.push(info);
    }

    sessions
}

fn apply_claude_jsonl_line(state: &mut ClaudeParseState, trimmed: &str) {
    if trimmed.is_empty()
        || (!trimmed.contains("\"cwd\"") && !trimmed.contains("\"message\""))
    {
        return;
    }
    let Ok(obj) = serde_json::from_str::<Value>(trimmed) else {
        return;
    };
    if state.cwd.is_empty() {
        if let Some(c) = obj.get("cwd").and_then(Value::as_str) {
            state.cwd = c.trim().to_string();
        }
    }
    if let Some(msg) = obj.get("message") {
        let role = msg.get("role").and_then(Value::as_str).unwrap_or("");
        if role == "user" && state.title.is_empty() {
            if let Some(txt) = msg.get("content").and_then(Value::as_str) {
                state.title = truncate_utf8_chars(
                    &txt.split_whitespace().collect::<Vec<_>>().join(" "),
                    72,
                );
            }
        }
        if role == "assistant" {
            state.turn_count += 1;
            if let Some(m) = msg.get("model").and_then(Value::as_str) {
                state.model = m.to_string();
            }
            if let Some(usage) = msg.get("usage") {
                let ctx = usage.get("input_tokens").and_then(Value::as_u64).unwrap_or(0)
                    + usage
                        .get("cache_read_input_tokens")
                        .and_then(Value::as_u64)
                        .unwrap_or(0)
                    + usage
                        .get("cache_creation_input_tokens")
                        .and_then(Value::as_u64)
                        .unwrap_or(0);
                if ctx > 0 {
                    state.latest_ctx = ctx;
                }
            }
        }
    }
}

fn parse_claude_jsonl_file(
    path: &Path,
    file_len: u64,
    prev_state: Option<ClaudeParseState>,
) -> Option<(ClaudeParseState, ClaudeParseState)> {
    let mut file = File::open(path).ok()?;
    let mut state = match prev_state {
        Some(prev)
            if INCREMENTAL_JSONL
                && file_len >= prev.offset
                && file_len - prev.offset <= MAX_INCREMENTAL_BYTES =>
        {
            if file.seek(SeekFrom::Start(prev.offset)).is_ok() {
                prev
            } else {
                let _ = file.seek(SeekFrom::Start(0));
                ClaudeParseState::default()
            }
        }
        _ => ClaudeParseState::default(),
    };

    let mut reader = BufReader::with_capacity(16 * 1024, file);
    let mut line_buf = String::new();
    let mut trailing_partial: Option<String> = None;
    loop {
        line_buf.clear();
        let Ok(n) = reader.read_line(&mut line_buf) else {
            break;
        };
        if n == 0 {
            break;
        }
        if !line_buf.ends_with('\n') {
            trailing_partial = Some(line_buf.trim().to_string());
            break;
        }
        state.offset = state.offset.saturating_add(n as u64);
        apply_claude_jsonl_line(&mut state, line_buf.trim());
    }

    let mut effective = state.clone();
    if let Some(tail) = trailing_partial {
        apply_claude_jsonl_line(&mut effective, &tail);
    }
    Some((state, effective))
}

fn build_claude_live_session(
    path: &Path,
    mtime_ms: i64,
    now_ms: i64,
    settings: &HandoffMeshSettings,
    parsed: &ClaudeParseState,
) -> LiveSessionInfo {
    let limit_ctx = if parsed.model.to_ascii_lowercase().contains("1m") {
        1_000_000
    } else {
        200_000
    };
    let ctx_pct = if parsed.latest_ctx > 0 {
        round1(((parsed.latest_ctx as f64 / limit_ctx as f64) * 100.0).min(100.0))
    } else {
        0.0
    };
    let session_id = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("claude-session")
        .to_string();
    let title = if parsed.title.is_empty() {
        format!("Claude · {}", truncate_utf8_chars(&session_id, 12))
    } else {
        parsed.title.clone()
    };
    let status = if now_ms - mtime_ms <= RUNNING_RECENCY_MS {
        "running".to_string()
    } else {
        "idle".to_string()
    };
    let health = compute_health(ctx_pct, None, settings);

    LiveSessionInfo {
        app_kind: "claude".to_string(),
        session_id,
        title,
        workspace_name: workspace_display_name(&parsed.cwd),
        workspace_path: parsed.cwd.clone(),
        model: parsed.model.clone(),
        latest_context_tokens: parsed.latest_ctx,
        context_limit_tokens: limit_ctx,
        context_percent: ctx_pct,
        remaining_quota_percent: None,
        turn_count: parsed.turn_count,
        status,
        health,
        last_active_at_ms: mtime_ms,
    }
}

fn scan_claude_sessions(settings: &HandoffMeshSettings, now_ms: i64) -> Vec<LiveSessionInfo> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let root = home.join(".claude").join("projects");
    let files = list_recent_jsonl_cached(&root, 4, false, now_ms);

    let mut sessions = Vec::new();
    for (path, mtime_ms) in files.into_iter().take(8) {
        if now_ms - mtime_ms > ACTIVE_SESSION_WINDOW_MS {
            continue;
        }
        let file_len = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        let cached_entry = CLAUDE_PARSE_CACHE
            .lock()
            .ok()
            .and_then(|guard| guard.get(&path).cloned());

        if let Some((cached_mtime, cached_len, ref cached_state)) = cached_entry {
            if cached_mtime == mtime_ms && cached_len == file_len {
                sessions.push(build_claude_live_session(
                    &path,
                    mtime_ms,
                    now_ms,
                    settings,
                    cached_state,
                ));
                continue;
            }
        }

        let prev_state = cached_entry.map(|(_, _, st)| st);
        let Some((persisted_state, effective_state)) =
            parse_claude_jsonl_file(&path, file_len, prev_state)
        else {
            continue;
        };

        let info = build_claude_live_session(&path, mtime_ms, now_ms, settings, &effective_state);
        if let Ok(mut guard) = CLAUDE_PARSE_CACHE.lock() {
            evict_oldest_state_cache(&mut guard, 64, 48);
            guard.insert(path, (mtime_ms, file_len, persisted_state));
        }
        sessions.push(info);
    }

    sessions
}

pub fn scan_live_sessions() -> Vec<LiveSessionInfo> {
    let _perf_span = super::perf_metrics::PerfSpan::start("handoff.scan");
    let settings = handoff_mesh_store::get_settings().unwrap_or_default();
    let now_ms = Utc::now().timestamp_millis();
    let mut all = Vec::new();
    all.extend(scan_antigravity_sessions(&settings, now_ms));
    all.extend(scan_codex_sessions(&settings, now_ms));
    all.extend(scan_claude_sessions(&settings, now_ms));
    all.sort_by(|a, b| b.last_active_at_ms.cmp(&a.last_active_at_ms));
    all.truncate(30);

    let next_fp = sessions_fingerprint(&all);
    let mut changed = false;
    if let Ok(mut guard) = live_sessions_cache().write() {
        if guard.1.is_none() || sessions_fingerprint(&guard.0) != next_fp {
            changed = true;
        }
        guard.0 = all.clone();
        guard.1 = Some(std::time::Instant::now());
    }
    if changed {
        handoff_mesh_store::emit_mesh_updated("live_sessions");
    }
    all
}

fn evaluate_watchdog_cycle() {
    let _prio = super::thread_priority::LowPriorityGuard::enter();
    let Ok(settings) = handoff_mesh_store::get_settings() else {
        return;
    };
    if !settings.watchdog_enabled {
        return;
    }
    let Some(_scan_guard) = try_acquire_live_scan() else {
        super::perf_metrics::record_skip("handoff.scan");
        return;
    };
    let now_ms = Utc::now().timestamp_millis();
    let sessions = scan_live_sessions();

    for session in sessions {
        if session.workspace_path.trim().is_empty() {
            continue;
        }
        // Auto-compress only recently active sessions (within last 15 minutes)
        if session.last_active_at_ms > 0 && now_ms - session.last_active_at_ms > 15 * 60 * 1000 {
            continue;
        }
        let trigger_reason = if session.context_percent >= settings.context_threshold_percent {
            Some("context_threshold")
        } else if session
            .remaining_quota_percent
            .is_some_and(|q| q <= settings.quota_threshold_percent)
        {
            Some("quota_threshold")
        } else {
            None
        };
        let Some(reason) = trigger_reason else {
            continue;
        };

        let key = format!("{}::{}", session.app_kind, session.session_id);
        let should_trigger = {
            let guard = seen_map().lock().unwrap_or_else(|e| e.into_inner());
            match guard.get(&key) {
                None => true,
                Some(prev) => {
                    let cooled_down = now_ms - prev.last_snapshot_at_ms >= WATCHDOG_COOLDOWN_MS;
                    let progressed = session.turn_count >= prev.turn_count.saturating_add(4);
                    cooled_down && progressed
                }
            }
        };
        if !should_trigger {
            continue;
        }

        let req = CreateSnapshotRequest {
            workspace_path: session.workspace_path.clone(),
            source_app: session.app_kind.clone(),
            source_session_id: Some(session.session_id.clone()),
            trigger_reason: reason.to_string(),
            source_context_tokens: session.latest_context_tokens,
            source_context_limit: session.context_limit_tokens,
            source_context_percent: session.context_percent,
            goal: None,
            summary: None,
            completed_work: Vec::new(),
            next_steps: Vec::new(),
            active_files: Vec::new(),
            use_transcript_extractor: true,
        };
        match handoff_compressor::create_and_persist_snapshot(req) {
            Ok(snapshot) => {
                if let Ok(mut guard) = seen_map().lock() {
                    guard.insert(
                        key,
                        WatchdogFingerprint {
                            turn_count: session.turn_count,
                            last_snapshot_at_ms: now_ms,
                        },
                    );
                }
                logger::log_info(&format!(
                    "[HandoffWatchdog] Auto-compressed session {} ({}) at {:.1}% context -> {}",
                    session.session_id, session.app_kind, session.context_percent, snapshot.id
                ));
                handoff_mesh_store::emit_auto_handoff_created(&snapshot);
            }
            Err(err) => {
                logger::log_warn(&format!(
                    "[HandoffWatchdog] Failed to auto-compress {}: {}",
                    session.session_id, err
                ));
            }
        }
    }
}

fn compute_watchdog_interval_secs(
    base_secs: u64,
    visible: bool,
    watchdog_on: bool,
    resource_saver: bool,
) -> u64 {
    if visible {
        return base_secs;
    }
    if watchdog_on {
        if resource_saver {
            base_secs.max(60)
        } else {
            base_secs.max(45)
        }
    } else if resource_saver {
        base_secs.max(180)
    } else {
        base_secs.max(60)
    }
}

pub fn start_watchdog() {
    if WATCHDOG_STARTED.set(()).is_err() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        // P7.2: Only run startup warm-up at 1.2s when auto-handoff watchdog is enabled;
        // when disabled, avoid startup disk/token scan I/O (first Handoff visit triggers scan).
        let startup_watchdog_on = handoff_mesh_store::get_settings()
            .ok()
            .is_some_and(|s| s.watchdog_enabled);
        if startup_watchdog_on {
            tokio::time::sleep(Duration::from_millis(1200)).await;
            let _ = tokio::task::spawn_blocking(|| {
                let _prio = super::thread_priority::LowPriorityGuard::enter();
                let _ = super::handoff_runtime::refresh_runtime_cache();
                if let Some(_scan_guard) = try_acquire_live_scan() {
                    let _ = scan_live_sessions();
                }
            })
            .await;
        }

        loop {
            let settings_opt = handoff_mesh_store::get_settings().ok();
            let base_secs = settings_opt
                .as_ref()
                .map(|s| s.poll_interval_secs.clamp(5, 300))
                .unwrap_or(20);
            let watchdog_on = settings_opt
                .as_ref()
                .map(|s| s.watchdog_enabled)
                .unwrap_or(false);
            let interval_secs = compute_watchdog_interval_secs(
                base_secs,
                super::process_memory::is_main_window_visible(),
                watchdog_on,
                super::process_memory::is_resource_saver_active(),
            );
            tokio::time::sleep(Duration::from_secs(interval_secs)).await;
            if !super::process_memory::background_work_allowed() {
                super::perf_metrics::record_skip("handoff.scan");
                continue;
            }
            let _ = tokio::task::spawn_blocking(evaluate_watchdog_cycle).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn utf8_truncation_never_panics_on_vietnamese_and_emoji() {
        let text = "Tối ưu hiệu năng ứng dụng AMD+ 🚀🔥 tiếng Việt có dấu rất dài vượt quá 72 byte rất nhiều lần";
        let cut = truncate_utf8_chars(text, 72);
        assert!(cut.chars().count() <= 72);
    }

    #[test]
    fn codex_incremental_matches_full_parse_and_handles_partial_and_truncate() {
        let dir = tempfile::tempdir().expect("tempdir");
        let file_path = dir.path().join("codex-test.jsonl");
        let settings = HandoffMeshSettings::default();
        let now_ms = 1_700_000_000_000i64;

        let line1 = "{\"payload\":{\"cwd\":\"/repo/amd\",\"model\":\"gpt-5\",\"type\":\"message\",\"role\":\"user\",\"content\":[{\"text\":\"Tối ưu hiệu năng 🚀 rất tốt\"}]}}\n";
        let line2 = "{\"payload\":{\"type\":\"token_count\",\"info\":{\"model_context_window\":200000,\"last_token_usage\":{\"input_tokens\":10000,\"cached_input_tokens\":5000}}}}\n";
        let partial_a = "{\"payload\":{\"type\":\"token_count\",\"info\":{\"model_context_window\":200000,\"last_token_usage\":";
        let partial_b = "{\"input_tokens\":40000,\"cached_input_tokens\":10000}}}}\n";

        fs::write(&file_path, format!("{line1}{line2}{partial_a}")).expect("write1");
        let len1 = fs::metadata(&file_path).unwrap().len();
        let (state1, eff1) = parse_codex_jsonl_file(&file_path, len1, None).expect("parse1");
        assert_eq!(eff1.turn_count, 1);
        assert_eq!(eff1.latest_ctx, 15_000);
        // Offset stopped before incomplete line `partial_a`.
        assert_eq!(state1.offset, (line1.len() + line2.len()) as u64);

        // Append the rest of the incomplete line.
        {
            let mut f = fs::OpenOptions::new().append(true).open(&file_path).unwrap();
            f.write_all(partial_b.as_bytes()).unwrap();
        }
        let len2 = fs::metadata(&file_path).unwrap().len();
        let (_state2, eff_inc) =
            parse_codex_jsonl_file(&file_path, len2, Some(state1)).expect("parse2");
        let (_, eff_full) = parse_codex_jsonl_file(&file_path, len2, None).expect("full");

        let info_inc = build_codex_live_session(&file_path, now_ms, now_ms, Some(80.0), &settings, &eff_inc);
        let info_full = build_codex_live_session(&file_path, now_ms, now_ms, Some(80.0), &settings, &eff_full);
        assert_eq!(info_inc.turn_count, info_full.turn_count);
        assert_eq!(info_inc.turn_count, 2);
        assert_eq!(info_inc.latest_context_tokens, info_full.latest_context_tokens);
        assert_eq!(info_inc.latest_context_tokens, 50_000);
        assert_eq!(info_inc.title, info_full.title);
        assert_eq!(info_inc.workspace_path, info_full.workspace_path);

        // Truncated file resets cleanly.
        fs::write(&file_path, line1).expect("truncate");
        let len3 = fs::metadata(&file_path).unwrap().len();
        let (_, eff_trunc) =
            parse_codex_jsonl_file(&file_path, len3, Some(_state2)).expect("trunc");
        assert_eq!(eff_trunc.turn_count, 0);
        assert_eq!(eff_trunc.cwd, "/repo/amd");
    }

    #[test]
    fn claude_incremental_matches_full_parse() {
        let dir = tempfile::tempdir().expect("tempdir");
        let file_path = dir.path().join("claude-test.jsonl");
        let line1 = "{\"cwd\":\"/proj\",\"message\":{\"role\":\"user\",\"content\":\"Xin chào Claude 🚀\"}}\n";
        let line2 = "{\"message\":{\"role\":\"assistant\",\"model\":\"claude-sonnet-4\",\"usage\":{\"input_tokens\":5000,\"cache_read_input_tokens\":2000,\"cache_creation_input_tokens\":1000}}}\n";
        let line3 = "{\"message\":{\"role\":\"assistant\",\"model\":\"claude-sonnet-4-1m\",\"usage\":{\"input_tokens\":25000,\"cache_read_input_tokens\":5000,\"cache_creation_input_tokens\":0}}}\n";

        fs::write(&file_path, format!("{line1}{line2}")).unwrap();
        let len1 = fs::metadata(&file_path).unwrap().len();
        let (st1, _) = parse_claude_jsonl_file(&file_path, len1, None).unwrap();

        {
            let mut f = fs::OpenOptions::new().append(true).open(&file_path).unwrap();
            f.write_all(line3.as_bytes()).unwrap();
        }
        let len2 = fs::metadata(&file_path).unwrap().len();
        let (_, eff_inc) = parse_claude_jsonl_file(&file_path, len2, Some(st1)).unwrap();
        let (_, eff_full) = parse_claude_jsonl_file(&file_path, len2, None).unwrap();
        assert_eq!(eff_inc.turn_count, eff_full.turn_count);
        assert_eq!(eff_inc.turn_count, 2);
        assert_eq!(eff_inc.latest_ctx, eff_full.latest_ctx);
        assert_eq!(eff_inc.latest_ctx, 30_000);
        assert_eq!(eff_inc.model, eff_full.model);
    }

    #[test]
    fn watchdog_interval_stretches_when_hidden_even_with_watchdog_enabled() {
        assert_eq!(compute_watchdog_interval_secs(20, true, true, false), 20);
        assert_eq!(compute_watchdog_interval_secs(20, true, false, true), 20);
        assert_eq!(compute_watchdog_interval_secs(20, false, true, false), 45);
        assert_eq!(compute_watchdog_interval_secs(20, false, true, true), 60);
        assert_eq!(compute_watchdog_interval_secs(90, false, true, false), 90);
        assert_eq!(compute_watchdog_interval_secs(20, false, false, false), 60);
        assert_eq!(compute_watchdog_interval_secs(20, false, false, true), 180);
    }
}
