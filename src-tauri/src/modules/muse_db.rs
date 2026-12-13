//! SQLite WAL persistence store for the integrated Muse platform (schema v8 compatible).
//! Stores Accounts, Proxies, Jobs, Assets, Extend Chains, AI Employees (CAS Blobs SHA-256),
//! Tasks (V-0001..), API Keys (SHA-256 digest only), OAuth 2.1 state, and Settings.

use std::fs;
use std::path::PathBuf;
use std::time::Duration;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};

use crate::models::muse::{
    MuseAccount, MuseApiKeyRecord, MuseAsset, MuseEmployee, MuseEmployeeSnapshot, MuseEmployeeSwap,
    MuseEmployeeTask, MuseExtendChain, MuseGatewaySettings, MuseJob, MuseProxy, MuseQuota,
    MuseTaskTurn,
};
use crate::modules::account;

pub fn muse_root_dir() -> Result<PathBuf, String> {
    let dir = account::get_data_dir()?.join("muse");
    fs::create_dir_all(&dir).map_err(|e| format!("Không tạo được thư mục dữ liệu Muse: {e}"))?;
    Ok(dir)
}

pub fn muse_library_dir() -> Result<PathBuf, String> {
    let dir = muse_root_dir()?.join("library");
    fs::create_dir_all(&dir).map_err(|e| format!("Không tạo được thư mục thư viện Muse: {e}"))?;
    Ok(dir)
}

pub fn muse_profiles_dir() -> Result<PathBuf, String> {
    let dir = muse_root_dir()?.join("profiles");
    fs::create_dir_all(&dir).map_err(|e| format!("Không tạo được thư mục hồ sơ WebView Muse: {e}"))?;
    Ok(dir)
}

pub fn muse_employees_dir() -> Result<PathBuf, String> {
    let dir = muse_root_dir()?.join("employees");
    fs::create_dir_all(&dir).map_err(|e| format!("Không tạo được thư mục nhân viên Muse: {e}"))?;
    Ok(dir)
}

pub fn muse_db_path() -> Result<PathBuf, String> {
    Ok(muse_root_dir()?.join("muse.sqlite"))
}

pub fn open_db() -> Result<Connection, String> {
    let path = muse_db_path()?;
    let conn = Connection::open(&path)
        .map_err(|e| format!("Không mở được CSDL Muse `{}`: {e}", path.display()))?;
    conn.busy_timeout(Duration::from_secs(10))
        .map_err(|e| e.to_string())?;
    let _ = conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;",
    );
    migrate(&conn)?;
    Ok(conn)
}

