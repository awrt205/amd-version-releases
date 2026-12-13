//! Muse › Studio: AMD+ Studio (trình dựng video nhúng trực tiếp vào cửa sổ chính AMD+.exe).
//!
//! AMD+ Studio chạy trong tiến trình con của chính `AMD+.exe` (biến môi trường
//! [`STUDIO_ENV`] = "1", xem `try_run_amd_studio` trong `lib.rs`) và gắn trực tiếp cửa sổ
//! con (`WS_CHILD`, `AMDPLUS_STUDIO_PARENT_HWND`) vào `HWND` của cửa sổ chính `"main"`.
//!
//! - Mọi lệnh điều khiển vị trí/kích thước/ẩn/hiện/mở dự án/đóng đều gửi bất đồng bộ theo
//!   dòng JSON qua `stdin` để tránh hoàn toàn deadlock xuyên tiến trình.
//! - Mọi tiến trình con (kể cả trình dựng nhúng lẫn việc nền MCP/CLI) đều gắn Windows
//!   Job Object `KILL_ON_JOB_CLOSE`: `AMD+.exe` thoát thì chúng tắt sạch theo.
//!
//! Mọi hàm ở đây là đồng bộ (I/O, chờ tiến trình): lệnh Tauri gọi qua `spawn_blocking`.

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

use crate::modules::muse_db::{self, now_ms};

