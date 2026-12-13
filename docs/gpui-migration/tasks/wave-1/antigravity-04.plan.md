# Kế hoạch thực hiện phiếu wave-1 / antigravity-04 (Giai đoạn B)

**Trạng thái:** CẦN DUYỆT KẾ HOẠCH (chưa sửa bất kỳ mã nguồn nào)  
**Phiếu:** `docs/gpui-migration/tasks/wave-1/antigravity-04.md` (Giai đoạn B của `antigravity-final-0-3.md`)  
**Mục tiêu:** Tách toàn bộ dịch vụ nền không phụ thuộc cửa sổ/WebView/tray Tauri ra khỏi closure `.setup` của `src-tauri/src/lib.rs` vào `amdpit_tools_lib::boot::start_background_services(host: &HostCtx, opts: BootOptions)`, giữ nguyên 100% hành vi, tên sự kiện/payload và thứ tự khởi động cho Tauri, đồng thời sẵn sàng cho `crates/amdpit-desktop` (GPUI — Giai đoạn D) dùng chung.

---

## 1. Tóm tắt kiến trúc & luồng khởi động hiện tại (AGENT.md Bước 2)

Hiện toàn bộ bước khởi động nằm dồn trong `src-tauri/src/lib.rs`:
- **Trước `tauri::Builder` (`lib.rs:329–362`):** khóa dữ liệu `host::ensure_startup_instance_lock_or_exit()` → `logger::init_logger()` → `activity_log` → `diagnostics` → `get_user_config()` → `tauri::async_runtime::set(amdpit_host::RuntimeBridge::global().handle())`.
- **Trong closure `.setup` (`lib.rs:395–782`):** có **33 đầu mục khởi động** (~24 `tauri::async_runtime::spawn` / `std::thread::spawn`, ~38 chỗ dùng `app.handle()`), trộn lẫn 3 nhóm:
  1. Dịch vụ nền thuần Rust (không cần `AppHandle` nào).
  2. Dịch vụ nền nhận `AppHandle` nhưng qua rà soát thực tế **chỉ dùng `emit` và/hoặc `notification`** (và ở 2 module `provider_token_keeper`, `auto_local_import` có thêm lời gọi `tray::update_tray_menu` khi chạy trên Tauri).
  3. Thành phần gắn chặt vòng đời Tauri (khởi tạo `HostCtx`/`APP_HANDLE`, plugin desktop updater/process/autostart, deep-link, tray, floating card, WebView hardening, đặt lại tọa độ cửa sổ, và 3 dịch vụ còn nhận `AppHandle` sâu vào command/WebView Tauri: `account::auto_refresh`, `codex_app_injection`, `codex_oauth` + `tauri::Listener`).

---

## 2. Bảng kiểm kê đầy đủ mọi dịch vụ trong `.setup` (`src-tauri/src/lib.rs:395–782`)