fn migrate(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS muse_proxies (
            id TEXT PRIMARY KEY,
            label TEXT NOT NULL,
            scheme TEXT NOT NULL,
            host TEXT NOT NULL,
            port INTEGER NOT NULL,
            username TEXT,
            password_enc TEXT,
            health TEXT NOT NULL DEFAULT 'unknown',
            exit_ip_masked TEXT,
            country TEXT,
            latency_ms INTEGER,
            last_tested_at_ms INTEGER,
            last_error TEXT,
            created_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_accounts (
            id TEXT PRIMARY KEY,
            alias TEXT NOT NULL,
            alias_key TEXT NOT NULL UNIQUE,
            avatar INTEGER NOT NULL DEFAULT 0,
            state TEXT NOT NULL DEFAULT 'new',
            state_note TEXT,
            state_until_ms INTEGER,
            proxy_id TEXT,
            vm_id TEXT,
            endpoint_url TEXT,
            vm_state TEXT,
            http_health TEXT NOT NULL DEFAULT 'healthy',
            cookies_enc TEXT,
            quota_json TEXT NOT NULL DEFAULT '{}',
            today_count INTEGER NOT NULL DEFAULT 0,
            max_concurrent INTEGER NOT NULL DEFAULT 10,
            exec_mode TEXT NOT NULL DEFAULT 'auto',
            media_when_staffed INTEGER NOT NULL DEFAULT 0,
            tags_json TEXT NOT NULL DEFAULT '[]',
            last_active_at_ms INTEGER,
            created_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_jobs (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            prompt TEXT NOT NULL,
            status TEXT NOT NULL,
            account_id TEXT,
            conversation_id TEXT,
            muse_session_id TEXT,
            idempotency_key TEXT UNIQUE,
            batch_id TEXT,
            extend_chain_id TEXT,
            step_index INTEGER,
            response_text TEXT,
            error_message TEXT,
            asset_ids_json TEXT NOT NULL DEFAULT '[]',
            reference_paths_json TEXT NOT NULL DEFAULT '[]',
            created_at_ms INTEGER NOT NULL,
            started_at_ms INTEGER,
            finished_at_ms INTEGER
        );
        CREATE TABLE IF NOT EXISTS muse_assets (
            id TEXT PRIMARY KEY,
            job_id TEXT NOT NULL,
            account_id TEXT,
            conversation_id TEXT,
            extend_chain_id TEXT,
            kind TEXT NOT NULL,
            filename TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            local_path TEXT NOT NULL,
            size_bytes INTEGER NOT NULL DEFAULT 0,
            favorite INTEGER NOT NULL DEFAULT 0,
            created_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_extend_chains (
            id TEXT PRIMARY KEY,
            source_asset_id TEXT NOT NULL,
            bound_account_id TEXT NOT NULL,
            conversation_id TEXT NOT NULL,
            mode TEXT NOT NULL,
            directive TEXT,
            target_steps INTEGER NOT NULL,
            completed_steps INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL,
            asset_ids_json TEXT NOT NULL DEFAULT '[]',
            last_error TEXT,
            created_at_ms INTEGER NOT NULL,
            updated_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_employees (
            id TEXT PRIMARY KEY,
            handle TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT '',
            account_id TEXT UNIQUE,
            auto_swap INTEGER NOT NULL DEFAULT 0,
            last_synced_at_ms INTEGER,
            created_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_employee_files (
            employee_id TEXT NOT NULL,
            path TEXT NOT NULL,
            sha256 TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            readonly_config INTEGER NOT NULL DEFAULT 0,
            updated_at_ms INTEGER NOT NULL,
            PRIMARY KEY (employee_id, path)
        );
        CREATE TABLE IF NOT EXISTS muse_employee_snapshots (
            id TEXT PRIMARY KEY,
            employee_id TEXT NOT NULL,
            kind TEXT NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            manifest_json TEXT NOT NULL,
            files_count INTEGER NOT NULL DEFAULT 0,
            total_bytes INTEGER NOT NULL DEFAULT 0,
            created_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_employee_swaps (
            id TEXT PRIMARY KEY,
            employee_id TEXT NOT NULL,
            from_account_id TEXT,
            to_account_id TEXT NOT NULL,
            mode TEXT NOT NULL,
            status TEXT NOT NULL,
            current_step INTEGER NOT NULL DEFAULT 1,
            step_label TEXT NOT NULL DEFAULT '',
            target_backup_snapshot_id TEXT,
            files_written INTEGER NOT NULL DEFAULT 0,
            files_deleted INTEGER NOT NULL DEFAULT 0,
            error_message TEXT,
            created_at_ms INTEGER NOT NULL,
            finished_at_ms INTEGER
        );
        CREATE TABLE IF NOT EXISTS muse_employee_tasks (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT NOT NULL UNIQUE,
            employee_id TEXT NOT NULL,
            title TEXT NOT NULL,
            status TEXT NOT NULL,
            account_id TEXT,
            muse_session_id TEXT,
            carried INTEGER NOT NULL DEFAULT 0,
            last_reply TEXT,
            last_error TEXT,
            created_at_ms INTEGER NOT NULL,
            updated_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_employee_task_turns (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_code TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            asset_ids_json TEXT NOT NULL DEFAULT '[]',
            created_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_api_keys (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            key_prefix TEXT NOT NULL,
            key_sha256 TEXT NOT NULL UNIQUE,
            scope TEXT NOT NULL,
            revoked INTEGER NOT NULL DEFAULT 0,
            last_used_at_ms INTEGER,
            created_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_oauth_clients (
            client_id TEXT PRIMARY KEY,
            client_name TEXT NOT NULL,
            redirect_uris_json TEXT NOT NULL,
            created_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_oauth_codes (
            code_sha256 TEXT PRIMARY KEY,
            client_id TEXT NOT NULL,
            redirect_uri TEXT NOT NULL,
            code_challenge TEXT NOT NULL,
            scope TEXT NOT NULL,
            expires_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_oauth_tokens (
            token_sha256 TEXT PRIMARY KEY,
            client_id TEXT NOT NULL,
            scope TEXT NOT NULL,
            kind TEXT NOT NULL,
            revoked INTEGER NOT NULL DEFAULT 0,
            expires_at_ms INTEGER NOT NULL,
            created_at_ms INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS muse_settings (
            k TEXT PRIMARY KEY,
            v TEXT NOT NULL
        );",
    )
    .map_err(|e| format!("Migration CSDL Muse thất bại: {e}"))?;
    let _ = conn.execute("ALTER TABLE muse_jobs ADD COLUMN batch_name TEXT", []);
    let _ = conn.execute("ALTER TABLE muse_assets ADD COLUMN duration_ms INTEGER", []);
    Ok(())
}

pub fn load_gateway_settings(conn: &Connection) -> MuseGatewaySettings {
    let default_lib = muse_library_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let raw: Option<String> = conn
        .query_row(
            "SELECT v FROM muse_settings WHERE k = 'gateway'",
            [],
            |r| r.get(0),
        )
        .optional()
        .unwrap_or(None);
    if let Some(s) = raw {
        if let Ok(mut parsed) = serde_json::from_str::<MuseGatewaySettings>(&s) {
            if parsed.library_dir.trim().is_empty() {
                parsed.library_dir = default_lib;
            }
            return parsed;
        }
    }
    MuseGatewaySettings {
        enabled: false,
        port: 47821,
        access_mode: "local".to_string(),
        global_concurrency: 40,
        per_account_concurrency: 10,
        extend_max_steps: 6,
        library_dir: default_lib,
        ingress_provider: "none".to_string(),
    }
}

pub fn save_gateway_settings(conn: &Connection, settings: &MuseGatewaySettings) -> Result<(), String> {
    let s = serde_json::to_string(settings).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO muse_settings(k, v) VALUES ('gateway', ?1)
         ON CONFLICT(k) DO UPDATE SET v = excluded.v",
        params![s],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_proxies(conn: &Connection) -> Result<Vec<MuseProxy>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, label, scheme, host, port, username, password_enc, health, exit_ip_masked, country, latency_ms, last_tested_at_ms, last_error, created_at_ms
             FROM muse_proxies ORDER BY created_at_ms DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            let pwd: Option<String> = r.get(6)?;
            Ok(MuseProxy {
                id: r.get(0)?,
                label: r.get(1)?,
                scheme: r.get(2)?,
                host: r.get(3)?,
                port: r.get::<_, i64>(4)? as u16,
                username: r.get(5)?,
                has_auth: pwd.is_some_and(|s| !s.is_empty()),
                health: r.get(7)?,
                exit_ip_masked: r.get(8)?,
                country: r.get(9)?,
                latency_ms: r.get::<_, Option<i64>>(10)?.map(|v| v as u64),
                last_tested_at_ms: r.get(11)?,
                last_error: r.get(12)?,
                created_at_ms: r.get(13)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn list_accounts(conn: &Connection) -> Result<Vec<MuseAccount>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT a.id, a.alias, a.avatar, a.state, a.state_note, a.state_until_ms, a.proxy_id,
                    a.vm_id, a.endpoint_url, a.vm_state, a.http_health, a.cookies_enc, a.quota_json,
                    a.today_count, a.max_concurrent, a.exec_mode, a.media_when_staffed, a.tags_json,
                    a.last_active_at_ms, a.created_at_ms, e.id,
                    (SELECT COUNT(*) FROM muse_jobs j WHERE j.account_id = a.id AND j.status = 'running')
             FROM muse_accounts a
             LEFT JOIN muse_employees e ON e.account_id = a.id
             ORDER BY a.created_at_ms DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            let cookies: Option<String> = r.get(11)?;
            let q_json: String = r.get(12)?;
            let mut quota: MuseQuota = serde_json::from_str(&q_json).unwrap_or_default();
            quota.tier = Some(quota.compute_tier());
            let tags_json: String = r.get(17)?;
            let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
            Ok(MuseAccount {
                id: r.get(0)?,
                alias: r.get(1)?,
                avatar: r.get::<_, i64>(2)? as u8,
                state: r.get(3)?,
                state_note: r.get(4)?,
                state_until_ms: r.get(5)?,
                proxy_id: r.get(6)?,
                vm_id: r.get(7)?,
                endpoint_url: r.get(8)?,
                vm_state: r.get(9)?,
                http_health: r.get(10)?,
                has_cookies: cookies.is_some_and(|s| !s.trim().is_empty()),
                quota,
                today_count: r.get::<_, i64>(13)? as u32,
                max_concurrent: r.get::<_, i64>(14)? as u32,
                running_jobs: r.get::<_, i64>(21)? as u32,
                exec_mode: r.get(15)?,
                media_when_staffed: r.get::<_, i64>(16)? != 0,
                employee_id: r.get(20)?,
                tags,
                last_active_at_ms: r.get(18)?,
                created_at_ms: r.get(19)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn list_jobs(conn: &Connection, limit: usize) -> Result<Vec<MuseJob>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT j.id, j.kind, j.prompt, j.status, j.account_id, a.alias, j.conversation_id,
                    j.muse_session_id, j.idempotency_key, j.batch_id, j.batch_name, j.extend_chain_id, j.step_index,
                    j.response_text, j.error_message, j.asset_ids_json, j.reference_paths_json,
                    j.created_at_ms, j.started_at_ms, j.finished_at_ms
             FROM muse_jobs j
             LEFT JOIN muse_accounts a ON a.id = j.account_id
             ORDER BY j.created_at_ms DESC LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![limit as i64], |r| {
            let asset_ids_raw: String = r.get(15)?;
            let ref_paths_raw: String = r.get(16)?;
            Ok(MuseJob {
                id: r.get(0)?,
                kind: r.get(1)?,
                prompt: r.get(2)?,
                status: r.get(3)?,
                account_id: r.get(4)?,
                account_alias: r.get(5)?,
                conversation_id: r.get(6)?,
                muse_session_id: r.get(7)?,
                idempotency_key: r.get(8)?,
                batch_id: r.get(9)?,
                batch_name: r.get(10)?,
                extend_chain_id: r.get(11)?,
                step_index: r.get::<_, Option<i64>>(12)?.map(|v| v as u32),
                response_text: r.get(13)?,
                error_message: r.get(14)?,
                asset_ids: serde_json::from_str(&asset_ids_raw).unwrap_or_default(),
                reference_paths: serde_json::from_str(&ref_paths_raw).unwrap_or_default(),
                created_at_ms: r.get(17)?,
                started_at_ms: r.get(18)?,
                finished_at_ms: r.get(19)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn list_assets(conn: &Connection, limit: usize) -> Result<Vec<MuseAsset>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, job_id, account_id, conversation_id, extend_chain_id, kind, filename, mime_type, local_path, size_bytes, duration_ms, favorite, created_at_ms
             FROM muse_assets ORDER BY created_at_ms DESC LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![limit as i64], |r| {
            let local_path: String = r.get(8)?;
            let missing = !std::path::Path::new(&local_path).is_file();
            Ok(MuseAsset {
                id: r.get(0)?,
                job_id: r.get(1)?,
                account_id: r.get(2)?,
                conversation_id: r.get(3)?,
                extend_chain_id: r.get(4)?,
                kind: r.get(5)?,
                filename: r.get(6)?,
                mime_type: r.get(7)?,
                local_path,
                size_bytes: r.get::<_, i64>(9)? as u64,
                duration_ms: r.get::<_, Option<i64>>(10)?.map(|v| v as u64),
                missing,
                favorite: r.get::<_, i64>(11)? != 0,
                created_at_ms: r.get(12)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn list_extend_chains(conn: &Connection) -> Result<Vec<MuseExtendChain>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, source_asset_id, bound_account_id, conversation_id, mode, directive, target_steps, completed_steps, status, asset_ids_json, last_error, created_at_ms, updated_at_ms
             FROM muse_extend_chains ORDER BY updated_at_ms DESC LIMIT 80",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            let assets_raw: String = r.get(9)?;
            Ok(MuseExtendChain {
                id: r.get(0)?,
                source_asset_id: r.get(1)?,
                bound_account_id: r.get(2)?,
                conversation_id: r.get(3)?,
                mode: r.get(4)?,
                directive: r.get(5)?,
                target_steps: r.get::<_, i64>(6)? as u32,
                completed_steps: r.get::<_, i64>(7)? as u32,
                status: r.get(8)?,
                asset_ids: serde_json::from_str(&assets_raw).unwrap_or_default(),
                last_error: r.get(10)?,
                created_at_ms: r.get(11)?,
                updated_at_ms: r.get(12)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn list_employees(conn: &Connection) -> Result<Vec<MuseEmployee>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT e.id, e.handle, e.name, e.role, e.account_id, a.alias, e.auto_swap, e.last_synced_at_ms, e.created_at_ms,
                    (SELECT COUNT(*) FROM muse_employee_files f WHERE f.employee_id = e.id),
                    (SELECT COUNT(*) FROM muse_employee_snapshots s WHERE s.employee_id = e.id)
             FROM muse_employees e
             LEFT JOIN muse_accounts a ON a.id = e.account_id
             ORDER BY e.created_at_ms DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(MuseEmployee {
                id: r.get(0)?,
                handle: r.get(1)?,
                name: r.get(2)?,
                role: r.get(3)?,
                account_id: r.get(4)?,
                account_alias: r.get(5)?,
                auto_swap: r.get::<_, i64>(6)? != 0,
                last_synced_at_ms: r.get(7)?,
                created_at_ms: r.get(8)?,
                files_count: r.get::<_, i64>(9)? as usize,
                snapshots_count: r.get::<_, i64>(10)? as usize,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn list_employee_tasks(conn: &Connection, limit: usize) -> Result<Vec<MuseEmployeeTask>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT t.code, t.employee_id, e.handle, t.title, t.status, t.account_id, t.muse_session_id,
                    t.carried, t.last_reply, t.last_error, t.created_at_ms, t.updated_at_ms,
                    (SELECT COUNT(*) FROM muse_employee_task_turns tr WHERE tr.task_code = t.code)
             FROM muse_employee_tasks t
             LEFT JOIN muse_employees e ON e.id = t.employee_id
             ORDER BY t.seq DESC LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![limit as i64], |r| {
            Ok(MuseEmployeeTask {
                code: r.get(0)?,
                employee_id: r.get(1)?,
                employee_handle: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                title: r.get(3)?,
                status: r.get(4)?,
                account_id: r.get(5)?,
                muse_session_id: r.get(6)?,
                carried: r.get::<_, i64>(7)? != 0,
                last_reply: r.get(8)?,
                last_error: r.get(9)?,
                created_at_ms: r.get(10)?,
                updated_at_ms: r.get(11)?,
                turns_count: r.get::<_, i64>(12)? as usize,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn list_task_turns(conn: &Connection, task_code: &str) -> Result<Vec<MuseTaskTurn>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, task_code, role, content, asset_ids_json, created_at_ms
             FROM muse_employee_task_turns WHERE task_code = ?1 ORDER BY id ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![task_code], |r| {
            let assets_raw: String = r.get(4)?;
            Ok(MuseTaskTurn {
                id: r.get(0)?,
                task_code: r.get(1)?,
                role: r.get(2)?,
                content: r.get(3)?,
                asset_ids: serde_json::from_str(&assets_raw).unwrap_or_default(),
                created_at_ms: r.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn list_employee_snapshots(conn: &Connection, employee_id: &str) -> Result<Vec<MuseEmployeeSnapshot>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, employee_id, kind, note, files_count, total_bytes, created_at_ms
             FROM muse_employee_snapshots WHERE employee_id = ?1 ORDER BY created_at_ms DESC LIMIT 30",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![employee_id], |r| {
            Ok(MuseEmployeeSnapshot {
                id: r.get(0)?,
                employee_id: r.get(1)?,
                kind: r.get(2)?,
                note: r.get(3)?,
                files_count: r.get::<_, i64>(4)? as usize,
                total_bytes: r.get::<_, i64>(5)? as u64,
                created_at_ms: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn list_employee_swaps(conn: &Connection, employee_id: &str) -> Result<Vec<MuseEmployeeSwap>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, employee_id, from_account_id, to_account_id, mode, status, current_step, step_label, target_backup_snapshot_id, files_written, files_deleted, error_message, created_at_ms, finished_at_ms
             FROM muse_employee_swaps WHERE employee_id = ?1 ORDER BY created_at_ms DESC LIMIT 20",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![employee_id], |r| {
            Ok(MuseEmployeeSwap {
                id: r.get(0)?,
                employee_id: r.get(1)?,
                from_account_id: r.get(2)?,
                to_account_id: r.get(3)?,
                mode: r.get(4)?,
                status: r.get(5)?,
                current_step: r.get::<_, i64>(6)? as u8,
                step_label: r.get(7)?,
                target_backup_snapshot_id: r.get(8)?,
                files_written: r.get::<_, i64>(9)? as usize,
                files_deleted: r.get::<_, i64>(10)? as usize,
                error_message: r.get(11)?,
                created_at_ms: r.get(12)?,
                finished_at_ms: r.get(13)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn list_api_keys(conn: &Connection) -> Result<Vec<MuseApiKeyRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, key_prefix, scope, revoked, last_used_at_ms, created_at_ms
             FROM muse_api_keys ORDER BY created_at_ms DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(MuseApiKeyRecord {
                id: r.get(0)?,
                name: r.get(1)?,
                key_prefix: r.get(2)?,
                scope: r.get(3)?,
                revoked: r.get::<_, i64>(4)? != 0,
                last_used_at_ms: r.get(5)?,
                created_at_ms: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn now_ms() -> i64 {
    Utc::now().timestamp_millis()
}
