//! Kho SQLite trung tâm cho tính năng Bàn giao ngữ cảnh liên ứng dụng (Cross-App Handoff)
//! và mạng kết nối đa-AI MCP Mesh của AMD+Pit (tác giả: AMD+).
//!
//! Lưu trữ toàn bộ bản nén Handoff Capsule, danh sách AI đồng đội, gói phân tích dùng chung,
//! công việc phân công, khóa tệp độc quyền và ghi chú tại `<thư_mục_dữ_liệu>/handoff_mesh.sqlite`.

use std::path::{Path, PathBuf};
use std::time::Duration;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::Emitter;
use uuid::Uuid;

use super::config;

pub const HANDOFF_MESH_UPDATED_EVENT: &str = "handoff-mesh:updated";
pub const AUTO_HANDOFF_CREATED_EVENT: &str = "handoff-mesh:auto-handoff-created";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct HandoffMeshSettings {
    pub watchdog_enabled: bool,
    pub context_threshold_percent: f64,
    pub quota_threshold_percent: f64,
    pub poll_interval_secs: u64,
    /// `"hybrid"` or `"local_only"`
    pub compression_mode: String,
    pub use_local_codex_api_service: bool,
    pub llm_endpoint: String,
    pub llm_model: String,
    pub llm_api_key: String,
    pub sync_workspace_file: bool,
    pub auto_git_exclude: bool,
}

