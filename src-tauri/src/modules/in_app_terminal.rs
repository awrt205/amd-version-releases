//! Trình quản lý Terminal & CLI đa tab tích hợp trực tiếp trong AMD+ (dùng `portable-pty`).
//!
//! Cho phép chạy mọi CLI AI (`claude`, `codex`, `gemini`, `fcc-claude`, `fcc-server`, lệnh cài đặt
//! npm/uv/winget, PowerShell/Bash) ngay trong một giao diện thống nhất thay vì mở nhiều cửa sổ terminal ngoài.

use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::path::Path;
use std::process::Command;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

const MAX_BUFFER_BYTES: usize = 96 * 1024;
pub const EVENT_TERMINAL_OUTPUT: &str = "in-app-terminal:output";
pub const EVENT_TERMINAL_EXIT: &str = "in-app-terminal:exit";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalSessionInfo {
    pub session_id: String,
    pub title: String,
    pub app_kind: String,
    pub program: String,
    pub cwd: String,
    pub status: String,
    pub exit_code: Option<u32>,
    pub created_at: i64,
    pub buffered_output: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalOutputPayload {
    pub session_id: String,
    pub data: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalExitPayload {
    pub session_id: String,
    pub exit_code: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTerminalSessionRequest {
    pub title: String,
    pub app_kind: String,
    #[serde(default)]
    pub program: Option<String>,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub initial_command: Option<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub env: HashMap<String, String>,
    #[serde(default)]
    pub cols: Option<u16>,
    #[serde(default)]
    pub rows: Option<u16>,
}

struct ManagedTerminal {
    session_id: String,
    title: String,
    app_kind: String,
    program: String,
    cwd: String,
    status: String,
    exit_code: Option<u32>,
    created_at: i64,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Option<Box<dyn Child + Send + Sync>>,
    buffer: VecDeque<u8>,
}

impl ManagedTerminal {
    fn append_output(&mut self, bytes: &[u8]) {
        if bytes.len() >= MAX_BUFFER_BYTES {
            self.buffer.clear();
            self.buffer
                .extend(&bytes[bytes.len() - MAX_BUFFER_BYTES..]);
            return;
        }
        let overflow = (self.buffer.len() + bytes.len()).saturating_sub(MAX_BUFFER_BYTES);
        if overflow > 0 {
            self.buffer.drain(..overflow);
        }
        self.buffer.extend(bytes);
    }

    fn buffered_text(&self) -> String {
        let bytes: Vec<u8> = self.buffer.iter().copied().collect();
        String::from_utf8_lossy(&bytes).to_string()
    }

    fn to_info(&self) -> TerminalSessionInfo {
        TerminalSessionInfo {
            session_id: self.session_id.clone(),
            title: self.title.clone(),
            app_kind: self.app_kind.clone(),
            program: self.program.clone(),
            cwd: self.cwd.clone(),
            status: self.status.clone(),
            exit_code: self.exit_code,
            created_at: self.created_at,
            buffered_output: self.buffered_text(),
        }
    }
}

static SESSIONS: LazyLock<Mutex<HashMap<String, Arc<Mutex<ManagedTerminal>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn default_shell_program() -> (String, Vec<String>) {
    #[cfg(target_os = "windows")]
    {
        if let Some(path_os) = std::env::var_os("PATH") {
            if let Some(pwsh) = std::env::split_paths(&path_os)
                .map(|dir| dir.join("pwsh.exe"))
                .find(|p| p.is_file())
            {
                return (
                    pwsh.to_string_lossy().to_string(),
                    vec![
                        "-NoLogo".to_string(),
                        "-ExecutionPolicy".to_string(),
                        "Bypass".to_string(),
                    ],
                );
            }
        }
        (
            "powershell.exe".to_string(),
            vec![
                "-NoLogo".to_string(),
                "-ExecutionPolicy".to_string(),
                "Bypass".to_string(),
            ],
        )
    }
    #[cfg(not(target_os = "windows"))]
    {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".to_string());
        (shell, vec!["-l".to_string()])
    }
}

fn build_enriched_path() -> Option<String> {
    super::cli_discovery::build_live_enriched_path()
}

fn resolve_working_dir(requested: Option<&str>) -> String {
    if let Some(raw) = requested {
        let trimmed = raw.trim();
        if !trimmed.is_empty() && Path::new(trimmed).is_dir() {
            return trimmed.to_string();
        }
    }
    dirs::home_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| ".".to_string())
}

pub fn create_session(
    app: AppHandle,
    req: CreateTerminalSessionRequest,
) -> Result<TerminalSessionInfo, String> {
    let pty_system = native_pty_system();
    let cols = req.cols.unwrap_or(110).clamp(40, 320);
    let rows = req.rows.unwrap_or(28).clamp(10, 120);

    let pair = pty_system
        .openpty(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|err| format!("Không thể khởi tạo phiên PTY: {err}"))?;

    let (program, args) = match req.program.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(prog) => (prog.to_string(), req.args.clone()),
        None => default_shell_program(),
    };

    let cwd = resolve_working_dir(req.cwd.as_deref());
    let mut cmd = CommandBuilder::new(&program);
    for arg in &args {
        cmd.arg(arg);
    }
    cmd.cwd(&cwd);

    // Ensure color-capable terminal, UTF-8 output, and common user CLI bin dirs in PATH
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    if let Some(enriched_path) = build_enriched_path() {
        cmd.env("PATH", enriched_path);
    }
    for (k, v) in &req.env {
        cmd.env(k, v);
    }

    let child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|err| format!("Không thể chạy `{program}` trong In-App Terminal: {err}"))?;

    // Drop slave handle in parent so EOF propagates cleanly on exit
    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|err| format!("Không thể đọc luồng đầu ra PTY: {err}"))?;
    let mut writer = pair
        .master
        .take_writer()
        .map_err(|err| format!("Không thể mở luồng đầu vào PTY: {err}"))?;

    if let Some(init_cmd) = req
        .initial_command
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let line_end = if cfg!(windows) { "\r\n" } else { "\n" };
        let _ = writer.write_all(format!("{init_cmd}{line_end}").as_bytes());
        let _ = writer.flush();
    }

    let session_id = format!("term-{}", uuid::Uuid::new_v4().simple());
    let title = if req.title.trim().is_empty() {
        program.clone()
    } else {
        req.title.trim().to_string()
    };

    let managed = Arc::new(Mutex::new(ManagedTerminal {
        session_id: session_id.clone(),
        title,
        app_kind: req.app_kind,
        program,
        cwd,
        status: "running".to_string(),
        exit_code: None,
        created_at: now_ms(),
        master: pair.master,
        writer,
        child: Some(child),
        buffer: VecDeque::with_capacity(8192),
    }));

    let info = {
        let guard = managed
            .lock()
            .map_err(|_| "Terminal lock poisoned".to_string())?;
        guard.to_info()
    };

    {
        let mut map = SESSIONS
            .lock()
            .map_err(|_| "Terminal registry lock poisoned".to_string())?;
        map.insert(session_id.clone(), Arc::clone(&managed));
    }

    let reader_session = Arc::clone(&managed);
    let reader_id = session_id.clone();
    std::thread::Builder::new()
        .name(format!("pty-read-{reader_id}"))
        .spawn(move || {
            let (tx_chunk, rx_chunk) = std::sync::mpsc::channel::<Vec<u8>>();
            let flush_app = app.clone();
            let flush_session = Arc::clone(&reader_session);
            let flush_id = reader_id.clone();

            // Coalesce rapid PTY output bursts (~16ms / 32KB) to keep UI at 60fps
            let flusher = std::thread::Builder::new()
                .name(format!("pty-flush-{flush_id}"))
                .spawn(move || {
                    const FLUSH_INTERVAL: std::time::Duration =
                        std::time::Duration::from_millis(16);
                    const MAX_BATCH_BYTES: usize = 32 * 1024;
                    let mut pending: Vec<u8> = Vec::with_capacity(8192);

                    let emit_batch = |buf: &mut Vec<u8>| {
                        if buf.is_empty() {
                            return;
                        }
                        let text = String::from_utf8_lossy(buf).to_string();
                        if let Ok(mut guard) = flush_session.lock() {
                            guard.append_output(buf);
                        }
                        let _ = flush_app.emit(
                            EVENT_TERMINAL_OUTPUT,
                            TerminalOutputPayload {
                                session_id: flush_id.clone(),
                                data: text,
                            },
                        );
                        buf.clear();
                    };

                    loop {
                        if pending.is_empty() {
                            match rx_chunk.recv() {
                                Ok(chunk) => {
                                    pending.extend_from_slice(&chunk);
                                    if pending.len() >= MAX_BATCH_BYTES {
                                        emit_batch(&mut pending);
                                    }
                                }
                                Err(_) => break,
                            }
                        } else {
                            match rx_chunk.recv_timeout(FLUSH_INTERVAL) {
                                Ok(chunk) => {
                                    pending.extend_from_slice(&chunk);
                                    if pending.len() >= MAX_BATCH_BYTES {
                                        emit_batch(&mut pending);
                                    }
                                }
                                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                                    emit_batch(&mut pending);
                                }
                                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                                    emit_batch(&mut pending);
                                    break;
                                }
                            }
                        }
                    }
                    emit_batch(&mut pending);
                })
                .ok();

            let mut buf = [0u8; 4096];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        if tx_chunk.send(buf[..n].to_vec()).is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
            drop(tx_chunk);
            if let Some(handle) = flusher {
                let _ = handle.join();
            }

            let exit_code = if let Ok(mut guard) = reader_session.lock() {
                let code = guard
                    .child
                    .as_mut()
                    .and_then(|c| c.wait().ok())
                    .map(|status| status.exit_code());
                guard.status = "exited".to_string();
                guard.exit_code = code;
                guard.child = None;
                code
            } else {
                None
            };

            let _ = app.emit(
                EVENT_TERMINAL_EXIT,
                TerminalExitPayload {
                    session_id: reader_id,
                    exit_code,
                },
            );
        })
        .map_err(|err| format!("Không thể tạo luồng đọc PTY: {err}"))?;

    Ok(info)
}

