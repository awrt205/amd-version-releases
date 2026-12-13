# Kế hoạch thực hiện phiếu wave-1 / antigravity-02

**Trạng thái:** CẦN DUYỆT KẾ HOẠCH (chưa chỉnh sửa bất kỳ mã nguồn nào)  
**Phiếu:** `docs/gpui-migration/tasks/wave-1/antigravity-02.md`  
**Nguyên tắc:** Chỉ nối `amdpit-host` (`TauriHost`, runtime dùng chung, `InstanceLock`) vào app Tauri; chưa chuyển bất kỳ module nào sang `HostCtx`; giữ nguyên 100% hành vi, tên sự kiện/payload và đường dẫn dữ liệu cũ.

---

## 1. Tóm tắt kiến trúc & luồng khởi động hiện tại (AGENT.md Bước 2)

- **Điểm vào (`src-tauri/src/main.rs:5-30` → `src-tauri/src/lib.rs:321`)**:
  - `main()` chạy hardening sớm và các nhánh tiến trình con/CLI ngắn (`try_run_amd_studio`, `try_run_antigravity_background_worker`, `try_run_codebuddy_cli`, `try_run_codex_cli_resume`, ...), sau đó gọi `amdpit_tools_lib::run()`.
  - `run()` kiểm tra 2 nhánh thoát sớm (`frontend_smoke::try_run()`, `codex_continuity_worker::try_run()`), khởi tạo logger, activity log, panic hook, frontend ready watchdog, đọc `modules::config::get_user_config()`, tạo `context = create_app_context()`, rồi cấu hình `tauri::Builder::default()` (dòng 355).
- **Đăng ký plugin & thứ tự chạy (`src-tauri/src/lib.rs:355-385`, `tauri 2.10.3/src/app.rs:2289, 1297-1298, 2370-2381`)**:
  - Các plugin đã cài sẵn: `clipboard-manager`, `dialog`, `fs`, `opener`, `notification`, `deep-link`, `single-instance`.
  - Trong `Builder::build(context)` (`tauri-2.10.3/src/app.rs:2289`), `app.manager.initialize_plugins(handle)?` chạy **trước** `app.run(...)`.
  - Cụ thể với `tauri-plugin-single-instance 2.4.1` (`src/platform_impl/windows.rs:56-96`): khi mở lần 2 app Tauri, plugin phát hiện mutex `ERROR_ALREADY_EXISTS`, gửi `WM_COPYDATA` sang instance cũ để kích hoạt cửa sổ, rồi gọi `app.cleanup_before_exit(); std::process::exit(0);` — tiến trình thứ 2 kết thúc trước khi vào `.setup`.
  - Sau đó trong `app.run(...)` khi nhận `RuntimeRunEvent::Ready` (`tauri-2.10.3/src/app.rs:1297-1298, 2373-2381`), Tauri tạo cửa sổ `"main"` từ config rồi mới gọi closure `.setup(app)`.
- **Các cơ chế hệ thống đang dùng trong `src-tauri`**:
  - **Thư mục dữ liệu**: `modules::config::get_data_dir()` (`config.rs:1880-1882`) gọi thẳng `modules::account::get_data_dir()` (`account.rs:218-246`, ưu tiên biến môi trường `AMDPIT_TOOLS_TEST_DATA_DIR`/`AMDPIT_TEST_DATA_DIR`/`AMDPIT_TOOLS_DATA_DIR` rồi `modules::data_paths::resolve_data_dir()`); fallback không-Result là `modules::config::get_shared_dir()` (`config.rs:1886-1889`).
  - **Mở URL**: `tauri_plugin_opener::OpenerExt` → `app.opener().open_url(url, None::<&str>)` (`authorization_browser.rs:337-340`).
  - **Clipboard**: `tauri_plugin_clipboard_manager::ClipboardExt` → `app.clipboard().write_text(text)` (plugin đã đăng ký tại `lib.rs:356`, chữ ký xác minh trong `tauri-plugin-clipboard-manager 2.3.3/src/desktop.rs:31`).
  - **Thông báo hệ thống**: `#[cfg(not(target_os = "macos"))]` dùng `tauri_plugin_notification::NotificationExt` (`app.notification().builder().title(...).body(...).show()`, giống `floating_card_window.rs:825-835` và `antigravity_auto_switch_notify.rs:107-113`); `#[cfg(target_os = "macos")]` dùng `mac_notification_sys` trên thread nền (`antigravity_auto_switch_notify.rs:116-133`).
  - **Thoát / khởi động lại**: gọi `modules::floating_card_window::request_app_exit()` + `modules::app_lifecycle::arm_force_exit_watchdog(Duration::from_secs(15))` + `app.exit(code)` hoặc `app.request_restart()` (giống `lib.rs:860-865` và `system_app_commands.rs:392-406`).