impl Default for HandoffMeshSettings {
    fn default() -> Self {
        Self {
            watchdog_enabled: true,
            context_threshold_percent: 80.0,
            quota_threshold_percent: 10.0,
            poll_interval_secs: 20,
            compression_mode: "hybrid".to_string(),
            use_local_codex_api_service: true,
            llm_endpoint: String::new(),
            llm_model: "gpt-4.1-mini".to_string(),
            llm_api_key: String::new(),
            sync_workspace_file: true,
            auto_git_exclude: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandoffSnapshot {
    pub id: String,
    pub workspace_key: String,
    pub workspace_path: String,
    pub source_app: String,
    pub source_session_id: Option<String>,
    pub trigger_reason: String,
    pub source_context_tokens: u64,
    pub source_context_limit: u64,
    pub source_context_percent: f64,
    pub compressed_tokens_est: u64,
    pub compression_mode: String,
    pub goal: String,
    pub completed_work: Vec<String>,
    pub key_findings: String,
    pub next_steps: Vec<String>,
    pub active_files: Vec<String>,
    pub git_branch: Option<String>,
    pub git_status_summary: String,
    pub markdown_capsule: String,
    pub status: String,
    pub claimed_by_app: Option<String>,
    pub claimed_at: Option<i64>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshAgent {
    pub agent_id: String,
    pub workspace_key: String,
    pub workspace_path: String,
    pub app_kind: String,
    pub role: String,
    pub status: String,
    pub context_percent: Option<f64>,
    pub last_heartbeat_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshArtifact {
    pub id: String,
    pub workspace_key: String,
    pub workspace_path: String,
    pub author_app: String,
    pub kind: String,
    pub title: String,
    pub content_md: String,
    pub file_refs: Vec<String>,
    pub tokens_est: u64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshTask {
    pub id: String,
    pub workspace_key: String,
    pub workspace_path: String,
    pub from_app: String,
    pub target_app: String,
    pub title: String,
    pub instructions: String,
    pub artifact_ids: Vec<String>,
    pub handoff_id: Option<String>,
    pub priority: String,
    pub status: String,
    pub claimed_by_app: Option<String>,
    pub result_summary: Option<String>,
    pub modified_files: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshFileLock {
    pub workspace_key: String,
    pub workspace_path: String,
    pub file_path: String,
    pub owner_app: String,
    pub owner_role: String,
    pub acquired_at: i64,
    pub expires_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshNote {
    pub id: String,
    pub workspace_key: String,
    pub workspace_path: String,
    pub from_app: String,
    pub to_app: String,
    pub thread_id: Option<String>,
    pub body: String,
    pub read_at: Option<i64>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LockFilesResult {
    pub granted: Vec<String>,
    pub conflicts: Vec<MeshFileLock>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingHandoffCheckResult {
    pub has_pending_handoff: bool,
    pub latest_pending_snapshot: Option<HandoffSnapshot>,
    pub pending_tasks_count: usize,
    pub pending_tasks: Vec<MeshTask>,
    pub recent_artifacts_count: usize,
}

pub fn normalize_workspace_key(raw: &str) -> String {
    let mut trimmed = raw.trim().to_string();
    if let Some(rest) = trimmed.strip_prefix("file:///") {
        trimmed = rest.to_string();
    } else if let Some(rest) = trimmed.strip_prefix("file://") {
        trimmed = rest.to_string();
    }
    let normalized = trimmed.replace('\\', "/");
    let normalized = normalized.trim_end_matches('/');
    #[cfg(windows)]
    {
        normalized.to_ascii_lowercase()
    }
    #[cfg(not(windows))]
    {
        normalized.to_string()
    }
}

pub fn normalize_app_id(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    match lower.as_str() {
        "agy" | "antigravity_ide" | "antigravity-ide" | "antigravity-desktop" => {
            "antigravity".to_string()
        }
        "claude_code" | "claude-code" | "claude_desktop" | "claude-desktop" | "claude_manager" => {
            "claude".to_string()
        }
        "codex_cli" | "codex-cli" | "codex_desktop" | "codex-desktop" => "codex".to_string(),
        "gemini" | "gemini-cli" => "gemini_cli".to_string(),
        other => other.to_string(),
    }
}

pub fn estimate_tokens_from_text(text: &str) -> u64 {
    let chars = text.chars().count() as u64;
    if chars == 0 {
        0
    } else {
        (chars / 4).max(1)
    }
}

pub fn emit_mesh_updated(kind: &str) {
    if let Some(app) = crate::get_app_handle() {
        let _ = app.emit(HANDOFF_MESH_UPDATED_EVENT, json!({ "kind": kind }));
    }
}

pub fn emit_auto_handoff_created(snapshot: &HandoffSnapshot) {
    if let Some(app) = crate::get_app_handle() {
        let _ = app.emit(
            AUTO_HANDOFF_CREATED_EVENT,
            json!({
                "snapshotId": snapshot.id,
                "sourceApp": snapshot.source_app,
                "workspacePath": snapshot.workspace_path,
                "triggerReason": snapshot.trigger_reason,
                "sourceContextPercent": snapshot.source_context_percent,
                "compressedTokensEst": snapshot.compressed_tokens_est,
            }),
        );
    }
}

fn database_path() -> Result<PathBuf, String> {
    Ok(config::get_data_dir()?.join("handoff_mesh.sqlite"))
}

pub(crate) fn open_connection_at(path: &Path) -> Result<Connection, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|err| format!("Failed to create handoff_mesh data directory: {err}"))?;
    }
    let conn = Connection::open(path)
        .map_err(|err| format!("Failed to open handoff_mesh database: {err}"))?;
    conn.busy_timeout(Duration::from_secs(3))
        .map_err(|err| err.to_string())?;
    initialize_schema(&conn).map_err(|err| err.to_string())?;
    Ok(conn)
}

fn open() -> Result<Connection, String> {
    open_connection_at(&database_path()?)
}

fn initialize_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         CREATE TABLE IF NOT EXISTS handoff_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            settings_json TEXT NOT NULL,
            updated_at INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS handoff_snapshots (
            id TEXT PRIMARY KEY NOT NULL,
            workspace_key TEXT NOT NULL,
            workspace_path TEXT NOT NULL,
            source_app TEXT NOT NULL,
            source_session_id TEXT,
            trigger_reason TEXT NOT NULL,
            source_context_tokens INTEGER NOT NULL DEFAULT 0,
            source_context_limit INTEGER NOT NULL DEFAULT 0,
            source_context_percent REAL NOT NULL DEFAULT 0,
            compressed_tokens_est INTEGER NOT NULL DEFAULT 0,
            compression_mode TEXT NOT NULL,
            goal TEXT NOT NULL DEFAULT '',
            completed_work_json TEXT NOT NULL DEFAULT '[]',
            key_findings TEXT NOT NULL DEFAULT '',
            next_steps_json TEXT NOT NULL DEFAULT '[]',
            active_files_json TEXT NOT NULL DEFAULT '[]',
            git_branch TEXT,
            git_status_summary TEXT NOT NULL DEFAULT '',
            markdown_capsule TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            claimed_by_app TEXT,
            claimed_at INTEGER,
            created_at INTEGER NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_handoff_snapshots_ws
            ON handoff_snapshots (workspace_key, created_at DESC);
         CREATE TABLE IF NOT EXISTS mesh_agents (
            agent_id TEXT PRIMARY KEY NOT NULL,
            workspace_key TEXT NOT NULL,
            workspace_path TEXT NOT NULL,
            app_kind TEXT NOT NULL,
            role TEXT NOT NULL,
            status TEXT NOT NULL,
            context_percent REAL,
            last_heartbeat_at INTEGER NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_mesh_agents_ws
            ON mesh_agents (workspace_key, last_heartbeat_at DESC);
         CREATE TABLE IF NOT EXISTS mesh_artifacts (
            id TEXT PRIMARY KEY NOT NULL,
            workspace_key TEXT NOT NULL,
            workspace_path TEXT NOT NULL,
            author_app TEXT NOT NULL,
            kind TEXT NOT NULL,
            title TEXT NOT NULL,
            content_md TEXT NOT NULL,
            file_refs_json TEXT NOT NULL DEFAULT '[]',
            tokens_est INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_mesh_artifacts_ws
            ON mesh_artifacts (workspace_key, created_at DESC);
         CREATE TABLE IF NOT EXISTS mesh_tasks (
            id TEXT PRIMARY KEY NOT NULL,
            workspace_key TEXT NOT NULL,
            workspace_path TEXT NOT NULL,
            from_app TEXT NOT NULL,
            target_app TEXT NOT NULL,
            title TEXT NOT NULL,
            instructions TEXT NOT NULL,
            artifact_ids_json TEXT NOT NULL DEFAULT '[]',
            handoff_id TEXT,
            priority TEXT NOT NULL DEFAULT 'normal',
            status TEXT NOT NULL DEFAULT 'pending',
            claimed_by_app TEXT,
            result_summary TEXT,
            modified_files_json TEXT NOT NULL DEFAULT '[]',
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_mesh_tasks_ws
            ON mesh_tasks (workspace_key, status, created_at DESC);
         CREATE TABLE IF NOT EXISTS mesh_file_locks (
            workspace_key TEXT NOT NULL,
            workspace_path TEXT NOT NULL,
            file_path TEXT NOT NULL,
            owner_app TEXT NOT NULL,
            owner_role TEXT NOT NULL,
            acquired_at INTEGER NOT NULL,
            expires_at INTEGER NOT NULL,
            PRIMARY KEY (workspace_key, file_path)
         );
         CREATE TABLE IF NOT EXISTS mesh_notes (
            id TEXT PRIMARY KEY NOT NULL,
            workspace_key TEXT NOT NULL,
            workspace_path TEXT NOT NULL,
            from_app TEXT NOT NULL,
            to_app TEXT NOT NULL,
            thread_id TEXT,
            body TEXT NOT NULL,
            read_at INTEGER,
            created_at INTEGER NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_mesh_notes_ws
            ON mesh_notes (workspace_key, to_app, created_at DESC);",
    )
}

fn parse_string_vec(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw).unwrap_or_default()
}

fn row_to_snapshot(row: &rusqlite::Row<'_>) -> rusqlite::Result<HandoffSnapshot> {
    let completed_raw: String = row.get(12)?;
    let next_raw: String = row.get(14)?;
    let files_raw: String = row.get(15)?;
    Ok(HandoffSnapshot {
        id: row.get(0)?,
        workspace_key: row.get(1)?,
        workspace_path: row.get(2)?,
        source_app: row.get(3)?,
        source_session_id: row.get(4)?,
        trigger_reason: row.get(5)?,
        source_context_tokens: row.get::<_, i64>(6)?.max(0) as u64,
        source_context_limit: row.get::<_, i64>(7)?.max(0) as u64,
        source_context_percent: row.get(8)?,
        compressed_tokens_est: row.get::<_, i64>(9)?.max(0) as u64,
        compression_mode: row.get(10)?,
        goal: row.get(11)?,
        completed_work: parse_string_vec(&completed_raw),
        key_findings: row.get(13)?,
        next_steps: parse_string_vec(&next_raw),
        active_files: parse_string_vec(&files_raw),
        git_branch: row.get(16)?,
        git_status_summary: row.get(17)?,
        markdown_capsule: row.get(18)?,
        status: row.get(19)?,
        claimed_by_app: row.get(20)?,
        claimed_at: row.get(21)?,
        created_at: row.get(22)?,
    })
}

fn row_to_task(row: &rusqlite::Row<'_>) -> rusqlite::Result<MeshTask> {
    let artifacts_raw: String = row.get(7)?;
    let modified_raw: String = row.get(13)?;
    Ok(MeshTask {
        id: row.get(0)?,
        workspace_key: row.get(1)?,
        workspace_path: row.get(2)?,
        from_app: row.get(3)?,
        target_app: row.get(4)?,
        title: row.get(5)?,
        instructions: row.get(6)?,
        artifact_ids: parse_string_vec(&artifacts_raw),
        handoff_id: row.get(8)?,
        priority: row.get(9)?,
        status: row.get(10)?,
        claimed_by_app: row.get(11)?,
        result_summary: row.get(12)?,
        modified_files: parse_string_vec(&modified_raw),
        created_at: row.get(14)?,
        updated_at: row.get(15)?,
    })
}

pub fn get_settings() -> Result<HandoffMeshSettings, String> {
    get_settings_in(&open()?)
}

pub(crate) fn get_settings_in(conn: &Connection) -> Result<HandoffMeshSettings, String> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT settings_json FROM handoff_settings WHERE id = 1",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| err.to_string())?;
    match raw {
        Some(text) => serde_json::from_str::<HandoffMeshSettings>(&text)
            .map_err(|err| err.to_string()),
        None => Ok(HandoffMeshSettings::default()),
    }
}

pub fn save_settings(mut settings: HandoffMeshSettings) -> Result<HandoffMeshSettings, String> {
    settings.context_threshold_percent = settings.context_threshold_percent.clamp(30.0, 99.0);
    settings.quota_threshold_percent = settings.quota_threshold_percent.clamp(1.0, 50.0);
    settings.poll_interval_secs = settings.poll_interval_secs.clamp(5, 300);
    if settings.compression_mode != "local_only" {
        settings.compression_mode = "hybrid".to_string();
    }
    let conn = open()?;
    let json = serde_json::to_string(&settings).map_err(|err| err.to_string())?;
    let now = Utc::now().timestamp_millis();
    conn.execute(
        "INSERT INTO handoff_settings (id, settings_json, updated_at) VALUES (1, ?1, ?2)
         ON CONFLICT(id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at",
        params![json, now],
    )
    .map_err(|err| err.to_string())?;
    emit_mesh_updated("settings");
    Ok(settings)
}

pub fn insert_snapshot(snapshot: &HandoffSnapshot) -> Result<HandoffSnapshot, String> {
    let conn = open()?;
    insert_snapshot_in(&conn, snapshot)?;
    emit_mesh_updated("snapshot");
    Ok(snapshot.clone())
}

pub(crate) fn insert_snapshot_in(
    conn: &Connection,
    snapshot: &HandoffSnapshot,
) -> Result<(), String> {
    let completed_json =
        serde_json::to_string(&snapshot.completed_work).map_err(|err| err.to_string())?;
    let next_json = serde_json::to_string(&snapshot.next_steps).map_err(|err| err.to_string())?;
    let files_json =
        serde_json::to_string(&snapshot.active_files).map_err(|err| err.to_string())?;
    conn.execute(
        "INSERT INTO handoff_snapshots (
            id, workspace_key, workspace_path, source_app, source_session_id, trigger_reason,
            source_context_tokens, source_context_limit, source_context_percent,
            compressed_tokens_est, compression_mode, goal, completed_work_json, key_findings,
            next_steps_json, active_files_json, git_branch, git_status_summary,
            markdown_capsule, status, claimed_by_app, claimed_at, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23)",
        params![
            snapshot.id,
            snapshot.workspace_key,
            snapshot.workspace_path,
            snapshot.source_app,
            snapshot.source_session_id,
            snapshot.trigger_reason,
            snapshot.source_context_tokens as i64,
            snapshot.source_context_limit as i64,
            snapshot.source_context_percent,
            snapshot.compressed_tokens_est as i64,
            snapshot.compression_mode,
            snapshot.goal,
            completed_json,
            snapshot.key_findings,
            next_json,
            files_json,
            snapshot.git_branch,
            snapshot.git_status_summary,
            snapshot.markdown_capsule,
            snapshot.status,
            snapshot.claimed_by_app,
            snapshot.claimed_at,
            snapshot.created_at,
        ],
    )
    .map_err(|err| err.to_string())?;
    Ok(())
}

pub fn list_snapshots(
    workspace_path: Option<&str>,
    limit: usize,
) -> Result<Vec<HandoffSnapshot>, String> {
    list_snapshots_in(&open()?, workspace_path, limit)
}

pub(crate) fn list_snapshots_in(
    conn: &Connection,
    workspace_path: Option<&str>,
    limit: usize,
) -> Result<Vec<HandoffSnapshot>, String> {
    let limit = limit.clamp(1, 200) as i64;
    let mut result = Vec::new();
    if let Some(ws) = workspace_path.filter(|s| !s.trim().is_empty()) {
        let key = normalize_workspace_key(ws);
        let mut stmt = conn
            .prepare(
                "SELECT id, workspace_key, workspace_path, source_app, source_session_id, trigger_reason,
                        source_context_tokens, source_context_limit, source_context_percent,
                        compressed_tokens_est, compression_mode, goal, completed_work_json, key_findings,
                        next_steps_json, active_files_json, git_branch, git_status_summary,
                        markdown_capsule, status, claimed_by_app, claimed_at, created_at
                 FROM handoff_snapshots
                 WHERE workspace_key = ?1
                 ORDER BY created_at DESC
                 LIMIT ?2",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map(params![key, limit], row_to_snapshot)
            .map_err(|err| err.to_string())?;
        for row in rows {
            result.push(row.map_err(|err| err.to_string())?);
        }
    } else {
        let mut stmt = conn
            .prepare(
                "SELECT id, workspace_key, workspace_path, source_app, source_session_id, trigger_reason,
                        source_context_tokens, source_context_limit, source_context_percent,
                        compressed_tokens_est, compression_mode, goal, completed_work_json, key_findings,
                        next_steps_json, active_files_json, git_branch, git_status_summary,
                        markdown_capsule, status, claimed_by_app, claimed_at, created_at
                 FROM handoff_snapshots
                 ORDER BY created_at DESC
                 LIMIT ?1",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map(params![limit], row_to_snapshot)
            .map_err(|err| err.to_string())?;
        for row in rows {
            result.push(row.map_err(|err| err.to_string())?);
        }
    }
    Ok(result)
}

pub fn get_snapshot(
    snapshot_id: Option<&str>,
    workspace_path: Option<&str>,
) -> Result<Option<HandoffSnapshot>, String> {
    get_snapshot_in(&open()?, snapshot_id, workspace_path)
}

pub(crate) fn get_snapshot_in(
    conn: &Connection,
    snapshot_id: Option<&str>,
    workspace_path: Option<&str>,
) -> Result<Option<HandoffSnapshot>, String> {
    if let Some(id) = snapshot_id.map(str::trim).filter(|s| !s.is_empty()) {
        return conn
            .query_row(
                "SELECT id, workspace_key, workspace_path, source_app, source_session_id, trigger_reason,
                        source_context_tokens, source_context_limit, source_context_percent,
                        compressed_tokens_est, compression_mode, goal, completed_work_json, key_findings,
                        next_steps_json, active_files_json, git_branch, git_status_summary,
                        markdown_capsule, status, claimed_by_app, claimed_at, created_at
                 FROM handoff_snapshots
                 WHERE id = ?1",
                [id],
                row_to_snapshot,
            )
            .optional()
            .map_err(|err| err.to_string());
    }
    if let Some(ws) = workspace_path.map(str::trim).filter(|s| !s.is_empty()) {
        let key = normalize_workspace_key(ws);
        return conn
            .query_row(
                "SELECT id, workspace_key, workspace_path, source_app, source_session_id, trigger_reason,
                        source_context_tokens, source_context_limit, source_context_percent,
                        compressed_tokens_est, compression_mode, goal, completed_work_json, key_findings,
                        next_steps_json, active_files_json, git_branch, git_status_summary,
                        markdown_capsule, status, claimed_by_app, claimed_at, created_at
                 FROM handoff_snapshots
                 WHERE workspace_key = ?1
                 ORDER BY created_at DESC
                 LIMIT 1",
                [key],
                row_to_snapshot,
            )
            .optional()
            .map_err(|err| err.to_string());
    }
    Ok(None)
}

pub fn claim_snapshot(snapshot_id: &str, consumer_app: &str) -> Result<HandoffSnapshot, String> {
    let conn = open()?;
    let result = claim_snapshot_in(&conn, snapshot_id, consumer_app)?;
    emit_mesh_updated("snapshot");
    Ok(result)
}

pub(crate) fn claim_snapshot_in(
    conn: &Connection,
    snapshot_id: &str,
    consumer_app: &str,
) -> Result<HandoffSnapshot, String> {
    let consumer = normalize_app_id(consumer_app);
    let now = Utc::now().timestamp_millis();
    let updated = conn
        .execute(
            "UPDATE handoff_snapshots
             SET status = 'claimed', claimed_by_app = ?2, claimed_at = ?3
             WHERE id = ?1",
            params![snapshot_id, consumer, now],
        )
        .map_err(|err| err.to_string())?;
    if updated == 0 {
        return Err(format!("HANDOFF_SNAPSHOT_NOT_FOUND: {snapshot_id}"));
    }
    get_snapshot_in(conn, Some(snapshot_id), None)?
        .ok_or_else(|| format!("HANDOFF_SNAPSHOT_NOT_FOUND: {snapshot_id}"))
}

pub fn delete_snapshot(snapshot_id: &str) -> Result<bool, String> {
    let conn = open()?;
    let deleted = conn
        .execute("DELETE FROM handoff_snapshots WHERE id = ?1", [snapshot_id])
        .map_err(|err| err.to_string())?;
    if deleted > 0 {
        emit_mesh_updated("snapshot");
    }
    Ok(deleted > 0)
}

pub fn check_pending_for_workspace(
    workspace_path: &str,
    consumer_app: Option<&str>,
) -> Result<PendingHandoffCheckResult, String> {
    check_pending_for_workspace_in(&open()?, workspace_path, consumer_app)
}

pub(crate) fn check_pending_for_workspace_in(
    conn: &Connection,
    workspace_path: &str,
    consumer_app: Option<&str>,
) -> Result<PendingHandoffCheckResult, String> {
    let key = normalize_workspace_key(workspace_path);
    let latest_pending_snapshot = conn
        .query_row(
            "SELECT id, workspace_key, workspace_path, source_app, source_session_id, trigger_reason,
                    source_context_tokens, source_context_limit, source_context_percent,
                    compressed_tokens_est, compression_mode, goal, completed_work_json, key_findings,
                    next_steps_json, active_files_json, git_branch, git_status_summary,
                    markdown_capsule, status, claimed_by_app, claimed_at, created_at
             FROM handoff_snapshots
             WHERE workspace_key = ?1 AND status = 'pending'
             ORDER BY created_at DESC
             LIMIT 1",
            [&key],
            row_to_snapshot,
        )
        .optional()
        .map_err(|err| err.to_string())?;

    let pending_tasks = poll_tasks_in(conn, Some(workspace_path), consumer_app, Some("pending"))?;
    let recent_artifacts_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM mesh_artifacts WHERE workspace_key = ?1",
            [&key],
            |row| row.get(0),
        )
        .map_err(|err| err.to_string())?;

    Ok(PendingHandoffCheckResult {
        has_pending_handoff: latest_pending_snapshot.is_some(),
        latest_pending_snapshot,
        pending_tasks_count: pending_tasks.len(),
        pending_tasks,
        recent_artifacts_count: recent_artifacts_count.max(0) as usize,
    })
}

pub fn register_agent(
    workspace_path: &str,
    app_kind: &str,
    role: &str,
    status: Option<&str>,
    context_percent: Option<f64>,
) -> Result<(MeshAgent, Vec<MeshAgent>, Vec<MeshFileLock>), String> {
    let conn = open()?;
    let res = register_agent_in(&conn, workspace_path, app_kind, role, status, context_percent)?;
    emit_mesh_updated("agent");
    Ok(res)
}

pub(crate) fn register_agent_in(
    conn: &Connection,
    workspace_path: &str,
    app_kind: &str,
    role: &str,
    status: Option<&str>,
    context_percent: Option<f64>,
) -> Result<(MeshAgent, Vec<MeshAgent>, Vec<MeshFileLock>), String> {
    let key = normalize_workspace_key(workspace_path);
    let app = normalize_app_id(app_kind);
    let role_clean = if role.trim().is_empty() {
        "worker".to_string()
    } else {
        role.trim().to_string()
    };
    let agent_id = format!("{key}::{app}::{}", role_clean.to_ascii_lowercase());
    let now = Utc::now().timestamp_millis();
    let status_val = status
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("working")
        .to_string();

    conn.execute(
        "INSERT INTO mesh_agents (
            agent_id, workspace_key, workspace_path, app_kind, role, status, context_percent, last_heartbeat_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(agent_id) DO UPDATE SET
            workspace_path = excluded.workspace_path,
            status = excluded.status,
            context_percent = excluded.context_percent,
            last_heartbeat_at = excluded.last_heartbeat_at",
        params![
            agent_id,
            key,
            workspace_path.trim(),
            app,
            role_clean,
            status_val,
            context_percent,
            now
        ],
    )
    .map_err(|err| err.to_string())?;

    let agent = MeshAgent {
        agent_id,
        workspace_key: key.clone(),
        workspace_path: workspace_path.trim().to_string(),
        app_kind: app,
        role: role_clean,
        status: status_val,
        context_percent,
        last_heartbeat_at: now,
    };
    let peers = list_agents_in(conn, Some(workspace_path))?;
    let locks = list_file_locks_in(conn, Some(workspace_path))?;
    Ok((agent, peers, locks))
}

pub fn list_agents(workspace_path: Option<&str>) -> Result<Vec<MeshAgent>, String> {
    list_agents_in(&open()?, workspace_path)
}

pub(crate) fn list_agents_in(
    conn: &Connection,
    workspace_path: Option<&str>,
) -> Result<Vec<MeshAgent>, String> {
    let cutoff = Utc::now().timestamp_millis() - 24 * 60 * 60 * 1000;
    let mut result = Vec::new();
    if let Some(ws) = workspace_path.filter(|s| !s.trim().is_empty()) {
        let key = normalize_workspace_key(ws);
        let mut stmt = conn
            .prepare(
                "SELECT agent_id, workspace_key, workspace_path, app_kind, role, status, context_percent, last_heartbeat_at
                 FROM mesh_agents
                 WHERE workspace_key = ?1 AND last_heartbeat_at >= ?2
                 ORDER BY last_heartbeat_at DESC",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map(params![key, cutoff], |row| {
                Ok(MeshAgent {
                    agent_id: row.get(0)?,
                    workspace_key: row.get(1)?,
                    workspace_path: row.get(2)?,
                    app_kind: row.get(3)?,
                    role: row.get(4)?,
                    status: row.get(5)?,
                    context_percent: row.get(6)?,
                    last_heartbeat_at: row.get(7)?,
                })
            })
            .map_err(|err| err.to_string())?;
        for row in rows {
            result.push(row.map_err(|err| err.to_string())?);
        }
    } else {
        let mut stmt = conn
            .prepare(
                "SELECT agent_id, workspace_key, workspace_path, app_kind, role, status, context_percent, last_heartbeat_at
                 FROM mesh_agents
                 WHERE last_heartbeat_at >= ?1
                 ORDER BY last_heartbeat_at DESC
                 LIMIT 50",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map(params![cutoff], |row| {
                Ok(MeshAgent {
                    agent_id: row.get(0)?,
                    workspace_key: row.get(1)?,
                    workspace_path: row.get(2)?,
                    app_kind: row.get(3)?,
                    role: row.get(4)?,
                    status: row.get(5)?,
                    context_percent: row.get(6)?,
                    last_heartbeat_at: row.get(7)?,
                })
            })
            .map_err(|err| err.to_string())?;
        for row in rows {
            result.push(row.map_err(|err| err.to_string())?);
        }
    }
    Ok(result)
}

pub fn publish_artifact(
    workspace_path: &str,
    author_app: &str,
    kind: &str,
    title: &str,
    content_md: &str,
    file_refs: Vec<String>,
) -> Result<MeshArtifact, String> {
    let conn = open()?;
    let artifact = publish_artifact_in(
        &conn,
        workspace_path,
        author_app,
        kind,
        title,
        content_md,
        file_refs,
    )?;
    emit_mesh_updated("artifact");
    Ok(artifact)
}

pub(crate) fn publish_artifact_in(
    conn: &Connection,
    workspace_path: &str,
    author_app: &str,
    kind: &str,
    title: &str,
    content_md: &str,
    file_refs: Vec<String>,
) -> Result<MeshArtifact, String> {
    let artifact = MeshArtifact {
        id: format!("art_{}", Uuid::new_v4().simple()),
        workspace_key: normalize_workspace_key(workspace_path),
        workspace_path: workspace_path.trim().to_string(),
        author_app: normalize_app_id(author_app),
        kind: if kind.trim().is_empty() {
            "analysis".to_string()
        } else {
            kind.trim().to_ascii_lowercase()
        },
        title: title.trim().to_string(),
        content_md: content_md.to_string(),
        tokens_est: estimate_tokens_from_text(content_md),
        file_refs,
        created_at: Utc::now().timestamp_millis(),
    };
    let refs_json = serde_json::to_string(&artifact.file_refs).map_err(|err| err.to_string())?;
    conn.execute(
        "INSERT INTO mesh_artifacts (
            id, workspace_key, workspace_path, author_app, kind, title, content_md, file_refs_json, tokens_est, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            artifact.id,
            artifact.workspace_key,
            artifact.workspace_path,
            artifact.author_app,
            artifact.kind,
            artifact.title,
            artifact.content_md,
            refs_json,
            artifact.tokens_est as i64,
            artifact.created_at,
        ],
    )
    .map_err(|err| err.to_string())?;
    Ok(artifact)
}

pub fn list_artifacts(
    workspace_path: Option<&str>,
    kind: Option<&str>,
    author_app: Option<&str>,
    limit: usize,
) -> Result<Vec<MeshArtifact>, String> {
    list_artifacts_in(&open()?, workspace_path, kind, author_app, limit)
}

pub(crate) fn list_artifacts_in(
    conn: &Connection,
    workspace_path: Option<&str>,
    kind: Option<&str>,
    author_app: Option<&str>,
    limit: usize,
) -> Result<Vec<MeshArtifact>, String> {
    let limit = limit.clamp(1, 100);
    let mut stmt = conn
        .prepare(
            "SELECT id, workspace_key, workspace_path, author_app, kind, title, content_md, file_refs_json, tokens_est, created_at
             FROM mesh_artifacts
             ORDER BY created_at DESC
             LIMIT 250",
        )
        .map_err(|err| err.to_string())?;
    let ws_key = workspace_path
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(normalize_workspace_key);
    let kind_filter = kind
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase());
    let author_filter = author_app
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(normalize_app_id);

    let rows = stmt
        .query_map([], |row| {
            let refs_raw: String = row.get(7)?;
            Ok(MeshArtifact {
                id: row.get(0)?,
                workspace_key: row.get(1)?,
                workspace_path: row.get(2)?,
                author_app: row.get(3)?,
                kind: row.get(4)?,
                title: row.get(5)?,
                content_md: row.get(6)?,
                file_refs: parse_string_vec(&refs_raw),
                tokens_est: row.get::<_, i64>(8)?.max(0) as u64,
                created_at: row.get(9)?,
            })
        })
        .map_err(|err| err.to_string())?;

    let mut items = Vec::new();
    for row in rows {
        let item = row.map_err(|err| err.to_string())?;
        if let Some(ref k) = ws_key {
            if item.workspace_key != *k {
                continue;
            }
        }
        if let Some(ref kf) = kind_filter {
            if item.kind != *kf {
                continue;
            }
        }
        if let Some(ref af) = author_filter {
            if item.author_app != *af {
                continue;
            }
        }
        items.push(item);
        if items.len() >= limit {
            break;
        }
    }
    Ok(items)
}

pub fn get_artifact(artifact_id: &str) -> Result<Option<MeshArtifact>, String> {
    get_artifact_in(&open()?, artifact_id)
}

pub(crate) fn get_artifact_in(
    conn: &Connection,
    artifact_id: &str,
) -> Result<Option<MeshArtifact>, String> {
    conn.query_row(
        "SELECT id, workspace_key, workspace_path, author_app, kind, title, content_md, file_refs_json, tokens_est, created_at
         FROM mesh_artifacts
         WHERE id = ?1",
        [artifact_id.trim()],
        |row| {
            let refs_raw: String = row.get(7)?;
            Ok(MeshArtifact {
                id: row.get(0)?,
                workspace_key: row.get(1)?,
                workspace_path: row.get(2)?,
                author_app: row.get(3)?,
                kind: row.get(4)?,
                title: row.get(5)?,
                content_md: row.get(6)?,
                file_refs: parse_string_vec(&refs_raw),
                tokens_est: row.get::<_, i64>(8)?.max(0) as u64,
                created_at: row.get(9)?,
            })
        },
    )
    .optional()
    .map_err(|err| err.to_string())
}

pub fn delete_artifact(artifact_id: &str) -> Result<bool, String> {
    let conn = open()?;
    let deleted = conn
        .execute("DELETE FROM mesh_artifacts WHERE id = ?1", [artifact_id])
        .map_err(|err| err.to_string())?;
    if deleted > 0 {
        emit_mesh_updated("artifact");
    }
    Ok(deleted > 0)
}

#[allow(clippy::too_many_arguments)]
pub fn delegate_task(
    workspace_path: &str,
    from_app: &str,
    target_app: &str,
    title: &str,
    instructions: &str,
    artifact_ids: Vec<String>,
    handoff_id: Option<String>,
    priority: Option<&str>,
) -> Result<MeshTask, String> {
    let conn = open()?;
    let task = delegate_task_in(
        &conn,
        workspace_path,
        from_app,
        target_app,
        title,
        instructions,
        artifact_ids,
        handoff_id,
        priority,
    )?;
    emit_mesh_updated("task");
    Ok(task)
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn delegate_task_in(
    conn: &Connection,
    workspace_path: &str,
    from_app: &str,
    target_app: &str,
    title: &str,
    instructions: &str,
    artifact_ids: Vec<String>,
    handoff_id: Option<String>,
    priority: Option<&str>,
) -> Result<MeshTask, String> {
    let now = Utc::now().timestamp_millis();
    let target = if target_app.trim().is_empty() {
        "any".to_string()
    } else {
        normalize_app_id(target_app)
    };
    let task = MeshTask {
        id: format!("tsk_{}", Uuid::new_v4().simple()),
        workspace_key: normalize_workspace_key(workspace_path),
        workspace_path: workspace_path.trim().to_string(),
        from_app: normalize_app_id(from_app),
        target_app: target,
        title: title.trim().to_string(),
        instructions: instructions.trim().to_string(),
        artifact_ids,
        handoff_id: handoff_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        priority: priority
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("normal")
            .to_ascii_lowercase(),
        status: "pending".to_string(),
        claimed_by_app: None,
        result_summary: None,
        modified_files: Vec::new(),
        created_at: now,
        updated_at: now,
    };
    let artifacts_json = serde_json::to_string(&task.artifact_ids).map_err(|err| err.to_string())?;
    conn.execute(
        "INSERT INTO mesh_tasks (
            id, workspace_key, workspace_path, from_app, target_app, title, instructions,
            artifact_ids_json, handoff_id, priority, status, claimed_by_app, result_summary,
            modified_files_json, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, '[]', ?14, ?15)",
        params![
            task.id,
            task.workspace_key,
            task.workspace_path,
            task.from_app,
            task.target_app,
            task.title,
            task.instructions,
            artifacts_json,
            task.handoff_id,
            task.priority,
            task.status,
            task.claimed_by_app,
            task.result_summary,
            task.created_at,
            task.updated_at,
        ],
    )
    .map_err(|err| err.to_string())?;
    Ok(task)
}

pub fn poll_tasks(
    workspace_path: Option<&str>,
    target_app: Option<&str>,
    status: Option<&str>,
) -> Result<Vec<MeshTask>, String> {
    poll_tasks_in(&open()?, workspace_path, target_app, status)
}

pub(crate) fn poll_tasks_in(
    conn: &Connection,
    workspace_path: Option<&str>,
    target_app: Option<&str>,
    status: Option<&str>,
) -> Result<Vec<MeshTask>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, workspace_key, workspace_path, from_app, target_app, title, instructions,
                    artifact_ids_json, handoff_id, priority, status, claimed_by_app, result_summary,
                    modified_files_json, created_at, updated_at
             FROM mesh_tasks
             ORDER BY created_at DESC
             LIMIT 200",
        )
        .map_err(|err| err.to_string())?;
    let ws_key = workspace_path
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(normalize_workspace_key);
    let target_filter = target_app
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(normalize_app_id);
    let status_filter = status
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase());

    let rows = stmt
        .query_map([], row_to_task)
        .map_err(|err| err.to_string())?;
    let mut items = Vec::new();
    for row in rows {
        let task = row.map_err(|err| err.to_string())?;
        if let Some(ref k) = ws_key {
            if task.workspace_key != *k {
                continue;
            }
        }
        if let Some(ref tf) = target_filter {
            if task.target_app != "any" && task.target_app != *tf {
                continue;
            }
        }
        if let Some(ref sf) = status_filter {
            if task.status != *sf {
                continue;
            }
        }
        items.push(task);
    }
    Ok(items)
}

pub fn update_task(
    task_id: &str,
    agent_app: &str,
    status: &str,
    result_summary: Option<&str>,
    modified_files: Vec<String>,
) -> Result<MeshTask, String> {
    let conn = open()?;
    let task = update_task_in(&conn, task_id, agent_app, status, result_summary, modified_files)?;
    emit_mesh_updated("task");
    Ok(task)
}

pub(crate) fn update_task_in(
    conn: &Connection,
    task_id: &str,
    agent_app: &str,
    status: &str,
    result_summary: Option<&str>,
    modified_files: Vec<String>,
) -> Result<MeshTask, String> {
    let status_clean = match status.trim().to_ascii_lowercase().as_str() {
        "pending" | "claimed" | "in_progress" | "completed" | "failed" => {
            status.trim().to_ascii_lowercase()
        }
        other => return Err(format!("INVALID_TASK_STATUS: {other}")),
    };
    let app = normalize_app_id(agent_app);
    let now = Utc::now().timestamp_millis();
    let files_json = serde_json::to_string(&modified_files).map_err(|err| err.to_string())?;

    let updated = conn
        .execute(
            "UPDATE mesh_tasks
             SET status = ?2,
                 claimed_by_app = COALESCE(?3, claimed_by_app),
                 result_summary = COALESCE(?4, result_summary),
                 modified_files_json = CASE WHEN ?5 = '[]' THEN modified_files_json ELSE ?5 END,
                 updated_at = ?6
             WHERE id = ?1",
            params![
                task_id.trim(),
                status_clean,
                if app.is_empty() { None } else { Some(app) },
                result_summary.map(str::trim).filter(|s| !s.is_empty()),
                files_json,
                now,
            ],
        )
        .map_err(|err| err.to_string())?;
    if updated == 0 {
        return Err(format!("MESH_TASK_NOT_FOUND: {task_id}"));
    }
    conn.query_row(
        "SELECT id, workspace_key, workspace_path, from_app, target_app, title, instructions,
                artifact_ids_json, handoff_id, priority, status, claimed_by_app, result_summary,
                modified_files_json, created_at, updated_at
         FROM mesh_tasks
         WHERE id = ?1",
        [task_id.trim()],
        row_to_task,
    )
    .map_err(|err| err.to_string())
}

pub fn delete_task(task_id: &str) -> Result<bool, String> {
    let conn = open()?;
    let deleted = conn
        .execute("DELETE FROM mesh_tasks WHERE id = ?1", [task_id])
        .map_err(|err| err.to_string())?;
    if deleted > 0 {
        emit_mesh_updated("task");
    }
    Ok(deleted > 0)
}

fn cleanup_expired_locks_in(conn: &Connection, now: i64) -> Result<(), String> {
    conn.execute("DELETE FROM mesh_file_locks WHERE expires_at <= ?1", [now])
        .map_err(|err| err.to_string())?;
    Ok(())
}

pub fn lock_files(
    workspace_path: &str,
    owner_app: &str,
    owner_role: &str,
    paths: Vec<String>,
    ttl_minutes: Option<u64>,
) -> Result<LockFilesResult, String> {
    let conn = open()?;
    let res = lock_files_in(&conn, workspace_path, owner_app, owner_role, paths, ttl_minutes)?;
    emit_mesh_updated("lock");
    Ok(res)
}

pub(crate) fn lock_files_in(
    conn: &Connection,
    workspace_path: &str,
    owner_app: &str,
    owner_role: &str,
    paths: Vec<String>,
    ttl_minutes: Option<u64>,
) -> Result<LockFilesResult, String> {
    let now = Utc::now().timestamp_millis();
    cleanup_expired_locks_in(conn, now)?;
    let key = normalize_workspace_key(workspace_path);
    let app = normalize_app_id(owner_app);
    let role = if owner_role.trim().is_empty() {
        "worker".to_string()
    } else {
        owner_role.trim().to_string()
    };
    let ttl_ms = (ttl_minutes.unwrap_or(30).clamp(1, 240) * 60 * 1000) as i64;
    let expires_at = now + ttl_ms;

    let mut granted = Vec::new();
    let mut conflicts = Vec::new();

    for raw_path in paths {
        let file_path = raw_path.trim().replace('\\', "/");
        if file_path.is_empty() {
            continue;
        }
        let existing: Option<MeshFileLock> = conn
            .query_row(
                "SELECT workspace_key, workspace_path, file_path, owner_app, owner_role, acquired_at, expires_at
                 FROM mesh_file_locks
                 WHERE workspace_key = ?1 AND file_path = ?2",
                params![key, file_path],
                |row| {
                    Ok(MeshFileLock {
                        workspace_key: row.get(0)?,
                        workspace_path: row.get(1)?,
                        file_path: row.get(2)?,
                        owner_app: row.get(3)?,
                        owner_role: row.get(4)?,
                        acquired_at: row.get(5)?,
                        expires_at: row.get(6)?,
                    })
                },
            )
            .optional()
            .map_err(|err| err.to_string())?;

        if let Some(lock) = existing {
            if lock.owner_app != app {
                conflicts.push(lock);
                continue;
            }
        }

        conn.execute(
            "INSERT INTO mesh_file_locks (
                workspace_key, workspace_path, file_path, owner_app, owner_role, acquired_at, expires_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(workspace_key, file_path) DO UPDATE SET
                owner_app = excluded.owner_app,
                owner_role = excluded.owner_role,
                acquired_at = excluded.acquired_at,
                expires_at = excluded.expires_at",
            params![
                key,
                workspace_path.trim(),
                file_path,
                app,
                role,
                now,
                expires_at
            ],
        )
        .map_err(|err| err.to_string())?;
        granted.push(file_path);
    }

    Ok(LockFilesResult { granted, conflicts })
}

pub fn release_files(
    workspace_path: &str,
    owner_app: &str,
    paths: Option<Vec<String>>,
) -> Result<usize, String> {
    let conn = open()?;
    let released = release_files_in(&conn, workspace_path, owner_app, paths)?;
    if released > 0 {
        emit_mesh_updated("lock");
    }
    Ok(released)
}

pub(crate) fn release_files_in(
    conn: &Connection,
    workspace_path: &str,
    owner_app: &str,
    paths: Option<Vec<String>>,
) -> Result<usize, String> {
    let key = normalize_workspace_key(workspace_path);
    let app = normalize_app_id(owner_app);
    let mut released = 0usize;
    if let Some(list) = paths {
        for raw in list {
            let file_path = raw.trim().replace('\\', "/");
            if file_path.is_empty() {
                continue;
            }
            released += conn
                .execute(
                    "DELETE FROM mesh_file_locks WHERE workspace_key = ?1 AND owner_app = ?2 AND file_path = ?3",
                    params![key, app, file_path],
                )
                .map_err(|err| err.to_string())?;
        }
    } else {
        released = conn
            .execute(
                "DELETE FROM mesh_file_locks WHERE workspace_key = ?1 AND owner_app = ?2",
                params![key, app],
            )
            .map_err(|err| err.to_string())?;
    }
    Ok(released)
}

pub fn force_release_lock(workspace_key_or_path: &str, file_path: &str) -> Result<bool, String> {
    let conn = open()?;
    let key = normalize_workspace_key(workspace_key_or_path);
    let normalized_file = file_path.trim().replace('\\', "/");
    let deleted = conn
        .execute(
            "DELETE FROM mesh_file_locks WHERE workspace_key = ?1 AND file_path = ?2",
            params![key, normalized_file],
        )
        .map_err(|err| err.to_string())?;
    if deleted > 0 {
        emit_mesh_updated("lock");
    }
    Ok(deleted > 0)
}

pub fn list_file_locks(workspace_path: Option<&str>) -> Result<Vec<MeshFileLock>, String> {
    list_file_locks_in(&open()?, workspace_path)
}

pub(crate) fn list_file_locks_in(
    conn: &Connection,
    workspace_path: Option<&str>,
) -> Result<Vec<MeshFileLock>, String> {
    let now = Utc::now().timestamp_millis();
    cleanup_expired_locks_in(conn, now)?;
    let mut items = Vec::new();
    if let Some(ws) = workspace_path.filter(|s| !s.trim().is_empty()) {
        let key = normalize_workspace_key(ws);
        let mut stmt = conn
            .prepare(
                "SELECT workspace_key, workspace_path, file_path, owner_app, owner_role, acquired_at, expires_at
                 FROM mesh_file_locks
                 WHERE workspace_key = ?1
                 ORDER BY acquired_at DESC",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map([key], |row| {
                Ok(MeshFileLock {
                    workspace_key: row.get(0)?,
                    workspace_path: row.get(1)?,
                    file_path: row.get(2)?,
                    owner_app: row.get(3)?,
                    owner_role: row.get(4)?,
                    acquired_at: row.get(5)?,
                    expires_at: row.get(6)?,
                })
            })
            .map_err(|err| err.to_string())?;
        for row in rows {
            items.push(row.map_err(|err| err.to_string())?);
        }
    } else {
        let mut stmt = conn
            .prepare(
                "SELECT workspace_key, workspace_path, file_path, owner_app, owner_role, acquired_at, expires_at
                 FROM mesh_file_locks
                 ORDER BY acquired_at DESC
                 LIMIT 100",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(MeshFileLock {
                    workspace_key: row.get(0)?,
                    workspace_path: row.get(1)?,
                    file_path: row.get(2)?,
                    owner_app: row.get(3)?,
                    owner_role: row.get(4)?,
                    acquired_at: row.get(5)?,
                    expires_at: row.get(6)?,
                })
            })
            .map_err(|err| err.to_string())?;
        for row in rows {
            items.push(row.map_err(|err| err.to_string())?);
        }
    }
    Ok(items)
}

