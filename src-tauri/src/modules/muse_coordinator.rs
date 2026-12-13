//! Muse Studio Coordinator (Image / Video / Chat / Extend Chains / Batch / Local Media Library).
//! Implements Idempotency-Key deduplication, SendTurn Pacing (400-1200ms), Reconcile on ambiguous submit,
//! Circuit Breaker (protocol_mismatch >= 2 accounts), and ANOMALY_REPORTED immediate pause (no retry).

use std::collections::HashSet;
use std::path::PathBuf;
use std::time::Duration;

use rand::Rng;
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use uuid::Uuid;

use crate::models::muse::{MuseAsset, MuseExtendChain, MuseJob};
use crate::modules::muse_account::{
    is_circuit_breaker_open, load_account_credentials, pick_best_account_for_job,
    set_circuit_breaker_open,
};
use crate::modules::muse_db::{self, now_ms};
use crate::modules::muse_gateway::client::{normalize_workspace_path, MuseDirectTunnel};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncRemoteMediaResult {
    pub accounts_checked: usize,
    pub imported_count: usize,
    pub skipped_existing: usize,
    pub errors: Vec<String>,
}

fn format_prompt_for_kind(kind: &str, prompt: &str, has_refs: bool) -> String {
    let trimmed = prompt.trim();
    match kind {
        "image" => {
            if has_refs {
                format!("Edit the attached image: {trimmed}")
            } else {
                format!("Generate an image: {trimmed}")
            }
        }
        "video" => {
            if has_refs {
                format!("Animate the attached image into a video: {trimmed}")
            } else {
                format!("Generate a video: {trimmed}")
            }
        }
        "video_extend" => {
            if trimmed.is_empty() {
                "Extend the previous video seamlessly, continuing the motion and scene.".to_string()
            } else {
                format!("Extend the previous video: {trimmed}")
            }
        }
        _ => trimmed.to_string(),
    }
}

fn is_media_or_workspace_path(p: &str) -> bool {
    let trimmed = p.trim();
    if trimmed.is_empty() || trimmed.len() > 2000 {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    let has_ws = lower.contains("/workspace")
        || lower.starts_with("workspace/")
        || lower.starts_with("sandbox://")
        || lower.contains("/fs/raw/")
        || lower.contains("/media/raw/");
    if !has_ws {
        return false;
    }
    // Bỏ qua thư mục thuần không có tên tệp
    !trimmed.ends_with('/')
}

fn is_visual_media_ext(path: &str) -> bool {
    let clean = path.split('?').next().unwrap_or(path);
    let ext = clean.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "mp4" | "webm" | "mov" | "m4v"
    )
}

fn find_workspace_files_recursive(
    val: &Value,
    out: &mut Vec<String>,
    seen: &mut HashSet<String>,
    depth: usize,
) {
    if depth > 12 {
        return;
    }
    match val {
        Value::String(s) => {
            if is_media_or_workspace_path(s) && is_visual_media_ext(s) {
                let norm = normalize_workspace_path(s);
                if !norm.is_empty() && seen.insert(norm.clone()) {
                    out.push(norm);
                }
            }
        }
        Value::Array(arr) => {
            for item in arr {
                find_workspace_files_recursive(item, out, seen, depth + 1);
            }
        }
        Value::Object(map) => {
            for key in ["path", "file_path", "filePath", "url", "uri", "src"] {
                if let Some(Value::String(p)) = map.get(key) {
                    if is_media_or_workspace_path(p) {
                        let norm = normalize_workspace_path(p);
                        if !norm.is_empty() && seen.insert(norm.clone()) {
                            out.push(norm);
                        }
                    }
                }
            }
            for (_, v) in map {
                if v.is_object() || v.is_array() || v.is_string() {
                    find_workspace_files_recursive(v, out, seen, depth + 1);
                }
            }
        }
        _ => {}
    }
}