/// Biến môi trường chọn chế độ AMD+ Studio cho AMD+.exe.
pub const STUDIO_ENV: &str = "AMDPLUS_STUDIO";
/// Biến môi trường truyền HWND cửa sổ chính AMD+.exe để nhúng trực tiếp (`WS_CHILD`).
const PARENT_HWND_ENV: &str = "AMDPLUS_STUDIO_PARENT_HWND";
/// Biến môi trường truyền vị trí/kích thước vật lý ban đầu `"x,y,w,h"`.
const INITIAL_BOUNDS_ENV: &str = "AMDPLUS_STUDIO_INITIAL_BOUNDS";
/// Phần mở rộng dự án mới của AMD+ Studio.
const PROJECT_EXT: &str = "amdsproj";
/// Phần mở rộng cũ giữ tương thích ngược khi đọc/mở/render dự án đã lưu trước đó.
const LEGACY_PROJECT_EXT: &str = "bvproj";
/// Mỗi lời gọi công cụ MCP (nhập media có thể phải đọc tệp lớn).
const MCP_CALL_TIMEOUT: Duration = Duration::from_secs(120);
/// Lấy một khung hình.
const FRAME_TIMEOUT: Duration = Duration::from_secs(120);
/// Xuất video.
const RENDER_TIMEOUT: Duration = Duration::from_secs(4 * 60 * 60);
/// Độ dài mặc định trên timeline của một ảnh tĩnh (giây).
const STILL_SECONDS: f64 = 5.0;
/// Event tiến độ xuất video gửi về UI, giãn tối thiểu.
const PROGRESS_EVENT: &str = "muse-studio-progress";
const PROGRESS_MIN_GAP: Duration = Duration::from_millis(250);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseStudioStatus {
    pub editor_running: bool,
    pub editor_project: Option<String>,
    pub rendering: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseStudioProject {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub modified_at_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseStudioRenderResult {
    pub output_path: String,
    pub asset_id: Option<String>,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseStudioBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

struct Editor {
    proc: OwnedChild,
    stdin: Option<ChildStdin>,
    project: Option<String>,
}

impl Editor {
    fn is_alive(&mut self) -> bool {
        matches!(self.proc.child.try_wait(), Ok(None))
    }

    fn send_cmd(&mut self, msg: &Value) -> Result<(), String> {
        let Some(stdin) = self.stdin.as_mut() else {
            return Err("Kênh điều khiển AMD+ Studio đã đóng.".to_string());
        };
        let mut line = msg.to_string();
        line.push('\n');
        stdin
            .write_all(line.as_bytes())
            .and_then(|()| stdin.flush())
            .map_err(|e| format!("Không gửi được lệnh tới AMD+ Studio: {e}"))
    }
}

fn is_project_ext(ext: &str) -> bool {
    ext.eq_ignore_ascii_case(PROJECT_EXT) || ext.eq_ignore_ascii_case(LEGACY_PROJECT_EXT)
}

static EDITOR: LazyLock<Mutex<Option<Editor>>> = LazyLock::new(|| Mutex::new(None));
static RENDERING: LazyLock<Mutex<bool>> = LazyLock::new(|| Mutex::new(false));

/// Khóa không panic khi bị poison (một luồng trước đó panic khi đang giữ khóa).
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn studio_dir() -> Result<PathBuf, String> {
    let dir = muse_db::muse_root_dir()?.join("studio");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Không tạo được thư mục Studio: {e}"))?;
    Ok(dir)
}

fn sub_dir(name: &str) -> Result<PathBuf, String> {
    let dir = studio_dir()?.join(name);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Không tạo được thư mục Studio: {e}"))?;
    Ok(dir)
}

fn studio_command() -> Result<Command, String> {
    let exe = std::env::current_exe()
        .map_err(|e| format!("Không xác định được đường dẫn AMD+: {e}"))?;
    let mut cmd = Command::new(exe);
    cmd.env(STUDIO_ENV, "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    Ok(cmd)
}

/// Chỉ nhận đường dẫn dự án nằm trong thư mục Studio, đúng phần mở rộng.
fn checked_project(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path.trim());
    let canon = p
        .canonicalize()
        .map_err(|_| format!("Không tìm thấy dự án `{}`.", p.display()))?;
    let root = studio_dir()?
        .canonicalize()
        .map_err(|e| format!("Không đọc được thư mục Studio: {e}"))?;
    if !canon.starts_with(&root)
        || !canon
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(is_project_ext)
    {
        return Err("Dự án không thuộc thư mục Studio của Muse.".to_string());
    }
    Ok(canon)
}

fn file_stem(path: &Path) -> String {
    path.file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("du-an")
        .to_string()
}

fn safe_name(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, '-' | '_' | ' ') { c } else { '_' })
        .take(60)
        .collect();
    let cleaned = cleaned.trim().to_string();
    if cleaned.is_empty() {
        "Du an Studio".to_string()
    } else {
        cleaned
    }
}

// ---------------------------------------------------------------- trạng thái

pub fn status() -> MuseStudioStatus {
    let mut guard = lock(&EDITOR);
    let mut running = false;
    let mut project = None;
    if let Some(ed) = guard.as_mut() {
        if ed.is_alive() {
            running = true;
            project = ed.project.clone();
        } else {
            *guard = None;
        }
    }
    MuseStudioStatus {
        editor_running: running,
        editor_project: project,
        rendering: *lock(&RENDERING),
    }
}

/// Kiểm tra nhanh (không chặn) xem trình dựng nhúng có đang chạy hay không.
pub fn is_editor_running() -> bool {
    let mut guard = lock(&EDITOR);
    if let Some(ed) = guard.as_mut() {
        if ed.is_alive() {
            return true;
        }
        *guard = None;
    }
    false
}

pub fn list_projects() -> Result<Vec<MuseStudioProject>, String> {
    let dir = studio_dir()?;
    let mut out = Vec::new();
    let entries = std::fs::read_dir(&dir).map_err(|e| format!("Không đọc được thư mục Studio: {e}"))?;
    for ent in entries.flatten() {
        let path = ent.path();
        if !path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(is_project_ext)
        {
            continue;
        }
        let Ok(meta) = ent.metadata() else { continue };
        let modified_at_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        out.push(MuseStudioProject {
            name: file_stem(&path),
            path: path.to_string_lossy().into_owned(),
            size_bytes: meta.len(),
            modified_at_ms,
        });
    }
    out.sort_by(|a, b| b.modified_at_ms.cmp(&a.modified_at_ms));
    Ok(out)
}

// ---------------------------------------------------------------- trình dựng nhúng trong cửa sổ chính

#[cfg(windows)]
fn ensure_clip_children(hwnd: isize) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_STYLE, WS_CLIPCHILDREN,
    };
    let h = HWND(hwnd as *mut std::ffi::c_void);
    // SAFETY: `h` là HWND cửa sổ chính thuộc chính tiến trình AMD+.exe hiện tại.
    unsafe {
        let style = GetWindowLongPtrW(h, GWL_STYLE);
        let clip = WS_CLIPCHILDREN.0 as isize;
        if (style & clip) == 0 {
            SetWindowLongPtrW(h, GWL_STYLE, style | clip);
        }
    }
}

