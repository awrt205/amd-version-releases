use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use amdpit_host::{
    BackendEvent, EventTarget, Host, HostCtx, HostError, InstanceLock, InstanceLockError,
    LockInfo, Notification, UiKind,
};
use tauri::Emitter;

pub(crate) const GPUI_CONFLICT_MESSAGE: &str =
    "AMD+ Native đang chạy trên cùng dữ liệu. Hãy đóng nó trước.";
const GPUI_PROCESS_NAMES: &[&str] = &[
    "amd+ native.exe",
    "amd+ native",
    "amdpit-desktop.exe",
    "amdpit-desktop",
];
const LOCK_RETRY_ATTEMPTS: usize = 6;
const LOCK_RETRY_INTERVAL: Duration = Duration::from_millis(50);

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
    use tauri::Manager;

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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ProcessProbe {
    pub pid_alive: bool,
    pub gpui_running: bool,
}

pub(crate) fn is_gpui_process_name(name_lower: &str) -> bool {
    GPUI_PROCESS_NAMES
        .iter()
        .any(|candidate| *candidate == name_lower)
}

fn probe_processes_for_lock(pid: Option<u32>) -> ProcessProbe {
    let procs = crate::modules::process_snapshot::processes_fresh();
    let pid_alive = pid.is_some_and(|target| procs.iter().any(|entry| entry.pid == target));
    let gpui_running = procs
        .iter()
        .any(|entry| is_gpui_process_name(&entry.name_lower));
    ProcessProbe {
        pid_alive,
        gpui_running,
    }
}

#[derive(Debug)]
pub(crate) enum LockStartupDecision {
    Acquired(InstanceLock),
    WarnAndContinue(String),
    BlockByGpui {
        info: Option<LockInfo>,
        message: &'static str,
    },
}

pub(crate) fn resolve_startup_lock_with_probe<F, P, S>(
    mut try_acquire: F,
    mut probe_processes: P,
    mut sleep_fn: S,
) -> LockStartupDecision
where
    F: FnMut() -> Result<InstanceLock, InstanceLockError>,
    P: FnMut(Option<u32>) -> ProcessProbe,
    S: FnMut(Duration),
{
    for attempt in 0..=LOCK_RETRY_ATTEMPTS {
        match try_acquire() {
            Ok(lock) => return LockStartupDecision::Acquired(lock),
            Err(InstanceLockError::Io(err)) => {
                return LockStartupDecision::WarnAndContinue(format!(
                    "[InstanceLock] Không thể tạo/mở tệp khóa dữ liệu ({}), tiếp tục chạy",
                    err
                ));
            }
            Err(InstanceLockError::AlreadyHeld { info: Some(info) })
                if info.ui == UiKind::Gpui =>
            {
                return LockStartupDecision::BlockByGpui {
                    info: Some(info),
                    message: GPUI_CONFLICT_MESSAGE,
                };
            }
            Err(InstanceLockError::AlreadyHeld { info }) => {
                let probe = probe_processes(info.as_ref().map(|entry| entry.pid));

                // Chủ khóa Tauri/Headless có PID đang sống: không cần chờ lại,
                // để `tauri-plugin-single-instance` xử lý kích hoạt cửa sổ hiện có.
                if let Some(ref holder) = info {
                    if probe.pid_alive {
                        return LockStartupDecision::WarnAndContinue(format!(
                            "[InstanceLock] Khóa dữ liệu đang được giữ bởi ui={} (pid={}, since={}), tiếp tục để single-instance xử lý",
                            holder.ui, holder.pid, holder.since
                        ));
                    }
                }

                // Metadata trống hoặc PID trong `.info` đã tắt (nghi bản cũ trong khoảng hở
                // tiến trình khác vừa chiếm khóa và đang công bố `.info`): thử lại ngắn ≤ 300ms.
                if attempt < LOCK_RETRY_ATTEMPTS {
                    sleep_fn(LOCK_RETRY_INTERVAL);
                    continue;
                }

                // Hết số lần thử lại mà chủ khóa vẫn chưa xác định được từ metadata:
                // dự phòng theo danh sách tiến trình GPUI đang sống để tránh mở song song.
                if probe.gpui_running {
                    return LockStartupDecision::BlockByGpui {
                        info,
                        message: GPUI_CONFLICT_MESSAGE,
                    };
                }

                return match info {
                    Some(holder) => LockStartupDecision::WarnAndContinue(format!(
                        "[InstanceLock] Khóa dữ liệu đang bị giữ với metadata cũ ui={} (pid={} không còn chạy, since={}) và không thấy tiến trình GPUI, tiếp tục chạy",
                        holder.ui, holder.pid, holder.since
                    )),
                    None => LockStartupDecision::WarnAndContinue(
                        "[InstanceLock] Khóa dữ liệu đang bị giữ nhưng không đọc được thông tin chủ sở hữu và không thấy tiến trình GPUI, tiếp tục chạy"
                            .to_string(),
                    ),
                };
            }
        }
    }

    LockStartupDecision::WarnAndContinue(
        "[InstanceLock] Không xác định được trạng thái khóa dữ liệu sau các lần thử lại, tiếp tục chạy"
            .to_string(),
    )
}