| # | `lib.rs:dòng` | Dịch vụ / Thành phần | Nhu cầu thực tế (đã đọc source) | Phân loại | Rủi ro & Ghi chú |
|---:|---|---|---|---|---|
| 1 | `396` | `host::init(app.handle().clone())` | Tạo `TauriHost` → `&'static HostCtx` | **Giữ `.setup`** | Chạy trước `boot` để cấp `HostCtx`. |
| 2 | `397` | `host::ensure_setup_instance_lock(...)` | Ẩn cửa sổ Tauri / `app.exit(0)` khi tranh khóa GPUI | **Giữ `.setup`** | GPUI tự giữ `InstanceLock` ở `main()` (Giai đoạn D). |
| 3 | `418` | `APP_HANDLE.set(app.handle().clone())` | Lưu `AppHandle` toàn cục của Tauri | **Giữ `.setup`** | Đặt ngay sau #2 (trước `boot`) để mọi tác vụ nền trong `boot` có gọi `crate::get_app_handle()` (như `tray::update_tray_menu`) luôn thấy sẵn `APP_HANDLE`. |
| 4 | `399` | `qoder_oauth::set_account_proxy_resolver(...)` | Không dùng `AppHandle` | **Chuyển `boot`** | Không có rủi ro. |
| 5 | `400` | `startup_warmup::spawn_background_warmup` → `antigravity_ui_upgrade::spawn_settings_sync_watcher`, `cli_discovery::spawn_continuous_deep_scanner`, Discord auto-connect | **Chỉ `emit`** (`discord-presence-status-changed`, `antigravity-ui-state-changed`, `antigravity:token-usage-live-updated`, `antigravity:live-quota-bridge-updated`, `cli-deep-scan-updated`) | **Chuyển `boot`** | Đổi tham số sang `HostCtx`; giữ nguyên 5 tên sự kiện + payload. |
| 6 | `401–415` | Log `info!("Amdpit Tools đang khởi chạy...")` + `[Startup] Chẩn đoán khởi chạy: marker=tray-diagnostics-v1, ...` | Không dùng `AppHandle` | **Chuyển `boot`** | Giữ nguyên định dạng log `[Startup]` 100%. |
| 7 | `419` | `codex_quota_history::start_maintenance()` | Không dùng `AppHandle` | **Chuyển `boot`** | Không có rủi ro. |
| 8 | `420` | `claude_account::start_desktop_storage_maintenance()` | Không dùng `AppHandle` | **Chuyển `boot`** | Không có rủi ro. |
| 9 | `422–424` | `app_lifecycle::install_system_shutdown_listener()` | Win32 message window riêng, không dùng `AppHandle` | **Chuyển `boot`** | Chạy chung cho cả Tauri & GPUI khi Windows shutdown. |
| 10 | `428–521` | Luồng `amdpit-startup-migrations` (t+3s WebKit/history/index/identity, t+4s legacy adapter cleanup, t+5s Codex model catalog/predictions, t+6s Codex reasoning history sanitize) | Không dùng `AppHandle` | **Chuyển `boot`** | Thêm cờ `opts.run_webkit_checkpoint` (`true` cho Tauri, `false` cho GPUI) để GPUI bỏ qua checkpoint WebKit. |
| 11 | `524–534` | Plugin `tauri_plugin_updater`, `tauri_plugin_process`, `tauri_plugin_autostart` + log `[Updater]` | Plugin riêng của Tauri | **Giữ `.setup`** | **Việc Đợt 2/sau cho GPUI:** autostart & updater riêng. |
| 12 | `537–555` | Luồng `sync_settings::merge_setting_on_startup` (ngôn ngữ) | Không dùng `AppHandle` | **Chuyển `boot`** | Không có rủi ro. |
| 13 | `557` | `codex_proxy_catalog::auto_refresh_loop()` | Không dùng `AppHandle` (spawn Tokio) | **Chuyển `boot`** | Spawn qua `RuntimeBridge::global().handle()`. |
| 14 | `558` | `commands::account::auto_refresh::run(app)` | Gọi thẳng `#[tauri::command]` `refresh_all_quotas(AppHandle)` và `refresh_current_quota_for_target(AppHandle)` | **Giữ `.setup`** | **Việc Đợt 4 cho GPUI:** chuyển vào `boot` sau khi tách `*_impl(&HostCtx)` cho `commands/account.rs`. |
| 15 | `559` | `account_usage_attribution::run()` | Không dùng `AppHandle` (spawn Tokio) | **Chuyển `boot`** | Spawn qua `RuntimeBridge`. |
| 16 | `560` | `codex_reset_automation::schedule_migration()` | Không dùng `AppHandle` | **Chuyển `boot`** | Không có rủi ro. |
| 17 | `561` | `codex_subscription_refresh::run()` | Không dùng `AppHandle` (spawn Tokio) | **Chuyển `boot`** | Spawn qua `RuntimeBridge`. |
| 18 | `562–567` | `codex_proxy_desktop_router::restore_on_startup()` + `t3code_provider_bindings::schedule_codex_proxy_sync()` | Không dùng `AppHandle` (spawn Tokio) | **Chuyển `boot`** | Spawn qua `RuntimeBridge`. |
| 19 | `568` | `ssh_server::run_api_service_sync()` | Không dùng `AppHandle` (spawn Tokio) | **Chuyển `boot`** | Spawn qua `RuntimeBridge`. |
| 20 | `571–573` | `websocket::start_server()` | Không dùng tham số `AppHandle` (log `[WS]`) | **Chuyển `boot`** | Spawn qua `RuntimeBridge`. |
| 21 | `576` | `handoff_watchdog::start_watchdog()` | Không dùng `AppHandle` | **Chuyển `boot`** | Đã dùng `tauri::async_runtime::spawn` (dùng chung `RuntimeBridge` sau khi `ensure_shared_async_runtime()`). |
| 22 | `578` | `perf_metrics::start_history_sampler()` | Không dùng `AppHandle` | **Chuyển `boot`** | Không có rủi ro. |
| 23 | `581–585` | `web_report::apply_server_config()` | Không dùng `AppHandle` (spawn Tokio) | **Chuyển `boot`** | Spawn qua `RuntimeBridge`. |
| 24 | `587` | `codex_model_catalog::initialize()` | Không dùng `AppHandle` (spawn Tokio) | **Chuyển `boot`** | Spawn qua `RuntimeBridge`. |
| 25 | `588–590` | `codex_local_access::restore_local_access_gateway()` | Không dùng `AppHandle` (spawn Tokio) | **Chuyển `boot`** | Spawn qua `RuntimeBridge`. |
| 26 | `591–593` | `codex_local_access::restore_instance_gateways_on_startup()` | Không dùng `AppHandle` (spawn Tokio) | **Chuyển `boot`** | Spawn qua `RuntimeBridge`. |
| 27 | `597` | `commands::codex_instance::start_mixed_model_gateway_watchdog` (`codex_instance_gateway_watchdog.rs`) | **Chỉ `emit`** (`codex:mixed-model-routing-unavailable`) + **`notification`** | **Chuyển `boot`** | Đổi `Control.app: Option<AppHandle>` → `Control.host: Option<HostCtx>`; dùng `emit_json` + `show_notification`. |
| 28 | `599–614` | `codex_app_injection::restore_running_profiles(app)` | Truyền `AppHandle` sâu vào `start_for_profile` / `run_injection_loop` / `start_auth_diagnostics_for_profile` (tệp 3.885 dòng, nhiều lệnh Tauri gọi chung) | **Giữ `.setup`** | **Việc Đợt 4/5 cho GPUI:** tách `HostCtx` khi di trú module Codex App Injection. |
| 29 | `616–618` | `tauri::Listener::listen("codex-local-access-usage-committed", ...)` | Event bus listener riêng của Tauri gọi `t3code_app_injection::notify_gateway_usage_committed()` | **Giữ `.setup`** | **Việc Đợt 2 cho GPUI:** lắng nghe cùng sự kiện trên `GpuiHost` (hoặc gọi thẳng callback khi `codex_local_access_usage_writer` chuyển sang `HostCtx`). |
| 30 | `619–623` | `t3code_app_injection::restore_running_instances()` | Không dùng `AppHandle` | **Chuyển `boot`** | Không có rủi ro. |
| 31 | `625–633` | OAuth pending listeners: `kiro_oauth`, `trae_oauth`, `zed_oauth` vs `codex_oauth` | `kiro/trae/zed` **không dùng `AppHandle`**; `codex_oauth` dùng `AppHandle` chung với `open_incognito_oauth_window` / `close_oauth_window` | **Tách đôi:** `kiro/trae/zed` → **`boot`**; `codex_oauth` → **Giữ `.setup`** | **Việc Đợt 4 cho GPUI:** tách `codex_oauth` callback sang `HostCtx`. |
| 32 | `635` | `provider_token_keeper::ensure_started` | Chỉ gọi `tray::update_tray_menu(app_handle)` ở `:138` khi `refreshed_any` | **Chuyển `boot`** | Thêm `ensure_started_with_host(host: HostCtx)`; chỉ gọi `tray::update_tray_menu` qua `crate::get_app_handle()` khi chạy trên Tauri; giữ wrapper `ensure_started(AppHandle)` + `notify_config_changed(AppHandle, bool)`. |
| 33 | `636` | `auto_local_import::ensure_started` | **Chỉ `emit`** (`auto_local_import:completed`, `accounts:changed`) + `tray::update_tray_menu` ở `:835` | **Chuyển `boot`** | Thêm `ensure_started_with_host(host: HostCtx)`; giữ `tray::update_tray_menu` qua `crate::get_app_handle()` khi chạy trên Tauri; giữ wrapper `ensure_started(AppHandle)` & `scan_now(AppHandle)`. |
| 34 | `639` | `codex_temp_login::ensure_cleanup_loop_started()` | Không dùng `AppHandle` | **Chuyển `boot`** | Không có rủi ro. |
| 35 | `640` | `codex_quota_sync::ensure_started()` | Không dùng `AppHandle` | **Chuyển `boot`** | Không có rủi ro. |
| 36 | `644–652` | Luồng `wakeup_scheduler::restore_state_from_disk` + `wakeup_scheduler::ensure_started` + `codex_wakeup_scheduler::ensure_started` + `codex_wakeup_scheduler::trigger_startup_tasks_if_needed` | `wakeup_scheduler` **chỉ `emit`** (`wakeup://notification-mapping`, `wakeup://task-result`) + **`notification`**; `codex_wakeup_scheduler` **chỉ `emit`** (`codex://wakeup-quota-refreshed`, `codex://wakeup-task-finished`) | **Chuyển `boot`** | Thêm `*_with_host(HostCtx)` và đổi hàm nội bộ sang `&HostCtx`; giữ nguyên mọi wrapper `AppHandle` cho `commands/wakeup.rs` và `commands/codex_account_commands.rs`. |
| 37 | `654–655` | `#[cfg(target_os = "macos")] app_presence::apply_configured_policy` | Chính sách Dock/ActivationPolicy của Tauri macOS | **Giữ `.setup`** | **Việc Đợt 2 cho GPUI (macOS).** |
| 38 | `657–722` | Deep Link (`register_all`, `on_open_url`, `get_current`) | Plugin `tauri-plugin-deep-link` + `external_import` | **Giữ `.setup`** | **Việc Đợt 2/sau cho GPUI.** |
| 39 | `724–743` | `tray::set_tray_visibility` + macOS `apply_tray_icon_style` | Khay hệ thống Tauri | **Giữ `.setup`** | **Việc Giai đoạn E cho GPUI (`tray-icon`).** |
| 40 | `745–749` | `floating_card_window::show_floating_card_window_on_startup` | Cửa sổ WebView nổi Tauri | **Giữ `.setup`** | **Việc sau Đợt 3 cho GPUI.** |
| 41 | `751–762` | `external_import::handle_external_import_args(..., "startup")` | Nhập tham số CLI vào cửa sổ/event Tauri | **Giữ `.setup`** | **Việc Đợt 2/E cho GPUI.** |
| 42 | `765–776` | `harden_webview_window`, `restore_saved_placement`, `apply_startup_minimized` | Cửa sổ WebView `"main"` Tauri | **Giữ `.setup`** | **Việc Giai đoạn D/E cho GPUI** (dùng lại `main_window_state`). |
| 43 | `777–779` | `workbuddy_auto_checkin`, `trae_auto_checkin`, `minimax_code_auto_checkin` | **100% chỉ `emit`** (`*-auto-checkin-logs-changed`, `*-auto-checkin-config-changed`, `trae-auto-checkin-accounts-changed`) | **Chuyển `boot`** | Đổi nội bộ sang `&HostCtx` + `start_*_with_host(HostCtx)`; giữ wrapper `AppHandle` cho `commands/{workbuddy,trae,minimax_code}.rs`. |