---

## 2. Bằng chứng xác minh `tauri::async_runtime::set` (Tauri 2.10.3)

Đã đọc trực tiếp nguồn `tauri-2.10.3/src/async_runtime.rs`:
- Dòng 29: `static RUNTIME: OnceLock<GlobalRuntime> = OnceLock::new();`
- Dòng 246–253:
  ```rust
  pub fn set(handle: TokioHandle) {
    RUNTIME
      .set(GlobalRuntime {
        runtime: None,
        handle: RuntimeHandle::Tokio(handle),
      })
      .unwrap_or_else(|_| panic!("runtime already initialized"))
  }
  ```
- Dòng 256–285: mọi lời gọi `tauri::async_runtime::{handle, block_on, spawn, spawn_blocking}` đều gọi `RUNTIME.get_or_init(default_runtime)` và ủy quyền sang `GlobalRuntime.handle` (`RuntimeHandle::Tokio(handle)`) khi `runtime: None`.
- Dòng 224: tài liệu Tauri yêu cầu không được drop `TokioRuntime` gốc. `amdpit_host::RuntimeBridge::global()` giữ `tokio::runtime::Runtime` trong `static GLOBAL: OnceLock<RuntimeBridge>` nên runtime tồn tại suốt vòng đời tiến trình (`'static`), không bao giờ bị drop.
- Đã kiểm tra toàn bộ các module được gọi trong `lib.rs:321-354` trước `tauri::Builder::default()` (`frontend_smoke`, `codex_continuity_worker`, `logger`, `activity_log`, `diagnostics`, `config`, `main_window_state`): **0 lời gọi** `tauri::async_runtime::*` xảy ra trước dòng 355.
- **Kết luận:** Gọi `tauri::async_runtime::set(amdpit_host::RuntimeBridge::global().handle());` ngay trước `tauri::Builder::default()` tại `src-tauri/src/lib.rs:~355` (sau các nhánh thoát sớm `frontend_smoke` và `codex_continuity_worker`) là hợp lệ 100%; mọi `tauri::async_runtime::spawn` / `spawn_blocking` hiện có sẽ chạy trên đúng runtime `amdpit-rt` của `RuntimeBridge`.

---

## 3. Liệt kê rủi ro & điểm cần tránh (AGENT.md Bước 3)