fn extract_ack_session_id(raw_bytes: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(raw_bytes);
    if let Ok(v) = serde_json::from_str::<Value>(text.trim()) {
        if let Some(sid) = v
            .get("session_id")
            .or_else(|| v.get("sessionId"))
            .or_else(|| v.pointer("/result/session_id"))
            .or_else(|| v.pointer("/payload/session_id"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return Some(sid.to_string());
        }
    }
    let mut last_sid: Option<String> = None;
    for line in text.lines() {
        let t = line.trim().strip_prefix("data:").map(str::trim).unwrap_or(line.trim());
        if let Ok(v) = serde_json::from_str::<Value>(t) {
            if let Some(sid) = v
                .get("session_id")
                .or_else(|| v.get("sessionId"))
                .or_else(|| v.pointer("/result/session_id"))
                .or_else(|| v.pointer("/payload/session_id"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                last_sid = Some(sid.to_string());
            }
        }
    }
    last_sid
}

/// Extracts assistant text and output file paths from Muse `/chat/stream` NDJSON/SSE response.
fn parse_muse_stream_output(raw_bytes: &[u8]) -> (String, Vec<String>, bool) {
    let text = String::from_utf8_lossy(raw_bytes);
    let mut reply_parts = Vec::new();
    let mut remote_files = Vec::new();
    let mut seen = HashSet::new();
    let mut anomaly = false;

    for line in text.lines() {
        let t = line
            .trim()
            .strip_prefix("data:")
            .map(str::trim)
            .unwrap_or(line.trim());
        if t.is_empty() || t == "[DONE]" {
            continue;
        }
        let lower = t.to_ascii_lowercase();
        if lower.contains("anomaly_reported") || lower.contains("unusual activity") {
            anomaly = true;
        }
        let Ok(val) = serde_json::from_str::<Value>(t) else {
            continue;
        };
        if let Some(delta) = val
            .pointer("/delta/text")
            .or_else(|| val.pointer("/message/text"))
            .or_else(|| val.get("display_text"))
            .or_else(|| val.get("text"))
            .and_then(Value::as_str)
        {
            if !delta.is_empty() {
                reply_parts.push(delta.to_string());
            }
        }
        find_workspace_files_recursive(&val, &mut remote_files, &mut seen, 0);
    }
    (reply_parts.join(""), remote_files, anomaly)
}

struct ParsedHistoryTurn {
    reply_text: String,
    files: Vec<String>,
    terminal: bool,
    failed_msg: Option<String>,
    anomaly: bool,
}

fn is_terminal_status(status: &str) -> bool {
    matches!(
        status.trim().to_ascii_lowercase().as_str(),
        "completed" | "failed" | "cancelled" | "canceled" | "error" | "done" | "finished"
    )
}

/// Phân tích chuẩn `GET /chat/history` (tương thích 100% cấu trúc `result.chat_events` của Muse).
fn parse_history_latest_turn(history: &Value) -> Option<ParsedHistoryTurn> {
    let events = history
        .pointer("/result/chat_events")
        .or_else(|| history.get("chat_events"))
        .and_then(Value::as_array)?;
    if events.is_empty() {
        return None;
    }

    // Tìm vị trí `message.user` cuối cùng để chỉ lấy dữ liệu của lượt hiện tại
    let mut start_idx = 0usize;
    for (idx, ev) in events.iter().enumerate() {
        let name = ev
            .get("event_name")
            .or_else(|| ev.get("event"))
            .and_then(Value::as_str)
            .unwrap_or("");
        if name == "message.user" {
            start_idx = idx;
        }
    }

    let mut answer_parts: Vec<String> = Vec::new();
    let mut commentary_parts: Vec<String> = Vec::new();
    let mut files: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut terminal = false;
    let mut failed_msg: Option<String> = None;
    let mut anomaly = false;

    for ev in &events[start_idx..] {
        let ev_str_lower = ev.to_string().to_ascii_lowercase();
        if ev_str_lower.contains("anomaly_reported") || ev_str_lower.contains("unusual activity") {
            anomaly = true;
        }
        let name = ev
            .get("event_name")
            .or_else(|| ev.get("event"))
            .and_then(Value::as_str)
            .unwrap_or("");

        // Tuyệt đối không lấy tệp đính kèm từ tin nhắn của user làm output
        if name == "message.user" {
            continue;
        }

        if name == "message.assistant" {
            let txt = ev
                .get("display_text")
                .or_else(|| ev.pointer("/payload/text"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            let kind = ev
                .pointer("/payload/metadata/message_kind")
                .or_else(|| ev.pointer("/metadata/message_kind"))
                .and_then(Value::as_str)
                .unwrap_or("");
            let ready = ev
                .get("display_text_ready")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let st = ev
                .pointer("/payload/status")
                .or_else(|| ev.get("status"))
                .and_then(Value::as_str)
                .unwrap_or("");

            if !txt.is_empty() {
                if kind == "commentary" {
                    commentary_parts.push(txt.to_string());
                } else {
                    answer_parts.push(txt.to_string());
                }
            }
            if kind != "commentary" && ready && is_terminal_status(st) {
                terminal = true;
            }
        } else if name == "task.status" {
            let st = ev
                .pointer("/payload/status")
                .or_else(|| ev.get("status"))
                .and_then(Value::as_str)
                .unwrap_or("");
            if is_terminal_status(st) {
                terminal = true;
                let low = st.to_ascii_lowercase();
                if low == "failed" || low == "error" {
                    let msg = ev
                        .pointer("/payload/error")
                        .or_else(|| ev.pointer("/payload/message"))
                        .and_then(Value::as_str)
                        .unwrap_or("Tác vụ trên Muse kết thúc với trạng thái lỗi.");
                    failed_msg = Some(msg.to_string());
                }
            }
        } else if name == "error" {
            terminal = true;
            let msg = ev
                .pointer("/error/message")
                .or_else(|| ev.pointer("/payload/error/message"))
                .or_else(|| ev.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("Máy chủ Muse trả lỗi khi xử lý.");
            failed_msg = Some(msg.to_string());
        }

        find_workspace_files_recursive(ev, &mut files, &mut seen, 0);
    }

    let reply_text = if !answer_parts.is_empty() {
        answer_parts.join("\n\n")
    } else {
        commentary_parts.join("\n\n")
    };

    Some(ParsedHistoryTurn {
        reply_text,
        files,
        terminal,
        failed_msg,
        anomaly,
    })
}

fn detect_media_kind_and_mime(orig_name: &str, bytes: &[u8]) -> (&'static str, String, String) {
    let ext_from_name = orig_name
        .rsplit('.')
        .next()
        .filter(|e| *e != orig_name && e.len() <= 5)
        .unwrap_or("")
        .to_ascii_lowercase();

    match ext_from_name.as_str() {
        "png" => return ("image", "image/png".to_string(), "png".to_string()),
        "jpg" | "jpeg" => return ("image", "image/jpeg".to_string(), "jpg".to_string()),
        "webp" => return ("image", "image/webp".to_string(), "webp".to_string()),
        "gif" => return ("image", "image/gif".to_string(), "gif".to_string()),
        "mp4" | "m4v" => return ("video", "video/mp4".to_string(), "mp4".to_string()),
        "webm" => return ("video", "video/webm".to_string(), "webm".to_string()),
        "mov" => return ("video", "video/quicktime".to_string(), "mov".to_string()),
        _ => {}
    }

    // Fallback nhận diện theo magic bytes nếu tên tệp không có đuôi chuẩn
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
        return ("image", "image/png".to_string(), "png".to_string());
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return ("image", "image/jpeg".to_string(), "jpg".to_string());
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return ("image", "image/webp".to_string(), "webp".to_string());
    }
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        return ("video", "video/mp4".to_string(), "mp4".to_string());
    }
    if bytes.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        return ("video", "video/webm".to_string(), "webm".to_string());
    }
    ("file", "application/octet-stream".to_string(), "bin".to_string())
}

fn save_downloaded_asset(
    lib_dir: &PathBuf,
    job_id: &str,
    account_id: &str,
    conv_id: &str,
    remote_path: &str,
    file_bytes: &[u8],
) -> Option<String> {
    if file_bytes.is_empty() {
        return None;
    }
    let orig_name_raw = remote_path
        .rsplit('/')
        .next()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("muse_output");
    let (asset_kind, mime, ext) = detect_media_kind_and_mime(orig_name_raw, file_bytes);
    let orig_name = if orig_name_raw.contains('.') {
        orig_name_raw.to_string()
    } else {
        format!("{orig_name_raw}.{ext}")
    };
    let safe_orig: String = orig_name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
        .collect();
    let asset_id = format!("masset_{}", Uuid::new_v4().simple());
    let local_name = format!("{asset_id}-{safe_orig}");
    let local_path: PathBuf = lib_dir.join(&local_name);
    if std::fs::write(&local_path, file_bytes).is_err() {
        return None;
    }
    if let Ok(conn) = muse_db::open_db() {
        let res = conn.execute(
            "INSERT INTO muse_assets(id, job_id, account_id, conversation_id, kind, filename, mime_type, local_path, size_bytes, created_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                asset_id,
                job_id,
                account_id,
                conv_id,
                asset_kind,
                safe_orig,
                mime,
                local_path.to_string_lossy().to_string(),
                file_bytes.len() as i64,
                now_ms()
            ],
        );
        if res.is_ok() {
            return Some(asset_id);
        }
    }
    None
}

async fn list_remote_media_dir(tunnel: &mut MuseDirectTunnel, dir: &str) -> Vec<(String, i64)> {
    let mut out = Vec::new();
    let Ok(val) = tunnel.fs_list(dir).await else {
        return out;
    };
    let entries = val
        .pointer("/result/entries")
        .or_else(|| val.get("entries"))
        .or_else(|| val.get("files"))
        .or_else(|| val.as_array().map(|_| &val))
        .and_then(Value::as_array);
    let Some(list) = entries else {
        return out;
    };
    let clean_dir = dir.trim_end_matches('/');
    for item in list {
        let name_or_path = item
            .get("path")
            .or_else(|| item.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        if name_or_path.is_empty() {
            continue;
        }
        let full = if name_or_path.starts_with('/') {
            name_or_path.to_string()
        } else {
            format!("{clean_dir}/{name_or_path}")
        };
        if !is_visual_media_ext(&full) {
            continue;
        }
        let mtime_ms = item
            .get("mtime_ms")
            .or_else(|| item.get("modified_at_ms"))
            .or_else(|| item.get("mtime"))
            .and_then(Value::as_i64)
            .map(|t| if t > 0 && t < 10_000_000_000 { t * 1000 } else { t })
            .unwrap_or(0);
        out.push((normalize_workspace_path(&full), mtime_ms));
    }
    out
}

/// Enqueues a single Studio Job (Image / Video / Chat) with Idempotency-Key protection and spawns execution.
pub fn submit_job(
    kind: String,
    prompt: String,
    account_id: Option<String>,
    conversation_id: Option<String>,
    idempotency_key: Option<String>,
    batch_id: Option<String>,
    reference_paths: Vec<String>,
) -> Result<MuseJob, String> {
    if is_circuit_breaker_open() {
        return Err("Circuit Breaker đang kích hoạt do lỗi giao thức Muse trên nhiều tài khoản. Hãy đặt lại mạch trước khi gửi thêm.".to_string());
    }
    let clean_prompt = prompt.trim().to_string();
    if clean_prompt.is_empty() && kind != "video_extend" {
        return Err("Prompt không được để trống.".to_string());
    }

    let conn = muse_db::open_db()?;
    if let Some(ref idem) = idempotency_key.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(existing_id) = conn
            .query_row(
                "SELECT id FROM muse_jobs WHERE idempotency_key = ?1",
                params![idem],
                |r| r.get::<_, String>(0),
            )
            .optional()
            .unwrap_or(None)
        {
            if let Some(job) = muse_db::list_jobs(&conn, 200)?
                .into_iter()
                .find(|j| j.id == existing_id)
            {
                return Ok(job);
            }
        }
    }

    let accounts = muse_db::list_accounts(&conn)?;
    let chosen = pick_best_account_for_job(&accounts, account_id.as_deref())
        .ok_or_else(|| "Không có tài khoản Muse nào sẵn sàng (đã đăng nhập, khỏe & còn slot).".to_string())?;

    let job_id = format!("mjob_{}", Uuid::new_v4().simple());
    let conv_id = conversation_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("mc_{}", Uuid::new_v4().simple()));
    let muse_sid = Uuid::new_v4().to_string();
    let now = now_ms();
    let refs_json = serde_json::to_string(&reference_paths).unwrap_or_else(|_| "[]".to_string());

    conn.execute(
        "INSERT INTO muse_jobs(id, kind, prompt, status, account_id, conversation_id, muse_session_id, idempotency_key, batch_id, reference_paths_json, created_at_ms)
         VALUES (?1, ?2, ?3, 'queued', ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            job_id,
            kind,
            clean_prompt,
            chosen.id,
            conv_id,
            muse_sid,
            idempotency_key.filter(|s| !s.trim().is_empty()),
            batch_id,
            refs_json,
            now
        ],
    )
    .map_err(|e| format!("Tạo job Muse thất bại: {e}"))?;

    let job = muse_db::list_jobs(&conn, 50)?
        .into_iter()
        .find(|j| j.id == job_id)
        .ok_or_else(|| "Không đọc lại được job vừa tạo".to_string())?;

    let spawn_job_id = job.id.clone();
    tokio::spawn(async move {
        let _ = execute_job_worker(&spawn_job_id).await;
    });

    Ok(job)
}