fn main_window_hwnd_and_scale(app: &AppHandle) -> Result<(Option<isize>, f64), String> {
    let main_win = app
        .get_window("main")
        .ok_or_else(|| "Không tìm thấy cửa sổ chính AMD+ để nhúng AMD+ Studio.".to_string())?;
    let scale = main_win.scale_factor().unwrap_or(1.0).max(0.5);
    #[cfg(windows)]
    {
        let hwnd = main_win
            .hwnd()
            .map_err(|e| format!("Không lấy được handle cửa sổ chính AMD+: {e}"))?
            .0 as isize;
        ensure_clip_children(hwnd);
        Ok((Some(hwnd), scale))
    }
    #[cfg(not(windows))]
    {
        Ok((None, scale))
    }
}

fn to_physical_bounds(bounds: MuseStudioBounds, scale: f64) -> (i32, i32, i32, i32) {
    let x = (bounds.x.max(0.0) * scale).round() as i32;
    let y = (bounds.y.max(0.0) * scale).round() as i32;
    let w = (bounds.width.max(240.0) * scale).round() as i32;
    let h = (bounds.height.max(180.0) * scale).round() as i32;
    (x, y, w, h)
}

/// Mở hoặc kích hoạt AMD+ Studio nhúng trực tiếp vào cửa sổ chính `AMD+.exe`.
/// Nếu đã đang chạy, gửi lệnh nạp dự án (nếu có) và cập nhật khung hiển thị qua IPC.
pub fn open_editor(
    app: &AppHandle,
    project: Option<String>,
    bounds: Option<MuseStudioBounds>,
) -> Result<MuseStudioStatus, String> {
    let project_path = match project.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => Some(checked_project(p)?),
        None => None,
    };
    let (parent_hwnd, scale) = main_window_hwnd_and_scale(app)?;
    let phys = bounds.map(|b| to_physical_bounds(b, scale));
    {
        let mut guard = lock(&EDITOR);
        if let Some(ed) = guard.as_mut() {
            if ed.is_alive() {
                if let Some(p) = &project_path {
                    let s = p.to_string_lossy().into_owned();
                    let _ = ed.send_cmd(&json!({"cmd": "open", "path": s}));
                    ed.project = Some(s);
                }
                if let Some((x, y, width, height)) = phys {
                    let _ = ed.send_cmd(&json!({
                        "cmd": "bounds",
                        "x": x,
                        "y": y,
                        "width": width,
                        "height": height,
                        "visible": true
                    }));
                }
                let _ = ed.send_cmd(&json!({"cmd": "focus"}));
                return Ok(MuseStudioStatus {
                    editor_running: true,
                    editor_project: ed.project.clone(),
                    rendering: *lock(&RENDERING),
                });
            }
            *guard = None;
        }

        let mut cmd = studio_command()?;
        if let Some(hwnd) = parent_hwnd {
            cmd.env(PARENT_HWND_ENV, hwnd.to_string());
        }
        if let Some((x, y, w, h)) = phys {
            cmd.env(INITIAL_BOUNDS_ENV, format!("{x},{y},{w},{h}"));
        }
        if let Some(p) = &project_path {
            cmd.arg(p);
        }
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let mut proc = OwnedChild::spawn(cmd)?;
        let stdin = proc.child.stdin.take();
        *guard = Some(Editor {
            proc,
            stdin,
            project: project_path.map(|p| p.to_string_lossy().into_owned()),
        });
    }
    Ok(status())
}

