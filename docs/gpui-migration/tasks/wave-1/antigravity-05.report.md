## Báo cáo phiếu wave-1 / antigravity-05
Trạng thái: XONG

Tệp đã sửa/tạo:
- `crates/amdpit-host/src/instance_lock.rs` (sửa)
- `crates/amdpit-host/src/runtime.rs` (sửa)
- `crates/amdpit-host/tests/host_suite.rs` (sửa)
- `crates/amdpit-host/tests/instance_lock_multiprocess.rs` (tạo mới)
- `src-tauri/src/host.rs` (sửa)
- `src-tauri/src/lib.rs` (sửa)
- `docs/gpui-migration/tasks/wave-1/antigravity-05.report.md` (tạo mới)

Tóm tắt thay đổi:
- **P1 #1 (công bố metadata khóa nguyên tử & chặn cuộc đua khi mở song song):**
  - `crates/amdpit-host/src/instance_lock.rs`: chuyển ghi `.app-instance.lock.info` trên Windows sang ghi tệp tạm cùng `data_dir` (`.app-instance.lock.info.<pid>.<seq>.tmp` → `write_all` + `flush` → `fs::rename` với retry ngắn khi gặp `PermissionDenied`, dọn tệp tạm nếu lỗi); bổ sung trường `info_published: bool`, `InstanceLock::info_published(&self)`, `InstanceLock::read_info(data_dir)` và ghi `tracing::warn!` khi công bố thất bại thay vì bỏ qua im lặng.
  - `src-tauri/src/host.rs`: tách hàm thuần `resolve_startup_lock_with_probe` — khi `AlreadyHeld` với metadata trống hoặc PID trong `.info` không còn sống trong `modules::process_snapshot::processes_fresh()`, thử lại tối đa 6 lần cách nhau `50 ms` (≤ `300 ms` tổng; thoát sớm ngay khi lấy được khóa, thấy `Gpui`, hoặc thấy chủ khóa `Tauri`/`Headless` có PID đang sống); sau khi hết retry mà metadata vẫn chưa rõ thì kiểm tra danh sách tiến trình GPUI dự phòng (`amd+ native.exe`, `amd+ native`, `amdpit-desktop.exe`, `amdpit-desktop`) — nếu đang chạy thì coi như `BlockByGpui`.
- **P1 #2 & P1 #3 (kiểm khóa trước khi dựng Tauri / ghi dữ liệu / chạy `ExitRequested`):**
  - `src-tauri/src/lib.rs`: gọi `host::ensure_startup_instance_lock_or_exit()` ngay sau `logger::init_logger()` ở đầu `run()`, **trước** `modules::activity_log::record`, `modules::diagnostics::*`, `modules::config::get_user_config`, `tauri::async_runtime::set` và `tauri::Builder::default()`; gỡ bỏ `acquire_startup_instance_lock` trong `.setup` (chỉ giữ `host::init`).
  - `src-tauri/src/host.rs`: gỡ bỏ `StartupConflictExitGuard` và `show_gpui_conflict_dialog_and_exit` (không dùng `tauri-plugin-dialog` / `app.exit(0)`); khi bị GPUI chặn thì hiện hộp thoại Win32 thuần (`MessageBoxW` với `MB_OK | MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST`, non-Windows in `eprintln!`) rồi `std::process::exit(0)` ngay — không dựng cửa sổ, không mở IPC, không kích hoạt `RunEvent::ExitRequested`/`Exit`. Mở lần 2 của chính app Tauri vẫn đi thẳng qua `tauri-plugin-single-instance` (0 ms retry khi PID Tauri đang sống) để kích hoạt cửa sổ cũ như trước.
- **P2 #1 (`RuntimeBridge::run` hủy tác vụ khi future bị drop + 1 tác vụ Tokio duy nhất):**
  - `crates/amdpit-host/src/runtime.rs`: hợp nhất `RuntimeBridge::run` về 1 tác vụ Tokio duy nhất dùng `AssertUnwindSafe(fut).catch_unwind().await` gửi kết quả qua `oneshot`, gắn `AbortOnDrop(Option<AbortHandle>)` tự `abort()` khi future bị drop sớm và `disarm()` khi hoàn tất; thêm `RuntimeBridge::run_detached` dùng cùng cơ chế 1 tác vụ cho tác vụ nền không muốn bị hủy khi drop future.
- **P2 #2 (giới hạn kích thước đọc metadata khóa ≤ 4 KiB):**
  - `crates/amdpit-host/src/instance_lock.rs`: thêm `MAX_LOCK_INFO_BYTES = 4096` và `read_bounded_lock_info` dùng `Read::take(4097)` trên cả `.app-instance.lock` lẫn `.app-instance.lock.info`; vượt ngưỡng ghi `tracing::warn!` và trả `None`.