/// Submits a batch of prompts (one per line) sharing a `batch_id` and human-readable `batch_name`.
pub fn submit_batch_jobs(
    kind: String,
    prompts: Vec<String>,
    account_id: Option<String>,
    batch_name: Option<String>,
) -> Result<Vec<MuseJob>, String> {
    let batch_id = format!("mbatch_{}", Uuid::new_v4().simple());
    let clean_name = batch_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("Lô {}", chrono::Local::now().format("%H:%M %d/%m")));
    let mut created = Vec::new();
    for line in prompts {
        let p = line.trim();
        if p.is_empty() {
            continue;
        }
        match submit_job(
            kind.clone(),
            p.to_string(),
            account_id.clone(),
            None,
            None,
            Some(batch_id.clone()),
            Vec::new(),
        ) {
            Ok(mut j) => {
                if let Ok(conn) = muse_db::open_db() {
                    let _ = conn.execute(
                        "UPDATE muse_jobs SET batch_name=?1 WHERE id=?2",
                        params![clean_name, j.id],
                    );
                }
                j.batch_name = Some(clean_name.clone());
                created.push(j);
            }
            Err(err) => {
                if created.is_empty() {
                    return Err(err);
                }
                break;
            }
        }
    }
    Ok(created)
}

/// Starts a multi-step Video Extend Chain (1..=6 steps) pinned to the owning account & conversation.
pub fn start_extend_chain(
    source_asset_id: String,
    mode: String,
    directive: Option<String>,
    target_steps: u32,
) -> Result<MuseExtendChain, String> {
    let conn = muse_db::open_db()?;
    let asset = muse_db::list_assets(&conn, 500)?
        .into_iter()
        .find(|a| a.id == source_asset_id)
        .ok_or_else(|| "Không tìm thấy video nguồn trong Thư viện Muse.".to_string())?;
    let bound_account_id = asset
        .account_id
        .clone()
        .ok_or_else(|| "Video nguồn không có thông tin tài khoản sở hữu.".to_string())?;
    let conversation_id = asset
        .conversation_id
        .clone()
        .ok_or_else(|| "Video nguồn không có hội thoại gốc để kéo dài.".to_string())?;

    let steps = target_steps.clamp(1, 6);
    let chain_id = format!("mext_{}", Uuid::new_v4().simple());
    let now = now_ms();
    conn.execute(
        "INSERT INTO muse_extend_chains(id, source_asset_id, bound_account_id, conversation_id, mode, directive, target_steps, completed_steps, status, asset_ids_json, created_at_ms, updated_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, 'running', ?8, ?9, ?9)",
        params![
            chain_id,
            source_asset_id,
            bound_account_id,
            conversation_id,
            if mode == "directive" { "directive" } else { "auto" },
            directive,
            steps as i64,
            serde_json::to_string(&vec![asset.id]).unwrap_or_else(|_| "[]".to_string()),
            now
        ],
    )
    .map_err(|e| format!("Tạo chuỗi kéo dài video thất bại: {e}"))?;

    let chain_clone = chain_id.clone();
    tokio::spawn(async move {
        let _ = run_extend_chain_worker(&chain_clone).await;
    });

    muse_db::list_extend_chains(&conn)?
        .into_iter()
        .find(|c| c.id == chain_id)
        .ok_or_else(|| "Không đọc lại được chuỗi kéo dài vừa tạo".to_string())
}