/// Cập nhật vị trí/kích thước hoặc ẩn/hiện khung AMD+ Studio nhúng theo khung DOM.
pub fn set_editor_bounds(
    app: &AppHandle,
    bounds: MuseStudioBounds,
    visible: bool,
) -> Result<bool, String> {
    let scale = app
        .get_window("main")
        .and_then(|w| w.scale_factor().ok())
        .unwrap_or(1.0)
        .max(0.5);
    let (x, y, width, height) = to_physical_bounds(bounds, scale);
    let mut guard = lock(&EDITOR);
    let Some(ed) = guard.as_mut() else {
        return Ok(false);
    };
    if !ed.is_alive() {
        *guard = None;
        return Ok(false);
    }
    let _ = ed.send_cmd(&json!({
        "cmd": "bounds",
        "x": x,
        "y": y,
        "width": width,
        "height": height,
        "visible": visible
    }));
    Ok(true)
}

/// Ẩn khung AMD+ Studio nhúng khi chuyển tab/trang/mở hộp thoại hoặc thu nhỏ vào khay.
pub fn hide_editor() -> Result<bool, String> {
    let mut guard = lock(&EDITOR);
    let Some(ed) = guard.as_mut() else {
        return Ok(false);
    };
    if !ed.is_alive() {
        *guard = None;
        return Ok(false);
    }
    let _ = ed.send_cmd(&json!({"cmd": "hide"}));
    Ok(true)
}

/// Đóng phiên AMD+ Studio nhúng êm ái (lưu cài đặt rồi thoát).
pub fn close_editor() -> Result<MuseStudioStatus, String> {
    let taken = lock(&EDITOR).take();
    if let Some(mut ed) = taken {
        let _ = ed.send_cmd(&json!({"cmd": "close"}));
        ed.stdin = None;
        let _ = ed.proc.wait_for(Duration::from_secs(2));
    }
    Ok(status())
}

/// Đóng sạch AMD+ Studio khi `AMD+.exe` thoát hẳn.
pub fn shutdown_for_app_exit() {
    let _ = close_editor();
}

// ---------------------------------------------------------------- việc nền

/// Tiến trình con gắn Job Object: AMD+ thoát (hoặc handle bị drop) thì nó tắt theo.
struct OwnedChild {
    child: Child,
    #[cfg(windows)]
    _job: Option<job::Lifetime>,
}

impl OwnedChild {
    fn spawn(mut cmd: Command) -> Result<OwnedChild, String> {
        let child = cmd
            .spawn()
            .map_err(|e| format!("Không chạy được AMD+ Studio: {e}"))?;
        #[cfg(windows)]
        let _job = job::Lifetime::new()
            .and_then(|j| j.attach(&child).map(|()| j))
            .ok();
        Ok(OwnedChild {
            child,
            #[cfg(windows)]
            _job,
        })
    }

    fn kill(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }

    /// Chờ tiến trình kết thúc tối đa `limit`; quá hạn thì tắt.
    fn wait_for(&mut self, limit: Duration) -> Result<std::process::ExitStatus, String> {
        let started = Instant::now();
        loop {
            match self.child.try_wait() {
                Ok(Some(status)) => return Ok(status),
                Ok(None) if started.elapsed() >= limit => {
                    self.kill();
                    return Err("AMD+ Studio chạy quá thời gian cho phép nên đã dừng.".to_string());
                }
                Ok(None) => std::thread::sleep(Duration::from_millis(200)),
                Err(e) => return Err(e.to_string()),
            }
        }
    }
}