/// Lấy khóa `InstanceLock` sớm ngay đầu `run()` (trước `activity_log`, `get_user_config`,
/// `tauri::async_runtime::set` và `tauri::Builder`).
///
/// - Nếu lấy được khóa: giữ đến hết tiến trình trong `INSTANCE_LOCK`.
/// - Nếu `AMD+ Native` (GPUI) đang giữ khóa: hiện hộp thoại cảnh báo hệ điều hành thuần
///   (`MessageBoxW` trên Windows) và thoát ngay bằng `std::process::exit(0)` trước khi
///   dựng runtime Tauri, cửa sổ, IPC hay chạy `RunEvent::ExitRequested`/`Exit`.
/// - Nếu chính Tauri đang giữ khóa (hoặc không có GPUI đang chạy): ghi cảnh báo và
///   cho Tauri tiếp tục để `tauri-plugin-single-instance` chuyển tiếp tham số / kích hoạt
///   cửa sổ Tauri hiện có như cũ.
pub(crate) fn ensure_startup_instance_lock_or_exit() {
    let data_dir = resolve_host_data_dir();
    let decision = resolve_startup_lock_with_probe(
        || InstanceLock::acquire(&data_dir, UiKind::Tauri),
        probe_processes_for_lock,
        std::thread::sleep,
    );

    match decision {
        LockStartupDecision::Acquired(lock) => {
            let path_display = lock.path().display().to_string();
            let pid = lock.info().pid;
            if !lock.info_published() {
                crate::modules::logger::log_warn(&format!(
                    "[InstanceLock] Đã giữ khóa dữ liệu cho Tauri (pid={}) nhưng ghi metadata khóa thất bại",
                    pid
                ));
            }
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
        }
        LockStartupDecision::WarnAndContinue(warning) => {
            crate::modules::logger::log_warn(&warning);
        }
        LockStartupDecision::BlockByGpui { info, message } => {
            match info {
                Some(info) => crate::modules::logger::log_warn(&format!(
                    "[InstanceLock] Phát hiện AMD+ Native (ui={}, pid={}, since={}) đang giữ cùng thư mục dữ liệu ({}); dừng khởi chạy Tauri trước khi dựng runtime",
                    info.ui,
                    info.pid,
                    info.since,
                    data_dir.display()
                )),
                None => crate::modules::logger::log_warn(&format!(
                    "[InstanceLock] Khóa dữ liệu đang bị giữ và phát hiện tiến trình AMD+ Native đang chạy trên cùng thư mục dữ liệu ({}); dừng khởi chạy Tauri trước khi dựng runtime",
                    data_dir.display()
                )),
            }
            show_gpui_conflict_notice(message);
            std::process::exit(0);
        }
    }
}

