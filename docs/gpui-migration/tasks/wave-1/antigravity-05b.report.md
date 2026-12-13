## Báo cáo phiếu wave-1 / antigravity-05b
Trạng thái: XONG

Tệp đã sửa/tạo:
- `crates/amdpit-host/tests/instance_lock_multiprocess.rs`
- `src-tauri/src/host.rs`
- `src-tauri/src/lib.rs` (chỉ phần khóa khởi động, `.setup`, và cờ `is_startup_rejected()` đầu `ExitRequested`/`Exit`)
- Tạo mới: `docs/gpui-migration/tasks/wave-1/antigravity-05b.report.md`

Tóm tắt thay đổi:
- **P1 — Bảo đảm tiến trình Tauri chạy chính trong `.setup` luôn giữ `InstanceLock` (`src-tauri/src/host.rs`, `src-tauri/src/lib.rs`):**
  - Thêm `host::ensure_setup_instance_lock(app)` gọi ngay sau `host::init(...)` trong `.setup`. Nếu tiến trình đã giữ `INSTANCE_LOCK` thì trả về ngay (0 chi phí). Nếu chưa giữ khóa (trường hợp 2 bản Tauri A & B mở sát nhau, A lấy khóa trước nhưng B thắng `tauri-plugin-single-instance` nên A chuyển tiếp rồi thoát), luồng nền trên `RuntimeBridge::global().handle().spawn_blocking` (không chặn `.setup`/UI) thử lấy lại khóa trong ngân sách ≤ 2 giây (`SETUP_LOCK_RETRY_BUDGET`).
  - Khi lấy được → lưu vào `INSTANCE_LOCK`. Khi chủ khóa thực sự là GPUI (đã xác minh PID sống hoặc quét dự phòng thấy GPUI) → đặt `STARTUP_REJECTED = true`, ẩn cửa sổ `"main"`, hiện cảnh báo và gọi `app.exit(0)`.
  - Thêm kiểm tra `if host::is_startup_rejected() { return; }` ở đầu `RunEvent::ExitRequested` và `RunEvent::Exit` trong `src-tauri/src/lib.rs` để bỏ qua toàn bộ dọn dẹp nghiệp vụ (`main_window_state`, `restore_mixed_model_profiles_for_app_exit`, tắt gateway/service) khi thoát do bị từ chối trong `.setup`.
- **P2 #1 — Sửa treo test 2 tiến trình khi `RUST_TEST_THREADS=1` (`crates/amdpit-host/tests/instance_lock_multiprocess.rs`):**
  - Tiến trình con truyền thêm `--test-threads=1 --quiet`, ghi `\nLOCKED <pid>\n` để luôn tách khỏi tiền tố `test <tên> ... ` của libtest.
  - Tiến trình cha tách luồng đọc stdout + kênh `mpsc`, tìm `LOCKED ` ở bất kỳ vị trí nào trong dòng qua `extract_locked_pid`, đối chiếu khớp `child.id()`, đặt timeout cứng 20 giây (`CHILD_IO_TIMEOUT`) cho cả bắt tay lẫn thoát (không dùng `sleep`), và gắn `Drop` guard trên `ChildHolder` luôn `kill()` + `wait()` tiến trình con nếu test panic hoặc hết giờ. Bổ sung unit test `extract_locked_pid_parses_both_clean_and_libtest_prefixed_lines`.
- **P2 #2 — Giới hạn ngân sách thử lại ≤ 300 ms và chỉ gọi `processes_fresh()` tối đa 1 lần (`src-tauri/src/host.rs`):**
  - Viết lại thành `resolve_lock_with_budget` với hạn chót đồng hồ `LOCK_RETRY_BUDGET = 300 ms` tính từ lúc bắt đầu (gồm cả thời gian chạy lẫn ngủ) thay vì 7 lần quét toàn hệ thống xen 6 lần ngủ 50 ms.
  - Kiểm tra PID còn sống ở từng vòng bằng `crate::modules::process::is_pid_running(pid)` (O(1) Win32 `OpenProcess` + `GetExitCodeProcess` từ `antigravity-06`, không quét toàn bộ tiến trình); `processes_fresh()` chỉ chạy **tối đa 1 lần duy nhất** ở nhánh dự phòng khi hết ngân sách.
- **P2 #3 — Không chặn nhầm trên metadata GPUI cũ có PID đã chết (`src-tauri/src/host.rs`):**
  - Trước khi trả `BlockByGpui` cho `info.ui == UiKind::Gpui`, bắt buộc xác minh `is_pid_alive(holder.pid)`. Nếu PID đã tắt, coi như metadata cũ/không rõ để thử lại trong ngân sách rồi mới rơi về kiểm tra dự phòng GPUI (nếu không có tiến trình GPUI đang chạy thì cho đi tiếp để `single-instance` kích hoạt Tauri).