pub fn send_note(
    workspace_path: &str,
    from_app: &str,
    to_app: &str,
    message: &str,
    thread_id: Option<&str>,
) -> Result<MeshNote, String> {
    let conn = open()?;
    let note = send_note_in(&conn, workspace_path, from_app, to_app, message, thread_id)?;
    emit_mesh_updated("note");
    Ok(note)
}

pub(crate) fn send_note_in(
    conn: &Connection,
    workspace_path: &str,
    from_app: &str,
    to_app: &str,
    message: &str,
    thread_id: Option<&str>,
) -> Result<MeshNote, String> {
    let note = MeshNote {
        id: format!("msg_{}", Uuid::new_v4().simple()),
        workspace_key: normalize_workspace_key(workspace_path),
        workspace_path: workspace_path.trim().to_string(),
        from_app: normalize_app_id(from_app),
        to_app: if to_app.trim().is_empty() {
            "all".to_string()
        } else {
            normalize_app_id(to_app)
        },
        thread_id: thread_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned),
        body: message.trim().to_string(),
        read_at: None,
        created_at: Utc::now().timestamp_millis(),
    };
    conn.execute(
        "INSERT INTO mesh_notes (id, workspace_key, workspace_path, from_app, to_app, thread_id, body, read_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8)",
        params![
            note.id,
            note.workspace_key,
            note.workspace_path,
            note.from_app,
            note.to_app,
            note.thread_id,
            note.body,
            note.created_at,
        ],
    )
    .map_err(|err| err.to_string())?;
    Ok(note)
}

