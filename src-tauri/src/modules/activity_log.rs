//! Lịch sử hoạt động (Activity Log) của AMD+.
//!
//! - Lưu dạng JSONL append-only theo ngày: `<data_dir>/activity/activity-YYYY-MM-DD.jsonl`.
//! - Ghi qua kênh `mpsc` + một luồng nền duy nhất: không chặn UI/async worker, không giữ khóa qua `.await`.
//! - Giữ tối đa `RETENTION_DAYS` ngày, mỗi tệp tối đa `MAX_FILE_BYTES`.
//! - Không ghi token/mật khẩu/khóa: chuỗi được lọc bằng `redact_sensitive` và cắt ngắn.

use crate::modules::account::get_data_dir;
use chrono::{Duration, Local, NaiveDate, TimeZone};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, SyncSender};
use std::sync::{LazyLock, OnceLock};
use tauri::Emitter;

const ACTIVITY_DIR: &str = "activity";
const FILE_PREFIX: &str = "activity-";
const FILE_SUFFIX: &str = ".jsonl";
const RETENTION_DAYS: i64 = 30;
const MAX_FILE_BYTES: u64 = 16 * 1024 * 1024;
const MAX_TEXT_CHARS: usize = 2000;
const CHANNEL_CAPACITY: usize = 2048;
const DEFAULT_LIST_LIMIT: usize = 100;
const MAX_LIST_LIMIT: usize = 1000;
pub const ACTIVITY_APPENDED_EVENT: &str = "activity-log-appended";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ActivityEntry {
    pub id: String,
    /// Thời điểm (Unix ms).
    pub ts: i64,
    /// account | install | engine | settings | proxy | data | system | security | instance | plugin
    pub category: String,
    pub action: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    /// success | failed | info
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityQuery {
    pub from: Option<i64>,
    pub to: Option<i64>,
    pub category: Option<String>,
    pub status: Option<String>,
    pub platform: Option<String>,
    pub search: Option<String>,
    pub offset: Option<usize>,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityPage {
    pub items: Vec<ActivityEntry>,
    pub total: usize,
    pub has_more: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityStats {
    pub today: usize,
    pub last7_days: usize,
    pub failed7_days: usize,
    pub install7_days: usize,
    pub total_files: usize,
    pub total_bytes: u64,
    pub by_category: Vec<(String, usize)>,
    pub by_platform: Vec<(String, usize)>,
    pub directory: String,
}

/// Bản ghi đầu vào dùng nội bộ để ghi nhanh một hoạt động.
pub struct ActivityRecord<'a> {
    pub category: &'a str,
    pub action: &'a str,
    pub status: &'a str,
    pub platform: Option<&'a str>,
    pub target: Option<&'a str>,
    pub detail: Option<&'a str>,
    pub source: Option<&'a str>,
    pub duration_ms: Option<u64>,
}

impl<'a> ActivityRecord<'a> {
    pub fn new(category: &'a str, action: &'a str, status: &'a str) -> Self {
        Self {
            category,
            action,
            status,
            platform: None,
            target: None,
            detail: None,
            source: None,
            duration_ms: None,
        }
    }
    pub fn platform(mut self, value: &'a str) -> Self {
        self.platform = Some(value);
        self
    }
    pub fn target(mut self, value: &'a str) -> Self {
        self.target = Some(value);
        self
    }
    pub fn detail(mut self, value: &'a str) -> Self {
        self.detail = Some(value);
        self
    }
}

// ---------------------------------------------------------------------------
// Ghi nhận
// ---------------------------------------------------------------------------

static SENDER: OnceLock<Option<SyncSender<ActivityEntry>>> = OnceLock::new();

fn sender() -> Option<&'static SyncSender<ActivityEntry>> {
    SENDER
        .get_or_init(|| {
            let (tx, rx) = mpsc::sync_channel::<ActivityEntry>(CHANNEL_CAPACITY);
            let spawned = std::thread::Builder::new()
                .name("amd-activity-log".into())
                .spawn(move || writer_loop(rx));
            match spawned {
                Ok(_) => Some(tx),
                Err(error) => {
                    tracing::warn!("[ActivityLog] Không thể khởi tạo luồng ghi: {error}");
                    None
                }
            }
        })
        .as_ref()
}

/// Ghi một hoạt động (không chặn; nếu hàng đợi đầy thì bỏ qua để không làm đơ app).
pub fn record(record: ActivityRecord<'_>) {
    let entry = ActivityEntry {
        id: uuid::Uuid::now_v7().to_string(),
        ts: Local::now().timestamp_millis(),
        category: sanitize_token(record.category),
        action: sanitize_text(record.action),
        platform: record.platform.map(sanitize_token).filter(|v| !v.is_empty()),
        target: record.target.map(sanitize_text).filter(|v| !v.is_empty()),
        status: sanitize_token(record.status),
        detail: record.detail.map(sanitize_text).filter(|v| !v.is_empty()),
        source: record.source.map(sanitize_token).filter(|v| !v.is_empty()),
        duration_ms: record.duration_ms,
    };
    if let Some(tx) = sender() {
        let _ = tx.try_send(entry);
    }
}

/// Tiện ích ghi kết quả của một thao tác trả về `Result`.
pub fn record_result<T, E: std::fmt::Display>(
    category: &str,
    action: &str,
    platform: Option<&str>,
    result: &Result<T, E>,
) {
    let detail = result.as_ref().err().map(|error| error.to_string());
    record(ActivityRecord {
        category,
        action,
        status: if result.is_ok() { "success" } else { "failed" },
        platform,
        target: None,
        detail: detail.as_deref(),
        source: Some("backend"),
        duration_ms: None,
    });
}

fn writer_loop(rx: mpsc::Receiver<ActivityEntry>) {
    const MAX_BATCH: usize = 64;
    const COALESCE_WINDOW: std::time::Duration = std::time::Duration::from_millis(150);

    let mut last_cleanup_day: Option<NaiveDate> = None;
    let mut batch: Vec<ActivityEntry> = Vec::with_capacity(MAX_BATCH);
    while let Ok(first) = rx.recv() {
        batch.clear();
        batch.push(first);
        let deadline = std::time::Instant::now() + COALESCE_WINDOW;
        while batch.len() < MAX_BATCH {
            // Drain immediately queued entries first without blocking.
            match rx.try_recv() {
                Ok(next) => {
                    batch.push(next);
                    continue;
                }
                Err(mpsc::TryRecvError::Disconnected) => break,
                Err(mpsc::TryRecvError::Empty) => {}
            }
            let Some(remaining) = deadline.checked_duration_since(std::time::Instant::now()) else {
                break;
            };
            match rx.recv_timeout(remaining) {
                Ok(next) => batch.push(next),
                Err(_) => break,
            }
        }

        let today = Local::now().date_naive();
        if last_cleanup_day != Some(today) {
            last_cleanup_day = Some(today);
            if let Err(error) = cleanup_expired() {
                tracing::debug!("[ActivityLog] Dọn tệp cũ thất bại: {error}");
            }
        }
        match append_entries_batch(&batch) {
            Ok(written) => {
                for entry in written {
                    emit_appended(entry);
                }
            }
            Err(error) => tracing::debug!("[ActivityLog] Ghi lô hoạt động thất bại: {error}"),
        }
    }
}

fn emit_appended(entry: &ActivityEntry) {
    if let Some(app) = crate::get_app_handle() {
        let _ = app.emit(ACTIVITY_APPENDED_EVENT, entry);
    }
}

fn append_entries_batch<'a>(entries: &'a [ActivityEntry]) -> Result<Vec<&'a ActivityEntry>, String> {
    if entries.is_empty() {
        return Ok(Vec::new());
    }
    let dir = activity_dir()?;
    let mut by_day: std::collections::BTreeMap<NaiveDate, Vec<&'a ActivityEntry>> =
        std::collections::BTreeMap::new();
    for entry in entries {
        let day = Local
            .timestamp_millis_opt(entry.ts)
            .single()
            .map(|time| time.date_naive())
            .unwrap_or_else(|| Local::now().date_naive());
        by_day.entry(day).or_default().push(entry);
    }

    let mut written: Vec<&'a ActivityEntry> = Vec::with_capacity(entries.len());
    for (day, day_entries) in by_day {
        let path = file_for_day(&dir, day);
        if let Ok(meta) = fs::metadata(&path) {
            if meta.len() >= MAX_FILE_BYTES {
                tracing::debug!("[ActivityLog] Tệp lịch sử trong ngày đã đạt giới hạn dung lượng");
                continue;
            }
        }
        let mut buf = String::with_capacity(day_entries.len() * 192);
        let mut serialized_ok: Vec<&'a ActivityEntry> = Vec::with_capacity(day_entries.len());
        for entry in day_entries {
            if let Ok(line) = serde_json::to_string(entry) {
                buf.push_str(&line);
                buf.push('\n');
                serialized_ok.push(entry);
            }
        }
        if buf.is_empty() {
            continue;
        }
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(|e| format!("Mở tệp lịch sử hoạt động thất bại: {e}"))?;
        file.write_all(buf.as_bytes())
            .map_err(|e| format!("Ghi tệp lịch sử hoạt động thất bại: {e}"))?;
        written.extend(serialized_ok);
    }
    Ok(written)
}

