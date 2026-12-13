# Kế hoạch thực hiện phiếu wave-1 / antigravity-05

**Trạng thái:** CẦN DUYỆT KẾ HOẠCH (chưa sửa bất kỳ mã nguồn nào)  
**Phiếu:** `docs/gpui-migration/tasks/wave-1/antigravity-05.md`  
**Nguồn QA:** `docs/gpui-migration/tasks/qa/codex-qa-01.report.md` (3 phát hiện P1 + 2 phát hiện P2; P3 chỉ ghi nhận, không xử lý)

---

## 1. Tóm tắt kiến trúc & luồng hiện tại (AGENT.md Bước 2)

- **`crates/amdpit-host/src/instance_lock.rs`**:
  - `InstanceLock::acquire(data_dir, owner)` mở `data_dir/.app-instance.lock`, gọi `fs2::FileExt::try_lock_exclusive()`, rồi ghi JSON 1 dòng vào tệp khóa và (trên Windows) dùng `fs::write` ghi thẳng bản sao `.app-instance.lock.info`. Lỗi ghi metadata chỉ log `warn`/`debug`, không phản ánh vào trạng thái trả về.
  - Khi bị tranh khóa (`AlreadyHeld`), `read_holder_info` đọc toàn bộ tệp bằng `read_to_string` không giới hạn kích thước.
- **`crates/amdpit-host/src/runtime.rs`**:
  - `RuntimeBridge::run` spawn 1 tác vụ chính (`inner = handle.spawn(fut)`) và 1 tác vụ thứ hai chờ `inner.await` rồi gửi qua `oneshot`. Future trả về chỉ giữ `rx`, nên khi caller drop future trước khi xong thì cả hai tác vụ Tokio vẫn chạy tiếp đến hết.
- **`src-tauri/src/lib.rs` + `src-tauri/src/host.rs`**:
  - Hiện tại `lib.rs:330,335` gọi `activity_log::record(...)` và `config::get_user_config()` trước khi dựng Tauri, rồi `acquire_startup_instance_lock` mới chạy ở đầu `.setup` (`lib.rs:394`).
  - Ở thời điểm `.setup`, Tauri 2.10.3 đã dựng cửa sổ `"main"` và bật IPC handler; nhánh từ chối GPUI chỉ ẩn `"main"`, hiện dialog plugin không chặn rồi gọi `app.exit(0)`, dẫn đến (a) cửa sổ WebView có thể kịp gửi IPC ghi dữ liệu trong lúc dialog mở, và (b) `RunEvent::ExitRequested`/`Exit` ở `lib.rs:2359-2436` vẫn chạy toàn bộ dọn dẹp nghiệp vụ (ghi `main_window_state`, phục hồi hồ sơ Codex mixed-model, tắt gateway).

---

## 2. Phân tích 5 phát hiện & rủi ro cần xử lý (AGENT.md Bước 3)

