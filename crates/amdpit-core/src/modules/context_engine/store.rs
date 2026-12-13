//! SQLite WAL Multi-Writer Knowledge Store, Hybrid FTS5 Search (Porter + Trigram + RRF),
//! Duplicate-Read/Delta Tracker, Semantic Project Facts, Compaction & MMR Recall.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::compressors::{build_line_units, chunk_text, truncate_utf8};
use super::constants::{
    DECAY_X1000, FLOOD_BLOCK_CALLS, FLOOD_THROTTLE_CALLS, FLOOD_WINDOW_SECS, HOOK_BUSY_TIMEOUT_MS,
    LEAN_HITS_CAP, MMR_LAMBDA, OUTPUT_CAP_BYTES, POINTER_MIN_BYTES, RRF_K, SERVER_BUSY_TIMEOUT_MS,
    SMALL_SOURCE_SHARE, SNIPPET_MAX_CHARS, SNIPPET_WINDOW_CHARS, STATE_BUDGET_BYTES,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexedSourceSummary {
    pub handle: String,
    pub source_id: i64,
    pub label: String,
    pub kind: String,
    pub bytes_total: usize,
    pub chunk_count: usize,
    pub unit_count: usize,
    pub git_branch: String,
    pub task_id: String,
    pub stale: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub handle: String,
    pub label: String,
    pub title: String,
    pub snippet: String,
    pub score: f64,
    pub start_line: usize,
    pub end_line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub query: String,
    pub hits: Vec<SearchHit>,
    pub total_bytes_returned: usize,
    pub throttled: bool,
    pub blocked_reason: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextSavingsStats {
    pub sources_count: usize,
    pub chunks_count: usize,
    pub events_count: usize,
    #[serde(default)]
    pub checkpoints_count: usize,
    pub facts_count: usize,
    pub bytes_avoided: u64,
    pub bytes_returned: u64,
    pub without_context_mode_bytes: u64,
    pub savings_percent: f64,
    pub estimated_tokens_saved: u64,
    pub duplicate_reads_prevented: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextDailyPoint {
    pub date: String,
    pub raw_tokens: u64,
    pub compressed_tokens: u64,
    pub saved_tokens: u64,
    pub events_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextCategoryPoint {
    pub category: String,
    pub events_count: u64,
    pub raw_tokens: u64,
    pub compressed_tokens: u64,
    pub saved_tokens: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextRecentEvent {
    pub id: i64,
    pub created_ts: i64,
    pub category: String,
    pub summary: String,
    pub raw_tokens: u64,
    pub compressed_tokens: u64,
    pub saved_tokens: u64,
    pub savings_percent: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextAnalyticsReport {
    pub stats: ContextSavingsStats,
    pub projects_scanned: usize,
    pub daily_series: Vec<ContextDailyPoint>,
    pub category_breakdown: Vec<ContextCategoryPoint>,
    pub recent_events: Vec<ContextRecentEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFactRecord {
    pub id: i64,
    pub git_branch: String,
    pub task_id: String,
    pub key: String,
    pub summary: String,
    pub dep_files: Vec<String>,
    pub stale: bool,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadCheckOutcome {
    pub is_duplicate: bool,
    pub unchanged: bool,
    pub last_read_turn: Option<i64>,
    pub file_sha256: String,
}

static FLOOD_STATE: LazyLock<Mutex<HashMap<String, Vec<Instant>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn check_flood_guard(session_key: &str) -> (bool, Option<String>) {
    let Ok(mut map) = FLOOD_STATE.lock() else {
        return (false, None);
    };
    let now = Instant::now();
    let window = Duration::from_secs(FLOOD_WINDOW_SECS);
    let entry = map.entry(session_key.to_string()).or_default();
    entry.retain(|t| now.duration_since(*t) <= window);
    entry.push(now);
    let count = entry.len();
    if count > FLOOD_BLOCK_CALLS {
        return (
            true,
            Some(format!(
                "FloodGuard: {count} ctx_search calls in {FLOOD_WINDOW_SECS}s for `{session_key}`. Batch multiple queries into a single `queries: [...]` call."
            )),
        );
    }
    (count > FLOOD_THROTTLE_CALLS, None)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(bytes);
    let d = h.finalize();
    let mut out = String::with_capacity(64);
    for b in d {
        use std::fmt::Write;
        let _ = write!(&mut out, "{:02x}", b);
    }
    out
}

pub struct ContextStore {
    conn: Connection,
    db_path: PathBuf,
}

impl ContextStore {
    pub fn open(db_path: &Path, is_hook: bool) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed creating context DB dir: {e}"))?;
        }
        let conn = Connection::open(db_path)
            .map_err(|e| format!("Failed opening context DB `{}`: {e}", db_path.display()))?;
        let busy = if is_hook {
            HOOK_BUSY_TIMEOUT_MS
        } else {
            SERVER_BUSY_TIMEOUT_MS
        };
        conn.busy_timeout(Duration::from_millis(busy))
            .map_err(|e| format!("Failed setting busy_timeout: {e}"))?;
        let _ = conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA temp_store = MEMORY;
             PRAGMA foreign_keys = ON;",
        );
        let store = Self {
            conn,
            db_path: db_path.to_path_buf(),
        };
        store.migrate()?;
        Ok(store)
    }

    pub fn db_path(&self) -> &Path {
        &self.db_path
    }

    fn migrate(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "CREATE TABLE IF NOT EXISTS sources (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    label TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    file_path TEXT,
                    content_hash TEXT NOT NULL,
                    bytes_total INTEGER NOT NULL,
                    chunk_count INTEGER NOT NULL DEFAULT 0,
                    unit_lo INTEGER NOT NULL DEFAULT 0,
                    unit_hi INTEGER NOT NULL DEFAULT 0,
                    session_id TEXT NOT NULL DEFAULT '',
                    git_branch TEXT NOT NULL DEFAULT 'default',
                    task_id TEXT NOT NULL DEFAULT 'default',
                    created_ts INTEGER NOT NULL
                );
                CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(
                    title,
                    body,
                    source_id UNINDEXED,
                    start_line UNINDEXED,
                    end_line UNINDEXED,
                    tokenize = 'porter unicode61 remove_diacritics 2'
                );
                CREATE VIRTUAL TABLE IF NOT EXISTS chunks_tri USING fts5(
                    body,
                    content = '',
                    tokenize = 'trigram'
                );
                CREATE VIRTUAL TABLE IF NOT EXISTS line_units USING fts5(
                    context_path,
                    text,
                    source_id UNINDEXED,
                    line_no UNINDEXED,
                    tokenize = 'porter unicode61 remove_diacritics 2'
                );
                CREATE TABLE IF NOT EXISTS session_events (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    git_branch TEXT NOT NULL DEFAULT 'default',
                    task_id TEXT NOT NULL DEFAULT 'default',
                    kind TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    detail TEXT NOT NULL DEFAULT '',
                    sandbox_bytes INTEGER NOT NULL DEFAULT 0,
                    returned_bytes INTEGER NOT NULL DEFAULT 0,
                    subagent TEXT NOT NULL DEFAULT '',
                    call_id TEXT NOT NULL DEFAULT '',
                    created_ts INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_events_session_seq
                    ON session_events(session_id, seq);
                CREATE TABLE IF NOT EXISTS read_tracker (
                    session_id TEXT NOT NULL,
                    file_key TEXT NOT NULL,
                    mtime_ms INTEGER NOT NULL,
                    file_sha256 TEXT NOT NULL,
                    last_read_turn INTEGER NOT NULL,
                    duplicate_hits INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (session_id, file_key)
                );
                CREATE TABLE IF NOT EXISTS project_facts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    git_branch TEXT NOT NULL,
                    task_id TEXT NOT NULL,
                    fact_key TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    dep_files_json TEXT NOT NULL DEFAULT '[]',
                    dep_hashes_json TEXT NOT NULL DEFAULT '{}',
                    updated_ts INTEGER NOT NULL,
                    UNIQUE(git_branch, task_id, fact_key)
                );
                CREATE TABLE IF NOT EXISTS meta (
                    k TEXT PRIMARY KEY,
                    v TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS fetch_cache (
                    url TEXT PRIMARY KEY,
                    markdown TEXT NOT NULL,
                    fetched_ts INTEGER NOT NULL
                );",
            )
            .map_err(|e| format!("Failed migrating context DB schema: {e}"))?;
        Ok(())
    }

    pub fn index_content(
        &mut self,
        label: &str,
        kind: &str,
        file_path: Option<&str>,
        content: &str,
        session_id: &str,
        git_branch: &str,
        task_id: &str,
    ) -> Result<IndexedSourceSummary, String> {
        let now = Utc::now().timestamp();
        let content_hash = sha256_hex(content.as_bytes());
        let chunks = chunk_text(content, label);
        let units = build_line_units(content, 4_000);

        let tx = self
            .conn
            .transaction()
            .map_err(|e| format!("Failed starting transaction: {e}"))?;

        tx.execute(
            "INSERT INTO sources(label, kind, file_path, content_hash, bytes_total, chunk_count, session_id, git_branch, task_id, created_ts)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                label,
                kind,
                file_path,
                content_hash,
                content.len() as i64,
                chunks.len() as i64,
                session_id,
                git_branch,
                task_id,
                now
            ],
        )
        .map_err(|e| format!("Failed inserting source: {e}"))?;
        let source_id = tx.last_insert_rowid();

        for ch in &chunks {
            tx.execute(
                "INSERT INTO chunks(title, body, source_id, start_line, end_line)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    ch.title,
                    ch.body,
                    source_id,
                    ch.start_line as i64,
                    ch.end_line as i64
                ],
            )
            .map_err(|e| format!("Failed inserting FTS chunk: {e}"))?;
            let rowid = tx.last_insert_rowid();
            let _ = tx.execute(
                "INSERT INTO chunks_tri(rowid, body) VALUES (?1, ?2)",
                params![rowid, ch.body],
            );
        }

        let mut unit_lo = 0i64;
        let mut unit_hi = 0i64;
        for u in &units {
            tx.execute(
                "INSERT INTO line_units(context_path, text, source_id, line_no)
                 VALUES (?1, ?2, ?3, ?4)",
                params![u.context_path, u.text, source_id, u.line_no as i64],
            )
            .map_err(|e| format!("Failed inserting line_unit: {e}"))?;
            let rid = tx.last_insert_rowid();
            if unit_lo == 0 {
                unit_lo = rid;
            }
            unit_hi = rid;
        }

        tx.execute(
            "UPDATE sources SET unit_lo = ?1, unit_hi = ?2 WHERE id = ?3",
            params![unit_lo, unit_hi, source_id],
        )
        .map_err(|e| format!("Failed updating unit bounds: {e}"))?;

        tx.commit()
            .map_err(|e| format!("Failed committing index transaction: {e}"))?;

        Ok(IndexedSourceSummary {
            handle: format!("s{source_id}"),
            source_id,
            label: label.to_string(),
            kind: kind.to_string(),
            bytes_total: content.len(),
            chunk_count: chunks.len(),
            unit_count: units.len(),
            git_branch: git_branch.to_string(),
            task_id: task_id.to_string(),
            stale: false,
        })
    }

    pub fn record_event(
        &self,
        session_id: &str,
        git_branch: &str,
        task_id: &str,
        kind: &str,
        summary: &str,
        detail: &str,
        sandbox_bytes: u64,
        returned_bytes: u64,
        subagent: &str,
        call_id: &str,
    ) -> Result<i64, String> {
        let now = Utc::now().timestamp();
        self.conn
            .execute(
                "INSERT INTO session_events(session_id, git_branch, task_id, kind, summary, detail, sandbox_bytes, returned_bytes, subagent, call_id, created_ts)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                params![
                    session_id,
                    git_branch,
                    task_id,
                    kind,
                    summary,
                    detail,
                    sandbox_bytes as i64,
                    returned_bytes as i64,
                    subagent,
                    call_id,
                    now
                ],
            )
            .map_err(|e| format!("Failed recording session event: {e}"))?;
        Ok(self.conn.last_insert_rowid())
    }

    /// Checks & records a full-file read to detect unnecessary unchanged duplicate reads.
    pub fn check_and_track_read(
        &self,
        session_id: &str,
        file_path: &Path,
        turn_index: i64,
    ) -> Result<ReadCheckOutcome, String> {
        self.check_and_track_read_scoped(session_id, file_path, "full", turn_index)
    }

    /// Checks & records a full-file or ranged-slice read (`range_key`, e.g. `full` or `L1-200`)
    /// to detect unnecessary unchanged duplicate reads within a session.
    pub fn check_and_track_read_scoped(
        &self,
        session_id: &str,
        file_path: &Path,
        range_key: &str,
        turn_index: i64,
    ) -> Result<ReadCheckOutcome, String> {
        let base_key = file_path
            .to_string_lossy()
            .replace('\\', "/")
            .to_ascii_lowercase();
        let norm_key = if range_key.is_empty() || range_key == "full" {
            base_key
        } else {
            format!("{base_key}#{range_key}")
        };
        let meta = fs::metadata(file_path).map_err(|e| format!("stat failed: {e}"))?;
        let mtime_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let bytes = fs::read(file_path).map_err(|e| format!("read failed: {e}"))?;
        let hash = sha256_hex(&bytes);

        let existing: Option<(String, i64)> = self
            .conn
            .query_row(
                "SELECT file_sha256, last_read_turn FROM read_tracker WHERE session_id = ?1 AND file_key = ?2",
                params![session_id, norm_key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| format!("read_tracker query failed: {e}"))?;

        if let Some((prev_hash, prev_turn)) = existing {
            if prev_hash == hash {
                let _ = self.conn.execute(
                    "UPDATE read_tracker SET duplicate_hits = duplicate_hits + 1 WHERE session_id = ?1 AND file_key = ?2",
                    params![session_id, norm_key],
                );
                return Ok(ReadCheckOutcome {
                    is_duplicate: true,
                    unchanged: true,
                    last_read_turn: Some(prev_turn),
                    file_sha256: hash,
                });
            }
        }

        self.conn
            .execute(
                "INSERT INTO read_tracker(session_id, file_key, mtime_ms, file_sha256, last_read_turn, duplicate_hits)
                 VALUES (?1, ?2, ?3, ?4, ?5, 0)
                 ON CONFLICT(session_id, file_key) DO UPDATE SET
                   mtime_ms = excluded.mtime_ms,
                   file_sha256 = excluded.file_sha256,
                   last_read_turn = excluded.last_read_turn",
                params![session_id, norm_key, mtime_ms, hash, turn_index],
            )
            .map_err(|e| format!("read_tracker upsert failed: {e}"))?;

        Ok(ReadCheckOutcome {
            is_duplicate: false,
            unchanged: false,
            last_read_turn: None,
            file_sha256: hash,
        })
    }

    pub fn clear_read_tracker_for_session(&self, session_id: &str) {
        let _ = self.conn.execute(
            "DELETE FROM read_tracker WHERE session_id = ?1",
            params![session_id],
        );
    }

    /// Upserts a semantic project fact tied to `dep_files` SHA-256 hashes (auto-stale detection).
    pub fn upsert_fact(
        &self,
        git_branch: &str,
        task_id: &str,
        key: &str,
        summary: &str,
        dep_files: &[String],
    ) -> Result<ProjectFactRecord, String> {
        let mut hashes: HashMap<String, String> = HashMap::new();
        for f in dep_files {
            if let Ok(bytes) = fs::read(f) {
                hashes.insert(f.clone(), sha256_hex(&bytes));
            }
        }
        let now = Utc::now().timestamp();
        let dep_files_json = serde_json::to_string(dep_files).unwrap_or_else(|_| "[]".to_string());
        let dep_hashes_json = serde_json::to_string(&hashes).unwrap_or_else(|_| "{}".to_string());

        self.conn
            .execute(
                "INSERT INTO project_facts(git_branch, task_id, fact_key, summary, dep_files_json, dep_hashes_json, updated_ts)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(git_branch, task_id, fact_key) DO UPDATE SET
                   summary = excluded.summary,
                   dep_files_json = excluded.dep_files_json,
                   dep_hashes_json = excluded.dep_hashes_json,
                   updated_ts = excluded.updated_ts",
                params![git_branch, task_id, key, summary, dep_files_json, dep_hashes_json, now],
            )
            .map_err(|e| format!("Failed upserting fact: {e}"))?;

        let id = self
            .conn
            .query_row(
                "SELECT id FROM project_facts WHERE git_branch = ?1 AND task_id = ?2 AND fact_key = ?3",
                params![git_branch, task_id, key],
                |r| r.get(0),
            )
            .unwrap_or(0);

        Ok(ProjectFactRecord {
            id,
            git_branch: git_branch.to_string(),
            task_id: task_id.to_string(),
            key: key.to_string(),
            summary: summary.to_string(),
            dep_files: dep_files.to_vec(),
            stale: false,
            updated_at: now,
        })
    }

    /// Lists project facts for `(git_branch, task_id)` and checks live file hashes for staleness.
    pub fn list_facts(&self, git_branch: &str, task_id: Option<&str>) -> Result<Vec<ProjectFactRecord>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, git_branch, task_id, fact_key, summary, dep_files_json, dep_hashes_json, updated_ts
                 FROM project_facts
                 WHERE git_branch = ?1 AND (?2 IS NULL OR task_id = ?2)
                 ORDER BY updated_ts DESC LIMIT 40",
            )
            .map_err(|e| format!("list_facts prepare failed: {e}"))?;

        let rows = stmt
            .query_map(params![git_branch, task_id], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, i64>(7)?,
                ))
            })
            .map_err(|e| format!("list_facts query failed: {e}"))?;

        let mut out = Vec::new();
        for row in rows.flatten() {
            let dep_files: Vec<String> = serde_json::from_str(&row.5).unwrap_or_default();
            let dep_hashes: HashMap<String, String> = serde_json::from_str(&row.6).unwrap_or_default();
            let mut stale = false;
            for (path_str, old_hash) in &dep_hashes {
                match fs::read(path_str) {
                    Ok(bytes) if sha256_hex(&bytes) == *old_hash => {}
                    _ => {
                        stale = true;
                        break;
                    }
                }
            }
            out.push(ProjectFactRecord {
                id: row.0,
                git_branch: row.1,
                task_id: row.2,
                key: row.3,
                summary: row.4,
                dep_files,
                stale,
                updated_at: row.7,
            });
        }
        Ok(out)
    }

    fn parse_source_handle(handle: Option<&str>) -> Option<i64> {
        let raw = handle?.trim();
        let num = raw.strip_prefix('s').or_else(|| raw.strip_prefix('S')).unwrap_or(raw);
        num.parse::<i64>().ok()
    }

    fn escape_fts_query(q: &str) -> String {
        let terms: Vec<String> = q
            .split_whitespace()
            .filter_map(|t| {
                let clean: String = t
                    .chars()
                    .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-' || *c == '.')
                    .collect();
                if clean.is_empty() {
                    None
                } else {
                    Some(format!("\"{}\"", clean.replace('"', "")))
                }
            })
            .collect();
        terms.join(" OR ")
    }

    fn extract_window_snippet(body: &str, query: &str) -> String {
        if body.len() <= SNIPPET_MAX_CHARS {
            return body.to_string();
        }
        let lower_body = body.to_ascii_lowercase();
        let terms: Vec<String> = query
            .split_whitespace()
            .map(|t| t.trim().to_ascii_lowercase())
            .filter(|t| t.len() >= 2)
            .collect();

        let mut hit_pos: Option<usize> = None;
        for t in &terms {
            if let Some(pos) = lower_body.find(t.as_str()) {
                hit_pos = Some(pos);
                break;
            }
        }
        let center = hit_pos.unwrap_or(0);
        let mut start = center.saturating_sub(SNIPPET_WINDOW_CHARS);
        while start > 0 && !body.is_char_boundary(start) {
            start -= 1;
        }
        let mut end = (center + SNIPPET_WINDOW_CHARS * 2).min(body.len());
        while end < body.len() && !body.is_char_boundary(end) {
            end += 1;
        }
        let mut slice = &body[start..end];
        if slice.len() > SNIPPET_MAX_CHARS {
            slice = truncate_utf8(slice, SNIPPET_MAX_CHARS);
        }
        let prefix = if start > 0 { "..." } else { "" };
        let suffix = if end < body.len() { "..." } else { "" };
        format!("{prefix}{slice}{suffix}")
    }

    /// Hybrid FTS5 search (Porter + Trigram + RRF) with ordered-read (`query == ""`),
    /// small-source budget cap, lean hits cap, and per-session FloodGuard.
    pub fn search(
        &self,
        query: &str,
        source_handle: Option<&str>,
        git_branch: Option<&str>,
        limit: usize,
        session_key: &str,
    ) -> Result<SearchResponse, String> {
        let (throttled, blocked_reason) = check_flood_guard(session_key);
        if blocked_reason.is_some() {
            return Ok(SearchResponse {
                query: query.to_string(),
                hits: Vec::new(),
                total_bytes_returned: 0,
                throttled: true,
                blocked_reason,
            });
        }

        let effective_limit = if throttled {
            1
        } else {
            limit.clamp(1, LEAN_HITS_CAP * 2)
        };
        let source_id_filter = Self::parse_source_handle(source_handle);

        // Ordered sequential read from byte 0 when query is empty
        if query.trim().is_empty() {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT c.source_id, s.label, c.title, c.body, c.start_line, c.end_line
                     FROM chunks c JOIN sources s ON s.id = c.source_id
                     WHERE (?1 IS NULL OR c.source_id = ?1)
                       AND (?2 IS NULL OR s.git_branch = ?2)
                     ORDER BY c.rowid ASC LIMIT ?3",
                )
                .map_err(|e| format!("ordered_read prepare failed: {e}"))?;
            let rows = stmt
                .query_map(params![source_id_filter, git_branch, effective_limit as i64], |r| {
                    Ok(SearchHit {
                        handle: format!("s{}", r.get::<_, i64>(0)?),
                        label: r.get(1)?,
                        title: r.get(2)?,
                        snippet: truncate_utf8(&r.get::<_, String>(3)?, SNIPPET_MAX_CHARS).to_string(),
                        score: 1.0,
                        start_line: r.get::<_, i64>(4)? as usize,
                        end_line: r.get::<_, i64>(5)? as usize,
                    })
                })
                .map_err(|e| format!("ordered_read query failed: {e}"))?;
            let mut hits = Vec::new();
            let mut total_bytes = 0usize;
            for h in rows.flatten() {
                if total_bytes + h.snippet.len() > OUTPUT_CAP_BYTES {
                    break;
                }
                total_bytes += h.snippet.len();
                hits.push(h);
            }
            return Ok(SearchResponse {
                query: String::new(),
                hits,
                total_bytes_returned: total_bytes,
                throttled,
                blocked_reason: None,
            });
        }

        let fts_q = Self::escape_fts_query(query);
        if fts_q.is_empty() {
            return Ok(SearchResponse {
                query: query.to_string(),
                hits: Vec::new(),
                total_bytes_returned: 0,
                throttled,
                blocked_reason: None,
            });
        }

        let mut rrf_scores: HashMap<i64, f64> = HashMap::new();

        // 1. Porter BM25 pass
        if let Ok(mut stmt) = self.conn.prepare(
            "SELECT c.rowid FROM chunks c JOIN sources s ON s.id = c.source_id
             WHERE chunks MATCH ?1
               AND (?2 IS NULL OR c.source_id = ?2)
               AND (?3 IS NULL OR s.git_branch = ?3)
             ORDER BY bm25(chunks, 5.0, 1.0) LIMIT 24",
        ) {
            if let Ok(rows) = stmt.query_map(params![fts_q, source_id_filter, git_branch], |r| {
                r.get::<_, i64>(0)
            }) {
                for (rank, rid) in rows.flatten().enumerate() {
                    *rrf_scores.entry(rid).or_insert(0.0) += 1.0 / (RRF_K + (rank + 1) as f64);
                }
            }
        }

        // 2. Trigram substring pass (for identifiers / file paths >= 3 chars)
        let tri_q = query.trim();
        if tri_q.len() >= 3 {
            let escaped_tri = format!("\"{}\"", tri_q.replace('"', ""));
            if let Ok(mut stmt) = self.conn.prepare(
                "SELECT t.rowid FROM chunks_tri t
                 JOIN chunks c ON c.rowid = t.rowid
                 JOIN sources s ON s.id = c.source_id
                 WHERE chunks_tri MATCH ?1
                   AND (?2 IS NULL OR c.source_id = ?2)
                   AND (?3 IS NULL OR s.git_branch = ?3)
                 LIMIT 24",
            ) {
                if let Ok(rows) = stmt.query_map(params![escaped_tri, source_id_filter, git_branch], |r| {
                    r.get::<_, i64>(0)
                }) {
                    for (rank, rid) in rows.flatten().enumerate() {
                        *rrf_scores.entry(rid).or_insert(0.0) +=
                            0.85 / (RRF_K + (rank + 1) as f64);
                    }
                }
            }
        }

        // 3. Levenshtein fuzzy fallback when RRF returned nothing
        if rrf_scores.is_empty() {
            let needle = query.trim().to_ascii_lowercase();
            if let Ok(mut stmt) = self.conn.prepare(
                "SELECT c.rowid, c.body FROM chunks c JOIN sources s ON s.id = c.source_id
                 WHERE (?1 IS NULL OR c.source_id = ?1)
                   AND (?2 IS NULL OR s.git_branch = ?2)
                 ORDER BY c.rowid DESC LIMIT 60",
            ) {
                if let Ok(rows) = stmt.query_map(params![source_id_filter, git_branch], |r| {
                    Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
                }) {
                    for (rid, body) in rows.flatten() {
                        let best_dist = body
                            .split_whitespace()
                            .take(200)
                            .map(|w| levenshtein_bounded(&w.to_ascii_lowercase(), &needle, 2))
                            .min()
                            .unwrap_or(99);
                        if best_dist <= 2 {
                            rrf_scores.insert(rid, 1.0 / (RRF_K + 20.0 + best_dist as f64));
                        }
                    }
                }
            }
        }

        let mut ranked: Vec<(i64, f64)> = rrf_scores.into_iter().collect();
        ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        ranked.truncate(effective_limit);

        let mut hits = Vec::new();
        let mut total_bytes = 0usize;
        for (rid, score) in ranked {
            let row: Option<(i64, String, String, String, i64, i64, i64)> = self
                .conn
                .query_row(
                    "SELECT c.source_id, s.label, c.title, c.body, c.start_line, c.end_line, s.bytes_total
                     FROM chunks c JOIN sources s ON s.id = c.source_id
                     WHERE c.rowid = ?1",
                    params![rid],
                    |r| {
                        Ok((
                            r.get(0)?,
                            r.get(1)?,
                            r.get(2)?,
                            r.get(3)?,
                            r.get(4)?,
                            r.get(5)?,
                            r.get(6)?,
                        ))
                    },
                )
                .optional()
                .unwrap_or(None);

            if let Some((sid, label, title, body, start_line, end_line, src_bytes)) = row {
                let mut snippet = Self::extract_window_snippet(&body, query);
                let src_cap = ((src_bytes as f64) * SMALL_SOURCE_SHARE).max(600.0) as usize;
                if snippet.len() > src_cap {
                    snippet = truncate_utf8(&snippet, src_cap).to_string();
                }
                if total_bytes + snippet.len() > OUTPUT_CAP_BYTES {
                    break;
                }
                total_bytes += snippet.len();
                hits.push(SearchHit {
                    handle: format!("s{sid}"),
                    label,
                    title,
                    snippet,
                    score,
                    start_line: start_line as usize,
                    end_line: end_line as usize,
                });
            }
        }

        Ok(SearchResponse {
            query: query.to_string(),
            hits,
            total_bytes_returned: total_bytes,
            throttled,
            blocked_reason: None,
        })
    }

    /// Renders a budgeted `<amd_context_state>` block (`<= STATE_BUDGET_BYTES`) using integer `DECAY_X1000`
    /// and `NO-LOSSY-CUT` pointers (`#seq -> ctx_resume(seq:N)`).
    pub fn render_compaction_state(&self, session_id: &str, git_branch: &str) -> Result<String, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT seq, kind, summary, detail FROM session_events
                 WHERE (session_id = ?1 OR git_branch = ?2)
                 ORDER BY seq DESC LIMIT 85",
            )
            .map_err(|e| format!("render_compaction_state prepare failed: {e}"))?;

        let rows: Vec<(i64, String, String, String)> = stmt
            .query_map(params![session_id, git_branch], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })
            .map_err(|e| format!("render_compaction_state query failed: {e}"))?
            .flatten()
            .collect();

        if rows.is_empty() {
            return Ok(String::new());
        }

        let mut scored: Vec<(i64, u64, String)> = Vec::new();
        for (age, (seq, kind, summary, detail)) in rows.iter().enumerate() {
            let base_weight: u64 = match kind.as_str() {
                "toolerr" | "error" => 900,
                "decision" | "plan" => 700,
                "prompt" => 500,
                "edit" => 400,
                "index" | "cmd" => 250,
                _ => 180,
            };
            let decay = DECAY_X1000[age.min(DECAY_X1000.len() - 1)];
            let score = base_weight.saturating_mul(decay);
            let total_len = summary.len() + detail.len();
            let line = if total_len > POINTER_MIN_BYTES {
                format!(
                    "- #{seq} [{kind}] {} ({total_len} B -> ctx_resume(seq:{seq}))",
                    truncate_utf8(summary, 140)
                )
            } else {
                format!("- #{seq} [{kind}] {}", truncate_utf8(summary, 220))
            };
            scored.push((*seq, score, line));
        }

        // Greedy value/byte packing inside STATE_BUDGET_BYTES
        scored.sort_by(|a, b| {
            let ra = (a.1 as f64) / (a.2.len().max(1) as f64);
            let rb = (b.1 as f64) / (b.2.len().max(1) as f64);
            rb.partial_cmp(&ra).unwrap_or(std::cmp::Ordering::Equal)
        });

        let mut out = String::from("<amd_context_state version=\"2.0\">\n");
        let closing = "</amd_context_state>";
        let mut omitted = 0usize;
        for (_, _, line) in scored {
            if out.len() + line.len() + 1 + closing.len() + 64 > STATE_BUDGET_BYTES {
                omitted += 1;
                continue;
            }
            out.push_str(&line);
            out.push('\n');
        }
        if omitted > 0 {
            out.push_str(&format!(
                "more: {omitted} events omitted -> call ctx_search(queries:[\"...\"])\n"
            ));
        }
        out.push_str(closing);
        Ok(out)
    }

    pub fn get_event_verbatim(&self, seq: i64) -> Result<Option<(String, String, String)>, String> {
        self.conn
            .query_row(
                "SELECT kind, summary, detail FROM session_events WHERE seq = ?1",
                params![seq],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(|e| format!("get_event_verbatim failed: {e}"))
    }

    /// Turn-Boundary MMR Recall (`lambda = 0.7`) on `line_units` skipping already-pushed `seen` rowids.
    pub fn recall_mmr(
        &self,
        session_id: &str,
        query: &str,
        max_items: usize,
    ) -> Result<Vec<String>, String> {
        let fts_q = Self::escape_fts_query(query);
        if fts_q.is_empty() {
            return Ok(Vec::new());
        }
        let seen_key = format!("seen:{session_id}");
        let seen_raw: String = self
            .conn
            .query_row("SELECT v FROM meta WHERE k = ?1", params![seen_key], |r| r.get(0))
            .optional()
            .unwrap_or(None)
            .unwrap_or_default();
        let mut seen_set: HashSet<i64> = seen_raw
            .split(',')
            .filter_map(|s| s.parse::<i64>().ok())
            .collect();

        let mut stmt = self
            .conn
            .prepare(
                "SELECT rowid, context_path, text FROM line_units
                 WHERE line_units MATCH ?1
                 ORDER BY bm25(line_units) LIMIT 24",
            )
            .map_err(|e| format!("recall_mmr prepare failed: {e}"))?;

        let candidates: Vec<(i64, String)> = stmt
            .query_map(params![fts_q], |r| {
                let rid: i64 = r.get(0)?;
                let ctx: String = r.get(1)?;
                let txt: String = r.get(2)?;
                let combined = if ctx.is_empty() {
                    txt
                } else {
                    format!("{ctx} :: {txt}")
                };
                Ok((rid, combined))
            })
            .map_err(|e| format!("recall_mmr query failed: {e}"))?
            .flatten()
            .filter(|(rid, _)| !seen_set.contains(rid))
            .collect();

        let mut picked: Vec<(i64, String, HashSet<String>)> = Vec::new();
        for (idx, (rid, text)) in candidates.into_iter().enumerate() {
            if picked.len() >= max_items {
                break;
            }
            let rel = 1.0 / (1.0 + idx as f64);
            let toks: HashSet<String> = text
                .split_whitespace()
                .map(|w| w.to_ascii_lowercase())
                .collect();
            let max_sim = picked
                .iter()
                .map(|(_, _, pt)| jaccard_similarity(&toks, pt))
                .fold(0.0f64, f64::max);
            let mmr = MMR_LAMBDA * rel - (1.0 - MMR_LAMBDA) * max_sim;
            if picked.is_empty() || mmr > 0.05 {
                seen_set.insert(rid);
                picked.push((rid, text, toks));
            }
        }

        if !picked.is_empty() {
            let serialized = seen_set
                .iter()
                .map(|id| id.to_string())
                .collect::<Vec<_>>()
                .join(",");
            let _ = self.conn.execute(
                "INSERT INTO meta(k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
                params![seen_key, serialized],
            );
        }

        Ok(picked.into_iter().map(|(_, t, _)| t).collect())
    }

    /// Strict ADR-0004 savings statistics (`Without = bytes_avoided + bytes_returned`).
    pub fn stats(&self) -> Result<ContextSavingsStats, String> {
        let sources_count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM sources", [], |r| r.get(0))
            .unwrap_or(0);
        let chunks_count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM chunks", [], |r| r.get(0))
            .unwrap_or(0);
        let events_count: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM session_events
                 WHERE sandbox_bytes > 0 OR returned_bytes > 0
                    OR kind IN ('dup_read_blocked','blackhole_guard','large_read_guard','multimodal_guard','cmd_compress','data_compress','index','sandbox','web_fetch','compaction')",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let checkpoints_count: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM session_events
                 WHERE sandbox_bytes = 0 AND returned_bytes = 0
                   AND kind IN ('edit','cmd','tool','toolerr')",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let facts_count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM project_facts", [], |r| r.get(0))
            .unwrap_or(0);
        let (sandbox_sum, returned_sum): (i64, i64) = self
            .conn
            .query_row(
                "SELECT COALESCE(SUM(sandbox_bytes), 0), COALESCE(SUM(returned_bytes), 0) FROM session_events",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or((0, 0));
        let duplicate_reads_prevented: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(SUM(duplicate_hits), 0) FROM read_tracker",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let bytes_avoided = (sandbox_sum.max(0) as u64).saturating_sub(returned_sum.max(0) as u64);
        let bytes_returned = returned_sum.max(0) as u64;
        let without = bytes_avoided.saturating_add(bytes_returned);
        let savings_percent = if without > 0 {
            (((bytes_avoided as f64 / without as f64) * 1000.0).round() / 10.0).min(100.0)
        } else {
            0.0
        };

        Ok(ContextSavingsStats {
            sources_count: sources_count.max(0) as usize,
            chunks_count: chunks_count.max(0) as usize,
            events_count: events_count.max(0) as usize,
            checkpoints_count: checkpoints_count.max(0) as usize,
            facts_count: facts_count.max(0) as usize,
            bytes_avoided,
            bytes_returned,
            without_context_mode_bytes: without,
            savings_percent,
            estimated_tokens_saved: bytes_avoided / 4,
            duplicate_reads_prevented: duplicate_reads_prevented.max(0) as u64,
        })
    }

    pub fn collect_events_for_analytics(
        &self,
        daily_map: &mut std::collections::BTreeMap<String, (u64, u64, u64, u64)>,
        cat_map: &mut std::collections::BTreeMap<String, (u64, u64, u64, u64)>,
        recent: &mut Vec<ContextRecentEvent>,
    ) {
        if let Ok(mut stmt) = self.conn.prepare(
            "SELECT seq, kind, summary, sandbox_bytes, returned_bytes, created_ts
             FROM session_events
             ORDER BY created_ts DESC, seq DESC
             LIMIT 400",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3).unwrap_or(0).max(0) as u64,
                    r.get::<_, i64>(4).unwrap_or(0).max(0) as u64,
                    r.get::<_, i64>(5).unwrap_or(0),
                ))
            }) {
                for row in rows.flatten() {
                    let (seq, kind, summary, sandbox_b, returned_b, ts) = row;
                    let is_optimization_event = sandbox_b > 0
                        || returned_b > 0
                        || matches!(
                            kind.as_str(),
                            "dup_read_blocked"
                                | "blackhole_guard"
                                | "large_read_guard"
                                | "multimodal_guard"
                                | "cmd_compress"
                                | "data_compress"
                                | "index"
                                | "sandbox"
                                | "web_fetch"
                                | "compaction"
                        );
                    if !is_optimization_event {
                        continue;
                    }
                    let raw_b = sandbox_b.max(returned_b);
                    let avoided_b = raw_b.saturating_sub(returned_b);
                    let raw_tok = raw_b / 4;
                    let comp_tok = returned_b / 4;
                    let saved_tok = avoided_b / 4;

                    let date = chrono::DateTime::<Utc>::from_timestamp(ts, 0)
                        .map(|dt| dt.format("%Y-%m-%d").to_string())
                        .unwrap_or_else(|| Utc::now().format("%Y-%m-%d").to_string());
                    let d_entry = daily_map.entry(date).or_insert((0, 0, 0, 0));
                    d_entry.0 = d_entry.0.saturating_add(raw_tok);
                    d_entry.1 = d_entry.1.saturating_add(comp_tok);
                    d_entry.2 = d_entry.2.saturating_add(saved_tok);
                    d_entry.3 = d_entry.3.saturating_add(1);

                    let c_entry = cat_map.entry(kind.clone()).or_insert((0, 0, 0, 0));
                    c_entry.0 = c_entry.0.saturating_add(1);
                    c_entry.1 = c_entry.1.saturating_add(raw_tok);
                    c_entry.2 = c_entry.2.saturating_add(comp_tok);
                    c_entry.3 = c_entry.3.saturating_add(saved_tok);

                    if recent.len() < 40 {
                        let pct = if raw_b > 0 {
                            ((avoided_b as f64 / raw_b as f64) * 1000.0).round() / 10.0
                        } else {
                            0.0
                        };
                        recent.push(ContextRecentEvent {
                            id: seq,
                            created_ts: ts,
                            category: kind,
                            summary,
                            raw_tokens: raw_tok,
                            compressed_tokens: comp_tok,
                            saved_tokens: saved_tok,
                            savings_percent: pct,
                        });
                    }
                }
            }
        }
    }

    /// Aggregates Context Engine savings across all project SQLite databases under `root_dir`
    /// (including `projects/<hash>/context.db` plus any legacy top-level `.sqlite`/`.db` files)
    /// and drains each project's `pending/` hook spool before reading metrics.
    pub fn aggregate_analytics_in_dir(root_dir: &Path, fallback_db: &Path) -> ContextAnalyticsReport {
        let mut db_paths: Vec<PathBuf> = Vec::new();
        let mut seen_keys: HashSet<String> = HashSet::new();

        let mut push_unique = |p: PathBuf| {
            let key = p.to_string_lossy().replace('\\', "/").to_ascii_lowercase();
            if seen_keys.insert(key) {
                db_paths.push(p);
            }
        };

        // 1. Primary layout: `<root_dir>/projects/<project_key>/context.db` (or pending hook spool)
        let projects_dir = root_dir.join("projects");
        if let Ok(entries) = fs::read_dir(&projects_dir) {
            for e in entries.flatten() {
                let dir = e.path();
                if dir.is_dir() {
                    let db = dir.join("context.db");
                    let spool = dir.join("pending");
                    if db.is_file() || spool.is_dir() {
                        push_unique(db);
                    }
                }
            }
        }

        // 2. Legacy / custom flat layout: `<root_dir>/*.db` or `*.sqlite`
        if let Ok(entries) = fs::read_dir(root_dir) {
            for e in entries.flatten() {
                let p = e.path();
                if p.is_file()
                    && matches!(
                        p.extension().and_then(|s| s.to_str()),
                        Some("db") | Some("sqlite")
                    )
                {
                    push_unique(p);
                }
            }
        }

        if fallback_db.is_file() {
            push_unique(fallback_db.to_path_buf());
        }

        let mut total = ContextSavingsStats::default();
        let mut daily_map: std::collections::BTreeMap<String, (u64, u64, u64, u64)> =
            std::collections::BTreeMap::new();
        let mut cat_map: std::collections::BTreeMap<String, (u64, u64, u64, u64)> =
            std::collections::BTreeMap::new();
        let mut recent: Vec<ContextRecentEvent> = Vec::new();
        let mut scanned = 0usize;

        for dbp in &db_paths {
            if let Ok(st_conn) = ContextStore::open(dbp, true) {
                if let Some(parent) = dbp.parent() {
                    let spool = parent.join("pending");
                    if spool.is_dir() {
                        let _ = super::hooks::drain_spool(&spool, &st_conn);
                    }
                }
                scanned += 1;
                if let Ok(s) = st_conn.stats() {
                    total.sources_count += s.sources_count;
                    total.chunks_count += s.chunks_count;
                    total.events_count += s.events_count;
                    total.checkpoints_count += s.checkpoints_count;
                    total.facts_count += s.facts_count;
                    total.bytes_avoided = total.bytes_avoided.saturating_add(s.bytes_avoided);
                    total.bytes_returned = total.bytes_returned.saturating_add(s.bytes_returned);
                    total.duplicate_reads_prevented = total
                        .duplicate_reads_prevented
                        .saturating_add(s.duplicate_reads_prevented);
                }
                st_conn.collect_events_for_analytics(&mut daily_map, &mut cat_map, &mut recent);
            }
        }

        total.without_context_mode_bytes = total.bytes_avoided.saturating_add(total.bytes_returned);
        total.estimated_tokens_saved = total.bytes_avoided / 4;
        total.savings_percent = if total.without_context_mode_bytes > 0 {
            (((total.bytes_avoided as f64 / total.without_context_mode_bytes as f64) * 1000.0)
                .round()
                / 10.0)
                .min(100.0)
        } else {
            0.0
        };

        let mut daily_series: Vec<ContextDailyPoint> = daily_map
            .into_iter()
            .map(|(date, (raw_tokens, compressed_tokens, saved_tokens, events_count))| {
                ContextDailyPoint {
                    date,
                    raw_tokens,
                    compressed_tokens,
                    saved_tokens,
                    events_count,
                }
            })
            .collect();
        if daily_series.len() > 14 {
            daily_series = daily_series.split_off(daily_series.len() - 14);
        }

        let mut category_breakdown: Vec<ContextCategoryPoint> = cat_map
            .into_iter()
            .map(|(category, (events_count, raw_tokens, compressed_tokens, saved_tokens))| {
                ContextCategoryPoint {
                    category,
                    events_count,
                    raw_tokens,
                    compressed_tokens,
                    saved_tokens,
                }
            })
            .collect();
        category_breakdown.sort_by(|a, b| b.saved_tokens.cmp(&a.saved_tokens));

        recent.sort_by(|a, b| b.created_ts.cmp(&a.created_ts).then(b.id.cmp(&a.id)));
        recent.truncate(20);

        ContextAnalyticsReport {
            stats: total,
            projects_scanned: scanned,
            daily_series,
            category_breakdown,
            recent_events: recent,
        }
    }

    pub fn purge(&self, scope: &str, value: Option<&str>) -> Result<usize, String> {
        let deleted = match scope {
            "source" => {
                let sid = Self::parse_source_handle(value)
                    .ok_or_else(|| "Invalid source handle for purge (expected e.g. s1)".to_string())?;
                let _ = self.conn.execute("DELETE FROM chunks WHERE source_id = ?1", params![sid]);
                let _ = self.conn.execute("DELETE FROM line_units WHERE source_id = ?1", params![sid]);
                self.conn
                    .execute("DELETE FROM sources WHERE id = ?1", params![sid])
                    .unwrap_or(0)
            }
            "branch" => {
                let br = value.unwrap_or("default");
                let _ = self.conn.execute(
                    "DELETE FROM chunks WHERE source_id IN (SELECT id FROM sources WHERE git_branch = ?1)",
                    params![br],
                );
                let _ = self.conn.execute(
                    "DELETE FROM line_units WHERE source_id IN (SELECT id FROM sources WHERE git_branch = ?1)",
                    params![br],
                );
                let _ = self.conn.execute("DELETE FROM session_events WHERE git_branch = ?1", params![br]);
                self.conn
                    .execute("DELETE FROM sources WHERE git_branch = ?1", params![br])
                    .unwrap_or(0)
            }
            "session" => {
                let sid = value.unwrap_or("");
                let _ = self.conn.execute("DELETE FROM session_events WHERE session_id = ?1", params![sid]);
                self.conn
                    .execute("DELETE FROM read_tracker WHERE session_id = ?1", params![sid])
                    .unwrap_or(0)
            }
            "project" | "all" => {
                let _ = self.conn.execute_batch(
                    "DELETE FROM chunks; DELETE FROM chunks_tri; DELETE FROM line_units;
                     DELETE FROM sources; DELETE FROM session_events; DELETE FROM read_tracker;
                     DELETE FROM project_facts; DELETE FROM meta;",
                );
                1
            }
            other => return Err(format!("Unsupported purge scope `{other}`")),
        };
        Ok(deleted)
    }

    pub fn get_cached_fetch(&self, url: &str, ttl_secs: i64) -> Option<String> {
        let now = Utc::now().timestamp();
        self.conn
            .query_row(
                "SELECT markdown, fetched_ts FROM fetch_cache WHERE url = ?1",
                params![url],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)),
            )
            .optional()
            .ok()
            .flatten()
            .and_then(|(md, ts)| (now - ts <= ttl_secs).then_some(md))
    }

    pub fn put_cached_fetch(&self, url: &str, markdown: &str) {
        let now = Utc::now().timestamp();
        let _ = self.conn.execute(
            "INSERT INTO fetch_cache(url, markdown, fetched_ts) VALUES (?1, ?2, ?3)
             ON CONFLICT(url) DO UPDATE SET markdown = excluded.markdown, fetched_ts = excluded.fetched_ts",
            params![url, markdown, now],
        );
    }

    pub fn quick_integrity_check(&self) -> Result<bool, String> {
        let res: String = self
            .conn
            .query_row("PRAGMA quick_check", [], |r| r.get(0))
            .map_err(|e| format!("PRAGMA quick_check failed: {e}"))?;
        Ok(res.eq_ignore_ascii_case("ok"))
    }
}

