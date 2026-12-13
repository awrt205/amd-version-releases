//! Muse AI Workforce (Employees) — Two-Layer Scope Enforcement, CAS Blobs (SHA-256),
//! 30-Snapshot Retention, Clean ZIP Export/Import (No Cookies), Safe 7-Step Account Swap
//! (Merge/Clean + Retry + Undo + AutoSwap), and V-0001 Task Management.
//! Ported from `muse4ai` (MIT License).

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::models::muse::{
    MuseEmployee, MuseEmployeeFile, MuseEmployeeSnapshot, MuseEmployeeSwap, MuseEmployeeTask,
    MuseTaskTurn,
};
use crate::modules::muse_account::load_account_credentials;
use crate::modules::muse_db::{self, now_ms};
use crate::modules::muse_gateway::client::MuseDirectTunnel;

pub const HOME_FILES: &[&str] = &[
    "IDENTITY.md",
    "SOUL.md",
    "MEMORY.md",
    "USER.md",
    "AGENTS.md",
    "TOOLS.md",
    "HEARTBEAT.md",
    "PROACTIVE_PREFERENCES.md",
];
pub const READONLY_CONFIG_FILES: &[&str] = &["config/skills.yaml", "config/home.yaml"];
pub const MAX_FILE_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_PROFILE_FILES: usize = 2_000;
pub const MAX_PROFILE_TOTAL_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_SNAPSHOTS: usize = 30;

fn sha256_hex(bytes: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(bytes);
    let d = h.finalize();
    let mut s = String::with_capacity(64);
    for b in d {
        use std::fmt::Write;
        let _ = write!(&mut s, "{:02x}", b);
    }
    s
}

/// Two-layer scope validator (matches `muse4ai/desktop/src/shared/employee/scope.ts`).
pub fn validate_profile_path(raw: &str) -> Result<(String, bool), String> {
    let norm = raw.trim().replace('\\', "/");
    if norm.is_empty()
        || norm.starts_with('/')
        || norm.contains("..")
        || norm.contains('\0')
        || norm.contains(':')
    {
        return Err(format!("Đường dẫn hồ sơ không hợp lệ: `{raw}`"));
    }
    if HOME_FILES.contains(&norm.as_str()) {
        return Ok((norm, false));
    }
    if READONLY_CONFIG_FILES.contains(&norm.as_str()) {
        return Ok((norm, true));
    }
    if norm.starts_with("memory/") || norm.starts_with("workspace/custom-skills/") {
        return Ok((norm, false));
    }
    Err(format!(
        "Đường dẫn `{norm}` nằm ngoài phạm vi hồ sơ nhân viên (chỉ cho phép 8 tệp Home, memory/**, workspace/custom-skills/**)."
    ))
}

pub fn is_deletable_profile_path(norm: &str) -> bool {
    norm.starts_with("memory/") || norm.starts_with("workspace/custom-skills/")
}

fn blobs_dir(employee_id: &str) -> Result<PathBuf, String> {
    let dir = muse_db::muse_employees_dir()?.join(employee_id).join("blobs");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub fn put_cas_blob(employee_id: &str, bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > MAX_FILE_BYTES {
        return Err(format!("Tệp vượt quá giới hạn {} MiB.", MAX_FILE_BYTES / (1024 * 1024)));
    }
    let hash = sha256_hex(bytes);
    let path = blobs_dir(employee_id)?.join(&hash);
    if !path.is_file() {
        let tmp = path.with_extension("tmp");
        fs::write(&tmp, bytes).map_err(|e| format!("Ghi CAS blob thất bại: {e}"))?;
        let _ = fs::rename(&tmp, &path).or_else(|_| fs::write(&path, bytes));
    }
    Ok(hash)
}

pub fn read_cas_blob(employee_id: &str, hash: &str) -> Result<Vec<u8>, String> {
    if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Mã băm CAS SHA-256 không hợp lệ.".to_string());
    }
    let path = blobs_dir(employee_id)?.join(hash);
    let bytes = fs::read(&path).map_err(|e| format!("Không đọc được CAS blob `{hash}`: {e}"))?;
    if sha256_hex(&bytes) != hash {
        return Err(format!("CAS blob `{hash}` bị hỏng (SHA-256 không khớp)!"));
    }
    Ok(bytes)
}