async fn run_extend_chain_worker(chain_id: &str) -> Result<(), String> {
    let (bound_acc, conv_id, directive, target_steps) = {
        let conn = muse_db::open_db()?;
        let c = muse_db::list_extend_chains(&conn)?
            .into_iter()
            .find(|x| x.id == chain_id)
            .ok_or_else(|| "Không tìm thấy extend chain".to_string())?;
        (c.bound_account_id, c.conversation_id, c.directive.unwrap_or_default(), c.target_steps)
    };

    for step in 1..=target_steps {
        let job = submit_job(
            "video_extend".to_string(),
            directive.clone(),
            Some(bound_acc.clone()),
            Some(conv_id.clone()),
            None,
            None,
            Vec::new(),
        )?;
        let _ = execute_job_worker(&job.id).await;
        let conn = muse_db::open_db()?;
        let done_job = muse_db::list_jobs(&conn, 100)?
            .into_iter()
            .find(|j| j.id == job.id);
        match done_job {
            Some(j) if j.status == "completed" => {
                let mut cur = muse_db::list_extend_chains(&conn)?
                    .into_iter()
                    .find(|x| x.id == chain_id)
                    .map(|x| x.asset_ids)
                    .unwrap_or_default();
                for aid in j.asset_ids {
                    if !cur.contains(&aid) {
                        cur.push(aid);
                    }
                }
                let status = if step >= target_steps { "completed" } else { "running" };
                let _ = conn.execute(
                    "UPDATE muse_extend_chains SET completed_steps=?1, status=?2, asset_ids_json=?3, updated_at_ms=?4 WHERE id=?5",
                    params![step as i64, status, serde_json::to_string(&cur).unwrap_or_else(|_| "[]".to_string()), now_ms(), chain_id],
                );
            }
            other => {
                let err = other
                    .and_then(|j| j.error_message)
                    .unwrap_or_else(|| "Bước kéo dài video thất bại.".to_string());
                let _ = conn.execute(
                    "UPDATE muse_extend_chains SET status='failed', last_error=?1, updated_at_ms=?2 WHERE id=?3",
                    params![err, now_ms(), chain_id],
                );
                break;
            }
        }
    }
    Ok(())
}