| # | Vị trí | Loại vấn đề | Nguyên nhân & tác động | Mức độ |
|---|---|---|---|---|
| 1 | `tauri-2.10.3/src/app.rs:1298-1299` (khi xử lý `InstanceLock` trong `lib.rs:.setup`) | Rủi ro crash/panic | Nếu closure `.setup` trả `Err(...)`, Tauri gọi `panic!("Failed to setup app: {e}")`. Do đó khi `InstanceLock` báo `AlreadyHeld` bởi `UiKind::Gpui`, **không được** trả `Err` từ `.setup` mà phải ẩn cửa sổ `"main"` (nếu đã dựng), hiện dialog, gọi `request_app_exit()` + `app.handle().exit(0)` và `return Ok(())` sớm trước khi khởi động dịch vụ nền. | Critical |
| 2 | `src-tauri/src/lib.rs:355` (`tauri::async_runtime::set`) | Rủi ro crash/panic | `tauri::async_runtime::set` sẽ panic nếu gọi sau khi bất kỳ code nào đã chạm `tauri::async_runtime::*` hoặc nếu `run()` bị gọi 2 lần trong cùng tiến trình. Phải đặt trước `tauri::Builder::default()` và sau các nhánh thoát sớm (`frontend_smoke`, `codex_continuity_worker`). | High |
| 3 | `src-tauri/src/lib.rs:385-410` (thứ tự trong `.setup`) | Rủi ro race dữ liệu / rò rỉ tài nguyên | `modules::startup_warmup::spawn_background_warmup` (dòng 387), `codex_quota_history::start_maintenance` (dòng 406), `claude_account::start_desktop_storage_maintenance` (dòng 407) và các dịch vụ nền sau đó ghi dữ liệu trên `data_dir`. Phải kiểm tra `InstanceLock` **ngay đầu `.setup`** (trước dòng 386) để nếu `Gpui` đang giữ khóa thì thoát êm mà không khởi chạy bất kỳ dịch vụ nền nào. | High |
| 4 | `src-tauri/src/lib.rs:2346-2352` (`RunEvent::ExitRequested`) | Rủi ro treo thoát khi từ chối khởi chạy | Khi bị `Gpui` giữ khóa và gọi `app.handle().exit(0)`, phải gọi `modules::floating_card_window::request_app_exit()` trước `exit(0)` để bảo đảm không nhánh nào ngăn thoát; đồng thời lưu `InstanceLock` vào `OnceLock<InstanceLock>` (trong `src-tauri/src/host.rs`) khi lấy được khóa để khóa không bị drop sớm khi `.setup` kết thúc. | High |
| 5 | `src-tauri/src/host.rs` (`TauriHost::show_notification`, `write_clipboard_text`, `data_dir`) | Rủi ro đơ UI / lỗi nền tảng | Trên macOS, gửi thông báo đồng bộ trên main thread có thể gây giật → giữ nguyên pattern `std::thread::spawn` + `mac_notification_sys` đang dùng ở `antigravity_auto_switch_notify.rs:116-133`; trên Windows/Linux dùng `tauri_plugin_notification`. `data_dir()` không được `.unwrap()`, fallback sang `modules::config::get_shared_dir()`. Dialog báo `AMD+ Native` chỉ hiển thị ở nhánh thoát sớm khi khởi động (trước khi chạy app), chấp nhận `blocking_show()` để người dùng đọc xong mới đóng tiến trình. | Medium |
| 6 | `crates/amdpit-host/src/instance_lock.rs` (Windows `LockFileEx`) | Ghi nhận tương tác đa tiến trình | `amdpit-host` đã ghi bản sao `.app-instance.lock.info` trên Windows để tiến trình Tauri đọc được `LockInfo { ui: Gpui, pid, since }` ngay cả khi tiến trình GPUI đang giữ `LockFileEx`. Nếu không đọc được `info` (`None`) hoặc `ui != Gpui`, app Tauri ghi cảnh báo và vẫn chạy tiếp theo đúng yêu cầu phiếu. | Low |

---

## 4. Kế hoạch sửa tối thiểu (AGENT.md Bước 4)

### Danh sách tệp sẽ sửa / tạo (đúng phạm vi phiếu cho phép)
1. **`src-tauri/Cargo.toml`**:
   - Chỉ thêm 1 dòng trong `[dependencies]` (cạnh `amdpit-core`):
     `amdpit-host = { path = "../crates/amdpit-host" }`
2. **`Cargo.lock`**:
   - Chỉ nhận thay đổi tự động do Cargo cập nhật phụ thuộc `amdpit-host` cho `amdpit-tools` (không thêm crate ngoài).