fn normalize_handle(raw: &str) -> Result<String, String> {
    let stripped = raw.trim().trim_start_matches('@').to_ascii_lowercase();
    if stripped.is_empty()
        || stripped.len() > 32
        || !stripped
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("Handle nhân viên phải từ 1–32 ký tự (a-z, 0-9, -, _).".to_string());
    }
    Ok(format!("@{stripped}"))
}

pub fn create_employee(
    handle: String,
    name: String,
    role: String,
    account_id: Option<String>,
    auto_swap: bool,
) -> Result<MuseEmployee, String> {
    let clean_handle = normalize_handle(&handle)?;
    let clean_name = if name.trim().is_empty() {
        clean_handle.trim_start_matches('@').to_string()
    } else {
        name.trim().to_string()
    };
    let id = format!("memp_{}", Uuid::new_v4().simple());
    let now = now_ms();
    let conn = muse_db::open_db()?;
    conn.execute(
        "INSERT INTO muse_employees(id, handle, name, role, account_id, auto_swap, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            id,
            clean_handle,
            clean_name,
            role.trim(),
            account_id.filter(|s| !s.trim().is_empty()),
            i64::from(auto_swap),
            now
        ],
    )
    .map_err(|e| format!("Tạo nhân viên Muse thất bại (trùng handle hoặc tài khoản đã có nhân viên?): {e}"))?;

    // Seed initial IDENTITY.md & SOUL.md in CAS
    let identity = format!("# {clean_name} ({clean_handle})\nRole: {}\n", role.trim());
    let soul = format!("# SOUL\nNhân viên AI {clean_name} được quản lý bởi AMD+ V2.0.\n");
    let _ = write_employee_file(&id, "IDENTITY.md", identity.as_bytes(), None);
    let _ = write_employee_file(&id, "SOUL.md", soul.as_bytes(), None);
    let _ = create_snapshot(&id, "manual", "Khởi tạo hồ sơ ban đầu");

    muse_db::list_employees(&conn)?
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| "Không đọc lại được nhân viên vừa tạo".to_string())
}

pub fn delete_employee(employee_id: &str) -> Result<bool, String> {
    let conn = muse_db::open_db()?;
    let _ = conn.execute("DELETE FROM muse_employee_files WHERE employee_id=?1", params![employee_id]);
    let _ = conn.execute("DELETE FROM muse_employee_snapshots WHERE employee_id=?1", params![employee_id]);
    let _ = conn.execute("DELETE FROM muse_employee_swaps WHERE employee_id=?1", params![employee_id]);
    let n = conn
        .execute("DELETE FROM muse_employees WHERE id=?1", params![employee_id])
        .map_err(|e| e.to_string())?;
    if let Ok(dir) = muse_db::muse_employees_dir() {
        let _ = fs::remove_dir_all(dir.join(employee_id));
    }
    Ok(n > 0)
}