impl Drop for OwnedChild {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(None)) {
            self.kill();
        }
    }
}

#[cfg(windows)]
mod job {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use std::process::Child;
    use windows::{
        core::PCWSTR,
        Win32::{
            Foundation::HANDLE,
            System::JobObjects::{
                AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
                SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            },
        },
    };

    pub(super) struct Lifetime(OwnedHandle);

    impl Lifetime {
        pub(super) fn new() -> Result<Self, String> {
            // SAFETY: tạo job mới không tên, handle không kế thừa.
            let job = unsafe { CreateJobObjectW(None, PCWSTR::null()) }.map_err(|e| e.to_string())?;
            // SAFETY: CreateJobObjectW vừa trả về handle mới, sở hữu duy nhất.
            let job = unsafe { OwnedHandle::from_raw_handle(job.0) };
            let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            // SAFETY: limits đúng kiểu và còn sống trong lúc gọi.
            unsafe {
                SetInformationJobObject(
                    HANDLE(job.as_raw_handle()),
                    JobObjectExtendedLimitInformation,
                    (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                    std::mem::size_of_val(&limits) as u32,
                )
                .map_err(|e| e.to_string())?;
            }
            Ok(Self(job))
        }

        pub(super) fn attach(&self, child: &Child) -> Result<(), String> {
            // SAFETY: cả hai handle còn hợp lệ trong lúc gọi; chỉ gắn tiến trình con này.
            unsafe {
                AssignProcessToJobObject(
                    HANDLE(self.0.as_raw_handle()),
                    HANDLE(child.as_raw_handle()),
                )
            }
            .map_err(|e| e.to_string())
        }
    }
}

/// Phiên MCP (JSON-RPC theo dòng trên stdin/stdout) với một AMD+ Studio không cửa sổ.
struct McpSession {
    proc: OwnedChild,
    stdin: Option<ChildStdin>,
    lines: Receiver<String>,
    next_id: u64,
}

impl McpSession {
    fn start() -> Result<McpSession, String> {
        let mut cmd = studio_command()?;
        cmd.arg("mcp")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let mut proc = OwnedChild::spawn(cmd)?;
        let stdin = proc.child.stdin.take();
        let stdout = proc
            .child
            .stdout
            .take()
            .ok_or_else(|| "Không đọc được đầu ra của AMD+ Studio.".to_string())?;
        let (tx, lines) = mpsc::channel();
        // Luồng đọc tự kết thúc khi ống đóng (tiến trình con thoát hoặc bị tắt).
        std::thread::Builder::new()
            .name("muse-studio-mcp".to_string())
            .spawn(move || {
                for line in BufReader::new(stdout).lines() {
                    let Ok(line) = line else { break };
                    if tx.send(line).is_err() {
                        break;
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        let mut s = McpSession {
            proc,
            stdin,
            lines,
            next_id: 1,
        };
        s.request(
            "initialize",
            json!({
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "amd-plus-muse", "version": "1"},
            }),
        )?;
        s.send(&json!({"jsonrpc": "2.0", "method": "notifications/initialized"}))?;
        Ok(s)
    }

    fn send(&mut self, msg: &Value) -> Result<(), String> {
        let stdin = self
            .stdin
            .as_mut()
            .ok_or_else(|| "Kênh lệnh tới AMD+ Studio đã đóng.".to_string())?;
        let mut line = msg.to_string();
        line.push('\n');
        stdin
            .write_all(line.as_bytes())
            .and_then(|()| stdin.flush())
            .map_err(|e| format!("Không gửi được lệnh tới AMD+ Studio: {e}"))
    }

    fn request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        self.send(&json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}))?;
        let deadline = Instant::now() + MCP_CALL_TIMEOUT;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let line = match self.lines.recv_timeout(left) {
                Ok(l) => l,
                Err(RecvTimeoutError::Timeout) => {
                    return Err(format!("AMD+ Studio không trả lời `{method}` kịp thời."))
                }
                Err(RecvTimeoutError::Disconnected) => {
                    return Err("AMD+ Studio đã dừng bất ngờ.".to_string())
                }
            };
            let Ok(msg) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if msg.get("id").and_then(Value::as_u64) != Some(id) {
                continue;
            }
            if let Some(err) = msg.get("error") {
                let text = err
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("lỗi không rõ");
                return Err(format!("AMD+ Studio báo lỗi ({method}): {text}"));
            }
            return Ok(msg.get("result").cloned().unwrap_or(Value::Null));
        }
    }