- **Xử lý 2 mục "SỬA MỘT PHẦN" từ `codex-qa-03.report.md`:**
  - **P1 #3 (ghi log trước khóa ở `src-tauri/src/lib.rs:329`):** Đã chuyển `host::ensure_startup_instance_lock_or_exit()` lên **trước cả `logger::init_logger()`**, gom các thông điệp vào `Vec<StartupLockNote>` và chỉ gọi `host::log_startup_lock_notes(...)` sau khi `logger::init_logger()` chạy ở nhánh được phép đi tiếp. Nhánh bị GPUI chặn hiện `MessageBoxW` + `eprintln!` + `std::process::exit(0)` với **0 thao tác mở/tạo/ghi tệp** (kể cả không tạo `logs/` hay luồng dọn log).
  - **P1 #1 (cửa sổ giữa `LockFileEx` và đổi tên `.info` / tái sử dụng PID):** Nhờ thêm kiểm tra PID sống cho cả `Gpui` lẫn `Tauri`, cộng lưới an toàn `.setup` (`ensure_setup_instance_lock`) tự lấy lại hoặc từ chối an toàn nếu vào `.setup` mà chưa có khóa, khoảng hở khởi động song song đã được khóa kín ở cả 2 lớp; giới hạn cố hữu duy nhất còn lại là trên Windows `LockFileEx` độc quyền vẫn xảy ra trước `fs::rename` `.info` vài trăm micro-giây và nhánh dự phòng tên tiến trình GPUI không phân biệt 2 thư mục dữ liệu độc lập (cả hai đều đúng thiết kế đã duyệt).

Lệnh đã chạy và kết quả thật:
- `cargo test -p amdpit-host` (mặc định) → đạt (`4 passed` unit + `7 passed` `host_suite` + `3 passed` `instance_lock_multiprocess`, tổng `14 passed; 0 failed` trong `0.05s`).
- `$env:RUST_TEST_THREADS='1'; cargo test -p amdpit-host` → đạt (`4 + 7 + 3 = 14 passed; 0 failed` trong `0.07s`, không treo).
- `cargo clippy -p amdpit-host --all-targets -- -D warnings` → đạt (`0 warnings`, exit `0`).
- `cargo clippy -p amdpit-host --all-targets --features test-support -- -D warnings` → đạt (`0 warnings`, exit `0`).
- `cargo check -p amdpit-tools` → đạt (`0 errors`).
- `cargo test -p amdpit-tools --lib --no-run` + chạy trực tiếp binary test vừa biên dịch (kèm tệp `.exe.manifest` `Common-Controls v6` tạm trong `target/`, đã xóa sau khi chạy) với bộ lọc `host::tests` → đạt **8/8 test**:
  - `test host::tests::gpui_process_name_matcher_covers_expected_binaries ... ok`
  - `test host::tests::resolve_lock_blocks_immediately_when_held_by_live_gpui ... ok`
  - `test host::tests::resolve_lock_caps_total_budget_and_calls_gpui_scan_at_most_once ... ok`
  - `test host::tests::resolve_lock_continues_immediately_for_live_tauri_or_headless_and_io_error ... ok`
  - `test host::tests::resolve_lock_detects_real_gpui_holder_in_temp_dir ... ok`
  - `test host::tests::resolve_lock_does_not_false_block_on_stale_gpui_metadata_with_dead_pid ... ok`
  - `test host::tests::resolve_lock_retries_on_stale_tauri_info_and_blocks_when_gpui_publishes ... ok`
  - `test host::tests::resolve_setup_lock_reacquires_after_forwarding_tauri_instance_exits ... ok`
  - `test result: ok. 8 passed; 0 failed; 0 ignored; 0 measured; 380 filtered out; finished in 0.02s`
- Không build `.exe`, không commit.

Rủi ro / điểm cần Claude kiểm tra:
- **Ghi log khi bị chặn trước `init_logger()`:** Khi bị GPUI chặn ngay đầu `run()`, thông báo chỉ in ra `stderr` + `MessageBoxW` (không ghi `app.log`) để thỏa điều kiện tuyệt đối "0 thao tác ghi tệp trước khi lấy khóa" mà QA-03 chỉ ra.
- **Nhánh `.setup` từ chối muộn:** Trong kịch bản hiếm B thắng single-instance trong khi GPUI vừa chiếm khóa, `ensure_setup_instance_lock` chạy trên `RuntimeBridge` (≤ 2 giây) sẽ đặt `STARTUP_REJECTED = true`, ẩn `"main"`, hiện cảnh báo và gọi `app.exit(0)` bỏ qua toàn bộ dọn dẹp nghiệp vụ. Cần kiểm tra thực tế khi chạy 2 tiến trình Tauri mở sát nhau và đối chiếu với GPUI.

Câu hỏi:
- Không có.
