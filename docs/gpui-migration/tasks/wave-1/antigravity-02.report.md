## Báo cáo phiếu wave-1 / antigravity-02
Trạng thái: XONG

Tệp đã sửa/tạo:
- Sửa: `src-tauri/Cargo.toml` (chỉ thêm `amdpit-host = { path = "../crates/amdpit-host" }`)
- Tạo mới: `src-tauri/src/host.rs`
- Sửa: `src-tauri/src/lib.rs` (3 điểm: `pub mod host;`, `tauri::async_runtime::set(amdpit_host::RuntimeBridge::global().handle());`, và khởi tạo `InstanceLock` + `host::init` đầu `.setup`)
- Sửa: `Cargo.lock` (Cargo cập nhật phụ thuộc `amdpit-host` cho `amdpit-tools`; lưu ý trong cùng cây làm việc còn có diff `Cargo.lock` phát sinh song song từ `crates/amdpit-ui` của tác vụ khác)
- Tạo mới: `docs/gpui-migration/tasks/wave-1/antigravity-02.report.md`

Tóm tắt thay đổi:
- Thêm phụ thuộc `amdpit-host = { path = "../crates/amdpit-host" }` vào `src-tauri/Cargo.toml`.
- Tạo `src-tauri/src/host.rs`:
  - Cài đặt `TauriHost` triển khai `amdpit_host::Host` bọc `tauri::AppHandle`: `emit` (`AppHandle::emit` / `emit_to` giữ nguyên tên sự kiện và payload JSON cũ), `data_dir` (`config::get_data_dir()` fallback `config::get_shared_dir()`), `open_url` (`tauri_plugin_opener::OpenerExt`), `write_clipboard_text` (`tauri_plugin_clipboard_manager::ClipboardExt`), `show_notification` (`tauri_plugin_notification` trên non-macOS, `mac_notification_sys` trên thread nền ở macOS), `request_exit` / `request_restart` (gọi `floating_card_window::request_app_exit()` + `arm_force_exit_watchdog(15s)` + `app.exit(code)` / `app.request_restart()`), `ui_kind() -> UiKind::Tauri`.
  - Lưu `HostCtx` toàn cục trong `OnceLock<HostCtx>` với `host::init(app)` và `host::ctx() -> Option<&'static HostCtx>`.
  - Lưu `InstanceLock` toàn cục trong `OnceLock<InstanceLock>` suốt vòng đời app.
  - Áp dụng đúng điều chỉnh bắt buộc trong `antigravity-02.plan-review.md`: khi `InstanceLock::acquire` gặp `AlreadyHeld` với `info.ui == UiKind::Gpui`, ẩn cửa sổ `"main"` (nếu đã dựng), gọi `app.dialog().message("AMD+ Native đang chạy trên cùng dữ liệu. Hãy đóng nó trước.").title("AMD+").kind(MessageDialogKind::Warning).show(move |_| { exit_guard.trigger(); })` (KHÔNG dùng `blocking_show()` trên main thread trong `.setup`), kèm lưới an toàn `StartupConflictExitGuard` (Drop guard + `try_state::<Dialog<_>>` + `catch_unwind`) bảo đảm luôn gọi `request_app_exit()` + `app.exit(0)` nếu dialog không mở được hoặc bị hủy; trả `false` để `.setup` `return Ok(())` sớm mà không khởi chạy dịch vụ nền và không gây `panic!` của Tauri.
  - Khi `AlreadyHeld` với `ui == Tauri` / `Headless` / `None` hoặc lỗi `Io`: ghi cảnh báo và tiếp tục chạy bình thường.
  - Thêm 3 unit tests trong `src-tauri/src/host.rs` cho `classify_instance_lock_result` (bao gồm test lấy khóa thật trên thư mục tạm dưới `std::env::temp_dir()`, tự dọn, không đụng `~/.amdpit`).
- Nối vào `src-tauri/src/lib.rs`: khai báo `pub mod host;`, gọi `tauri::async_runtime::set(amdpit_host::RuntimeBridge::global().handle());` ngay trước `tauri::Builder::default()`, và gọi `host::acquire_startup_instance_lock` + `host::init` ngay đầu `.setup`.