    fn call(&mut self, tool: &str, args: Value) -> Result<Value, String> {
        let result = self.request("tools/call", json!({"name": tool, "arguments": args}))?;
        let text = result
            .pointer("/content/0/text")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        if result.get("isError").and_then(Value::as_bool) == Some(true) {
            return Err(format!("AMD+ Studio ({tool}): {text}"));
        }
        Ok(result
            .get("structuredContent")
            .cloned()
            .or_else(|| serde_json::from_str(&text).ok())
            .unwrap_or(Value::Null))
    }

    fn finish(mut self) {
        // Đóng stdin để máy chủ MCP tự thoát; quá hạn thì tắt.
        self.stdin = None;
        let _ = self.proc.wait_for(Duration::from_secs(10));
    }
}

fn asset_paths(asset_ids: &[String]) -> Result<Vec<PathBuf>, String> {
    let conn = muse_db::open_db()?;
    let mut paths = Vec::with_capacity(asset_ids.len());
    for id in asset_ids {
        let row: Option<(String, String)> = conn
            .query_row(
                "SELECT local_path, kind FROM muse_assets WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let (local_path, kind) =
            row.ok_or_else(|| format!("Không tìm thấy mục `{id}` trong Thư viện Muse."))?;
        if kind != "image" && kind != "video" {
            return Err(format!("Mục `{id}` không phải ảnh hay video."));
        }
        let p = PathBuf::from(local_path);
        if !p.is_file() {
            return Err(format!("Tệp của mục `{id}` không còn trên máy: {}", p.display()));
        }
        paths.push(p);
    }
    Ok(paths)
}

/// Tạo dự án mới từ các mục Thư viện Muse: đặt lần lượt nối tiếp trên timeline.
pub fn new_project_from_assets(
    asset_ids: Vec<String>,
    name: Option<String>,
) -> Result<MuseStudioProject, String> {
    if asset_ids.is_empty() {
        return Err("Hãy chọn ít nhất một ảnh hoặc video.".to_string());
    }
    if asset_ids.len() > 200 {
        return Err("Mỗi dự án tối đa 200 mục.".to_string());
    }
    let paths = asset_paths(&asset_ids)?;
    let base = safe_name(name.as_deref().unwrap_or(""));
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let project_path = studio_dir()?.join(format!("{base} {stamp}.{PROJECT_EXT}"));

    let mut s = McpSession::start()?;
    let result = (|| -> Result<(), String> {
        s.call("new_project", json!({"width": 1920, "height": 1080, "frame_rate": 30}))?;
        let path_strings: Vec<String> = paths
            .iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        let imported = s.call("import_media", json!({"paths": path_strings}))?;
        let media = imported
            .get("media")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if media.is_empty() {
            return Err("AMD+ Studio không nhập được tệp nào.".to_string());
        }
        // Khổ dự án theo video/ảnh đầu tiên (giữ 1920×1080 nếu không đọc được).
        if let Some(v) = media.first().and_then(|m| m.get("video")) {
            let w = v.get("width").and_then(Value::as_u64).unwrap_or(0);
            let h = v.get("height").and_then(Value::as_u64).unwrap_or(0);
            if (16..=16384).contains(&w) && (16..=16384).contains(&h) {
                s.call(
                    "set_project_settings",
                    json!({"width": w & !1, "height": h & !1}),
                )?;
            }
        }
        let mut at = 0.0_f64;
        for m in &media {
            let Some(id) = m.get("id").and_then(Value::as_u64) else { continue };
            let still = m.get("still").and_then(Value::as_bool).unwrap_or(false);
            let length = m.get("length").and_then(Value::as_f64).unwrap_or(0.0);
            let length = if still || !(length.is_finite() && length > 0.0) {
                STILL_SECONDS
            } else {
                length
            };
            let mut args = json!({"media": id, "at": at});
            if still {
                args["length"] = json!(length);
            }
            s.call("add_event", args)?;
            at += length;
        }
        s.call(
            "save_project",
            json!({"path": project_path.to_string_lossy(), "overwrite": true}),
        )?;
        Ok(())
    })();
    s.finish();
    result?;

    let meta = std::fs::metadata(&project_path)
        .map_err(|_| "AMD+ Studio không lưu được dự án.".to_string())?;
    Ok(MuseStudioProject {
        name: file_stem(&project_path),
        path: project_path.to_string_lossy().into_owned(),
        size_bytes: meta.len(),
        modified_at_ms: now_ms(),
    })
}

/// Chạy một lệnh CLI của AMD+ Studio, trả JSON ở stdout. Dòng stderr được chuyển
/// thành event tiến độ (giãn ≥ 250 ms) nếu có `app`.
fn run_cli(args: &[String], limit: Duration, app: Option<&AppHandle>) -> Result<Value, String> {
    let mut cmd = studio_command()?;
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut proc = OwnedChild::spawn(cmd)?;
    let stdout = proc.child.stdout.take();
    let stderr = proc.child.stderr.take();
    let out_reader = std::thread::spawn(move || {
        let mut buf = String::new();
        if let Some(mut o) = stdout {
            let _ = std::io::Read::read_to_string(&mut o, &mut buf);
        }
        buf
    });
    let app_for_err = app.cloned();
    let err_reader = std::thread::spawn(move || {
        let mut last_lines: Vec<String> = Vec::new();
        let mut last_emit: Option<Instant> = None;
        if let Some(e) = stderr {
            for line in BufReader::new(e).lines() {
                let Ok(line) = line else { break };
                let line = line.trim().to_string();
                if line.is_empty() {
                    continue;
                }
                if let Some(app) = &app_for_err {
                    if last_emit.is_none_or(|t| t.elapsed() >= PROGRESS_MIN_GAP) {
                        let _ = app.emit(PROGRESS_EVENT, json!({"line": line}));
                        last_emit = Some(Instant::now());
                    }
                }
                last_lines.push(line);
                if last_lines.len() > 8 {
                    last_lines.remove(0);
                }
            }
        }
        last_lines
    });
    let status = proc.wait_for(limit);
    let out = out_reader.join().unwrap_or_default();
    let err_lines = err_reader.join().unwrap_or_default();
    let status = status?;
    if !status.success() {
        let detail = err_lines.last().cloned().unwrap_or_else(|| format!("mã {status}"));
        return Err(format!("AMD+ Studio báo lỗi: {detail}"));
    }
    Ok(serde_json::from_str(out.trim()).unwrap_or(Value::Null))
}

/// Ảnh xem trước một khung hình của dự án (PNG trong `studio/frames`).
pub fn frame(project: String, at_seconds: Option<f64>) -> Result<String, String> {
    let project = checked_project(&project)?;
    let out = sub_dir("frames")?.join(format!("{}.png", file_stem(&project)));
    let at = at_seconds.filter(|s| s.is_finite() && *s >= 0.0).unwrap_or(0.0);
    run_cli(
        &[
            "frame".to_string(),
            project.to_string_lossy().into_owned(),
            out.to_string_lossy().into_owned(),
            "--at".to_string(),
            format!("{at}"),
            "--width".to_string(),
            "960".to_string(),
            "--overwrite".to_string(),
        ],
        FRAME_TIMEOUT,
        None,
    )?;
    if !out.is_file() {
        return Err("AMD+ Studio không tạo được ảnh xem trước.".to_string());
    }
    Ok(out.to_string_lossy().into_owned())
}

struct RenderingFlag;

impl RenderingFlag {
    fn take() -> Result<RenderingFlag, String> {
        let mut busy = lock(&RENDERING);
        if *busy {
            return Err("AMD+ Studio đang xuất một video khác, hãy chờ xong.".to_string());
        }
        *busy = true;
        Ok(RenderingFlag)
    }
}

impl Drop for RenderingFlag {
    fn drop(&mut self) {
        *lock(&RENDERING) = false;
    }
}

/// Xuất dự án thành video (MP4 mặc định) rồi đưa vào Thư viện Muse.
pub fn render(
    app: &AppHandle,
    project: String,
    format: Option<String>,
    template: Option<String>,
) -> Result<MuseStudioRenderResult, String> {
    let project = checked_project(&project)?;
    let ext = match format.as_deref().map(str::trim) {
        Some("mov") => "mov",
        Some("webm") => "webm",
        _ => "mp4",
    };
    let _flag = RenderingFlag::take()?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let out = sub_dir("renders")?.join(format!("{} {stamp}.{ext}", file_stem(&project)));
    let mut args = vec![
        "render".to_string(),
        project.to_string_lossy().into_owned(),
        out.to_string_lossy().into_owned(),
        "--overwrite".to_string(),
    ];
    if let Some(t) = template.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        args.push("--template".to_string());
        args.push(t.to_string());
    }
    run_cli(&args, RENDER_TIMEOUT, Some(app))?;
    let meta = std::fs::metadata(&out).map_err(|_| "AMD+ Studio không tạo được tệp video.".to_string())?;
    let asset_id = add_render_to_library(&out, ext, meta.len()).ok();
    Ok(MuseStudioRenderResult {
        output_path: out.to_string_lossy().into_owned(),
        asset_id,
    })
}

