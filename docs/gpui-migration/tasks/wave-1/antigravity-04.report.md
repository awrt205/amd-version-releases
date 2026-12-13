## Báo cáo phiếu wave-1 / antigravity-04

Trạng thái: XONG

Tệp đã sửa/tạo:
- `src-tauri/src/boot.rs` (tạo mới)
- `src-tauri/src/lib.rs`
- `src-tauri/src/modules/startup_warmup.rs`
- `src-tauri/src/modules/antigravity_ui_upgrade.rs`
- `src-tauri/src/modules/cli_discovery.rs`
- `src-tauri/src/commands/codex_instance_gateway_watchdog.rs`
- `src-tauri/src/modules/provider_token_keeper.rs`
- `src-tauri/src/modules/auto_local_import.rs`
- `src-tauri/src/modules/wakeup_failure_alerts.rs`
- `src-tauri/src/modules/antigravity_background_quota_refresh.rs`
- `src-tauri/src/modules/wakeup_scheduler.rs`
- `src-tauri/src/modules/codex_wakeup_scheduler.rs`
- `src-tauri/src/modules/workbuddy_auto_checkin.rs`
- `src-tauri/src/modules/trae_auto_checkin.rs`
- `src-tauri/src/modules/minimax_code_auto_checkin.rs`
- `docs/gpui-migration/tasks/wave-1/antigravity-04.report.md` (tạo mới)

Tóm tắt thay đổi:
- Tạo `src-tauri/src/boot.rs` (`pub mod boot;` trong `src-tauri/src/lib.rs`) theo Phương án 2 đã duyệt:
  - `BootOptions` (`for_tauri()` bật `run_webkit_checkpoint`, `for_gpui()` tắt `run_webkit_checkpoint`).
  - `ensure_shared_async_runtime()` bọc `tauri::async_runtime::set(RuntimeBridge::global().handle())` bằng `OnceLock<()>` chống gọi lặp.
  - `start_background_services(host: &HostCtx, opts: BootOptions)`: 1 điểm vào duy nhất cho GPUI, gọi tuần tự 3 pha `start_early_services` → `start_core_services` → `start_post_window_services`.
  - Mỗi pha có cờ `AtomicBool` riêng (`EARLY_SERVICES_STARTED`, `CORE_SERVICES_STARTED`, `POST_WINDOW_SERVICES_STARTED`) bảo đảm chống gọi lặp an toàn.
  - Thêm 3 unit test trong `boot::tests` (`boot_options_match_ui_defaults`, `phase_guard_claims_only_once`, `ensure_shared_async_runtime_is_idempotent`).
- Cập nhật `src-tauri/src/lib.rs`:
  - Gọi `boot::ensure_shared_async_runtime()` thay cho gọi trực tiếp `tauri::async_runtime::set(...)`.
  - Đưa `let _ = APP_HANDLE.set(app.handle().clone());` lên ngay sau `host::init` + `host::ensure_setup_instance_lock` (trước `boot::start_early_services`) để các đường làm mới tray Tauri bên trong dịch vụ nền luôn thấy `crate::get_app_handle() == Some(...)`.
  - `.setup` gọi đúng 3 pha `boot::start_early_services`, `boot::start_core_services`, `boot::start_post_window_services` tại đúng 3 vị trí cũ, giữ nguyên 100% thứ tự khởi động và thứ tự log (`[Startup]` → `[Updater]` → `[TokenKeeper]` → `[Tray]` → `[WorkbuddyAutoCheckin]`).
  - Giữ nguyên ở `.setup` theo kế hoạch đã duyệt: plugin desktop (`updater`, `process`, `autostart`), `commands::account::auto_refresh::run`, `codex_app_injection::restore_running_profiles`, `tauri::Listener("codex-local-access-usage-committed")`, `codex_oauth::restore_pending_oauth_listener`, `app_presence` (macOS), `deep_link`, `tray`, `floating_card_window`, `external_import`, `security_hardening`, `main_window_state`, `apply_startup_minimized`.