**Tổng kết phân tách:** **29/43 mục** (toàn bộ dịch vụ nền lõi không phụ thuộc WebView/tray/cửa sổ) chuyển vào `amdpit_tools_lib::boot`; **14/43 mục** thật sự gắn Tauri ở lại `.setup` (được ghi chú rõ làm danh sách việc cho Giai đoạn D/E và Đợt 4).

---

## 3. Rủi ro phát hiện (AGENT.md Bước 3)

| # | Mức | Vị trí (`file:dòng`) | Loại vấn đề | Nguyên nhân & tác động | Cách phòng ngừa |
|---:|---|---|---|---|---|
| 1 | High | `src-tauri/src/lib.rs:362`, các module dùng `tauri::async_runtime::spawn` | Rủi ro 2 Tokio runtime / panic khi chạy từ GPUI | Nếu GPUI gọi `boot::start_background_services` mà chưa gắn `tauri::async_runtime::set(RuntimeBridge::global().handle())`, các module con gọi `tauri::async_runtime::spawn` sẽ tự tạo runtime Tokio thứ 2; ngược lại gọi `set()` 2 lần trong Tauri sẽ panic. | Thêm `pub fn ensure_shared_async_runtime()` bọc `OnceLock<()>` gọi `tauri::async_runtime::set(RuntimeBridge::global().handle())` đúng 1 lần duy nhất; gọi ở cả `lib.rs:362` và đầu `boot::start_background_services`. |
| 2 | Medium | `src-tauri/src/lib.rs:395–418` | Thứ tự `APP_HANDLE.set` so với `boot` | Trước đây `APP_HANDLE.set` nằm ở dòng 418 (sau `startup_warmup` ở dòng 400). Nếu `boot` gọi `provider_token_keeper`/`auto_local_import` đọc `crate::get_app_handle()` mà `APP_HANDLE` chưa set, lần cập nhật tray đầu tiên có thể bị bỏ qua. | Đặt `APP_HANDLE.set(app.handle().clone())` ngay sau `host::init` + `ensure_setup_instance_lock` và **trước** khi gọi `boot`. |
| 3 | Medium | `src-tauri/src/lib.rs:524–780` | Thứ tự khởi động giữa `boot` và 3 khối Tauri (`[Updater]`, `account::auto_refresh`/`codex_app_injection`, `[Tray]`/`apply_startup_minimized`) | Nhồi cả 3 pha `boot` vào một khối duy nhất có thể làm dòng log `[Updater]` xuất hiện sau `[TokenKeeper]`/`[WorkbuddyAutoCheckin]` thay vì đúng vị trí giữa pha 1 và pha 2 như trước. | Hỗ trợ `boot::start_background_services(host, opts)` gọi đủ 3 pha cho GPUI, và chốt 1 trong 2 phương án gọi từ `.setup` ở Mục 6 bên dưới (giữ nguyên thứ tự 100%). |
| 4 | Medium | `src-tauri/src/modules/{wakeup_scheduler,codex_wakeup_scheduler,auto_local_import,provider_token_keeper,*_auto_checkin}.rs` | Nguy cơ lệch tên sự kiện / payload hoặc vỡ caller cũ | Các lệnh Tauri trong `commands/{wakeup,codex_account_commands,system_network_general,workbuddy,trae,minimax_code}.rs` vẫn truyền `AppHandle`. | Giữ nguyên hàm cũ nhận `AppHandle` như wrapper 1–3 dòng bọc `host_ctx_for_app(&app)` (ưu tiên `crate::host::ctx().cloned()`, dự phòng `HostCtx::from_host(TauriHost::new(app.clone()))`), đối chiếu từng chuỗi tên sự kiện & kiểu payload 1:1. |
| 5 | Low | `boot::start_background_services` | Gọi lặp nhiều lần | Nếu caller vô tình gọi `start_background_services` lần 2 sẽ nhân đôi thread/task nền. | Đặt `static BACKGROUND_SERVICES_STARTED: AtomicBool` bảo vệ idempotent ở cấp `boot` (và từng pha nội bộ). |