| # | Mức | Vị trí (`file:dòng`) | Nguyên nhân gốc & tác động | Cách khắc phục tối thiểu |
|---|---|---|---|---|
| P1 #1 | High | `crates/amdpit-host/src/instance_lock.rs:55-89`, `src-tauri/src/host.rs:153-181,215-251` | Khoảng hở giữa `try_lock_exclusive()` và công bố `.info`; `fs::write` cắt ngắn tại chỗ có thể để lại tệp rỗng/cũ (ví dụ bản `.info` còn ghi Tauri của phiên trước đã tắt); lỗi ghi bị bỏ qua âm thầm. | (1) Ghi `.app-instance.lock.info` theo kiểu ghi tệp tạm cùng thư mục + `flush` + `rename` nguyên tử; (2) thêm `info_published: bool` + `InstanceLock::info_published(&self)` và log `warn` khi ghi thất bại; (3) phía `src-tauri/src/host.rs`, khi `AlreadyHeld` mà `info` rỗng **hoặc** `info.pid` không còn sống (nghi bản cũ trong lúc GPUI đang công bố), thử lại tối đa 6 lần cách nhau 50 ms (≤ 300 ms tổng, chỉ ở đường khởi động trước khi có UI); nếu vẫn chưa rõ, kiểm tra `modules::process_snapshot::processes_fresh()` xem có tiến trình GPUI (`AMD+ Native.exe` / `amdpit-desktop.exe`) đang sống không → nếu có thì coi như `Gpui` và chặn. |
| P1 #2 | High | `src-tauri/src/host.rs:199-200`, `src-tauri/src/lib.rs:394-396,2359-2436` | Nhánh bị từ chối trong `.setup` thoát qua `app.exit(0)`, kích hoạt `RunEvent::ExitRequested` và `RunEvent::Exit` dọn dẹp nghiệp vụ (`main_window_state`, `restore_mixed_model_profiles_for_app_exit`, tắt gateway) lên dữ liệu của phiên GPUI đang giữ khóa. | Chuyển kiểm tra `InstanceLock` lên **đầu `run()`** (trước `activity_log::record`, `get_user_config`, `tauri::async_runtime::set`, `tauri::Builder`). Khi bị GPUI giữ khóa: hiện hộp thoại Win32 thuần (`MessageBoxW`; non-Windows: log + `eprintln!`) rồi `std::process::exit(0)` ngay — **không bao giờ** dựng Tauri hay chạy `ExitRequested`/`Exit`. Gỡ bỏ nhánh từ chối trong `.setup` và `StartupConflictExitGuard`. |
| P1 #3 | High | `src-tauri/src/lib.rs:330,335,367-396` | `activity_log::record` và `get_user_config` chạy trước khi kiểm khóa; cửa sổ `"main"` và IPC handler tồn tại trong lúc dialog cảnh báo mở, cho phép WebView gọi lệnh ghi (`ui_preferences`) hoặc kích hoạt lại qua `single-instance`. | Giải quyết triệt để cùng P1 #2 bằng việc kiểm tra `InstanceLock` ở đầu `run()` **trước** `activity_log::record`, `get_user_config` và `tauri::Builder`. Khi `AlreadyHeld` bởi Tauri đang sống: tiếp tục vào `tauri::Builder` để `tauri-plugin-single-instance` chuyển tiếp tham số & kích hoạt cửa sổ Tauri cũ như hành vi hiện tại. |
| P2 #1 | Medium | `crates/amdpit-host/src/runtime.rs:69-96` | `RuntimeBridge::run` spawn 2 tác vụ và thả handle; khi future trả về bị drop trước khi xong, tác vụ Tokio vẫn tiếp tục chạy (rò rỉ tác vụ nền, vi phạm AGENT.md §5.10). | Hợp nhất thành **1 tác vụ Tokio duy nhất** dùng `AssertUnwindSafe(fut).catch_unwind().await` (từ crate `futures` đã có) gửi kết quả qua `oneshot`; future trả về giữ `AbortOnDrop(Option<AbortHandle>)` tự gọi `abort()` nếu bị drop trước khi `rx.await` xong (`disarm()` khi hoàn tất). Bổ sung `RuntimeBridge::run_detached` (cùng cơ chế 1 tác vụ, không abort khi drop future) cho tác vụ ghi nền cần chạy độc lập. |
| P2 #2 | Medium | `crates/amdpit-host/src/instance_lock.rs:153-172` | `read_to_string` đọc toàn bộ `.app-instance.lock` và `.app-instance.lock.info` không giới hạn kích thước → rủi ro cấp phát lớn / chậm khởi động nếu tệp hỏng lớn. | Giới hạn đọc tối đa `4096` byte (`MAX_LOCK_INFO_BYTES = 4096`, dùng `Read::take(4097)` để phát hiện vượt ngưỡng) trên cả hai đường đọc; vượt ngưỡng thì log `warn` và trả `None`. |

---

## 3. Kế hoạch sửa tối thiểu chi tiết theo tệp (AGENT.md Bước 4)

### 3.1 `crates/amdpit-host/src/instance_lock.rs`
1. Hằng số `const MAX_LOCK_INFO_BYTES: usize = 4096;` và hàm `read_bounded_lock_info<R: Read>(reader: R) -> Option<LockInfo>` dùng `reader.take((MAX_LOCK_INFO_BYTES + 1) as u64).read_to_end(&mut buf)`:
   - Quá `4096` byte → `tracing::warn!` và trả `None`.
   - Áp dụng cho cả đọc trực tiếp từ `File` (`.app-instance.lock`) lẫn đọc bản sao `.app-instance.lock.info` (`File::open` thay vì `fs::read_to_string`).
2. Thêm trường `info_published: bool` vào `InstanceLock` và phương thức `pub fn info_published(&self) -> bool`.
3. Khi lấy được khóa độc quyền (`try_lock_exclusive() == Ok(())`):
   - Ghi JSON 1 dòng vào `.app-instance.lock` (`write_lock_payload`).
   - Trên Windows (`#[cfg(windows)]`), ghi bản sao `.app-instance.lock.info` bằng **ghi tệp tạm cùng `data_dir`** (`.app-instance.lock.info.<pid>.<seq>.tmp` → `write_all` + `flush` → `fs::rename` với retry ngắn nếu gặp tranh chấp tức thời; lỗi thì xóa tệp tạm).
   - Nếu bước ghi chính hoặc bước công bố bản sao thất bại → ghi `tracing::warn!` (không im lặng) và đặt `info_published = false`; ngược lại `info_published = true`.