- Chuyển các module dịch vụ nền từ `AppHandle` sang `HostCtx` (giữ nguyên 100% tên sự kiện, payload, và wrapper tương thích cho nơi gọi Tauri cũ):
  - `startup_warmup.rs`: `spawn_background_warmup(host: HostCtx)` → giữ sự kiện `discord-presence-status-changed`.
  - `antigravity_ui_upgrade.rs`: `spawn_settings_sync_watcher(host: HostCtx)` → giữ các sự kiện `antigravity-ui-state-changed`, `antigravity:token-usage-live-updated`, `antigravity:live-quota-bridge-updated`.
  - `cli_discovery.rs`: `spawn_continuous_deep_scanner(host: HostCtx)` → giữ sự kiện `cli-deep-scan-updated`.
  - `codex_instance_gateway_watchdog.rs`: `start_mixed_model_gateway_watchdog(host: HostCtx)` → giữ sự kiện `codex:mixed-model-routing-unavailable` và thông báo qua `host.show_notification(Notification::new(...))`.
  - `provider_token_keeper.rs`: thêm `ensure_started_with_host(host: HostCtx)`, giữ wrapper `ensure_started(AppHandle)`; làm mới tray qua `crate::get_app_handle()`.
  - `auto_local_import.rs`: thêm `ensure_started_with_host(host: HostCtx)`, giữ wrapper `ensure_started` / `scan_now`; giữ sự kiện `auto-local-import:result` và `accounts:changed`; làm mới tray qua `crate::get_app_handle()`.
  - `wakeup_failure_alerts.rs` (helper phát sự kiện của 2 bộ lập lịch đánh thức): thêm `report_antigravity_with_host` / `report_codex_with_host`, giữ wrapper `report_antigravity` / `report_codex`; giữ sự kiện `wakeup:failure-alert`.
  - `antigravity_background_quota_refresh.rs` (helper phát sự kiện của `wakeup_scheduler`): thêm `schedule_with_host`, giữ wrapper `schedule`; giữ sự kiện `accounts:changed`.
  - `wakeup_scheduler.rs`: thêm các điểm vào `*_with_host` (`ensure_started_with_host`, `trigger_startup_tasks_if_needed_with_host`, `run_enabled_tasks_now_with_host`, `execute_pending_confirmation_with_host`, `check_and_handle_timeouts_with_host`), giữ toàn bộ wrapper `AppHandle` cho `commands/wakeup.rs`; giữ nguyên mọi sự kiện wakeup. Với nhánh `dispatch_with_confirmation` (phụ thuộc dialog xác nhận Tauri), lấy `crate::get_app_handle()` (chạy y nguyên trên Tauri; ghi log bỏ qua an toàn nếu chạy GPUI chưa có dialog xác nhận Tauri).
  - `codex_wakeup_scheduler.rs`: thêm `ensure_started_with_host`, `trigger_startup_tasks_if_needed_with_host`, `run_enabled_tasks_now_with_host`, giữ các wrapper `AppHandle` cho `commands/codex_account_commands.rs`; giữ sự kiện `codex://wakeup-quota-refreshed`, `codex://wakeup-task-finished`. Truyền `Option<&AppHandle>` (fallback `crate::get_app_handle()`) xuống `codex_wakeup_confirmation::dispatch` và `codex_wakeup::run_batch` để không mở rộng diff sang 2 tệp lớn này.
  - `workbuddy_auto_checkin.rs`, `trae_auto_checkin.rs`, `minimax_code_auto_checkin.rs`: thêm `*_with_host`, giữ wrapper `AppHandle`; giữ nguyên 100% sự kiện `*-auto-checkin-logs-changed` / `*-auto-checkin-config-changed` và làm mới tray qua `crate::get_app_handle()`.

Lệnh đã chạy và kết quả thật:
- `cargo check -p amdpit-tools` → ĐẠT (`Finished dev profile [unoptimized + debuginfo] target(s) in 49.83s`; 0 error, 0 warning mới ở cả 15 tệp sửa/tạo).
- `cargo test -p amdpit-host` → ĐẠT (14/14 bài kiểm tra đạt: 4 unit test `amdpit_host` + 7 test `host_suite` + 3 test `instance_lock_multiprocess`; 0 thất bại).
- `cargo clippy -p amdpit-host -- -D warnings` → ĐẠT (`Finished dev profile [unoptimized + debuginfo] target(s) in 0.93s`; 0 warning, 0 error).
- Chạy thêm unit test mới `boot::tests` (qua `cargo test -p amdpit-tools --lib --no-run` + manifest Common-Controls v6 tạm trong `target/` rồi xóa ngay):
  - `boot::tests::boot_options_match_ui_defaults ... ok`
  - `boot::tests::ensure_shared_async_runtime_is_idempotent ... ok`
  - `boot::tests::phase_guard_claims_only_once ... ok`
  - `test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 388 filtered out; finished in 0.00s`
- Chưa build `.exe` và chưa chạy app thật (đúng quy định phiếu: Claude build và chạy thật để so log khởi động trước/sau).

Rủi ro / điểm cần Claude kiểm tra:
- Có thêm 2 tệp helper phát sự kiện nằm ngay trong chuỗi gọi của `wakeup_scheduler` / `codex_wakeup_scheduler` mà kế hoạch ban đầu chưa tách tên dòng riêng: `src-tauri/src/modules/wakeup_failure_alerts.rs` và `src-tauri/src/modules/antigravity_background_quota_refresh.rs` (cả hai chỉ đổi `.emit` → `host.emit_json` và giữ wrapper `AppHandle` tương thích ngược, không đổi hành vi hay tên sự kiện).
- Khi chạy thực tế bản Tauri: kiểm tra thứ tự log khởi động (`[Startup]` → `[Updater]` → `[TokenKeeper]` → `[Tray]` → `[WorkbuddyAutoCheckin]`, cùng các dòng `[WS]`, `[HandoffWatchdog]`, `[CodexWakeup]`) và kiểm tra làm mới khay hệ thống sau auto-checkin / auto-local-import / token-keeper (vì `APP_HANDLE` được gán sớm ngay đầu `.setup` trước `boot::start_early_services`).
- Trong Đợt 2/4 khi giao diện GPUI hoạt động đầy đủ: `codex_wakeup_confirmation::dispatch` và `codex_wakeup::run_batch` (khi dùng chế độ `confirm` hoặc emit progress chi tiết từng account) sẽ cần chuyển tiếp từ `Option<&AppHandle>` sang `HostCtx` để hỗ trợ hộp thoại xác nhận trên GPUI (hiện chế độ `auto` mặc định chạy bình thường không cần Tauri).

Câu hỏi:
- Không có câu hỏi chặn. Đã dừng sau Giai đoạn B chờ duyệt trước khi sang Giai đoạn C (`crates/amdpit-ui`).