---

## 4. Thứ tự khởi động trước & sau

### Trước (`src-tauri/src/lib.rs:395–782`)
1. `host::init` → `host::ensure_setup_instance_lock`
2. **[Pha sớm]** `qoder_oauth` → `startup_warmup` → log `[Startup]` → `APP_HANDLE.set` → `codex_quota_history` → `claude_account` → `app_lifecycle` → `amdpit-startup-migrations`
3. **[Tauri plugins]** `tauri_plugin_updater`, `tauri_plugin_process`, `tauri_plugin_autostart` → log `[Updater]`
4. **[Pha dịch vụ lõi]** `sync_settings` → `codex_proxy_catalog` → *(Tauri: `account::auto_refresh`)* → `account_usage_attribution` → `codex_reset_automation` → `codex_subscription_refresh` → `codex_proxy_desktop_router` + `t3code_provider_bindings` → `ssh_server` → `websocket` → `handoff_watchdog` → `perf_metrics` → `web_report` → `codex_model_catalog` → `codex_local_access` (x2) → `mixed_model_gateway_watchdog` → *(Tauri: `codex_app_injection`, `Listener`, `codex_oauth`)* → `t3code_app_injection` → `kiro/trae/zed_oauth` → `provider_token_keeper` → `auto_local_import` → `codex_temp_login` → `codex_quota_sync` → `wakeup_scheduler` + `codex_wakeup_scheduler`
5. **[Tauri UI/OS]** `app_presence` (macOS) → `deep_link` → `tray` → `floating_card_window` → `startup_args` → `harden_webview_window` → `restore_saved_placement` → `apply_startup_minimized`
6. **[Pha hậu cửa sổ]** `workbuddy_auto_checkin` → `trae_auto_checkin` → `minimax_code_auto_checkin`

