use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use amdpit_host::{
    BackendEvent, EventTarget, Host, HostCtx, HostError, InstanceLock, InstanceLockError,
    LockInfo, Notification, UiKind,
};
use tauri::{Emitter, Manager};

pub(crate) const GPUI_CONFLICT_MESSAGE: &str =
    "AMD+ Native đang chạy trên cùng dữ liệu. Hãy đóng nó trước.";

static HOST_CTX: OnceLock<HostCtx> = OnceLock::new();
static INSTANCE_LOCK: OnceLock<InstanceLock> = OnceLock::new();

/// Bản cài đặt `amdpit_host::Host` bọc `tauri::AppHandle` để backend dùng chung cho cả Tauri và GPUI.
pub struct TauriHost {
    app: tauri::AppHandle,
}

impl TauriHost {
    pub fn new(app: tauri::AppHandle) -> Self {
        Self { app }
    }
}

impl Host for TauriHost {
    fn emit(&self, event: BackendEvent) {
        let name = event.name.as_str();
        let result = match event.target {
            EventTarget::All => self.app.emit(name, event.payload),
            EventTarget::Window(label) => self.app.emit_to(label, name, event.payload),
        };
        if let Err(err) = result {
            crate::modules::logger::log_warn(&format!(
                "[Host] Phát sự kiện '{}' qua Tauri thất bại: {}",
                name, err
            ));
        }
    }

    fn data_dir(&self) -> PathBuf {
        resolve_host_data_dir()
    }

    fn open_url(&self, url: &str) -> Result<(), HostError> {
        use tauri_plugin_opener::OpenerExt;

        self.app
            .opener()
            .open_url(url, None::<&str>)
            .map_err(|err| HostError::Failed(err.to_string()))
    }

    fn write_clipboard_text(&self, text: String) -> Result<(), HostError> {
        use tauri_plugin_clipboard_manager::ClipboardExt;

        self.app
            .clipboard()
            .write_text(text)
            .map_err(|err| HostError::Failed(err.to_string()))
    }

    fn show_notification(&self, n: Notification) -> Result<(), HostError> {
        send_host_notification(&self.app, n)
    }

    fn request_exit(&self, code: i32) {
        crate::modules::floating_card_window::request_app_exit();
        crate::modules::app_lifecycle::arm_force_exit_watchdog(Duration::from_secs(15));
        self.app.exit(code);
    }

    fn request_restart(&self) {
        crate::modules::floating_card_window::request_app_exit();
        crate::modules::app_lifecycle::arm_force_exit_watchdog(Duration::from_secs(15));
        self.app.request_restart();
    }

    fn ui_kind(&self) -> UiKind {
        UiKind::Tauri
    }
}

fn resolve_host_data_dir() -> PathBuf {
    crate::modules::config::get_data_dir()
        .unwrap_or_else(|_| crate::modules::config::get_shared_dir())
}

#[cfg(not(target_os = "macos"))]
fn send_host_notification(app: &tauri::AppHandle, n: Notification) -> Result<(), HostError> {
    use tauri_plugin_notification::NotificationExt;

    app.notification()
        .builder()
        .title(n.title)
        .body(n.body)
        .show()
        .map_err(|err| HostError::Failed(err.to_string()))
}

#[cfg(target_os = "macos")]
fn send_host_notification(app: &tauri::AppHandle, n: Notification) -> Result<(), HostError> {
    let bundle_identifier = app.config().identifier.clone();
    std::thread::Builder::new()
        .name("amdpit-host-notification".to_string())
        .spawn(move || {
            let mut notification = mac_notification_sys::Notification::new();
            notification
                .title(&n.title)
                .message(&n.body)
                .wait_for_click(false)
                .asynchronous(true);

            if let Err(err) = mac_notification_sys::set_application(&bundle_identifier) {
                crate::modules::logger::log_warn(&format!(
                    "[Host] Thiết lập mã định danh thông báo macOS thất bại: {}",
                    err
                ));
            }
            if let Err(err) = notification.send() {
                crate::modules::logger::log_warn(&format!(
                    "[Host] Gửi thông báo hệ thống macOS thất bại: {}",
                    err
                ));
            }
        })
        .map(|_| ())
        .map_err(|err| HostError::Io(err))
}

/// Khởi tạo `HostCtx` toàn cục từ `tauri::AppHandle` trong `.setup`.
pub fn init(app: tauri::AppHandle) -> &'static HostCtx {
    HOST_CTX.get_or_init(|| HostCtx::new(Arc::new(TauriHost::new(app))))
}