3. **Tạo mới `src-tauri/src/host.rs`**:
   - Định nghĩa `pub struct TauriHost { app: tauri::AppHandle }` triển khai `amdpit_host::Host`:
     - `emit(&self, event: BackendEvent)` → `EventTarget::All` gọi `self.app.emit(event.name.as_str(), event.payload)`; `EventTarget::Window(label)` gọi `self.app.emit_to(label, event.name.as_str(), event.payload)` (log warn nếu lỗi, giữ nguyên tên + payload JSON cũ).
     - `data_dir(&self) -> PathBuf` → `crate::modules::config::get_data_dir().unwrap_or_else(|_| crate::modules::config::get_shared_dir())`.
     - `open_url(&self, url: &str)` → `tauri_plugin_opener::OpenerExt::opener(&self.app).open_url(url, None::<&str>)`.
     - `write_clipboard_text(&self, text: String)` → `tauri_plugin_clipboard_manager::ClipboardExt::clipboard(&self.app).write_text(text)`.
     - `show_notification(&self, n: Notification)` → `tauri_plugin_notification` (non-macOS) / `mac_notification_sys` trên thread nền (macOS).
     - `request_exit(&self, code: i32)` → `floating_card_window::request_app_exit()` + `app_lifecycle::arm_force_exit_watchdog(15s)` + `self.app.exit(code)`.
     - `request_restart(&self)` → `floating_card_window::request_app_exit()` + `app_lifecycle::arm_force_exit_watchdog(15s)` + `self.app.request_restart()`.
     - `ui_kind(&self) -> UiKind` → `UiKind::Tauri`.
   - Trạng thái toàn cục:
     - `static HOST_CTX: OnceLock<HostCtx>` + `pub fn init(app: tauri::AppHandle) -> &'static HostCtx` + `pub fn ctx() -> Option<&'static HostCtx>`.
     - `static INSTANCE_LOCK: OnceLock<InstanceLock>` giữ khóa sống suốt vòng đời app.
   - Logic khởi động khóa (tách hàm thuần để unit test không cần `AppHandle`):
     - `pub(crate) const GPUI_CONFLICT_MESSAGE: &str = "AMD+ Native đang chạy trên cùng dữ liệu. Hãy đóng nó trước.";`
     - `pub(crate) enum LockStartupDecision { Acquired(InstanceLock), WarnAndContinue(String), BlockByGpui { info: LockInfo, message: &'static str } }`
     - `pub(crate) fn classify_instance_lock_result(result: Result<InstanceLock, InstanceLockError>) -> LockStartupDecision`:
       - `Ok(lock)` → `Acquired(lock)`
       - `Err(InstanceLockError::AlreadyHeld { info: Some(info) }) if info.ui == UiKind::Gpui` → `BlockByGpui { info, message: GPUI_CONFLICT_MESSAGE }`
       - `Err(InstanceLockError::AlreadyHeld { info })` (trường hợp `ui == Tauri`, `ui == Headless`, hoặc `None`) → `WarnAndContinue(...)`
       - `Err(InstanceLockError::Io(err))` → `WarnAndContinue(...)`
     - `pub(crate) fn acquire_startup_instance_lock(app: &tauri::AppHandle) -> bool`:
       - Lấy `data_dir` đúng từ `config::get_data_dir()` (fallback `config::get_shared_dir()`), gọi `InstanceLock::acquire(&data_dir, UiKind::Tauri)`, phân loại qua `classify_instance_lock_result`:
         - `Acquired(lock)` → lưu vào `INSTANCE_LOCK`, ghi log info, trả `true` (tiếp tục khởi động).
         - `WarnAndContinue(msg)` → ghi `logger::log_warn`, trả `true` (vẫn chạy tiếp).
         - `BlockByGpui { info, message }` → ghi `logger::log_warn` (kèm `pid`/`since`), ẩn cửa sổ `"main"` nếu đang tồn tại (`if let Some(main) = app.get_webview_window("main") { let _ = main.hide(); }`), hiển thị hộp thoại thông báo qua `tauri_plugin_dialog::DialogExt` (`app.dialog().message(message).title("AMD+").kind(MessageDialogKind::Warning).blocking_show()`), gọi `modules::floating_card_window::request_app_exit()` và `app.exit(0)`, trả `false` (để `.setup` dừng sớm bằng `return Ok(())`).
   - Unit tests (`#[cfg(test)] mod tests`) trong `src-tauri/src/host.rs`:
     - Test `classify_instance_lock_result` cho đủ 5 tình huống: `Ok(lock)` (trên thư mục tạm riêng dưới `std::env::temp_dir()`, tự dọn, không đụng `~/.amdpit`), `AlreadyHeld(Gpui)` → `BlockByGpui` kèm đúng thông điệp tiếng Việt có dấu, `AlreadyHeld(Tauri)` → `WarnAndContinue`, `AlreadyHeld(Headless)` → `WarnAndContinue`, `AlreadyHeld(None)` → `WarnAndContinue`, và `Io` → `WarnAndContinue`.