4. Thêm phương thức `pub fn read_info(data_dir: &Path) -> Option<LockInfo>` (dùng đọc giới hạn ≤ 4 KiB) để caller có thể đọc lại metadata khi cần (không mở khóa).
5. Bổ sung unit tests trong `instance_lock.rs`:
   - Tệp metadata > 4 KiB (kể cả JSON hợp lệ đệm khoảng trắng > 4096 byte) → trả `None` và xác nhận số byte thực đọc ≤ 4097 (qua reader đếm byte).
   - `InstanceLock::info_published()` trả `true` khi ghi thành công.

### 3.2 `crates/amdpit-host/src/runtime.rs`
1. Viết lại `RuntimeBridge::run<F, T>`:
   - Chỉ spawn **1** tác vụ Tokio dùng `futures::FutureExt::catch_unwind(std::panic::AssertUnwindSafe(fut)).await` gửi `Result<T, BridgeError>` qua `oneshot`.
   - Future trả về giữ `AbortOnDrop(Option<tokio::task::AbortHandle>)`: nếu bị drop trước khi xong → `handle.abort()`; khi `rx.await` nhận kết quả xong → `guard.disarm()`.
2. Thêm `RuntimeBridge::run_detached<F, T>`:
   - Cùng cơ chế 1 tác vụ + `catch_unwind` + `oneshot`, không gắn `AbortOnDrop` để dùng cho tác vụ cần tiếp tục hoàn tất ngay cả khi UI đóng.
3. Không dùng `unsafe`, không thêm crate mới, không dùng `block_on` ở API công khai.

### 3.3 `crates/amdpit-host/tests/host_suite.rs` + `crates/amdpit-host/tests/instance_lock_multiprocess.rs`
1. Trong `host_suite.rs`:
   - Test `runtime_bridge_run_aborts_task_when_future_is_dropped`: dùng `oneshot` channel cho `started` + Drop guard gửi `dropped` (không dùng `sleep`), future chờ vô hạn (`futures::future::pending::<()>().await`), sau khi nhận `started` thì `drop(fut)` và xác nhận nhận được tín hiệu `dropped`.
   - Test `runtime_bridge_run_detached_continues_after_future_is_dropped`: drop future trả về rồi mở barrier/oneshot cho tác vụ chạy tiếp và xác nhận hoàn tất.
   - Test `instance_lock_rejects_oversized_metadata_file`: tạo tệp `.app-instance.lock` / `.app-instance.lock.info` kích thước 64 KiB, xác nhận không panic và `info` là `None`.
2. Tạo `crates/amdpit-host/tests/instance_lock_multiprocess.rs`:
   - Test 2 tiến trình thật (dùng chính `std::env::current_exe()` kèm biến môi trường `AMDPIT_HOST_LOCK_HELPER_DIR` / `AMDPIT_HOST_LOCK_HELPER_UI`, đồng bộ qua `stdout` `"LOCKED <pid>\n"` và `stdin` để đóng — **không dùng `sleep`**, **không dùng dữ liệu thật**):
     - Kịch bản 1: tiến trình con lấy khóa `UiKind::Gpui` trong thư mục tạm → tiến trình cha gọi `InstanceLock::acquire(..., UiKind::Tauri)` nhận `AlreadyHeld { info: Some(info) }` với `info.pid == child_pid != parent_pid` và `info.ui == UiKind::Gpui` → thả khóa con → cha lấy lại được khóa thành công.
     - Kịch bản 2: ghi sẵn bản `.app-instance.lock.info` cũ của `UiKind::Tauri` (PID giả), rồi cho tiến trình con `UiKind::Gpui` lấy khóa → xác nhận công bố nguyên tử ghi đè bản cũ và tiến trình cha đọc đúng `info.ui == UiKind::Gpui`, `info.pid == child_pid`.