fn jaccard_similarity(a: &HashSet<String>, b: &HashSet<String>) -> f64 {
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    let inter = a.intersection(b).count() as f64;
    let union = a.union(b).count() as f64;
    if union == 0.0 {
        0.0
    } else {
        inter / union
    }
}

fn levenshtein_bounded(a: &str, b: &str, max_dist: usize) -> usize {
    let a_chars: Vec<char> = a.chars().collect();
    let b_chars: Vec<char> = b.chars().collect();
    if a_chars.len().abs_diff(b_chars.len()) > max_dist {
        return max_dist + 1;
    }
    let mut prev: Vec<usize> = (0..=b_chars.len()).collect();
    let mut curr = vec![0usize; b_chars.len() + 1];
    for (i, &ac) in a_chars.iter().enumerate() {
        curr[0] = i + 1;
        let mut row_min = curr[0];
        for (j, &bc) in b_chars.iter().enumerate() {
            let cost = usize::from(ac != bc);
            curr[j + 1] = (prev[j + 1] + 1).min(curr[j] + 1).min(prev[j] + cost);
            row_min = row_min.min(curr[j + 1]);
        }
        if row_min > max_dist {
            return max_dist + 1;
        }
        std::mem::swap(&mut prev, &mut curr);
    }
    prev[b_chars.len()]
}

/// Checks if an IP address is private/loopback/link-local/IMDS, allowing Mihomo/Clash Fake-IP `198.18.0.0/15`.
pub fn is_blocked_ssrf_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let oct = v4.octets();
            // Allow Mihomo/Clash Fake-IP range (198.18.0.0/15) used by AMD+ Proxy Engine
            if oct[0] == 198 && (oct[1] == 18 || oct[1] == 19) {
                return false;
            }
            v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_unspecified()
                || (oct[0] == 100 && (64..=127).contains(&oct[1])) // CGNAT
                || (oct[0] == 169 && oct[1] == 254) // IMDS
        }
        IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return is_blocked_ssrf_ip(IpAddr::V4(mapped));
            }
            v6.is_loopback()
                || v6.is_unspecified()
                || ((v6.segments()[0] & 0xfe00) == 0xfc00) // ULA fc00::/7
                || ((v6.segments()[0] & 0xffc0) == 0xfe80) // fe80::/10
        }
    }
}