/// Ghi video đã xuất vào bảng `muse_assets` (không đổi schema; tệp ở lại thư mục Studio).
fn add_render_to_library(path: &Path, ext: &str, size: u64) -> Result<String, String> {
    let mime = match ext {
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        _ => "video/mp4",
    };
    let filename = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("studio-render")
        .to_string();
    let asset_id = format!("masset_{}", Uuid::new_v4().simple());
    let conn = muse_db::open_db()?;
    conn.execute(
        "INSERT INTO muse_assets(id, job_id, account_id, conversation_id, kind, filename, mime_type, local_path, size_bytes, created_at_ms)
         VALUES (?1, ?2, NULL, NULL, 'video', ?3, ?4, ?5, ?6, ?7)",
        params![
            asset_id,
            "studio",
            filename,
            mime,
            path.to_string_lossy().to_string(),
            size as i64,
            now_ms()
        ],
    )
    .map_err(|e| format!("Không thêm video vào Thư viện Muse: {e}"))?;
    Ok(asset_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_name_keeps_letters_and_drops_path_characters() {
        assert_eq!(safe_name("  Chuyến đi/biển:1 "), "Chuyến đi_biển_1");
        assert_eq!(safe_name("..\\..\\x"), "_____x");
        assert_eq!(safe_name("   "), "Du an Studio");
    }

    #[test]
    fn a_poisoned_lock_still_opens() {
        let m = std::sync::Arc::new(Mutex::new(1));
        let m2 = m.clone();
        let _ = std::thread::spawn(move || {
            let _g = m2.lock().unwrap();
            panic!("poison");
        })
        .join();
        assert_eq!(*lock(&m), 1);
    }
}