pub fn read_notes(
    workspace_path: &str,
    recipient_app: &str,
    unread_only: bool,
) -> Result<Vec<MeshNote>, String> {
    let conn = open()?;
    read_notes_in(&conn, workspace_path, recipient_app, unread_only)
}

pub(crate) fn read_notes_in(
    conn: &Connection,
    workspace_path: &str,
    recipient_app: &str,
    unread_only: bool,
) -> Result<Vec<MeshNote>, String> {
    let key = normalize_workspace_key(workspace_path);
    let recipient = normalize_app_id(recipient_app);
    let sql = if unread_only {
        "SELECT id, workspace_key, workspace_path, from_app, to_app, thread_id, body, read_at, created_at
         FROM mesh_notes
         WHERE workspace_key = ?1 AND (to_app = ?2 OR to_app = 'all') AND read_at IS NULL
         ORDER BY created_at ASC
         LIMIT 50"
    } else {
        "SELECT id, workspace_key, workspace_path, from_app, to_app, thread_id, body, read_at, created_at
         FROM mesh_notes
         WHERE workspace_key = ?1 AND (to_app = ?2 OR to_app = 'all')
         ORDER BY created_at DESC
         LIMIT 50"
    };
    let mut stmt = conn.prepare(sql).map_err(|err| err.to_string())?;
    let rows = stmt
        .query_map(params![key, recipient], |row| {
            Ok(MeshNote {
                id: row.get(0)?,
                workspace_key: row.get(1)?,
                workspace_path: row.get(2)?,
                from_app: row.get(3)?,
                to_app: row.get(4)?,
                thread_id: row.get(5)?,
                body: row.get(6)?,
                read_at: row.get(7)?,
                created_at: row.get(8)?,
            })
        })
        .map_err(|err| err.to_string())?;

    let mut notes = Vec::new();
    for row in rows {
        notes.push(row.map_err(|err| err.to_string())?);
    }

    if unread_only && !notes.is_empty() {
        let now = Utc::now().timestamp_millis();
        for note in &notes {
            let _ = conn.execute(
                "UPDATE mesh_notes SET read_at = ?2 WHERE id = ?1 AND read_at IS NULL",
                params![note.id, now],
            );
        }
    }
    Ok(notes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_db() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_connection_at(&dir.path().join("mesh.sqlite")).unwrap();
        (dir, conn)
    }

    #[test]
    fn normalizes_workspace_paths_consistently() {
        let a = normalize_workspace_key(r"C:\Users\Dev\Project1\");
        let b = normalize_workspace_key("file:///c:/Users/Dev/Project1");
        #[cfg(windows)]
        assert_eq!(a, b);
        #[cfg(not(windows))]
        assert_eq!(a.to_ascii_lowercase(), b.to_ascii_lowercase());
    }

    #[test]
    fn snapshot_artifact_task_and_lock_lifecycle_work_end_to_end() {
        let (_dir, conn) = test_db();
        let ws = r"C:\Work\DemoApp";

        let snap = HandoffSnapshot {
            id: "snap_001".to_string(),
            workspace_key: normalize_workspace_key(ws),
            workspace_path: ws.to_string(),
            source_app: "antigravity".to_string(),
            source_session_id: Some("conv-123".to_string()),
            trigger_reason: "context_threshold".to_string(),
            source_context_tokens: 164_000,
            source_context_limit: 200_000,
            source_context_percent: 82.0,
            compressed_tokens_est: 650,
            compression_mode: "local_only".to_string(),
            goal: "Implement OAuth refresh".to_string(),
            completed_work: vec!["Added token store".to_string()],
            key_findings: "Use PKCE".to_string(),
            next_steps: vec!["Wire retry middleware".to_string()],
            active_files: vec!["src/auth.rs".to_string()],
            git_branch: Some("main".to_string()),
            git_status_summary: "M src/auth.rs".to_string(),
            markdown_capsule: "# Handoff".to_string(),
            status: "pending".to_string(),
            claimed_by_app: None,
            claimed_at: None,
            created_at: Utc::now().timestamp_millis(),
        };
        insert_snapshot_in(&conn, &snap).unwrap();

        let pending = check_pending_for_workspace_in(&conn, ws, Some("claude")).unwrap();
        assert!(pending.has_pending_handoff);
        assert_eq!(pending.latest_pending_snapshot.unwrap().id, "snap_001");

        let claimed = claim_snapshot_in(&conn, "snap_001", "claude").unwrap();
        assert_eq!(claimed.status, "claimed");
        assert_eq!(claimed.claimed_by_app.as_deref(), Some("claude"));

        let pending_after = check_pending_for_workspace_in(&conn, ws, Some("claude")).unwrap();
        assert!(!pending_after.has_pending_handoff);

        let art = publish_artifact_in(
            &conn,
            ws,
            "codex",
            "analysis",
            "Auth architecture scan",
            "Found 3 modules",
            vec!["src/auth.rs".to_string()],
        )
        .unwrap();
        assert_eq!(get_artifact_in(&conn, &art.id).unwrap().unwrap().title, "Auth architecture scan");

        let task = delegate_task_in(
            &conn,
            ws,
            "codex",
            "antigravity",
            "Build UI form",
            "Use Auth architecture scan",
            vec![art.id.clone()],
            Some("snap_001".to_string()),
            Some("high"),
        )
        .unwrap();
        let polled = poll_tasks_in(&conn, Some(ws), Some("antigravity"), Some("pending")).unwrap();
        assert_eq!(polled.len(), 1);
        assert_eq!(polled[0].id, task.id);

        let done = update_task_in(
            &conn,
            &task.id,
            "antigravity",
            "completed",
            Some("UI form implemented"),
            vec!["src/AuthForm.tsx".to_string()],
        )
        .unwrap();
        assert_eq!(done.status, "completed");
        assert_eq!(done.modified_files, vec!["src/AuthForm.tsx".to_string()]);

        let lock1 = lock_files_in(
            &conn,
            ws,
            "codex",
            "backend",
            vec!["src/auth.rs".to_string()],
            Some(15),
        )
        .unwrap();
        assert_eq!(lock1.granted.len(), 1);
        assert!(lock1.conflicts.is_empty());

        let lock2 = lock_files_in(
            &conn,
            ws,
            "claude",
            "reviewer",
            vec!["src/auth.rs".to_string(), "src/test.rs".to_string()],
            Some(15),
        )
        .unwrap();
        assert_eq!(lock2.granted, vec!["src/test.rs".to_string()]);
        assert_eq!(lock2.conflicts.len(), 1);
        assert_eq!(lock2.conflicts[0].owner_app, "codex");

        let released = release_files_in(&conn, ws, "codex", None).unwrap();
        assert_eq!(released, 1);
    }
}