/// Truy cập `HostCtx` toàn cục sau khi ứng dụng đã khởi tạo trong `.setup`.
pub fn ctx() -> Option<&'static HostCtx> {
    HOST_CTX.get()
}

#[derive(Debug)]
pub(crate) enum LockStartupDecision {
    Acquired(InstanceLock),
    WarnAndContinue(String),
    BlockByGpui {
        info: LockInfo,
        message: &'static str,
    },
}

pub(crate) fn classify_instance_lock_result(
    result: Result<InstanceLock, InstanceLockError>,
) -> LockStartupDecision {
    match result {
        Ok(lock) => LockStartupDecision::Acquired(lock),
        Err(InstanceLockError::AlreadyHeld { info: Some(info) }) if info.ui == UiKind::Gpui => {
            LockStartupDecision::BlockByGpui {
                info,
                message: GPUI_CONFLICT_MESSAGE,
            }
        }
        Err(InstanceLockError::AlreadyHeld { info: Some(info) }) => {
            LockStartupDecision::WarnAndContinue(format!(
                "[InstanceLock] Khóa dữ liệu đang báo bị giữ bởi ui={} (pid={}, since={}), tiếp tục chạy để không chặn người dùng",
                info.ui, info.pid, info.since
            ))
        }
        Err(InstanceLockError::AlreadyHeld { info: None }) => {
            LockStartupDecision::WarnAndContinue(
                "[InstanceLock] Khóa dữ liệu đang bị giữ nhưng không đọc được thông tin chủ sở hữu, tiếp tục chạy"
                    .to_string(),
            )
        }
        Err(InstanceLockError::Io(err)) => LockStartupDecision::WarnAndContinue(format!(
            "[InstanceLock] Không thể tạo/mở tệp khóa dữ liệu ({}), tiếp tục chạy",
            err
        )),
    }
}

struct StartupConflictExitGuard {
    app: tauri::AppHandle,
    triggered: bool,
}

impl StartupConflictExitGuard {
    fn new(app: tauri::AppHandle) -> Self {
        Self {
            app,
            triggered: false,
        }
    }

    fn trigger(&mut self) {
        if !self.triggered {
            self.triggered = true;
            crate::modules::floating_card_window::request_app_exit();
            self.app.exit(0);
        }
    }
}

impl Drop for StartupConflictExitGuard {
    fn drop(&mut self) {
        self.trigger();
    }
}

/// Lấy khóa `InstanceLock` ở đầu `.setup` (sau khi `tauri-plugin-single-instance` đã xử lý
/// trường hợp mở lần 2 của chính app Tauri).
/// Trả về `true` để tiếp tục khởi chạy bình thường, `false` khi đã phát hiện `AMD+ Native` (GPUI)
/// đang giữ khóa và đã lên lịch hiện thông báo + thoát êm.
pub(crate) fn acquire_startup_instance_lock(app: &tauri::AppHandle) -> bool {
    let data_dir = resolve_host_data_dir();
    match classify_instance_lock_result(InstanceLock::acquire(&data_dir, UiKind::Tauri)) {
        LockStartupDecision::Acquired(lock) => {
            let path_display = lock.path().display().to_string();
            let pid = lock.info().pid;
            if INSTANCE_LOCK.set(lock).is_err() {
                crate::modules::logger::log_warn(
                    "[InstanceLock] INSTANCE_LOCK đã được khởi tạo trước đó",
                );
            } else {
                crate::modules::logger::log_info(&format!(
                    "[InstanceLock] Đã giữ khóa dữ liệu cho Tauri (pid={}, path={})",
                    pid, path_display
                ));
            }
            true
        }
        LockStartupDecision::WarnAndContinue(warning) => {
            crate::modules::logger::log_warn(&warning);
            true
        }
        LockStartupDecision::BlockByGpui { info, message } => {
            crate::modules::logger::log_warn(&format!(
                "[InstanceLock] Phát hiện AMD+ Native (ui={}, pid={}, since={}) đang giữ cùng thư mục dữ liệu ({}); hủy khởi chạy Tauri",
                info.ui,
                info.pid,
                info.since,
                data_dir.display()
            ));
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.hide();
            }
            show_gpui_conflict_dialog_and_exit(app, message);
            false
        }
    }
}