### 3.4 `src-tauri/src/host.rs`
1. Thay `acquire_startup_instance_lock(app: &AppHandle)` + `StartupConflictExitGuard` + `show_gpui_conflict_dialog_and_exit` bằng luồng kiểm tra sớm trước Tauri:
   - `pub(crate) fn ensure_startup_instance_lock_or_exit()`:
     - Lấy `data_dir = resolve_host_data_dir()`.
     - Gọi `resolve_startup_lock_with_retries(...)` (tách thuần với callback kiểm tra tiến trình để test đơn vị không cần tiến trình thật):
       - Nếu `Ok(lock)` → lưu vào `INSTANCE_LOCK` (log warn nếu `!lock.info_published()`), tiếp tục chạy.
       - Nếu `AlreadyHeld`:
         - Nếu `info == Some(i)` với `i.ui == UiKind::Gpui` → `BlockByGpui`.
         - Nếu `info == None` hoặc `info == Some(i)` với `i.pid` **không còn sống** trong `modules::process_snapshot::processes_fresh()` → thử lại `InstanceLock::acquire` tối đa 6 lần cách nhau `50 ms` (≤ `300 ms` tổng; thoát sớm ngay khi lấy được khóa, hoặc thấy `Gpui`, hoặc thấy `Tauri` có PID đang sống).
         - Sau vòng thử lại, nếu vẫn chưa chắc chủ khóa (vẫn `None` hoặc `info.pid` đã chết): kiểm tra `modules::process_snapshot::processes_fresh()` xem có tiến trình GPUI (`"amd+ native.exe"`, `"amd+ native"`, `"amdpit-desktop.exe"`, `"amdpit-desktop"`) đang sống không → nếu có thì trả `BlockByGpui`; ngược lại trả `WarnAndContinue` (để `single-instance` xử lý mở lần 2 của Tauri hoặc phục hồi bình thường).
     - Khi quyết định là `BlockByGpui`:
       - Ghi `logger::log_warn(...)` (và `eprintln!` trên non-Windows).
       - Trên Windows (`#[cfg(target_os = "windows")]`): gọi `windows::Win32::UI::WindowsAndMessaging::MessageBoxW(None, PCWSTR(msg), PCWSTR(title), MB_OK | MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST)` với tiêu đề `"AMD+"` và nội dung `"AMD+ Native đang chạy trên cùng dữ liệu. Hãy đóng nó trước."`.
       - Gọi `std::process::exit(0)` ngay lập tức (chưa có bất kỳ ghi dữ liệu, Tauri runtime, cửa sổ hay IPC nào).
2. Giữ nguyên `TauriHost`, `host::init`, `host::ctx()`.
3. Cập nhật unit tests trong `src-tauri/src/host.rs`: kiểm đủ các nhánh mới (`Gpui` trực tiếp, `Tauri` PID sống → tiếp tục, `None`/stale PID + có tiến trình GPUI sống → `BlockByGpui`, `None` + không có tiến trình GPUI → `WarnAndContinue`, retry thành công khi khóa vừa nhả).

### 3.5 `src-tauri/src/lib.rs`
1. Trong `run()` (~dòng 329):
   - Giữ `logger::init_logger();` rồi gọi **ngay** `host::ensure_startup_instance_lock_or_exit();` **trước** `modules::activity_log::record(...)`, `modules::diagnostics::*`, `modules::config::get_user_config()`, `create_app_context()`, `tauri::async_runtime::set(...)` và `tauri::Builder::default()`.
2. Trong `.setup` (~dòng 394):
   - Gỡ bỏ `if !host::acquire_startup_instance_lock(app.handle()) { return Ok(()); }`, chỉ giữ lại `let _ = host::init(app.handle().clone());`.

---

## 4. Lệnh kiểm tra sau khi được duyệt

1. `cargo test -p amdpit-host` (gồm cả test 2 tiến trình thật `instance_lock_multiprocess`, test hủy tác vụ `RuntimeBridge::run`, test `run_detached`, test giới hạn 4 KiB).
2. `cargo test -p amdpit-host --features test-support`
3. `cargo clippy -p amdpit-host --all-targets -- -D warnings`
4. `cargo clippy -p amdpit-host --all-targets --features test-support -- -D warnings`
5. `cargo check -p amdpit-tools`
6. `git diff` & `git status --short` (xác nhận chỉ sửa đúng các tệp phiếu cho phép; không thêm crate mới; không commit).

---

## 5. Điểm xác nhận nhanh trước khi làm

1. **Vị trí `logger::init_logger()` so với `ensure_startup_instance_lock_or_exit()`**: giữ `logger::init_logger()` ngay trước `ensure_startup_instance_lock_or_exit()` (còn `activity_log::record`, `get_user_config`, `diagnostics`, `tauri::Builder` đều đứng sau khóa) để vẫn ghi được dòng cảnh báo xung đột vào `app.log` mà không đụng tệp dữ liệu nghiệp vụ nào — khuyến nghị. (Nếu Claude muốn thậm chí `logger::init_logger()` cũng đứng sau khóa và nhánh bị chặn chỉ dùng `MessageBoxW` + `eprintln!`, tôi có thể đặt khóa trước cả `logger::init_logger()`.)
2. **Danh sách tên tiến trình GPUI dự phòng khi metadata không đọc được**: kiểm tra `amd+ native.exe`, `amd+ native`, `amdpit-desktop.exe`, `amdpit-desktop` (không phân biệt hoa/thường) qua `modules::process_snapshot::processes_fresh()` — khuyến nghị.
3. **API `RuntimeBridge`**: giữ nguyên chữ ký `run<F, T>` (đổi hành vi thành abort khi future bị drop + 1 tác vụ duy nhất) và thêm `run_detached<F, T>` — khuyến nghị.

Chờ tín hiệu duyệt kế hoạch `antigravity-05` để bắt đầu triển khai.