pub fn list_employee_files(employee_id: &str) -> Result<Vec<MuseEmployeeFile>, String> {
    let conn = muse_db::open_db()?;
    let mut stmt = conn
        .prepare(
            "SELECT path, sha256, size_bytes, readonly_config, updated_at_ms
             FROM muse_employee_files WHERE employee_id=?1 ORDER BY path ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![employee_id], |r| {
            Ok(MuseEmployeeFile {
                path: r.get(0)?,
                sha256: r.get(1)?,
                size_bytes: r.get::<_, i64>(2)? as usize,
                readonly_config: r.get::<_, i64>(3)? != 0,
                updated_at_ms: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn read_employee_file_text(employee_id: &str, raw_path: &str) -> Result<(String, String), String> {
    let (norm, _) = validate_profile_path(raw_path)?;
    let conn = muse_db::open_db()?;
    let hash: Option<String> = conn
        .query_row(
            "SELECT sha256 FROM muse_employee_files WHERE employee_id=?1 AND path=?2",
            params![employee_id, norm],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let hash = hash.ok_or_else(|| format!("Tệp `{norm}` chưa tồn tại trong hồ sơ nhân viên."))?;
    let bytes = read_cas_blob(employee_id, &hash)?;
    Ok((String::from_utf8_lossy(&bytes).into_owned(), hash))
}

pub fn write_employee_file(
    employee_id: &str,
    raw_path: &str,
    bytes: &[u8],
    expected_base_sha256: Option<&str>,
) -> Result<MuseEmployeeFile, String> {
    let (norm, readonly_cfg) = validate_profile_path(raw_path)?;
    if readonly_cfg {
        return Err(format!("Tệp `{norm}` thuộc cấu hình chỉ-đọc (không được ghi đè)."));
    }
    let conn = muse_db::open_db()?;
    if let Some(base) = expected_base_sha256.filter(|s| !s.trim().is_empty()) {
        let current: Option<String> = conn
            .query_row(
                "SELECT sha256 FROM muse_employee_files WHERE employee_id=?1 AND path=?2",
                params![employee_id, norm],
                |r| r.get(0),
            )
            .optional()
            .unwrap_or(None);
        if let Some(cur) = current {
            if cur != base {
                return Err("CONFLICT: Tệp hồ sơ đã được sửa đổi bởi tiến trình khác (baseSha256 không khớp).".to_string());
            }
        }
    }

    let hash = put_cas_blob(employee_id, bytes)?;
    let now = now_ms();
    conn.execute(
        "INSERT INTO muse_employee_files(employee_id, path, sha256, size_bytes, readonly_config, updated_at_ms)
         VALUES (?1, ?2, ?3, ?4, 0, ?5)
         ON CONFLICT(employee_id, path) DO UPDATE SET
           sha256 = excluded.sha256,
           size_bytes = excluded.size_bytes,
           updated_at_ms = excluded.updated_at_ms",
        params![employee_id, norm, hash, bytes.len() as i64, now],
    )
    .map_err(|e| e.to_string())?;

    Ok(MuseEmployeeFile {
        path: norm,
        sha256: hash,
        size_bytes: bytes.len(),
        updated_at_ms: now,
        readonly_config: false,
    })
}

pub fn create_snapshot(
    employee_id: &str,
    kind: &str,
    note: &str,
) -> Result<MuseEmployeeSnapshot, String> {
    let files = list_employee_files(employee_id)?;
    let mut manifest: BTreeMap<String, String> = BTreeMap::new();
    let mut total_bytes = 0u64;
    for f in &files {
        manifest.insert(f.path.clone(), f.sha256.clone());
        total_bytes = total_bytes.saturating_add(f.size_bytes as u64);
    }
    let snap_id = format!("msnap_{}", Uuid::new_v4().simple());
    let now = now_ms();
    let conn = muse_db::open_db()?;
    conn.execute(
        "INSERT INTO muse_employee_snapshots(id, employee_id, kind, note, manifest_json, files_count, total_bytes, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            snap_id,
            employee_id,
            kind,
            note,
            serde_json::to_string(&manifest).unwrap_or_else(|_| "{}".to_string()),
            files.len() as i64,
            total_bytes as i64,
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    // Enforce 30-snapshot retention cap
    let _ = conn.execute(
        "DELETE FROM muse_employee_snapshots
         WHERE employee_id = ?1 AND id NOT IN (
           SELECT id FROM muse_employee_snapshots WHERE employee_id = ?1 ORDER BY created_at_ms DESC LIMIT ?2
         )",
        params![employee_id, MAX_SNAPSHOTS as i64],
    );

    Ok(MuseEmployeeSnapshot {
        id: snap_id,
        employee_id: employee_id.to_string(),
        kind: kind.to_string(),
        note: note.to_string(),
        files_count: files.len(),
        total_bytes,
        created_at_ms: now,
    })
}

pub fn restore_snapshot(employee_id: &str, snapshot_id: &str) -> Result<usize, String> {
    let conn = muse_db::open_db()?;
    let manifest_raw: Option<String> = conn
        .query_row(
            "SELECT manifest_json FROM muse_employee_snapshots WHERE id=?1 AND employee_id=?2",
            params![snapshot_id, employee_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let manifest_raw = manifest_raw.ok_or_else(|| "Không tìm thấy snapshot để khôi phục.".to_string())?;
    let manifest: BTreeMap<String, String> =
        serde_json::from_str(&manifest_raw).map_err(|e| e.to_string())?;

    let _ = create_snapshot(employee_id, "pre_restore", &format!("Trước khi khôi phục {snapshot_id}"));
    let _ = conn.execute("DELETE FROM muse_employee_files WHERE employee_id=?1", params![employee_id]);
    let now = now_ms();
    let mut restored = 0usize;
    for (path, hash) in manifest {
        let bytes = read_cas_blob(employee_id, &hash)?;
        let readonly_cfg = READONLY_CONFIG_FILES.contains(&path.as_str());
        conn.execute(
            "INSERT INTO muse_employee_files(employee_id, path, sha256, size_bytes, readonly_config, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![employee_id, path, hash, bytes.len() as i64, i64::from(readonly_cfg), now],
        )
        .map_err(|e| e.to_string())?;
        restored += 1;
    }
    Ok(restored)
}

/// Pure swap plan diff (writes + optional clean deletions; never deletes HOME_FILES or config).
#[derive(Debug, Clone)]
pub struct SwapPlan {
    pub to_write: Vec<(String, String)>, // (path, sha256)
    pub to_delete: Vec<String>,
}

pub fn compute_swap_plan(
    source_manifest: &BTreeMap<String, String>,
    target_manifest: &BTreeMap<String, String>,
    mode: &str,
) -> SwapPlan {
    let mut to_write = Vec::new();
    for (path, hash) in source_manifest {
        if READONLY_CONFIG_FILES.contains(&path.as_str()) {
            continue;
        }
        if target_manifest.get(path) != Some(hash) {
            to_write.push((path.clone(), hash.clone()));
        }
    }
    let mut to_delete = Vec::new();
    if mode == "clean" {
        for path in target_manifest.keys() {
            if !source_manifest.contains_key(path) && is_deletable_profile_path(path) {
                to_delete.push(path.clone());
            }
        }
    }
    SwapPlan { to_write, to_delete }
}

async fn pull_remote_profile(
    tunnel: &mut MuseDirectTunnel,
    employee_id: &str,
) -> Result<BTreeMap<String, String>, String> {
    let mut manifest = BTreeMap::new();
    let mut total_bytes = 0usize;
    for &hf in HOME_FILES {
        if let Ok(bytes) = tunnel.fs_raw_get(hf).await {
            total_bytes = total_bytes.saturating_add(bytes.len());
            if total_bytes > MAX_PROFILE_TOTAL_BYTES {
                break;
            }
            let h = put_cas_blob(employee_id, &bytes)?;
            manifest.insert(hf.to_string(), h);
        }
    }
    for &cfg in READONLY_CONFIG_FILES {
        if let Ok(bytes) = tunnel.fs_raw_get(cfg).await {
            let h = put_cas_blob(employee_id, &bytes)?;
            manifest.insert(cfg.to_string(), h);
        }
    }
    for dir in ["memory", "workspace/custom-skills"] {
        if let Ok(list_val) = tunnel.fs_list(dir).await {
            if let Some(entries) = list_val
                .get("entries")
                .or_else(|| list_val.get("files"))
                .and_then(Value::as_array)
            {
                for ent in entries.iter().take(MAX_PROFILE_FILES) {
                    let is_dir = ent.get("is_dir").and_then(Value::as_bool).unwrap_or(false);
                    if is_dir {
                        continue;
                    }
                    let Some(name) = ent.get("path").or_else(|| ent.get("name")).and_then(Value::as_str) else {
                        continue;
                    };
                    let full = if name.starts_with(dir) {
                        name.to_string()
                    } else {
                        format!("{dir}/{name}")
                    };
                    if let Ok((norm, _)) = validate_profile_path(&full) {
                        if let Ok(bytes) = tunnel.fs_raw_get(&norm).await {
                            let h = put_cas_blob(employee_id, &bytes)?;
                            manifest.insert(norm, h);
                        }
                    }
                }
            }
        }
    }
    Ok(manifest)
}

/// Executes the safe 7-Step Account Swap (Backup Old -> Backup Target -> Plan Diff -> Chunked Write ->
/// Read-Back SHA-256 Verify -> Rebind Employee -> Record Swap History with Undo support).
pub async fn run_seven_step_swap(
    employee_id: &str,
    to_account_id: &str,
    mode: &str,
) -> Result<MuseEmployeeSwap, String> {
    let clean_mode = if mode == "clean" { "clean" } else { "merge" };
    let conn = muse_db::open_db()?;
    let emp = muse_db::list_employees(&conn)?
        .into_iter()
        .find(|e| e.id == employee_id)
        .ok_or_else(|| "Không tìm thấy nhân viên Muse.".to_string())?;
    let from_account_id = emp.account_id.clone();

    let swap_id = format!("mswap_{}", Uuid::new_v4().simple());
    let now = now_ms();
    conn.execute(
        "INSERT INTO muse_employee_swaps(id, employee_id, from_account_id, to_account_id, mode, status, current_step, step_label, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, 'running', 1, 'Bước 1/7: Sao lưu tài khoản nguồn', ?6)",
        params![swap_id, employee_id, from_account_id, to_account_id, clean_mode, now],
    )
    .map_err(|e| e.to_string())?;

    let update_step = |step: u8, label: &str| {
        if let Ok(c) = muse_db::open_db() {
            let _ = c.execute(
                "UPDATE muse_employee_swaps SET current_step=?1, step_label=?2 WHERE id=?3",
                params![step as i64, label, swap_id],
            );
        }
    };

    let fail_swap = |err: &str| -> Result<MuseEmployeeSwap, String> {
        if let Ok(c) = muse_db::open_db() {
            let _ = c.execute(
                "UPDATE muse_employee_swaps SET status='failed', error_message=?1, finished_at_ms=?2 WHERE id=?3",
                params![err, now_ms(), swap_id],
            );
        }
        Err(err.to_string())
    };

    // Step 1: Backup source account (if reachable) into local CAS; else use local employee files
    let mut source_manifest: BTreeMap<String, String> = list_employee_files(employee_id)?
        .into_iter()
        .map(|f| (f.path, f.sha256))
        .collect();
    if let Some(ref old_acc) = from_account_id {
        if let Ok((ck, px)) = load_account_credentials(old_acc) {
            if let Ok((mut t, _)) = MuseDirectTunnel::connect(&ck, px.as_deref(), true).await {
                if let Ok(pulled) = pull_remote_profile(&mut t, employee_id).await {
                    if !pulled.is_empty() {
                        source_manifest = pulled;
                        let _ = create_snapshot(employee_id, "sync", "Sao lưu bước 1 trước khi chuyển tài khoản");
                    }
                }
            }
        }
    }

    // Step 2: Connect target account & backup target (`account_backup` for Undo)
    update_step(2, "Bước 2/7: Sao lưu tài khoản đích (phục vụ Hoàn tác)");
    let (target_cookies, target_proxy) = match load_account_credentials(to_account_id) {
        Ok(c) => c,
        Err(e) => return fail_swap(&e),
    };
    let mut target_tunnel = match MuseDirectTunnel::connect(&target_cookies, target_proxy.as_deref(), true).await {
        Ok((t, _)) => t,
        Err(e) => return fail_swap(&format!("Không kết nối được tài khoản đích: {e}")),
    };
    let target_manifest = pull_remote_profile(&mut target_tunnel, employee_id)
        .await
        .unwrap_or_default();
    let backup_snap_id = format!("msnap_{}", Uuid::new_v4().simple());
    if let Ok(c) = muse_db::open_db() {
        let _ = c.execute(
            "INSERT INTO muse_employee_snapshots(id, employee_id, kind, note, manifest_json, files_count, total_bytes, created_at_ms)
             VALUES (?1, ?2, 'account_backup', ?3, ?4, ?5, 0, ?6)",
            params![
                backup_snap_id,
                employee_id,
                format!("Backup tài khoản đích {to_account_id}"),
                serde_json::to_string(&target_manifest).unwrap_or_else(|_| "{}".to_string()),
                target_manifest.len() as i64,
                now_ms()
            ],
        );
        let _ = c.execute(
            "UPDATE muse_employee_swaps SET target_backup_snapshot_id=?1 WHERE id=?2",
            params![backup_snap_id, swap_id],
        );
    }

    // Step 3: Compute deterministic SHA-256 diff plan
    update_step(3, "Bước 3/7: Lập kế hoạch đồng bộ SHA-256");
    let plan = compute_swap_plan(&source_manifest, &target_manifest, clean_mode);

    // Step 4: Chunked write (<=256 KiB)
    update_step(4, &format!("Bước 4/7: Ghi {} tệp hồ sơ sang tài khoản đích", plan.to_write.len()));
    let mut written_hashes: HashMap<String, String> = HashMap::new();
    for (path, hash) in &plan.to_write {
        let bytes = match read_cas_blob(employee_id, hash) {
            Ok(b) => b,
            Err(e) => return fail_swap(&e),
        };
        if let Err(e) = target_tunnel.fs_write_chunked(path, &bytes).await {
            return fail_swap(&format!("Lỗi ghi `{path}`: {e}"));
        }
        written_hashes.insert(path.clone(), hash.clone());
    }

    // Step 5: Read-back SHA-256 verification (never blindly trust write OK)
    update_step(5, "Bước 5/7: Đọc lại và xác minh SHA-256 từng tệp");
    for (path, expected_hash) in &written_hashes {
        let got = match target_tunnel.fs_raw_get(path).await {
            Ok(b) => b,
            Err(e) => return fail_swap(&format!("Xác minh đọc lại `{path}` thất bại: {e}")),
        };
        if sha256_hex(&got) != *expected_hash {
            return fail_swap(&format!("SHA-256 không khớp sau khi ghi `{path}`!"));
        }
    }
    // Delete excess files only AFTER write+verify succeeds (clean mode; never rmdir)
    for del_path in &plan.to_delete {
        let _ = target_tunnel.fs_delete(del_path).await;
    }

    // Step 6: Rebind employee to target account
    update_step(6, "Bước 6/7: Gắn nhân viên vào tài khoản mới");
    let conn = muse_db::open_db()?;
    conn.execute(
        "UPDATE muse_employees SET account_id=?1, last_synced_at_ms=?2 WHERE id=?3",
        params![to_account_id, now_ms(), employee_id],
    )
    .map_err(|e| e.to_string())?;

    // Step 7: Finalize swap record
    conn.execute(
        "UPDATE muse_employee_swaps SET status='completed', current_step=7, step_label='Bước 7/7: Hoàn tất chuyển tài khoản an toàn', files_written=?1, files_deleted=?2, finished_at_ms=?3 WHERE id=?4",
        params![plan.to_write.len() as i64, plan.to_delete.len() as i64, now_ms(), swap_id],
    )
    .map_err(|e| e.to_string())?;

    muse_db::list_employee_swaps(&conn, employee_id)?
        .into_iter()
        .find(|s| s.id == swap_id)
        .ok_or_else(|| "Không đọc lại được lịch sử swap".to_string())
}

/// Exports an employee profile as a clean portable ZIP (manifest + CAS files, zero cookies/secrets).
pub fn export_employee_zip(employee_id: &str, dest_zip_path: &Path) -> Result<String, String> {
    let conn = muse_db::open_db()?;
    let emp = muse_db::list_employees(&conn)?
        .into_iter()
        .find(|e| e.id == employee_id)
        .ok_or_else(|| "Không tìm thấy nhân viên Muse.".to_string())?;
    let files = list_employee_files(employee_id)?;

    let file = fs::File::create(dest_zip_path).map_err(|e| format!("Tạo tệp ZIP thất bại: {e}"))?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    let manifest = json!({
        "format": "amdplus-muse-employee-v1",
        "handle": emp.handle,
        "name": emp.name,
        "role": emp.role,
        "exportedAtMs": now_ms(),
        "filesCount": files.len()
    });
    zip.start_file("manifest.json", opts).map_err(|e| e.to_string())?;
    zip.write_all(serde_json::to_string_pretty(&manifest).unwrap().as_bytes())
        .map_err(|e| e.to_string())?;

    for f in &files {
        let bytes = read_cas_blob(employee_id, &f.sha256)?;
        zip.start_file(format!("files/{}", f.path), opts)
            .map_err(|e| e.to_string())?;
        zip.write_all(&bytes).map_err(|e| e.to_string())?;
    }
    zip.finish().map_err(|e| e.to_string())?;
    Ok(dest_zip_path.to_string_lossy().to_string())
}

/// Imports an employee profile ZIP into AMD+ (validates every path against two-layer scope).
pub fn import_employee_zip(zip_path: &Path) -> Result<MuseEmployee, String> {
    let file = fs::File::open(zip_path).map_err(|e| format!("Không mở được tệp ZIP: {e}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("ZIP không hợp lệ: {e}"))?;

    let mut handle = format!("@imported_{}", &Uuid::new_v4().simple().to_string()[..6]);
    let mut name = "Imported Muse Employee".to_string();
    let mut role = String::new();
    if let Ok(mut mf) = archive.by_name("manifest.json") {
        let mut s = String::new();
        let _ = mf.read_to_string(&mut s);
        if let Ok(v) = serde_json::from_str::<Value>(&s) {
            if let Some(h) = v.get("handle").and_then(Value::as_str) {
                handle = h.to_string();
            }
            if let Some(n) = v.get("name").and_then(Value::as_str) {
                name = n.to_string();
            }
            if let Some(r) = v.get("role").and_then(Value::as_str) {
                role = r.to_string();
            }
        }
    }

    let emp = create_employee(handle, name, role, None, false)?;
    for idx in 0..archive.len() {
        let Ok(mut entry) = archive.by_index(idx) else {
            continue;
        };
        let norm_entry = entry.name().replace('\\', "/");
        let Some(rel) = norm_entry.strip_prefix("files/") else {
            continue;
        };
        if rel.is_empty() || norm_entry.ends_with('/') {
            continue;
        }
        let mut buf = Vec::new();
        if entry.read_to_end(&mut buf).is_ok() {
            let _ = write_employee_file(&emp.id, rel, &buf, None);
        }
    }
    let _ = create_snapshot(&emp.id, "import", "Nhập từ tệp ZIP");
    let conn = muse_db::open_db()?;
    muse_db::list_employees(&conn)?
        .into_iter()
        .find(|e| e.id == emp.id)
        .ok_or_else(|| "Không đọc lại được nhân viên vừa nhập".to_string())
}

/// Creates a sequential employee task (`V-0001`, `V-0002`...) and dispatches the first turn.
pub fn create_employee_task(
    employee_ref: &str,
    title: String,
    instructions: String,
) -> Result<MuseEmployeeTask, String> {
    let conn = muse_db::open_db()?;
    let emp = muse_db::list_employees(&conn)?
        .into_iter()
        .find(|e| e.id == employee_ref || e.handle.eq_ignore_ascii_case(employee_ref))
        .ok_or_else(|| format!("Không tìm thấy nhân viên `{employee_ref}`."))?;
    let next_seq: i64 = conn
        .query_row("SELECT COALESCE(MAX(seq), 0) + 1 FROM muse_employee_tasks", [], |r| r.get(0))
        .unwrap_or(1);
    let code = format!("V-{next_seq:04}");
    let now = now_ms();
    let muse_sid = Uuid::new_v4().to_string();

    conn.execute(
        "INSERT INTO muse_employee_tasks(code, employee_id, title, status, account_id, muse_session_id, carried, created_at_ms, updated_at_ms)
         VALUES (?1, ?2, ?3, 'queued', ?4, ?5, 0, ?6, ?6)",
        params![code, emp.id, title.trim(), emp.account_id, muse_sid, now],
    )
    .map_err(|e| format!("Tạo công việc nhân viên thất bại: {e}"))?;

    conn.execute(
        "INSERT INTO muse_employee_task_turns(task_code, role, content, created_at_ms) VALUES (?1, 'user', ?2, ?3)",
        params![code, instructions.trim(), now],
    )
    .map_err(|e| e.to_string())?;

    let task_code_clone = code.clone();
    tokio::spawn(async move {
        let _ = run_task_turn_worker(&task_code_clone).await;
    });

    muse_db::list_employee_tasks(&conn, 100)?
        .into_iter()
        .find(|t| t.code == code)
        .ok_or_else(|| "Không đọc lại được công việc vừa tạo".to_string())
}

/// Appends a follow-up reply to an existing task; sets `carried = true` automatically if employee swapped accounts.
pub fn reply_employee_task(task_code: &str, message: String) -> Result<MuseEmployeeTask, String> {
    let conn = muse_db::open_db()?;
    let task = muse_db::list_employee_tasks(&conn, 200)?
        .into_iter()
        .find(|t| t.code.eq_ignore_ascii_case(task_code))
        .ok_or_else(|| format!("Không tìm thấy công việc `{task_code}`."))?;
    let emp = muse_db::list_employees(&conn)?
        .into_iter()
        .find(|e| e.id == task.employee_id)
        .ok_or_else(|| "Không tìm thấy nhân viên sở hữu công việc.".to_string())?;

    let swapped = emp.account_id != task.account_id;
    let now = now_ms();
    conn.execute(
        "INSERT INTO muse_employee_task_turns(task_code, role, content, created_at_ms) VALUES (?1, 'user', ?2, ?3)",
        params![task.code, message.trim(), now],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE muse_employee_tasks SET status='queued', account_id=?1, carried=?2, updated_at_ms=?3 WHERE code=?4",
        params![emp.account_id, i64::from(task.carried || swapped), now, task.code],
    )
    .map_err(|e| e.to_string())?;

    let code_clone = task.code.clone();
    tokio::spawn(async move {
        let _ = run_task_turn_worker(&code_clone).await;
    });

    muse_db::list_employee_tasks(&conn, 100)?
        .into_iter()
        .find(|t| t.code == task.code)
        .ok_or_else(|| "Không đọc lại được công việc sau khi phản hồi".to_string())
}

async fn run_task_turn_worker(task_code: &str) -> Result<(), String> {
    let (account_id, muse_sid, carried, turns) = {
        let conn = muse_db::open_db()?;
        let t = muse_db::list_employee_tasks(&conn, 200)?
            .into_iter()
            .find(|x| x.code == task_code)
            .ok_or_else(|| "Không tìm thấy task".to_string())?;
        let acc_id = t
            .account_id
            .ok_or_else(|| "Nhân viên chưa được gắn tài khoản Muse.".to_string())?;
        let turns: Vec<MuseTaskTurn> = muse_db::list_task_turns(&conn, task_code)?;
        let _ = conn.execute(
            "UPDATE muse_employee_tasks SET status='running', updated_at_ms=?1 WHERE code=?2",
            params![now_ms(), task_code],
        );
        (
            acc_id,
            t.muse_session_id.unwrap_or_else(|| Uuid::new_v4().to_string()),
            t.carried,
            turns,
        )
    };

    let last_user = turns
        .iter()
        .rev()
        .find(|x| x.role == "user")
        .map(|x| x.content.clone())
        .unwrap_or_default();
    let prompt = if carried && turns.len() > 1 {
        let prev_summary: String = turns
            .iter()
            .rev()
            .skip(1)
            .take(3)
            .rev()
            .map(|t| format!("[{}]: {}", t.role, t.content))
            .collect::<Vec<_>>()
            .join("\n");
        format!("[Tiếp nối ngữ cảnh từ tài khoản trước]\n{prev_summary}\n\n[Yêu cầu mới]:\n{last_user}")
    } else {
        last_user
    };

    let (cookies, proxy_url) = match load_account_credentials(&account_id) {
        Ok(c) => c,
        Err(e) => {
            mark_task_failed(task_code, &e);
            return Err(e);
        }
    };

    let mut tunnel = match MuseDirectTunnel::connect(&cookies, proxy_url.as_deref(), true).await {
        Ok((t, _)) => t,
        Err(e) => {
            mark_task_failed(task_code, &e);
            return Err(e);
        }
    };

    match tunnel.chat_stream(&muse_sid, &prompt, 180).await {
        Ok(resp) => {
            let reply = String::from_utf8_lossy(&resp.body).into_owned();
            let conn = muse_db::open_db()?;
            let _ = conn.execute(
                "INSERT INTO muse_employee_task_turns(task_code, role, content, created_at_ms) VALUES (?1, 'assistant', ?2, ?3)",
                params![task_code, reply, now_ms()],
            );
            let _ = conn.execute(
                "UPDATE muse_employee_tasks SET status='completed', last_reply=?1, last_error=NULL, updated_at_ms=?2 WHERE code=?3",
                params![reply, now_ms(), task_code],
            );
        }
        Err(e) => mark_task_failed(task_code, &e),
    }
    Ok(())
}

fn mark_task_failed(task_code: &str, err: &str) {
    if let Ok(conn) = muse_db::open_db() {
        let _ = conn.execute(
            "UPDATE muse_employee_tasks SET status='failed', last_error=?1, updated_at_ms=?2 WHERE code=?3",
            params![err, now_ms(), task_code],
        );
    }
}