/// Core async execution worker with SendTurn Pacing (400-1200ms), Direct Noise Tunnel,
/// media download into local Library, and ANOMALY_REPORTED circuit-safe handling.
pub async fn execute_job_worker(job_id: &str) -> Result<(), String> {
    let (kind, prompt, account_id, conv_id, muse_sid, has_refs) = {
        let conn = muse_db::open_db()?;
        let job = muse_db::list_jobs(&conn, 300)?
            .into_iter()
            .find(|j| j.id == job_id)
            .ok_or_else(|| "Không tìm thấy job".to_string())?;
        if job.status != "queued" {
            return Ok(());
        }
        let acc_id = job
            .account_id
            .ok_or_else(|| "Job chưa gắn tài khoản".to_string())?;
        let _ = conn.execute(
            "UPDATE muse_jobs SET status='running', started_at_ms=?1 WHERE id=?2",
            params![now_ms(), job_id],
        );
        (
            job.kind,
            job.prompt,
            acc_id,
            job.conversation_id.unwrap_or_default(),
            job.muse_session_id.unwrap_or_else(|| Uuid::new_v4().to_string()),
            !job.reference_paths.is_empty(),
        )
    };

    // SendTurn Pacing: randomized 400-1200ms jitter per turn to avoid burst flagging
    let jitter_ms = rand::thread_rng().gen_range(400..=1200);
    tokio::time::sleep(Duration::from_millis(jitter_ms)).await;

    let (cookies, proxy_url) = match load_account_credentials(&account_id) {
        Ok(c) => c,
        Err(err) => {
            mark_job_failed(job_id, &err);
            return Err(err);
        }
    };

    let formatted_prompt = format_prompt_for_kind(&kind, &prompt, has_refs);
    let mut tunnel = match MuseDirectTunnel::connect(&cookies, proxy_url.as_deref(), true).await {
        Ok((t, _sess)) => t,
        Err(err) => {
            if err.contains("protocol_mismatch") {
                set_circuit_breaker_open(true);
            }
            mark_job_failed(job_id, &err);
            return Err(err);
        }
    };

    let job_started_ms = now_ms();
    match tunnel.chat_stream(&muse_sid, &formatted_prompt, 180).await {
        Ok(resp) => {
            let actual_sid = extract_ack_session_id(&resp.body).unwrap_or_else(|| muse_sid.clone());
            if actual_sid != muse_sid {
                if let Ok(conn) = muse_db::open_db() {
                    let _ = conn.execute(
                        "UPDATE muse_jobs SET muse_session_id=?1 WHERE id=?2",
                        params![actual_sid, job_id],
                    );
                }
            }

            let (mut reply_text, mut remote_files, mut anomaly) = parse_muse_stream_output(&resp.body);
            let wants_media = matches!(kind.as_str(), "image" | "video" | "video_extend");

            // POST /chat/stream trên Muse chỉ trả về Ack; phải poll GET /chat/history cho tới khi lượt hoàn tất & xuất file
            let max_polls: u32 = if kind == "video" || kind == "video_extend" {
                130 // ~325 giây cho video
            } else {
                72 // ~180 giây cho ảnh & hỏi đáp
            };
            let mut terminal_grace = 0u32;
            let mut failed_msg: Option<String> = None;

            for poll_idx in 0..max_polls {
                if poll_idx > 0 {
                    tokio::time::sleep(Duration::from_millis(2500)).await;
                } else if reply_text.is_empty() && remote_files.is_empty() {
                    tokio::time::sleep(Duration::from_millis(1200)).await;
                }

                // Kiểm tra nếu người dùng đã hủy job
                if let Ok(conn) = muse_db::open_db() {
                    let cur_status: Option<String> = conn
                        .query_row(
                            "SELECT status FROM muse_jobs WHERE id=?1",
                            params![job_id],
                            |r| r.get(0),
                        )
                        .optional()
                        .unwrap_or(None);
                    if cur_status.as_deref() == Some("cancelled") {
                        return Ok(());
                    }
                }

                if let Ok(hist) = tunnel.chat_history(&actual_sid).await {
                    if let Some(parsed) = parse_history_latest_turn(&hist) {
                        if parsed.anomaly {
                            anomaly = true;
                            break;
                        }
                        if !parsed.reply_text.is_empty() {
                            reply_text = parsed.reply_text;
                        }
                        for f in parsed.files {
                            if !remote_files.contains(&f) {
                                remote_files.push(f);
                            }
                        }
                        if parsed.failed_msg.is_some() {
                            failed_msg = parsed.failed_msg;
                            break;
                        }
                        if parsed.terminal {
                            if !wants_media || !remote_files.is_empty() || terminal_grace >= 2 {
                                break;
                            }
                            terminal_grace += 1;
                        }
                    }
                }
            }

            if anomaly {
                let conn = muse_db::open_db()?;
                let _ = conn.execute(
                    "UPDATE muse_accounts SET state='paused', state_note='ANOMALY_REPORTED: Tạm dừng tự động để bảo vệ tài khoản (không retry).' WHERE id=?1",
                    params![account_id],
                );
                mark_job_failed(job_id, "ANOMALY_REPORTED — tài khoản đã được tạm dừng an toàn.");
                return Ok(());
            }

            if let Some(err_txt) = failed_msg {
                if remote_files.is_empty() {
                    mark_job_failed(job_id, &err_txt);
                    return Ok(());
                }
            }

            // Fallback: nếu lượt tạo ảnh/video xong nhưng Muse lưu trực tiếp vào thư mục media_library không đính trong chat_events
            if wants_media && remote_files.is_empty() {
                let scan_dirs = if kind == "image" {
                    vec!["/workspace/user/media_library/image", "/workspace/user/files"]
                } else {
                    vec!["/workspace/user/media_library/video", "/workspace/user/files"]
                };
                for dir in scan_dirs {
                    for (fpath, mtime_ms) in list_remote_media_dir(&mut tunnel, dir).await {
                        if mtime_ms == 0 || mtime_ms >= job_started_ms - 15_000 {
                            if !remote_files.contains(&fpath) {
                                remote_files.push(fpath);
                            }
                        }
                    }
                }
            }

            let mut saved_asset_ids = Vec::new();
            if let Ok(lib_dir) = muse_db::muse_library_dir() {
                for rpath in remote_files {
                    if let Ok(file_bytes) = tunnel.fs_raw_get(&rpath).await {
                        if let Some(asset_id) = save_downloaded_asset(
                            &lib_dir,
                            job_id,
                            &account_id,
                            &conv_id,
                            &rpath,
                            &file_bytes,
                        ) {
                            saved_asset_ids.push(asset_id);
                        }
                    }
                }
            }

            let conn = muse_db::open_db()?;
            let final_reply = if reply_text.trim().is_empty() && !saved_asset_ids.is_empty() {
                format!("Đã tải về {} tệp kết quả từ Muse.", saved_asset_ids.len())
            } else {
                reply_text
            };
            let _ = conn.execute(
                "UPDATE muse_jobs SET status='completed', response_text=?1, asset_ids_json=?2, finished_at_ms=?3 WHERE id=?4",
                params![
                    final_reply,
                    serde_json::to_string(&saved_asset_ids).unwrap_or_else(|_| "[]".to_string()),
                    now_ms(),
                    job_id
                ],
            );
            let _ = conn.execute(
                "UPDATE muse_accounts SET today_count = today_count + 1, last_active_at_ms = ?1 WHERE id = ?2",
                params![now_ms(), account_id],
            );
        }
        Err(err) => {
            // Reconcile on ambiguous submit / network drop instead of blindly duplicating!
            if let Ok(history) = tunnel.chat_history(&muse_sid).await {
                let hist_str = history.to_string();
                if hist_str.contains(&prompt) {
                    let conn = muse_db::open_db()?;
                    let _ = conn.execute(
                        "UPDATE muse_jobs SET status='needs_review', error_message=?1, finished_at_ms=?2 WHERE id=?3",
                        params![
                            format!("Mạng ngắt sau khi gửi — đã thấy phiên trên Muse, cần xác nhận thủ công ({err})"),
                            now_ms(),
                            job_id
                        ],
                    );
                    return Ok(());
                }
            }
            mark_job_failed(job_id, &err);
        }
    }
    Ok(())
}