4. **`src-tauri/src/lib.rs`** (chỉ 3 điểm chạm tối thiểu):
   - Khai báo `pub mod host;` cùng nhóm `mod` đầu tệp (~dòng 6).
   - Trước `let app = tauri::Builder::default()` (~dòng 355): gọi `tauri::async_runtime::set(amdpit_host::RuntimeBridge::global().handle());`.
   - Đầu closure `.setup(move |app| { ... })` (~dòng 386, trước `qoder_oauth` và `startup_warmup`):
     1. Kiểm tra khóa: `if !host::acquire_startup_instance_lock(app.handle()) { return Ok(()); }`
     2. Khởi tạo `HostCtx`: `let _ = host::init(app.handle().clone());`

### Những việc KHÔNG làm trong phiếu này
- Không chuyển bất kỳ module/command nào sang `HostCtx` (để phiếu sau làm theo lô).
- Không sửa `src/**`, không thêm crate nào ngoài `amdpit-host`, không build `.exe`, không chạy app trên `~/.amdpit` thật, không commit.

---

## 5. Cách kiểm tra sau khi được duyệt

1. `cargo test -p amdpit-host`
2. `cargo clippy -p amdpit-host -- -D warnings`
3. `cargo check -p amdpit-tools`
4. `cargo test -p amdpit-tools --lib -- host`
5. `git diff` & `git status --short` (xác nhận chỉ có đúng các tệp trong mục "Được phép sửa / tạo").

---

## 6. Điểm xác nhận nhanh trước khi làm (nếu Claude muốn điều chỉnh)

1. **Tên/vị trí module**: chọn `src-tauri/src/host.rs` (`pub mod host;`, truy cập `crate::host::ctx()`) — khuyến nghị vì khớp trực tiếp `host::ctx()` nêu trong phiếu.
2. **Cách thoát êm khi `Gpui` giữ khóa**: ẩn cửa sổ `"main"` (nếu đã dựng), hiện `DialogExt::message(...).blocking_show()`, gọi `floating_card_window::request_app_exit()` + `app.exit(0)` rồi trả `Ok(())` sớm trong `.setup` (tránh `panic!` của Tauri khi `.setup` trả `Err`) — khuyến nghị.
3. **Trường hợp `AlreadyHeld` với `UiKind::Headless` hoặc lỗi `Io`**: ghi cảnh báo và vẫn cho app chạy tiếp (giống `UiKind::Tauri` và `None`), chỉ chặn khi `info.ui == UiKind::Gpui` — khuyến nghị.

Chờ phản hồi **"Duyệt kế hoạch antigravity-02"** để bắt đầu sửa mã.