#[cfg(target_os = "windows")]
fn show_gpui_conflict_notice(message: &'static str) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, MB_ICONWARNING, MB_OK, MB_SETFOREGROUND, MB_TOPMOST,
    };

    let text_wide: Vec<u16> = OsStr::new(message)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let title_wide: Vec<u16> = OsStr::new("AMD+")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    // SAFETY: `text_wide` và `title_wide` là buffer UTF-16 kết thúc bằng NUL tồn tại suốt lời gọi `MessageBoxW`.
    unsafe {
        let _ = MessageBoxW(
            None,
            PCWSTR(text_wide.as_ptr()),
            PCWSTR(title_wide.as_ptr()),
            MB_OK | MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST,
        );
    }
}

#[cfg(not(target_os = "windows"))]
fn show_gpui_conflict_notice(message: &'static str) {
    eprintln!("[AMD+] {}", message);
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
        is_gpui_process_name, resolve_startup_lock_with_probe, LockStartupDecision, ProcessProbe,
        GPUI_CONFLICT_MESSAGE, LOCK_RETRY_ATTEMPTS,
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
    fn resolve_lock_blocks_immediately_when_held_by_gpui() {
        let gpui_info = LockInfo {
            pid: 9876,
            ui: UiKind::Gpui,
            since: 1_765_600_000_000,
        };
        let mut sleeps = 0usize;
        let decision = resolve_startup_lock_with_probe(
            || {
                Err(InstanceLockError::AlreadyHeld {
                    info: Some(gpui_info.clone()),
                })
            },
            |_| panic!("probe should not run when metadata already identifies GPUI"),
            |_| sleeps += 1,
        );
        assert_eq!(sleeps, 0);
        match decision {
            LockStartupDecision::BlockByGpui { info, message } => {
                assert_eq!(info, Some(gpui_info));
                assert_eq!(message, GPUI_CONFLICT_MESSAGE);
            }
            other => panic!("expected BlockByGpui, got {other:?}"),
        }
    }

    #[test]
    fn resolve_lock_continues_immediately_for_live_tauri_or_headless_and_io_error() {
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
            InstanceLockError::Io(io::Error::new(io::ErrorKind::PermissionDenied, "denied")),
        ] {
            let mut sleeps = 0usize;
            let mut slot = Some(err);
            let decision = resolve_startup_lock_with_probe(
                || Err(slot.take().expect("single attempt")),
                |_| ProcessProbe {
                    pid_alive: true,
                    gpui_running: false,
                },
                |_| sleeps += 1,
            );
            assert_eq!(sleeps, 0);
            match decision {
                LockStartupDecision::WarnAndContinue(msg) => assert!(!msg.is_empty()),
                other => panic!("expected WarnAndContinue, got {other:?}"),
            }
        }
    }

    #[test]
    fn resolve_lock_retries_on_stale_tauri_info_and_blocks_when_gpui_publishes() {
        let stale_tauri = LockInfo {
            pid: 4444,
            ui: UiKind::Tauri,
            since: 10,
        };
        let gpui_info = LockInfo {
            pid: 5555,
            ui: UiKind::Gpui,
            since: 20,
        };
        let mut attempts = 0usize;
        let mut sleeps = 0usize;
        let decision = resolve_startup_lock_with_probe(
            || {
                attempts += 1;
                if attempts < 3 {
                    Err(InstanceLockError::AlreadyHeld {
                        info: Some(stale_tauri.clone()),
                    })
                } else {
                    Err(InstanceLockError::AlreadyHeld {
                        info: Some(gpui_info.clone()),
                    })
                }
            },
            |_| ProcessProbe {
                pid_alive: false,
                gpui_running: true,
            },
            |_| sleeps += 1,
        );
        assert_eq!(attempts, 3);
        assert_eq!(sleeps, 2);
        match decision {
            LockStartupDecision::BlockByGpui { info, message } => {
                assert_eq!(info, Some(gpui_info));
                assert_eq!(message, GPUI_CONFLICT_MESSAGE);
            }
            other => panic!("expected BlockByGpui after retry, got {other:?}"),
        }
    }

    #[test]
    fn resolve_lock_falls_back_to_gpui_process_detection_when_metadata_missing() {
        let mut sleeps = 0usize;
        let decision = resolve_startup_lock_with_probe(
            || Err(InstanceLockError::AlreadyHeld { info: None }),
            |_| ProcessProbe {
                pid_alive: false,
                gpui_running: true,
            },
            |_| sleeps += 1,
        );
        assert_eq!(sleeps, LOCK_RETRY_ATTEMPTS);
        match decision {
            LockStartupDecision::BlockByGpui { info, message } => {
                assert!(info.is_none());
                assert_eq!(message, GPUI_CONFLICT_MESSAGE);
            }
            other => panic!("expected fallback BlockByGpui, got {other:?}"),
        }
    }

    #[test]
    fn resolve_lock_warns_and_continues_when_metadata_missing_and_no_gpui_process() {
        let mut sleeps = 0usize;
        let decision = resolve_startup_lock_with_probe(
            || Err(InstanceLockError::AlreadyHeld { info: None }),
            |_| ProcessProbe {
                pid_alive: false,
                gpui_running: false,
            },
            |_| sleeps += 1,
        );
        assert_eq!(sleeps, LOCK_RETRY_ATTEMPTS);
        match decision {
            LockStartupDecision::WarnAndContinue(msg) => assert!(!msg.is_empty()),
            other => panic!("expected WarnAndContinue without GPUI process, got {other:?}"),
        }
    }

    #[test]
    fn resolve_lock_recovers_if_transient_contention_clears_during_retry() {
        let dir = TempDirGuard::new("retry-acquire");
        let mut attempts = 0usize;
        let mut sleeps = 0usize;
        let decision = resolve_startup_lock_with_probe(
            || {
                attempts += 1;
                if attempts == 1 {
                    Err(InstanceLockError::AlreadyHeld { info: None })
                } else {
                    InstanceLock::acquire(&dir.0, UiKind::Tauri)
                }
            },
            |_| ProcessProbe {
                pid_alive: false,
                gpui_running: false,
            },
            |_| sleeps += 1,
        );
        assert_eq!(attempts, 2);
        assert_eq!(sleeps, 1);
        match decision {
            LockStartupDecision::Acquired(lock) => {
                assert_eq!(lock.info().ui, UiKind::Tauri);
                assert!(lock.info_published());
            }
            other => panic!("expected Acquired after transient contention, got {other:?}"),
        }
    }

    #[test]
    fn resolve_lock_detects_real_gpui_holder_in_temp_dir() {
        let dir = TempDirGuard::new("gpui-holder");
        let gpui_lock = InstanceLock::acquire(&dir.0, UiKind::Gpui).expect("gpui acquires lock");
        assert!(gpui_lock.info_published());

        let decision = resolve_startup_lock_with_probe(
            || InstanceLock::acquire(&dir.0, UiKind::Tauri),
            |_| ProcessProbe {
                pid_alive: false,
                gpui_running: false,
            },
            |_| {},
        );
        match decision {
            LockStartupDecision::BlockByGpui {
                info: Some(info),
                message,
            } => {
                assert_eq!(info.ui, UiKind::Gpui);
                assert_eq!(info.pid, std::process::id());
                assert_eq!(message, GPUI_CONFLICT_MESSAGE);
            }
            other => panic!("expected BlockByGpui for real GPUI lock, got {other:?}"),
        }

        drop(gpui_lock);

        let reacquired = resolve_startup_lock_with_probe(
            || InstanceLock::acquire(&dir.0, UiKind::Tauri),
            |_| ProcessProbe {
                pid_alive: false,
                gpui_running: false,
            },
            |_| {},
        );
        match reacquired {
            LockStartupDecision::Acquired(lock) => {
                assert_eq!(lock.info().ui, UiKind::Tauri);
                assert!(lock.info_published());
            }
            other => panic!("expected Acquired after GPUI lock dropped, got {other:?}"),
        }
    }

    #[test]
    fn gpui_process_name_matcher_covers_expected_binaries() {
        assert!(is_gpui_process_name("amd+ native.exe"));
        assert!(is_gpui_process_name("amd+ native"));
        assert!(is_gpui_process_name("amdpit-desktop.exe"));
        assert!(is_gpui_process_name("amdpit-desktop"));
        assert!(!is_gpui_process_name("amd+.exe"));
        assert!(!is_gpui_process_name("amdpit-tools.exe"));
    }
}