fn mark_job_failed(job_id: &str, err: &str) {
    if let Ok(conn) = muse_db::open_db() {
        let _ = conn.execute(
            "UPDATE muse_jobs SET status='failed', error_message=?1, finished_at_ms=?2 WHERE id=?3",
            params![err, now_ms(), job_id],
        );
    }
}

pub fn cancel_job(job_id: &str) -> Result<bool, String> {
    let conn = muse_db::open_db()?;
    let n = conn
        .execute(
            "UPDATE muse_jobs SET status='cancelled', finished_at_ms=?1 WHERE id=?2 AND status IN ('queued','running','needs_review')",
            params![now_ms(), job_id],
        )
        .map_err(|e| e.to_string())?;
    Ok(n > 0)
}

/// Xóa sạch đoạn chat / lượt tạo lẻ (`batch_id IS NULL`) trong Muse Studio.
/// Giữ nguyên toàn bộ tệp ảnh/video đã tải về trong Thư viện (`muse_assets`).
pub fn clear_studio_chat(account_id: Option<&str>) -> Result<usize, String> {
    let conn = muse_db::open_db()?;
    let deleted = if let Some(acc) = account_id.map(str::trim).filter(|s| !s.is_empty()) {
        conn.execute(
            "DELETE FROM muse_jobs WHERE batch_id IS NULL AND account_id = ?1",
            params![acc],
        )
        .map_err(|e| e.to_string())?
    } else {
        conn.execute("DELETE FROM muse_jobs WHERE batch_id IS NULL", [])
            .map_err(|e| e.to_string())?
    };
    Ok(deleted)
}