fn show_gpui_conflict_dialog_and_exit(app: &tauri::AppHandle, message: &'static str) {
    use tauri_plugin_dialog::{Dialog, DialogExt, MessageDialogKind};

    let mut exit_guard = StartupConflictExitGuard::new(app.clone());
    if app.try_state::<Dialog<tauri::Wry>>().is_none() {
        crate::modules::logger::log_warn(
            "[InstanceLock] Plugin dialog chưa sẵn sàng để hiển thị cảnh báo xung đột GPUI; thoát êm ngay",
        );
        exit_guard.trigger();
        return;
    }

    // Không dùng `blocking_show()` trong `.setup` (main thread trước vòng lặp sự kiện).
    // Dùng `show(callback)` không chặn; `StartupConflictExitGuard` bảo đảm luôn thoát êm
    // cả khi người dùng bấm đóng dialog lẫn khi hàng đợi main-thread bị hủy trước khi hiện dialog.
    let scheduled = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
        app.dialog()
            .message(message)
            .title("AMD+")
            .kind(MessageDialogKind::Warning)
            .show(move |_| {
                exit_guard.trigger();
            });
    }));

    if scheduled.is_err() {
        crate::modules::logger::log_warn(
            "[InstanceLock] Lên lịch hộp thoại cảnh báo xung đột GPUI thất bại; thoát êm ngay",
        );
        crate::modules::floating_card_window::request_app_exit();
        app.exit(0);
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::io;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    use amdpit_host::{InstanceLock, InstanceLockError, LockInfo, UiKind};

    use super::{
        classify_instance_lock_result, LockStartupDecision, GPUI_CONFLICT_MESSAGE,
    };

    static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(tag: &str) -> Self {
            let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let path = std::env::temp_dir().join(format!(
                "amdpit-tools-host-test-{tag}-{}-{nanos}-{seq}",
                std::process::id()
            ));
            fs::create_dir_all(&path).expect("create isolated temp dir");
            Self(path)
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn classify_lock_blocks_only_when_held_by_gpui() {
        let gpui_info = LockInfo {
            pid: 9876,
            ui: UiKind::Gpui,
            since: 1_765_600_000_000,
        };
        match classify_instance_lock_result(Err(InstanceLockError::AlreadyHeld {
            info: Some(gpui_info.clone()),
        })) {
            LockStartupDecision::BlockByGpui { info, message } => {
                assert_eq!(info, gpui_info);
                assert_eq!(message, GPUI_CONFLICT_MESSAGE);
            }
            other => panic!("expected BlockByGpui, got {other:?}"),
        }
    }

    #[test]
    fn classify_lock_warns_and_continues_for_tauri_headless_missing_info_and_io_error() {
        for err in [
            InstanceLockError::AlreadyHeld {
                info: Some(LockInfo {
                    pid: 1111,
                    ui: UiKind::Tauri,
                    since: 1,
                }),
            },
            InstanceLockError::AlreadyHeld {
                info: Some(LockInfo {
                    pid: 2222,
                    ui: UiKind::Headless,
                    since: 2,
                }),
            },
            InstanceLockError::AlreadyHeld { info: None },
            InstanceLockError::Io(io::Error::new(io::ErrorKind::PermissionDenied, "denied")),
        ] {
            match classify_instance_lock_result(Err(err)) {
                LockStartupDecision::WarnAndContinue(msg) => assert!(!msg.is_empty()),
                other => panic!("expected WarnAndContinue, got {other:?}"),
            }
        }
    }

    #[test]
    fn classify_lock_succeeds_and_detects_real_gpui_holder_in_temp_dir() {
        let dir = TempDirGuard::new("gpui-holder");
        let gpui_lock = InstanceLock::acquire(&dir.0, UiKind::Gpui).expect("gpui acquires lock");

        let tauri_attempt = InstanceLock::acquire(&dir.0, UiKind::Tauri);
        match classify_instance_lock_result(tauri_attempt) {
            LockStartupDecision::BlockByGpui { info, message } => {
                assert_eq!(info.ui, UiKind::Gpui);
                assert_eq!(info.pid, std::process::id());
                assert_eq!(message, GPUI_CONFLICT_MESSAGE);
            }
            other => panic!("expected BlockByGpui for real GPUI lock, got {other:?}"),
        }

        drop(gpui_lock);

        let reacquired = InstanceLock::acquire(&dir.0, UiKind::Tauri);
        match classify_instance_lock_result(reacquired) {
            LockStartupDecision::Acquired(lock) => {
                assert_eq!(lock.info().ui, UiKind::Tauri);
            }
            other => panic!("expected Acquired after GPUI lock dropped, got {other:?}"),
        }
    }
}
