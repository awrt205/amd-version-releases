use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::event::BackendEvent;
use crate::host::{Host, HostCtx, HostError, Notification, UiKind};

static TEMP_DIR_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Bản cài đặt `Host` phục vụ kiểm thử: ghi nhận toàn bộ sự kiện, thông báo, URL, clipboard,
/// yêu cầu thoát/khởi động lại và dùng thư mục dữ liệu tạm tách biệt khỏi `~/.amdpit`.
#[derive(Debug)]
pub struct RecordingHost {
    data_dir: PathBuf,
    cleanup_data_dir: bool,
    ui_kind: UiKind,
    events: Mutex<Vec<BackendEvent>>,
    notifications: Mutex<Vec<Notification>>,
    opened_urls: Mutex<Vec<String>>,
    clipboard_writes: Mutex<Vec<String>>,
    exit_codes: Mutex<Vec<i32>>,
    restart_count: AtomicUsize,
}

impl Default for RecordingHost {
    fn default() -> Self {
        Self::new()
    }
}

impl RecordingHost {
    /// Tạo `RecordingHost` mới với thư mục tạm duy nhất dưới `std::env::temp_dir()`.
    /// Thư mục tạm sẽ được dọn khi `RecordingHost` bị drop.
    pub fn new() -> Self {
        let dir = unique_temp_dir("recording-host");
        let _ = fs::create_dir_all(&dir);
        Self {
            data_dir: dir,
            cleanup_data_dir: true,
            ui_kind: UiKind::Headless,
            events: Mutex::new(Vec::new()),
            notifications: Mutex::new(Vec::new()),
            opened_urls: Mutex::new(Vec::new()),
            clipboard_writes: Mutex::new(Vec::new()),
            exit_codes: Mutex::new(Vec::new()),
            restart_count: AtomicUsize::new(0),
        }
    }

    /// Tạo `RecordingHost` trỏ tới thư mục dữ liệu chỉ định (không tự xóa khi drop).
    pub fn with_data_dir(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            cleanup_data_dir: false,
            ui_kind: UiKind::Headless,
            events: Mutex::new(Vec::new()),
            notifications: Mutex::new(Vec::new()),
            opened_urls: Mutex::new(Vec::new()),
            clipboard_writes: Mutex::new(Vec::new()),
            exit_codes: Mutex::new(Vec::new()),
            restart_count: AtomicUsize::new(0),
        }
    }

    pub fn with_ui_kind(mut self, ui_kind: UiKind) -> Self {
        self.ui_kind = ui_kind;
        self
    }

    pub fn into_ctx(self) -> HostCtx {
        HostCtx::new(Arc::new(self))
    }

    pub fn events(&self) -> Vec<BackendEvent> {
        self.events
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn notifications(&self) -> Vec<Notification> {
        self.notifications
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn opened_urls(&self) -> Vec<String> {
        self.opened_urls
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn clipboard_writes(&self) -> Vec<String> {
        self.clipboard_writes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn exit_codes(&self) -> Vec<i32> {
        self.exit_codes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn restart_count(&self) -> usize {
        self.restart_count.load(Ordering::SeqCst)
    }

    pub fn clear(&self) {
        self.events
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
        self.notifications
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
        self.opened_urls
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
        self.clipboard_writes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
        self.exit_codes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
        self.restart_count.store(0, Ordering::SeqCst);
    }
}

impl Host for RecordingHost {
    fn emit(&self, event: BackendEvent) {
        self.events
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .push(event);
    }

    fn data_dir(&self) -> PathBuf {
        self.data_dir.clone()
    }

    fn open_url(&self, url: &str) -> Result<(), HostError> {
        self.opened_urls
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .push(url.to_owned());
        Ok(())
    }

    fn write_clipboard_text(&self, text: String) -> Result<(), HostError> {
        self.clipboard_writes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .push(text);
        Ok(())
    }

    fn show_notification(&self, n: Notification) -> Result<(), HostError> {
        self.notifications
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .push(n);
        Ok(())
    }

    fn request_exit(&self, code: i32) {
        self.exit_codes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .push(code);
    }

    fn request_restart(&self) {
        self.restart_count.fetch_add(1, Ordering::SeqCst);
    }

    fn ui_kind(&self) -> UiKind {
        self.ui_kind
    }
}

impl Drop for RecordingHost {
    fn drop(&mut self) {
        if self.cleanup_data_dir {
            let _ = fs::remove_dir_all(&self.data_dir);
        }
    }
}

fn unique_temp_dir(prefix: &str) -> PathBuf {
    let seq = TEMP_DIR_COUNTER.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!(
        "amdpit-host-{prefix}-{}-{nanos}-{seq}",
        std::process::id()
    ))
}
