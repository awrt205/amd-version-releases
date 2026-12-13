//! Kênh IPC bất đồng bộ giữa cửa sổ chính `AMD+.exe` (host) và `AMD+ Studio` khi chạy
//! ở chế độ nhúng (`AMDPLUS_STUDIO_PARENT_HWND`).
//!
//! Mọi lệnh (cập nhật vị trí/kích thước, ẩn, lấy tiêu điểm, mở dự án, đóng sạch) đi theo
//! từng dòng JSON trên `stdin`. Một luồng nền nhẹ đọc `stdin`, đẩy lệnh vào hàng đợi rồi
//! đánh thức luồng UI của Studio (`amds_platform::wake`) để Studio tự gọi Win32 trên cửa sổ
//! con của chính mình — tránh tuyệt đối deadlock xuyên tiến trình.

use std::io::BufRead;
use std::sync::mpsc::{self, Receiver};
use std::sync::{Mutex, OnceLock};

use serde::Deserialize;

/// Biến môi trường chứa `HWND` của cửa sổ chính `AMD+.exe` (dạng số nguyên thập phân).
pub const PARENT_HWND_ENV: &str = "AMDPLUS_STUDIO_PARENT_HWND";
/// Vị trí/kích thước vật lý ban đầu `"x,y,width,height"` (tùy chọn).
pub const INITIAL_BOUNDS_ENV: &str = "AMDPLUS_STUDIO_INITIAL_BOUNDS";

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub enum HostCmd {
    Bounds {
        x: i32,
        y: i32,
        width: i32,
        height: i32,
        visible: bool,
    },
    Hide,
    Focus,
    Open {
        path: String,
    },
    Close,
}

static PARENT_HWND: OnceLock<Option<isize>> = OnceLock::new();
static RX: OnceLock<Mutex<Receiver<HostCmd>>> = OnceLock::new();

/// `HWND` cửa sổ cha `AMD+.exe` nếu đang chạy ở chế độ nhúng.
pub fn parent_hwnd() -> Option<isize> {
    *PARENT_HWND.get_or_init(|| {
        std::env::var(PARENT_HWND_ENV)
            .ok()
            .and_then(|s| s.trim().parse::<isize>().ok())
            .filter(|&h| h != 0)
    })
}

/// Có đang chạy nhúng bên trong cửa sổ chính `AMD+.exe` không.
pub fn is_embedded() -> bool {
    parent_hwnd().is_some()
}

/// Tọa độ/kích thước vật lý ban đầu truyền qua biến môi trường (nếu có).
pub fn initial_bounds() -> Option<(i32, i32, i32, i32)> {
    let raw = std::env::var(INITIAL_BOUNDS_ENV).ok()?;
    let mut parts = raw.split(',').map(|p| p.trim().parse::<i32>().ok());
    let x = parts.next()??;
    let y = parts.next()??;
    let w = parts.next()??;
    let h = parts.next()??;
    if w > 0 && h > 0 {
        Some((x, y, w, h))
    } else {
        None
    }
}

/// Khởi chạy luồng nền đọc lệnh JSON theo dòng từ `stdin` của host (chỉ khởi tạo một lần).
pub fn start() {
    if !is_embedded() {
        return;
    }
    let _ = RX.get_or_init(|| {
        let (tx, rx) = mpsc::channel::<HostCmd>();
        let _ = std::thread::Builder::new()
            .name("amds-host-ipc".into())
            .spawn(move || {
                let stdin = std::io::stdin();
                for line in stdin.lock().lines() {
                    let Ok(line) = line else {
                        break;
                    };
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    if let Ok(cmd) = serde_json::from_str::<HostCmd>(trimmed) {
                        let is_close = matches!(cmd, HostCmd::Close);
                        if tx.send(cmd).is_err() {
                            return;
                        }
                        amds_platform::wake();
                        if is_close {
                            return;
                        }
                    }
                }
                // `stdin` đóng (cửa sổ chính AMD+ đã thoát): đóng sạch Studio.
                let _ = tx.send(HostCmd::Close);
                amds_platform::wake();
            });
        Mutex::new(rx)
    });
}

/// Lấy toàn bộ lệnh host đang chờ (không chặn luồng UI).
pub fn drain() -> Vec<HostCmd> {
    let Some(rx) = RX.get() else {
        return Vec::new();
    };
    let guard = rx.lock().unwrap_or_else(|e| e.into_inner());
    let mut out = Vec::new();
    while let Ok(cmd) = guard.try_recv() {
        out.push(cmd);
    }
    out
}