### Sau (với `src-tauri/src/boot.rs`)
- **API công khai cho cả GPUI & Tauri:**
  - `pub struct BootOptions { pub run_webkit_checkpoint: bool }` kèm `BootOptions::for_tauri()` (`run_webkit_checkpoint: true`) và `BootOptions::for_gpui()` (`run_webkit_checkpoint: false`).
  - `pub fn ensure_shared_async_runtime()` — gắn `RuntimeBridge::global().handle()` vào `tauri::async_runtime` đúng 1 lần duy nhất.
  - `pub fn start_background_services(host: &HostCtx, opts: BootOptions)` — chạy tuần tự **Pha sớm → Pha dịch vụ lõi → Pha hậu cửa sổ** (đúng 1 lời gọi duy nhất cho `crates/amdpit-desktop`).
- **Cách `.setup` của Tauri gọi:** giữ nguyên thứ tự trước/sau 100% (xem điểm chốt #1 ở Mục 6: gọi 1 lần `start_background_services` ngay sau `APP_HANDLE.set` + Tauri plugins hay gọi theo 3 hàm pha `start_early_services` / `start_core_services` / `start_post_window_services` để giữ thứ tự xen kẽ từng dòng log `[Startup]` → `[Updater]` → `[Tray]` → `[WorkbuddyAutoCheckin]`).

---

## 5. Kế hoạch sửa tối thiểu theo tệp & cách kiểm tra (AGENT.md Bước 4)

### Tệp tạo mới (1 tệp)
- **`src-tauri/src/boot.rs`**: khai báo `BootOptions`, `ensure_shared_async_runtime`, `start_background_services(host: &HostCtx, opts: BootOptions)` (và 3 pha nội bộ nếu chọn Phương án 2), cộng unit test kiểm tra `BootOptions` và tính idempotent / gắn `ensure_shared_async_runtime`.

### Tệp sửa (12 tệp)
1. **`src-tauri/src/lib.rs`**: khai báo `pub mod boot;`, đổi `lib.rs:362` sang `boot::ensure_shared_async_runtime()`, thay thân dịch vụ nền trong `.setup` bằng lời gọi `boot::...`, giữ nguyên toàn bộ phần Tauri-specific.
2. **`src-tauri/src/modules/startup_warmup.rs`**: đổi `spawn_background_warmup(host: HostCtx)`, thay `app_for_discord.emit(...)` bằng `host.emit_json("discord-presence-status-changed", &status)`.
3. **`src-tauri/src/modules/antigravity_ui_upgrade.rs`**: đổi `spawn_settings_sync_watcher(host: HostCtx)`, thay 3 lời gọi `app_handle.emit(...)` bằng `host.emit_json(...)` (giữ nguyên tên sự kiện + payload).
4. **`src-tauri/src/modules/cli_discovery.rs`**: đổi `spawn_continuous_deep_scanner(host: HostCtx)`, thay 2 lời gọi `app_handle.emit("cli-deep-scan-updated", ...)` bằng `host.emit_json(...)`.
5. **`src-tauri/src/commands/codex_instance_gateway_watchdog.rs`**: đổi `Control.app: Option<AppHandle>` → `Control.host: Option<HostCtx>`, `start_mixed_model_gateway_watchdog(host: HostCtx)`, thay `app.emit(...)` + `app.notification()...show()` bằng `host.emit_json(...)` + `host.show_notification(Notification::new(...))`.
6. **`src-tauri/src/modules/provider_token_keeper.rs`**: thêm `ensure_started_with_host(host: HostCtx)`; `run_refresh_cycle` chỉ gọi `tray::update_tray_menu(app)` khi `crate::get_app_handle()` là `Some`; giữ nguyên chữ ký `ensure_started(AppHandle)` và `notify_config_changed(AppHandle, bool)`.
7. **`src-tauri/src/modules/auto_local_import.rs`**: thêm `ensure_started_with_host(host: HostCtx)`; nội bộ dùng `&HostCtx` cho `emit_json("auto_local_import:completed", ...)` và `emit_json("accounts:changed", ...)` + `tray::update_tray_menu` qua `crate::get_app_handle()`; giữ nguyên `ensure_started(AppHandle)` và `scan_now(AppHandle)`.
8. **`src-tauri/src/modules/wakeup_scheduler.rs`**: thêm `ensure_started_with_host(host: HostCtx)` và `trigger_startup_tasks_if_needed_with_host(host: HostCtx)`; đổi toàn bộ hàm nội bộ sang `&HostCtx` (`emit_json` cho `wakeup://notification-mapping`, `wakeup://task-result` + `show_notification`); giữ nguyên mọi hàm công khai cũ nhận `AppHandle`/`&AppHandle`.
9. **`src-tauri/src/modules/codex_wakeup_scheduler.rs`**: thêm `ensure_started_with_host(host: HostCtx)` và `trigger_startup_tasks_if_needed_with_host(host: HostCtx)`; đổi hàm nội bộ sang `Option<&HostCtx>` (`emit_json` cho `codex://wakeup-quota-refreshed`, `codex://wakeup-task-finished`); giữ nguyên hàm công khai cũ nhận `AppHandle`/`Option<&AppHandle>`.
10. **`src-tauri/src/modules/workbuddy_auto_checkin.rs`**: thêm `start_auto_checkin_scheduler_with_host(host: HostCtx)` và `run_workbuddy_auto_checkin_cycle_if_needed_with_host(host: &HostCtx, force: bool)`; giữ nguyên wrapper cũ nhận `AppHandle`/`&AppHandle`.
11. **`src-tauri/src/modules/trae_auto_checkin.rs`**: thêm `start_trae_auto_checkin_scheduler_with_host(host: HostCtx)` và `run_trae_auto_checkin_cycle_if_needed_with_host(host: &HostCtx, force: bool)`; giữ nguyên wrapper cũ.
12. **`src-tauri/src/modules/minimax_code_auto_checkin.rs`**: thêm `start_auto_checkin_scheduler_with_host(host: HostCtx)` và `run_minimax_code_auto_checkin_cycle_if_needed_with_host(host: &HostCtx, force: bool)`; giữ nguyên wrapper cũ.

*(Không thêm crate mới, không chạm `Cargo.toml`, không chạm `commands/{wakeup,codex_account_commands,system_network_general,workbuddy,trae,minimax_code}.rs`, không đổi bất kỳ tên sự kiện hay payload nào.)*

### Lệnh kiểm tra bắt buộc sau khi duyệt
1. `cargo check -p amdpit-tools`
2. `cargo test -p amdpit-host`
3. `cargo clippy -p amdpit-host -- -D warnings`
4. Chạy thêm unit test mới của `boot` trong `amdpit-tools --lib` (xác nhận `BootOptions`, `ensure_shared_async_runtime` idempotent, phát sự kiện qua `RecordingHost` đúng tên sự kiện).
5. **Đối chiếu thực tế (Claude build & chạy app thật):** mở app và so log `app.log` khởi động trước/sau — xác nhận đủ các dòng `[Startup] Chẩn đoán khởi chạy`, `[Updater]`, `[TokenKeeper]`, `[WS]`, `[Tray]`, `[WorkbuddyAutoCheckin]`, `[HandoffWatchdog]`, và hoạt động làm mới quota / wakeup bình thường.

---

## 6. Điểm xác nhận gộp trước khi làm

1. **Cách `.setup` gọi `boot` để giữ thứ tự khởi động:**
   - **Phương án 2 (Khuyến nghị):** `pub fn start_background_services(host: &HostCtx, opts: BootOptions)` chạy đủ cả 3 pha cho GPUI (`amdpit-desktop` chỉ gọi 1 hàm duy nhất), còn trong `.setup` của Tauri gọi đúng 3 pha nội bộ `boot::start_early_services` (L399) → Tauri plugins (L524) → `boot::start_core_services` (L537) → Tauri UI/tray/window (L654) → `boot::start_post_window_services` (L777) để giữ **100% thứ tự thực thi và thứ tự log `[Startup]` → `[Updater]` → `[TokenKeeper]` → `[Tray]` → `[WorkbuddyAutoCheckin]`** y hệt trước khi tách.
   - *(Hoặc Phương án 1: `.setup` gọi 1 lần `boot::start_background_services` ngay đầu `.setup`, rồi chạy toàn bộ phần Tauri-specific phía sau.)*
2. **Giữ 3 dịch vụ `account::auto_refresh`, `codex_app_injection`, `codex_oauth` + `tauri::Listener` ở `.setup`:** giữ nguyên ở `.setup` trong phiếu này (đã ghi rõ lý do trong bảng mục 2) để không kéo theo tách command Tauri ngoài phạm vi Đợt 1 — **khuyến nghị**.
3. **Vị trí tệp:** tạo `src-tauri/src/boot.rs` và export `pub mod boot;` ở `src-tauri/src/lib.rs` để khớp đúng đường dẫn `amdpit_tools_lib::boot::start_background_services` mà phiếu `antigravity-04.md` và Giai đoạn D (`antigravity-final-0-3.md`) nêu — **khuyến nghị**.

Chờ tín hiệu duyệt kế hoạch `antigravity-04` (Giai đoạn B) để bắt đầu triển khai.