pub fn retry_job(job_id: &str) -> Result<MuseJob, String> {
    let conn = muse_db::open_db()?;
    let job = muse_db::list_jobs(&conn, 500)?
        .into_iter()
        .find(|j| j.id == job_id)
        .ok_or_else(|| "Không tìm thấy lượt Muse để thử lại.".to_string())?;
    let retried = submit_job(
        job.kind,
        job.prompt,
        job.account_id,
        job.conversation_id,
        None,
        job.batch_id,
        job.reference_paths,
    )?;
    if let Some(ref bname) = job.batch_name {
        let _ = conn.execute(
            "UPDATE muse_jobs SET batch_name=?1 WHERE id=?2",
            params![bname, retried.id],
        );
    }
    Ok(retried)
}

pub fn rescan_library() -> Result<(usize, usize), String> {
    let conn = muse_db::open_db()?;
    let assets = muse_db::list_assets(&conn, 2000)?;
    let missing = assets.iter().filter(|a| a.missing).count();
    let available = assets.len().saturating_sub(missing);
    Ok((available, missing))
}

/// Quét & đồng bộ toàn bộ ảnh/video ĐÃ TẠO TRÊN VM MUSE (kể cả tạo trực tiếp trên web hoặc bị sót)
/// về Thư viện cục bộ `muse_assets`, chống trùng lặp theo `(account_id, filename)`.
pub async fn sync_remote_media_from_muse(
    account_id: Option<String>,
) -> Result<SyncRemoteMediaResult, String> {
    let target_accounts = {
        let conn = muse_db::open_db()?;
        let all = muse_db::list_accounts(&conn)?;
        all.into_iter()
            .filter(|a| {
                let id_ok = account_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|want| a.id == want)
                    .unwrap_or(true);
                id_ok && a.has_cookies && matches!(a.state.as_str(), "ready" | "busy" | "logging_in" | "takeover")
            })
            .collect::<Vec<_>>()
    };

    if target_accounts.is_empty() {
        return Err("Chưa có tài khoản Muse nào đã đồng bộ Cookie để kéo ảnh/video.".to_string());
    }

    let lib_dir = muse_db::muse_library_dir()?;
    let mut result = SyncRemoteMediaResult {
        accounts_checked: 0,
        imported_count: 0,
        skipped_existing: 0,
        errors: Vec::new(),
    };

    for acc in target_accounts {
        result.accounts_checked += 1;
        let (cookies, proxy_url) = match load_account_credentials(&acc.id) {
            Ok(c) => c,
            Err(e) => {
                result.errors.push(format!("{}: {e}", acc.alias));
                continue;
            }
        };

        let mut tunnel = match MuseDirectTunnel::connect(&cookies, proxy_url.as_deref(), true).await {
            Ok((t, _)) => t,
            Err(e) => {
                result.errors.push(format!("{}: {e}", acc.alias));
                continue;
            }
        };

        // Thu thập danh sách tệp media hiện có trên máy cho tài khoản này để tránh tải trùng
        let existing_names: HashSet<String> = {
            let conn = muse_db::open_db()?;
            muse_db::list_assets(&conn, 2000)?
                .into_iter()
                .filter(|a| a.account_id.as_deref() == Some(acc.id.as_str()) && !a.missing)
                .map(|a| a.filename.to_ascii_lowercase())
                .collect()
        };

        let mut candidate_paths: Vec<String> = Vec::new();
        let mut seen_paths: HashSet<String> = HashSet::new();

        // 1. Quét thư mục media_library trực tiếp trên VM Muse
        for dir in [
            "/workspace/user/media_library/image",
            "/workspace/user/media_library/video",
            "/workspace/user/files",
        ] {
            for (p, _) in list_remote_media_dir(&mut tunnel, dir).await {
                if is_visual_media_ext(&p) && seen_paths.insert(p.clone()) {
                    candidate_paths.push(p);
                }
            }
        }

        // 2. Quét danh sách các phiên chat gần đây trên Muse để lấy mọi ảnh/video trong chat_events
        if let Ok(sess_val) = tunnel.session_list(20).await {
            let sessions = sess_val
                .pointer("/result/sessions")
                .or_else(|| sess_val.get("sessions"))
                .or_else(|| sess_val.pointer("/result/items"))
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();

            for s in sessions.into_iter().take(12) {
                let sid = s
                    .get("session_id")
                    .or_else(|| s.get("id"))
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim();
                if sid.is_empty() {
                    continue;
                }
                if let Ok(hist) = tunnel.chat_history(sid).await {
                    if let Some(events) = hist
                        .pointer("/result/chat_events")
                        .or_else(|| hist.get("chat_events"))
                        .and_then(Value::as_array)
                    {
                        for ev in events {
                            let name = ev
                                .get("event_name")
                                .or_else(|| ev.get("event"))
                                .and_then(Value::as_str)
                                .unwrap_or("");
                            if name == "message.user" {
                                continue;
                            }
                            let mut found = Vec::new();
                            let mut local_seen = HashSet::new();
                            find_workspace_files_recursive(ev, &mut found, &mut local_seen, 0);
                            for p in found {
                                if is_visual_media_ext(&p) && seen_paths.insert(p.clone()) {
                                    candidate_paths.push(p);
                                }
                            }
                        }
                    }
                }
            }
        }

        // 3. Tải về từng tệp mới chưa có trên máy
        for rpath in candidate_paths.into_iter().take(60) {
            let base = rpath
                .rsplit('/')
                .next()
                .unwrap_or("")
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
                .collect::<String>()
                .to_ascii_lowercase();
            if !base.is_empty() && existing_names.contains(&base) {
                result.skipped_existing += 1;
                continue;
            }
            if let Ok(bytes) = tunnel.fs_raw_get(&rpath).await {
                if save_downloaded_asset(&lib_dir, "remote-sync", &acc.id, "", &rpath, &bytes)
                    .is_some()
                {
                    result.imported_count += 1;
                }
            }
        }
    }

    Ok(result)
}