- **Kiểm thử bổ sung (không dùng `sleep`, không chạm `~/.amdpit`):**
  - `crates/amdpit-host/src/instance_lock.rs`: unit test `read_bounded_lock_info_rejects_oversized_input_and_caps_bytes_read` xác nhận đọc tối đa 4097 byte trên dữ liệu 64 KiB.
  - `crates/amdpit-host/tests/host_suite.rs`: bổ sung `runtime_bridge_run_aborts_task_when_future_is_dropped`, `runtime_bridge_run_detached_continues_after_future_is_dropped`, `instance_lock_rejects_oversized_metadata_file`, cùng kiểm tra `info_published()`.
  - `crates/amdpit-host/tests/instance_lock_multiprocess.rs`: 2 test 2 tiến trình thật (`std::env::current_exe()`, đồng bộ qua `stdout`/`stdin`) kiểm chứng loại trừ khóa chéo tiến trình, báo đúng `child_pid` + `UiKind::Gpui`, nhả khóa sau khi con thoát và ghi đè nguyên tử bản `.info` cũ của Tauri.
  - `src-tauri/src/host.rs`: cập nhật 8 unit tests phủ đủ mọi nhánh của `resolve_startup_lock_with_probe` và `is_gpui_process_name` với mock `sleep` rỗng.

Lệnh đã chạy và kết quả thật:
1. `cargo test -p amdpit-host` → **ĐẠT** (`4 passed` unit tests + `7 passed` `host_suite` + `2 passed` `instance_lock_multiprocess` + `0` doc-tests = **13/13 passed, 0 failed**).
2. `cargo test -p amdpit-host --features test-support` → **ĐẠT** (`4 passed` unit tests + `8 passed` `host_suite` + `2 passed` `instance_lock_multiprocess` + `0` doc-tests = **14/14 passed, 0 failed**).
3. `cargo clippy -p amdpit-host --all-targets -- -D warnings` → **ĐẠT** (`Finished dev profile in 1.68s`, 0 cảnh báo trên `amdpit-host`).
4. `cargo clippy -p amdpit-host --all-targets --features test-support -- -D warnings` → **ĐẠT** (`Finished dev profile in 1.79s`, 0 cảnh báo trên `amdpit-host`).
5. `cargo check -p amdpit-tools` → **ĐẠT** (`Finished dev profile in 3m 14s`, 0 lỗi, 0 cảnh báo mới tại `src-tauri/src/host.rs` và `src-tauri/src/lib.rs`).
6. `cargo check -p amdpit-tools --lib --tests` (bổ sung kiểm biên dịch cho 8 unit test mới trong `src-tauri/src/host.rs`) → **ĐẠT** (`Finished dev profile in 3m 54s`, 0 lỗi, 0 cảnh báo mới tại `src-tauri/src/host.rs`).
7. `git status --short` & `git diff --stat` → **ĐẠT** (chỉ 5 tệp sửa + 1 tệp test mới + báo cáo này, đều nằm trong danh sách phiếu cho phép; không chạm `Cargo.toml` / không thêm crate mới; chưa commit).

Rủi ro / điểm cần Claude kiểm tra:
- `src-tauri/src/host.rs` dùng `unsafe { MessageBoxW(...) }` trên `#[cfg(target_os = "windows")]` với 2 buffer UTF-16 kết thúc bằng NUL tồn tại suốt lời gọi (không thêm crate/feature mới vì `windows::Win32::UI::WindowsAndMessaging` đã có sẵn trong `src-tauri/Cargo.toml`). Không có `unsafe` trong `crates/amdpit-host`.
- Unit test nội bộ `src-tauri/src/host.rs` đã được xác nhận biên dịch sạch qua `cargo check -p amdpit-tools --lib --tests`, nhưng chưa chạy trực tiếp `cargo test -p amdpit-tools --lib` do đặc thù thiếu SxS manifest ComCtl32 v6 của binary `--lib` test trên Windows (`0xc0000139`, đã ghi nhận từ `antigravity-02`); toàn bộ logic khóa 2 tiến trình thật và `RuntimeBridge` đã chạy thật 100% trong `cargo test -p amdpit-host`.
- Chưa test tay mở app thật trên `~/.amdpit` vì `AMD+.exe` chính của người dùng đang chạy và phiếu cấm chạm dữ liệu thật.

Câu hỏi:
- Không có.