pub fn write_input(session_id: &str, data: &str) -> Result<(), String> {
    let session = {
        let map = SESSIONS
            .lock()
            .map_err(|_| "Terminal registry lock poisoned".to_string())?;
        map.get(session_id)
            .cloned()
            .ok_or_else(|| format!("Không tìm thấy phiên terminal: {session_id}"))?
    };

    let mut guard = session
        .lock()
        .map_err(|_| "Terminal lock poisoned".to_string())?;
    guard
        .writer
        .write_all(data.as_bytes())
        .map_err(|err| format!("Không thể ghi vào terminal: {err}"))?;
    guard
        .writer
        .flush()
        .map_err(|err| format!("Không thể flush terminal: {err}"))?;
    Ok(())
}

pub fn resize_session(session_id: &str, cols: u16, rows: u16) -> Result<(), String> {
    let session = {
        let map = SESSIONS
            .lock()
            .map_err(|_| "Terminal registry lock poisoned".to_string())?;
        map.get(session_id)
            .cloned()
            .ok_or_else(|| format!("Không tìm thấy phiên terminal: {session_id}"))?
    };

    let guard = session
        .lock()
        .map_err(|_| "Terminal lock poisoned".to_string())?;
    guard
        .master
        .resize(PtySize {
            rows: rows.clamp(10, 120),
            cols: cols.clamp(40, 320),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|err| format!("Không thể thay đổi kích thước terminal: {err}"))?;
    Ok(())
}

pub fn kill_session(session_id: &str) -> Result<bool, String> {
    let removed = {
        let mut map = SESSIONS
            .lock()
            .map_err(|_| "Terminal registry lock poisoned".to_string())?;
        map.remove(session_id)
    };
    if let Some(session) = removed {
        if let Ok(mut guard) = session.lock() {
            if let Some(mut child) = guard.child.take() {
                let _ = child.kill();
            }
            guard.status = "exited".to_string();
        }
        return Ok(true);
    }
    Ok(false)
}

pub fn list_sessions() -> Result<Vec<TerminalSessionInfo>, String> {
    let sessions: Vec<Arc<Mutex<ManagedTerminal>>> = {
        let map = SESSIONS
            .lock()
            .map_err(|_| "Terminal registry lock poisoned".to_string())?;
        map.values().cloned().collect()
    };
    let mut infos = Vec::with_capacity(sessions.len());
    for session in sessions {
        if let Ok(guard) = session.lock() {
            infos.push(guard.to_info());
        }
    }
    infos.sort_by_key(|s| s.created_at);
    Ok(infos)
}

/// Khởi chạy IDE Desktop đích trực tiếp cho một dự án từ trung tâm điều khiển AMD+.
pub fn launch_ide_app(
    app_kind: &str,
    workspace_path: Option<&str>,
) -> Result<String, String> {
    let status = crate::modules::handoff_runtime::detect_single_tool(app_kind)
        .ok_or_else(|| format!("Không hỗ trợ ứng dụng: {app_kind}"))?;

    let ide_path = status.ide_path.as_deref().ok_or_else(|| {
        format!(
            "{} chưa được cài đặt trên máy. Vui lòng mở tab Hướng dẫn & Cài đặt để cài trước.",
            status.name
        )
    })?;

    let ws = workspace_path
        .map(str::trim)
        .filter(|p| !p.is_empty() && Path::new(p).exists());

    let mut cmd = Command::new(ide_path);
    if let Some(dir) = ws {
        // VS Code / Cursor / Windsurf / Antigravity accept workspace folder argument
        if matches!(
            app_kind,
            "antigravity" | "cursor" | "windsurf" | "vscode" | "trae" | "kiro"
        ) {
            cmd.arg(dir);
        }
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        cmd.creation_flags(DETACHED_PROCESS);
    }

    cmd.spawn()
        .map_err(|err| format!("Không thể khởi chạy {} (`{ide_path}`): {err}", status.name))?;

    Ok(match ws {
        Some(dir) => format!("Đã khởi chạy {} tại `{dir}`.", status.name),
        None => format!("Đã khởi chạy {}.", status.name),
    })
}