// ---------------------------------------------------------------------------
// Đường dẫn & dọn dẹp
// ---------------------------------------------------------------------------

pub fn activity_dir() -> Result<PathBuf, String> {
    let dir = get_data_dir()?.join(ACTIVITY_DIR);
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("Tạo thư mục lịch sử hoạt động thất bại: {e}"))?;
    }
    Ok(dir)
}

fn file_for_day(dir: &Path, day: NaiveDate) -> PathBuf {
    dir.join(format!("{FILE_PREFIX}{}{FILE_SUFFIX}", day.format("%Y-%m-%d")))
}

fn parse_file_day(name: &str) -> Option<NaiveDate> {
    let core = name.strip_prefix(FILE_PREFIX)?.strip_suffix(FILE_SUFFIX)?;
    NaiveDate::parse_from_str(core, "%Y-%m-%d").ok()
}

/// Danh sách tệp (ngày, đường dẫn), mới nhất trước.
fn list_files(dir: &Path) -> Vec<(NaiveDate, PathBuf)> {
    let mut files: Vec<(NaiveDate, PathBuf)> = fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(|entry| entry.ok())
                .filter_map(|entry| {
                    let name = entry.file_name().to_string_lossy().to_string();
                    parse_file_day(&name).map(|day| (day, entry.path()))
                })
                .collect()
        })
        .unwrap_or_default();
    files.sort_by(|a, b| b.0.cmp(&a.0));
    files
}