Lệnh đã chạy và kết quả thật:
- `cargo test -p amdpit-host` → đạt (`HOST_TEST_EXIT=0`; `3 passed` unit + `4 passed` integration, `0 failed`).
- `cargo clippy -p amdpit-host -- -D warnings` → đạt (`HOST_CLIPPY_EXIT=0`, `0` cảnh báo).
- `cargo check -p amdpit-tools` → đạt (`TOOLS_CHECK_EXIT=0`, không lỗi biên dịch).
- `cargo test -p amdpit-tools --lib -- host` → **biên dịch đạt** (`Finished 'test' profile ... in 12m 57s`), nhưng khi Windows chạy binary `--lib` test (`target\debug\build\amdpit-tools\eaa226234f4a4560\out\amdpit_tools_lib-eaa226234f4a4560.exe`) bị lỗi môi trường Windows `0xc0000139 (STATUS_ENTRYPOINT_NOT_FOUND)`.
  - Đã kiểm chứng nguyên nhân gốc:
    1. Chạy thử test có sẵn không thuộc phiếu (`cargo test -p amdpit-tools --lib -- startup_minimized_tests`) cũng thoát y hệt `0xc0000139` (`BASELINE_LIB_TEST_EXIT=-1073741511`).
    2. Nguyên nhân: `amdpit_tools_lib` liên kết `COMCTL32.dll` (`TaskDialogIndirect` từ `tauri-plugin-dialog`/`rfd` và `tray-icon`), đòi hỏi SxS manifest `Microsoft.Windows.Common-Controls 6.0.0.0`, trong khi `tauri-build` chỉ nhúng manifest vào binary app (`bin`), không nhúng vào binary `--lib` test.
    3. Xác minh thực thi thật: sao chép binary test đã biên dịch sang `%TEMP%\amdpit-host-test-verify\test_runner.exe` kèm tệp `test_runner.exe.manifest` khai báo ComCtl32 v6 (không sửa bất kỳ tệp nào trong repo, dọn sạch `%TEMP%` sau khi chạy) và chạy `test_runner.exe host::tests --nocapture` → **đạt 3/3**:
       - `test host::tests::classify_lock_blocks_only_when_held_by_gpui ... ok`
       - `test host::tests::classify_lock_warns_and_continues_for_tauri_headless_missing_info_and_io_error ... ok`
       - `test host::tests::classify_lock_succeeds_and_detects_real_gpui_holder_in_temp_dir ... ok`
       - `test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 369 filtered out; finished in 0.02s` (`TEMP_RUNNER_EXIT=0`).
- `git status --short`:
  - Các tệp thuộc phiếu này: `M src-tauri/Cargo.toml`, `M src-tauri/src/lib.rs`, `?? src-tauri/src/host.rs`, `M Cargo.lock`, `docs/gpui-migration/tasks/wave-1/antigravity-02.report.md`.
  - Tệp từ tác vụ song song khác trong cây làm việc (phiếu này không chạm): `M Cargo.toml`, `?? crates/amdpit-ui/`, `M src-tauri/resources/bettergravity-catalog.json`, `M src-tauri/resources/bettergravity-patcher.zip`.

Rủi ro / điểm cần Claude kiểm tra:
- **Lỗi `0xc0000139` khi chạy `cargo test -p amdpit-tools --lib` trên Windows**: tồn tại sẵn với mọi lib test của `amdpit-tools` (kể cả `startup_minimized_tests`) do binary test không có manifest ComCtl32 v6. Phiếu này không cho phép sửa `src-tauri/build.rs` hay `.cargo/config.toml`; nếu Claude muốn `cargo test -p amdpit-tools --lib` chạy thẳng trên Windows ở các phiếu sau, có thể mở phiếu nhỏ bổ sung manifest ComCtl32 v6 cho target test trong `src-tauri/build.rs`.
- **Tách phạm vi khi commit**: `Cargo.toml`, `crates/amdpit-ui/` và phần crate GPUI trong `Cargo.lock` là từ phiếu song song của Codex; phần `bettergravity-*` cũng không thuộc phiếu này.
- **Kiểm chứng chạy app thật (Claude thực hiện)**: xây dựng và chạy thử `AMD+.exe` trên bản sao dữ liệu test để xác nhận (1) app khởi động bình thường & ghi `.app-instance.lock`, (2) mở lần 2 app Tauri vẫn kích hoạt cửa sổ cũ qua `single-instance`, (3) khi tạo trước khóa `UiKind::Gpui` thì hiện dialog cảnh báo tiếng Việt không treo và thoát êm.

Câu hỏi:
- Không có.