pub fn open_asset_folder(asset_id: &str) -> Result<bool, String> {
    let conn = muse_db::open_db()?;
    let path: Option<String> = conn
        .query_row(
            "SELECT local_path FROM muse_assets WHERE id=?1",
            params![asset_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(p) = path else {
        return Err("Không tìm thấy tệp trong Thư viện Muse.".to_string());
    };
    let pb = PathBuf::from(&p);
    #[cfg(target_os = "windows")]
    {
        if pb.is_file() {
            let _ = std::process::Command::new("explorer.exe")
                .arg(format!("/select,{}", pb.display()))
                .spawn();
            return Ok(true);
        }
        if let Some(parent) = pb.parent() {
            if parent.is_dir() {
                let _ = std::process::Command::new("explorer.exe")
                    .arg(parent)
                    .spawn();
                return Ok(true);
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let target = pb.parent().unwrap_or(&pb);
        let _ = std::process::Command::new("open").arg(target).spawn();
        return Ok(true);
    }
    Err("Tệp không còn tồn tại trên ổ đĩa.".to_string())
}

pub fn toggle_asset_favorite(asset_id: &str, favorite: bool) -> Result<bool, String> {
    let conn = muse_db::open_db()?;
    let n = conn
        .execute(
            "UPDATE muse_assets SET favorite=?1 WHERE id=?2",
            params![i64::from(favorite), asset_id],
        )
        .map_err(|e| e.to_string())?;
    Ok(n > 0)
}

pub fn delete_asset_to_trash(asset_id: &str) -> Result<bool, String> {
    let conn = muse_db::open_db()?;
    let path: Option<String> = conn
        .query_row(
            "SELECT local_path FROM muse_assets WHERE id=?1",
            params![asset_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if let Some(p) = path {
        let pb = PathBuf::from(&p);
        if pb.is_file() {
            let _ = trash::delete(&pb);
        }
    }
    let n = conn
        .execute("DELETE FROM muse_assets WHERE id=?1", params![asset_id])
        .map_err(|e| e.to_string())?;
    Ok(n > 0)
}