fn cleanup_expired() -> Result<(), String> {
    let dir = activity_dir()?;
    let cutoff = Local::now().date_naive() - Duration::days(RETENTION_DAYS);
    for (day, path) in list_files(&dir) {
        if day < cutoff {
            let _ = fs::remove_file(path);
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Đọc / truy vấn
// ---------------------------------------------------------------------------

fn read_file_entries(path: &Path) -> Vec<ActivityEntry> {
    let Ok(file) = fs::File::open(path) else {
        return Vec::new();
    };
    BufReader::new(file)
        .lines()
        .map_while(Result::ok)
        .filter(|line| !line.trim().is_empty())
        .filter_map(|line| serde_json::from_str::<ActivityEntry>(&line).ok())
        .collect()
}

fn day_of_ms(ms: i64) -> Option<NaiveDate> {
    Local.timestamp_millis_opt(ms).single().map(|t| t.date_naive())
}

fn matches(entry: &ActivityEntry, query: &ActivityQuery, search: Option<&str>) -> bool {
    if query.from.is_some_and(|from| entry.ts < from) {
        return false;
    }
    if query.to.is_some_and(|to| entry.ts > to) {
        return false;
    }
    if let Some(category) = query.category.as_deref().filter(|v| !v.is_empty() && *v != "all") {
        if entry.category != category {
            return false;
        }
    }
    if let Some(status) = query.status.as_deref().filter(|v| !v.is_empty() && *v != "all") {
        if entry.status != status {
            return false;
        }
    }
    if let Some(platform) = query.platform.as_deref().filter(|v| !v.is_empty() && *v != "all") {
        if entry.platform.as_deref() != Some(platform) {
            return false;
        }
    }
    if let Some(needle) = search {
        let haystack = format!(
            "{} {} {} {} {}",
            entry.action,
            entry.target.as_deref().unwrap_or_default(),
            entry.detail.as_deref().unwrap_or_default(),
            entry.platform.as_deref().unwrap_or_default(),
            entry.category
        )
        .to_lowercase();
        if !haystack.contains(needle) {
            return false;
        }
    }
    true
}

pub fn list(query: ActivityQuery) -> Result<ActivityPage, String> {
    let dir = activity_dir()?;
    list_in_dir(&dir, query)
}

fn list_in_dir(dir: &Path, query: ActivityQuery) -> Result<ActivityPage, String> {
    let offset = query.offset.unwrap_or(0);
    let limit = query.limit.unwrap_or(DEFAULT_LIST_LIMIT).clamp(1, MAX_LIST_LIMIT);
    let search = query
        .search
        .as_deref()
        .map(|value| value.trim().to_lowercase())
        .filter(|value| !value.is_empty());
    let from_day = query.from.and_then(day_of_ms);
    let to_day = query.to.and_then(day_of_ms);

    let mut total = 0usize;
    let mut items = Vec::with_capacity(limit);
    for (day, path) in list_files(dir) {
        if from_day.is_some_and(|from| day < from) || to_day.is_some_and(|to| day > to) {
            continue;
        }
        let mut entries = read_file_entries(&path);
        entries.sort_by(|a, b| b.ts.cmp(&a.ts));
        for entry in entries {
            if !matches(&entry, &query, search.as_deref()) {
                continue;
            }
            if total >= offset && items.len() < limit {
                items.push(entry);
            }
            total += 1;
        }
    }
    Ok(ActivityPage {
        has_more: offset + items.len() < total,
        items,
        total,
    })
}

pub fn stats() -> Result<ActivityStats, String> {
    let dir = activity_dir()?;
    let now = Local::now();
    let today = now.date_naive();
    let week_start = today - Duration::days(6);
    let mut stats = ActivityStats {
        directory: dir.to_string_lossy().to_string(),
        ..Default::default()
    };
    let mut by_category: std::collections::BTreeMap<String, usize> = Default::default();
    let mut by_platform: std::collections::BTreeMap<String, usize> = Default::default();
    for (day, path) in list_files(&dir) {
        stats.total_files += 1;
        stats.total_bytes += fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        if day < week_start {
            continue;
        }
        for entry in read_file_entries(&path) {
            stats.last7_days += 1;
            if day == today {
                stats.today += 1;
            }
            if entry.status == "failed" {
                stats.failed7_days += 1;
            }
            if entry.category == "install" {
                stats.install7_days += 1;
            }
            *by_category.entry(entry.category.clone()).or_default() += 1;
            if let Some(platform) = entry.platform.clone() {
                *by_platform.entry(platform).or_default() += 1;
            }
        }
    }
    let mut categories: Vec<_> = by_category.into_iter().collect();
    categories.sort_by(|a, b| b.1.cmp(&a.1));
    let mut platforms: Vec<_> = by_platform.into_iter().collect();
    platforms.sort_by(|a, b| b.1.cmp(&a.1));
    platforms.truncate(12);
    stats.by_category = categories;
    stats.by_platform = platforms;
    Ok(stats)
}

/// Xóa lịch sử. `before` (Unix ms): chỉ xóa các ngày trước mốc này; `None`: xóa toàn bộ.
pub fn clear(before: Option<i64>) -> Result<usize, String> {
    let dir = activity_dir()?;
    let cutoff = before.and_then(day_of_ms);
    let mut removed = 0usize;
    for (day, path) in list_files(&dir) {
        if cutoff.map_or(true, |cutoff| day < cutoff) && fs::remove_file(&path).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

/// Xuất kết quả truy vấn ra tệp JSON (`.json`) hoặc CSV (`.csv`).
pub fn export(path: &Path, query: ActivityQuery) -> Result<usize, String> {
    let page = list(ActivityQuery {
        offset: Some(0),
        limit: Some(MAX_LIST_LIMIT),
        ..query
    })?;
    let is_csv = path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("csv"));
    let content = if is_csv {
        let mut out = String::from("\u{feff}time,category,action,platform,target,status,detail\r\n");
        for item in &page.items {
            let time = Local
                .timestamp_millis_opt(item.ts)
                .single()
                .map(|t| t.format("%Y-%m-%d %H:%M:%S").to_string())
                .unwrap_or_default();
            let cells = [
                time,
                item.category.clone(),
                item.action.clone(),
                item.platform.clone().unwrap_or_default(),
                item.target.clone().unwrap_or_default(),
                item.status.clone(),
                item.detail.clone().unwrap_or_default(),
            ];
            out.push_str(&cells.iter().map(|c| csv_cell(c)).collect::<Vec<_>>().join(","));
            out.push_str("\r\n");
        }
        out
    } else {
        serde_json::to_string_pretty(&page.items).map_err(|e| e.to_string())?
    };
    crate::modules::atomic_write::write_string_atomic(path, &content)?;
    Ok(page.items.len())
}

fn csv_cell(value: &str) -> String {
    if value.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

// ---------------------------------------------------------------------------
// Lọc dữ liệu nhạy cảm
// ---------------------------------------------------------------------------

static SENSITIVE_PATTERNS: LazyLock<Vec<Regex>> = LazyLock::new(|| {
    [
        r"(?i)\b(sk|pk|rk)-[A-Za-z0-9_\-]{12,}",
        r"\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}",
        r"\bya29\.[A-Za-z0-9_\-]{10,}",
        r"\b1//[A-Za-z0-9_\-]{20,}",
        r"\bgh[pousr]_[A-Za-z0-9]{20,}",
        r"(?i)\b(bearer)\s+[A-Za-z0-9._\-]{12,}",
        r#"(?i)("?(?:password|passwd|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|cookie)"?\s*[:=]\s*)"?[^\s",}]{4,}"?"#,
    ]
    .iter()
    .filter_map(|pattern| Regex::new(pattern).ok())
    .collect()
});

pub fn redact_sensitive(value: &str) -> String {
    let mut out = value.to_string();
    for (index, pattern) in SENSITIVE_PATTERNS.iter().enumerate() {
        out = if index == SENSITIVE_PATTERNS.len() - 1 {
            pattern.replace_all(&out, "${1}***").into_owned()
        } else if index == 5 {
            pattern.replace_all(&out, "${1} ***").into_owned()
        } else {
            pattern.replace_all(&out, "***").into_owned()
        };
    }
    out
}

fn sanitize_text(value: &str) -> String {
    let redacted = redact_sensitive(value.trim());
    if redacted.chars().count() > MAX_TEXT_CHARS {
        let mut cut: String = redacted.chars().take(MAX_TEXT_CHARS).collect();
        cut.push('…');
        cut
    } else {
        redacted
    }
}

fn sanitize_token(value: &str) -> String {
    value
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.' | ':'))
        .take(64)
        .collect::<String>()
        .to_ascii_lowercase()
}

// ---------------------------------------------------------------------------
// Tự động ghi nhận lệnh IPC từ giao diện
// ---------------------------------------------------------------------------

const READ_ONLY_MARKERS: &[&str] = &[
    "get", "list", "load", "status", "snapshot", "inspect", "fetch", "read", "query", "probe",
    "check", "detect", "resolve", "preview", "poll", "scan", "stats", "doctor", "overview",
    "current", "info", "is", "has", "count", "search", "peek", "watch", "subscribe", "ping",
    "health", "latency", "estimate", "diagnose", "describe", "summary", "catalog", "cached",
    "progress", "active", "logs", "history", "trace", "metrics", "usage", "find", "lookup",
    "test", "validate", "verify", "open", "show", "focus", "sync", "heartbeat", "report",
    "activity", "perf", "memory", "translate", "render", "suggest", "compute", "calc", "can",
];

const MUTATING_MARKERS: &[(&str, &str)] = &[
    ("uninstall", "install"),
    ("install", "install"),
    ("patch", "engine"),
    ("repair", "engine"),
    ("switch", "account"),
    ("delete", "data"),
    ("remove", "data"),
    ("clear", "data"),
    ("purge", "data"),
    ("restore", "data"),
    ("recycle", "data"),
    ("import", "data"),
    ("export", "data"),
    ("backup", "data"),
    ("add", "account"),
    ("create", "data"),
    ("rename", "data"),
    ("bind", "proxy"),
    ("unbind", "proxy"),
    ("toggle", "settings"),
    ("enable", "settings"),
    ("disable", "settings"),
    ("save", "settings"),
    ("update", "settings"),
    ("set", "settings"),
    ("apply", "settings"),
    ("start", "instance"),
    ("stop", "instance"),
    ("launch", "instance"),
    ("kill", "instance"),
    ("restart", "instance"),
    ("connect", "system"),
    ("disconnect", "system"),
    ("login", "security"),
    ("logout", "security"),
    ("authorize", "security"),
    ("revoke", "security"),
    ("reset", "settings"),
    ("cancel", "system"),
];

const PLATFORM_PREFIXES: &[(&str, &str)] = &[
    ("antigravity_ui", "amd_engine"),
    ("antigravity", "antigravity"),
    ("context_engine", "amd_engine"),
    ("codex", "codex"),
    ("claude", "claude"),
    ("free_claude", "free_claude"),
    ("gemini", "gemini"),
    ("cursor", "cursor"),
    ("windsurf", "windsurf"),
    ("kiro", "kiro"),
    ("github_copilot", "github-copilot"),
    ("grok", "grok"),
    ("codebuddy", "codebuddy"),
    ("qoder", "qoder"),
    ("zcode", "zcode"),
    ("t3code", "t3code"),
    ("trae", "trae"),
    ("workbuddy", "workbuddy"),
    ("minimax", "minimaxcode"),
    ("muse", "muse"),
    ("qwen", "qwen"),
    ("zed", "zed"),
    ("http_toolkit", "http_toolkit"),
    ("mesh", "handoff"),
    ("handoff", "handoff"),
    ("mcp_bridge", "handoff"),
    ("skills_plugins", "skills"),
    ("desktop_cli", "desktop_cli"),
    ("mfa", "2fa"),
    ("ssh", "ssh"),
    ("proxy", "proxy"),
    ("discord", "discord"),
    ("activity", "system"),
];

/// Phân loại tên lệnh IPC: `Some((category, platform))` nếu là thao tác thay đổi đáng ghi nhận.
pub fn classify_command(command: &str) -> Option<(&'static str, Option<&'static str>)> {
    if command.is_empty() || command.starts_with("plugin:") || command.starts_with("activity_") {
        return None;
    }
    let lower = command.to_ascii_lowercase();
    let words: Vec<&str> = lower.split('_').filter(|w| !w.is_empty()).collect();
    let mut category: Option<&'static str> = None;
    for word in &words {
        if let Some((_, cat)) = MUTATING_MARKERS.iter().find(|(marker, _)| marker == word) {
            category = Some(cat);
            break;
        }
    }
    let category = category?;
    // Lệnh có từ chỉ-đọc đứng đầu (vd `get_*`, `list_*`) thì bỏ qua.
    if words.first().is_some_and(|first| READ_ONLY_MARKERS.contains(first)) {
        return None;
    }
    let category = if lower.contains("proxy") && category == "settings" {
        "proxy"
    } else if lower.contains("plugin") || lower.contains("skill") || lower.contains("theme") {
        if category == "install" { "install" } else { "plugin" }
    } else {
        category
    };
    let platform = PLATFORM_PREFIXES
        .iter()
        .find(|(prefix, _)| lower.starts_with(prefix) || lower.contains(&format!("_{prefix}")))
        .map(|(_, platform)| *platform);
    Some((category, platform))
}

/// Ghi nhận lệnh IPC thay đổi trạng thái (gọi từ invoke handler). Không ghi tham số để tránh lộ dữ liệu.
pub fn observe_command(command: &str) {
    let Some((category, platform)) = classify_command(command) else {
        return;
    };
    if !should_observe_now(command) {
        return;
    }
    record(ActivityRecord {
        category,
        action: command,
        status: "info",
        platform,
        target: None,
        detail: None,
        source: Some("ui"),
        duration_ms: None,
    });
}

/// Chống ghi dồn dập: cùng một lệnh chỉ ghi tối đa 1 lần mỗi `OBSERVE_THROTTLE`.
const OBSERVE_THROTTLE: std::time::Duration = std::time::Duration::from_secs(3);

fn should_observe_now(command: &str) -> bool {
    static LAST_SEEN: LazyLock<std::sync::Mutex<std::collections::HashMap<String, std::time::Instant>>> =
        LazyLock::new(Default::default);
    let now = std::time::Instant::now();
    let Ok(mut map) = LAST_SEEN.lock() else {
        return true;
    };
    if map.len() > 512 {
        map.retain(|_, seen| now.duration_since(*seen) < OBSERVE_THROTTLE);
    }
    match map.get(command) {
        Some(seen) if now.duration_since(*seen) < OBSERVE_THROTTLE => false,
        _ => {
            map.insert(command.to_string(), now);
            true
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_common_secrets() {
        let input = "token=abcd1234efgh sk-ABCDEFGHIJKLMNOP1234 Bearer abcdefghijklmnop ya29.ABCDEFGHIJKLMN";
        let out = redact_sensitive(input);
        assert!(!out.contains("abcd1234efgh"));
        assert!(!out.contains("sk-ABCDEFGHIJKLMNOP1234"));
        assert!(!out.contains("abcdefghijklmnop"));
        assert!(!out.contains("ya29.ABCDEFGHIJKLMN"));
    }

    #[test]
    fn classifies_commands() {
        assert_eq!(classify_command("get_current_account"), None);
        assert_eq!(classify_command("list_accounts"), None);
        assert_eq!(classify_command("activity_list"), None);
        assert_eq!(classify_command("switch_account").map(|v| v.0), Some("account"));
        assert_eq!(
            classify_command("codex_proxy_engine_install"),
            Some(("install", Some("codex")))
        );
        assert_eq!(
            classify_command("qwen_uninstall_llama_engine").map(|v| v.0),
            Some("install")
        );
    }

    #[test]
    fn list_skips_corrupt_lines_and_paginates() {
        let dir = tempfile::tempdir().unwrap();
        let day = Local::now().date_naive();
        let path = file_for_day(dir.path(), day);
        let now = Local::now().timestamp_millis();
        let mut content = String::new();
        for index in 0..5 {
            let entry = ActivityEntry {
                id: format!("id-{index}"),
                ts: now - index,
                category: "account".into(),
                action: format!("action {index}"),
                platform: Some("codex".into()),
                target: None,
                status: if index == 2 { "failed".into() } else { "success".into() },
                detail: None,
                source: None,
                duration_ms: None,
            };
            content.push_str(&serde_json::to_string(&entry).unwrap());
            content.push('\n');
            content.push_str("{broken json\n");
        }
        fs::write(&path, content).unwrap();

        let page = list_in_dir(
            dir.path(),
            ActivityQuery { limit: Some(2), ..Default::default() },
        )
        .unwrap();
        assert_eq!(page.total, 5);
        assert_eq!(page.items.len(), 2);
        assert!(page.has_more);
        assert_eq!(page.items[0].id, "id-0");

        let failed = list_in_dir(
            dir.path(),
            ActivityQuery { status: Some("failed".into()), ..Default::default() },
        )
        .unwrap();
        assert_eq!(failed.total, 1);
        assert_eq!(failed.items[0].id, "id-2");
    }

    #[test]
    fn parses_file_day() {
        assert!(parse_file_day("activity-2026-12-13.jsonl").is_some());
        assert!(parse_file_day("activity-xx.jsonl").is_none());
        assert!(parse_file_day("other.jsonl").is_none());
    }
}
