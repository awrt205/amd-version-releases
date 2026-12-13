//! Khởi động bộ dịch vụ nền dùng chung cho cả giao diện Tauri và GPUI (`crates/amdpit-desktop`).
//!
//! Toàn bộ dịch vụ trong module này không phụ thuộc cửa sổ WebView, khay hệ thống hay plugin riêng
//! của Tauri; mọi tương tác phát sự kiện UI / thông báo đều đi qua `amdpit_host::HostCtx`.
//!
//! - App GPUI gọi một điểm vào duy nhất: [`start_background_services`].
//! - App Tauri gọi lần lượt 3 pha nội bộ ([`start_early_services`], [`start_core_services`],
//!   [`start_post_window_services`]) tại đúng vị trí cũ trong `.setup` để giữ nguyên 100% thứ tự
//!   khởi động và thứ tự dòng log `[Startup]` → `[Updater]` → `[TokenKeeper]` → `[Tray]` →
//!   `[WorkbuddyAutoCheckin]`.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

use amdpit_host::{HostCtx, RuntimeBridge};
use tracing::info;

use crate::commands;
use crate::modules;
use crate::modules::logger;

pub use crate::modules::config::CloseWindowBehavior;
pub use crate::modules::main_window_state::MainWindowState;

/// Cấu hình cửa sổ & giao diện dùng chung giữa Tauri và GPUI (đọc trực tiếp từ `config.json`).
#[derive(Debug, Clone, PartialEq)]
pub struct UserWindowPreferences {
    pub theme: String,
    pub remember_main_window_state: bool,
    pub close_behavior: CloseWindowBehavior,
    pub show_tray_icon: bool,
}

/// Thư mục dữ liệu chính thức (tôn trọng `AMDPIT_TOOLS_DATA_DIR`).
pub fn resolve_data_dir() -> PathBuf {
    modules::config::get_data_dir().unwrap_or_else(|_| modules::config::get_shared_dir())
}

/// Đăng ký `HostCtx` toàn cục cho tiến trình GPUI trước khi khởi chạy dịch vụ nền.
pub fn init_host(host: HostCtx) -> &'static HostCtx {
    crate::host::init_custom(host)
}

/// Đọc cấu hình cửa sổ/khay/giao diện hiện hành từ `config.json` (không đổi định dạng).
pub fn user_window_preferences() -> UserWindowPreferences {
    let cfg = modules::config::get_user_config();
    UserWindowPreferences {
        theme: cfg.theme,
        remember_main_window_state: cfg.remember_main_window_state,
        close_behavior: cfg.close_behavior,
        show_tray_icon: cfg.show_tray_icon,
    }
}

/// Lưu lựa chọn hành vi đóng cửa sổ (`ask`/`minimize`/`quit`) vào `config.json` (giữ nguyên schema).
pub fn set_close_behavior(behavior: CloseWindowBehavior) -> Result<(), String> {
    modules::config::patch_user_config(|config| {
        config.close_behavior = behavior;
        Ok(())
    })
    .map(|_| ())
}

/// Đọc trạng thái vị trí/kích thước cửa sổ chính từ `main_window_state.json`.
pub fn load_main_window_state() -> Option<MainWindowState> {
    modules::main_window_state::load_main_window_state()
}

/// Lưu trạng thái vị trí/kích thước cửa sổ chính xuống `main_window_state.json`.
pub fn save_main_window_state(state: &MainWindowState) -> Result<(), String> {
    modules::main_window_state::save_main_window_state(state)
}

/// Đọc toàn bộ khóa bền vững từ `ui_preferences.json` (thứ tự/ẩn hiện SideNav, bố cục nền tảng...).
pub fn load_ui_preferences() -> BTreeMap<String, String> {
    modules::ui_preferences::load_ui_preferences()
        .map(|prefs| prefs.values)
        .unwrap_or_default()
}

/// Ghi nhật ký mức info dùng chung luồng log của backend.
pub fn log_info(message: &str) {
    logger::log_info(message);
}

/// Ghi nhật ký mức warn dùng chung luồng log của backend.
pub fn log_warn(message: &str) {
    logger::log_warn(message);
}

static SHARED_RUNTIME_BOUND: OnceLock<()> = OnceLock::new();
static EARLY_SERVICES_STARTED: AtomicBool = AtomicBool::new(false);
static CORE_SERVICES_STARTED: AtomicBool = AtomicBool::new(false);
static POST_WINDOW_SERVICES_STARTED: AtomicBool = AtomicBool::new(false);

/// Tùy chọn khởi động bộ dịch vụ nền.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BootOptions {
    /// Chạy checkpoint WebKit LocalStorage ở nhóm migration t+3s (bật cho Tauri, tắt cho GPUI).
    pub run_webkit_checkpoint: bool,
}

impl Default for BootOptions {
    fn default() -> Self {
        Self::for_tauri()
    }
}

impl BootOptions {
    pub const fn for_tauri() -> Self {
        Self {
            run_webkit_checkpoint: true,
        }
    }

    pub const fn for_gpui() -> Self {
        Self {
            run_webkit_checkpoint: false,
        }
    }
}

fn try_claim_phase(flag: &AtomicBool) -> bool {
    !flag.swap(true, Ordering::SeqCst)
}

/// Gắn runtime Tokio dùng chung (`amdpit_host::RuntimeBridge`) vào `tauri::async_runtime`
/// đúng 1 lần duy nhất (idempotent). Bảo đảm các module nền gọi `tauri::async_runtime::spawn`
/// dùng chung 1 runtime duy nhất cả khi chạy trên Tauri lẫn GPUI.
pub fn ensure_shared_async_runtime() {
    SHARED_RUNTIME_BOUND.get_or_init(|| {
        tauri::async_runtime::set(RuntimeBridge::global().handle());
    });
}

/// Điểm vào duy nhất cho app GPUI (`crates/amdpit-desktop`) để khởi động toàn bộ bộ dịch vụ nền
/// theo đúng thứ tự: pha sớm → pha lõi → pha hậu cửa sổ. Chống gọi lặp an toàn.
pub fn start_background_services(host: &HostCtx, opts: BootOptions) {
    ensure_shared_async_runtime();
    start_early_services(host, &opts);
    start_core_services(host);
    start_post_window_services(host);
}

/// Pha 1 (sớm): resolver proxy Qoder, startup warmup, log chẩn đoán `[Startup]`,
/// bảo trì quota history / Claude desktop storage, lắng nghe shutdown OS, và luồng migration t+3s..t+6s.
pub(crate) fn start_early_services(host: &HostCtx, opts: &BootOptions) {
    if !try_claim_phase(&EARLY_SERVICES_STARTED) {
        return;
    }
    ensure_shared_async_runtime();

    modules::qoder_oauth::set_account_proxy_resolver(
        modules::platform_account_proxy::qoder_request_proxy,
    );
    modules::startup_warmup::spawn_background_warmup(host.clone());
    info!("Amdpit Tools đang khởi chạy...");
    let current_exe = std::env::current_exe()
        .map(|path| path.display().to_string())
        .unwrap_or_else(|err| format!("unknown: {}", err));
    let build_mode = if cfg!(debug_assertions) {
        "debug"
    } else {
        "release"
    };
    logger::log_info(&format!(
        "[Startup] Chẩn đoán khởi chạy: marker=tray-diagnostics-v1, version={}, mode={}, exe={}",
        env!("CARGO_PKG_VERSION"),
        build_mode,
        current_exe
    ));

    modules::codex_quota_history::start_maintenance();
    modules::claude_account::start_desktop_storage_maintenance();

    if let Err(err) = modules::app_lifecycle::install_system_shutdown_listener() {
        logger::log_warn(&format!(
            "[Lifecycle] Cài đặt trình lắng nghe tắt máy hệ thống thất bại: {}",
            err
        ));
    }

    let run_webkit_checkpoint = opts.run_webkit_checkpoint;
    // P7.2: Gộp các migration một lần (trước đây tách 4 thread 3s/4s/5s/6s) thành
    // 1 luồng nền ưu tiên thấp chạy tuần tự đúng thứ tự để tránh đỉnh I/O khi khởi động.
    let _ = std::thread::Builder::new()
        .name("amdpit-startup-migrations".to_string())
        .spawn(move || {
            let _prio = modules::thread_priority::LowPriorityGuard::enter();
            std::thread::sleep(std::time::Duration::from_secs(3));
            if modules::app_lifecycle::is_shutdown_started() {
                return;
            }
            // Nhóm 1 (t+3s): WebKit WAL + lịch sử & index migration
            if run_webkit_checkpoint {
                modules::webkit_cache_maintenance::checkpoint_webkit_localstorage();
            }
            modules::workbuddy_auto_checkin::schedule_log_migration();
            modules::trae_auto_checkin::schedule_log_migration();
            modules::minimax_code_auto_checkin::schedule_log_migration();
            for result in [
                modules::wakeup_history::schedule_migration(),
                modules::account_groups_store::schedule_legacy_groups(),
                modules::account::schedule_index_migration(),
                modules::codex_account::schedule_codex_index_migration(),
                modules::instance_store::schedule_legacy_registries(),
                modules::provider_index_maintenance::schedule_all(),
                modules::cursor_account::schedule_index_migration(),
                modules::provider_current_state::schedule_migration(),
                modules::wakeup_verification::schedule_migration(),
                modules::codex_wakeup::schedule_history_migration(),
                modules::antigravity_switch_history::schedule_migration(),
            ] {
                if let Err(error) = result {
                    logger::log_warn(&format!(
                        "[LocalHistory] Không thể khởi chạy di chuyển lịch sử: {error}"
                    ));
                }
            }
            modules::kiro_account::schedule_identity_maintenance();
            modules::windsurf_account::schedule_identity_maintenance();
            modules::trae_account::schedule_identity_maintenance();

            std::thread::sleep(std::time::Duration::from_secs(1));
            if modules::app_lifecycle::is_shutdown_started() {
                return;
            }
            // Nhóm 2 (t+4s): Dọn legacy platform adapter mồ côi
            match modules::process::close_orphaned_legacy_platform_adapter_processes(5) {
                Ok(0) => {}
                Ok(count) => logger::log_info(&format!(
                    "[LegacyAdapterCleanup] Đã dọn dẹp tiến trình adapter nền tảng cũ: count={}",
                    count
                )),
                Err(err) => logger::log_warn(&format!(
                    "[LegacyAdapterCleanup] Dọn dẹp tiến trình adapter nền tảng cũ thất bại: {}",
                    err
                )),
            }

            std::thread::sleep(std::time::Duration::from_secs(1));
            if modules::app_lifecycle::is_shutdown_started() {
                return;
            }
            // Nhóm 3 (t+5s): Codex model catalog & predictions migration
            modules::config::persist_codex_native_predictions_default();
            modules::codex_account::recover_pending_model_config_imports_for_known_profiles();
            let migrated =
                modules::codex_account::migrate_model_management_default_off_for_all_profiles();
            if migrated > 0 {
                logger::log_info(&format!(
                    "[Danh mục mô hình Codex] Đã tắt quản lý mô hình cũ theo mặc định mới: profiles={}",
                    migrated
                ));
            }
            let rebuilt = modules::codex_account::rebuild_stale_managed_model_catalogs();
            if rebuilt > 0 {
                logger::log_info(&format!(
                    "[Danh mục mô hình Codex] Kiểm tra khi khởi chạy đã tạo lại danh mục mô hình cũ: profiles={}",
                    rebuilt
                ));
            }

            std::thread::sleep(std::time::Duration::from_secs(1));
            if modules::app_lifecycle::is_shutdown_started() {
                return;
            }
            // Nhóm 4 (t+6s): SQLite Codex reasoning history sanitize
            match modules::codex_session_history_sanitize::run_one_time_reasoning_history_sanitize()
            {
                Ok(summary) if summary.changed_anything() => logger::log_info(&format!(
                    "[Codex History Sanitize] Dọn dẹp một lần lịch sử suy luận bên thứ ba hoàn tất: databases={}, updated_items={}, changed_threads={}",
                    summary.database_count,
                    summary.updated_item_count,
                    summary.changed_thread_count
                )),
                Ok(_) => {}
                Err(error) => logger::log_warn(&format!(
                    "[Codex History Sanitize] Dọn dẹp một lần lịch sử suy luận bên thứ ba thất bại: error={}",
                    error
                )),
            }
        });
}

/// Pha 2 (dịch vụ lõi): hợp nhất ngôn ngữ, vòng lặp proxy/quota/attribution/subscription,
/// WebSocket/MCP, Handoff watchdog, perf sampler, web report, Codex gateways, mixed-model watchdog,
/// T3 injection restore, OAuth listeners (kiro/trae/zed), token keeper, auto local import,
/// dọn temp login, quota sync và bộ lập lịch đánh thức (Antigravity + Codex).
pub(crate) fn start_core_services(host: &HostCtx) {
    if !try_claim_phase(&CORE_SERVICES_STARTED) {
        return;
    }
    ensure_shared_async_runtime();
    let rt = RuntimeBridge::global().handle();

    // 启动时同步设置合并（移至后台线程，不阻塞窗口显示）
    std::thread::spawn(|| {
        let current_config = modules::config::get_user_config();
        if let Some(merged_language) = modules::sync_settings::merge_setting_on_startup(
            "language",
            &current_config.language,
            None,
        ) {
            info!(
                "[SyncSettings] Hợp nhất cài đặt ngôn ngữ khi khởi động: {} -> {}",
                current_config.language, merged_language
            );
            if let Err(e) = modules::config::patch_user_config(|config| {
                config.language = merged_language;
                Ok(())
            }) {
                logger::log_error(&format!(
                    "[SyncSettings] Lưu cấu hình sau khi hợp nhất thất bại: {}",
                    e
                ));
            }
        }
    });

    rt.spawn(modules::codex_proxy_catalog::auto_refresh_loop());
    rt.spawn(modules::account_usage_attribution::run());
    modules::codex_reset_automation::schedule_migration();
    rt.spawn(modules::codex_subscription_refresh::run());
    rt.spawn(async {
        modules::codex_proxy_desktop_router::restore_on_startup().await;
        // T3 providers also need their stable entries after a host restart,
        // independently of whether composer UI injection is enabled.
        modules::t3code_provider_bindings::schedule_codex_proxy_sync();
    });
    rt.spawn(modules::ssh_server::run_api_service_sync());

    // 启动 WebSocket 服务（使用共享 Tokio runtime）
    rt.spawn(async {
        modules::websocket::start_server().await;
    });

    // 启动跨应用 Context Handoff & MCP Mesh 监控守护进程
    modules::handoff_watchdog::start_watchdog();
    // 启动轻量级进程性能历史趋势采集（仅内存 60s/点，不扫描子进程、不写盘）
    modules::perf_metrics::start_history_sampler();

    // 启动网页查询服务（网络服务配置中的独立模块）
    rt.spawn(async {
        if let Err(error) = modules::web_report::apply_server_config().await {
            logger::log_warn(&format!("[WebReport] {error}"));
        }
    });

    rt.spawn(modules::codex_model_catalog::initialize());
    rt.spawn(async {
        modules::codex_local_access::restore_local_access_gateway().await;
    });
    rt.spawn(async {
        modules::codex_local_access::restore_instance_gateways_on_startup().await;
    });

    commands::codex_instance::start_mixed_model_gateway_watchdog(host.clone());

    std::thread::spawn(|| {
        if let Err(error) = modules::t3code_app_injection::restore_running_instances() {
            logger::log_warn(&format!(
                "[T3 Code Injection] Khôi phục khi khởi động thất bại: {error}"
            ));
        }
    });

    rt.spawn(async {
        modules::kiro_oauth::restore_pending_oauth_listener();
        modules::trae_oauth::restore_pending_oauth_listener();
        modules::zed_oauth::restore_pending_oauth_listener();
    });

    modules::provider_token_keeper::ensure_started_with_host(host.clone());
    modules::auto_local_import::ensure_started_with_host(host.clone());
    // 官方客户端临时登录会留下一次性 profile，成功/失败/取消都会清理；
    // 这里额外启动巡检，兜住异常退出后残留的临时目录与钥匙串条目。
    modules::codex_temp_login::ensure_cleanup_loop_started();
    modules::codex_quota_sync::ensure_started();

    // Wakeup restore/start can hit disk or OS APIs — never block setup.
    {
        let host_for_wakeup = host.clone();
        std::thread::spawn(move || {
            modules::wakeup_scheduler::restore_state_from_disk();
            modules::wakeup_scheduler::ensure_started_with_host(host_for_wakeup.clone());
            modules::codex_wakeup_scheduler::ensure_started_with_host(host_for_wakeup.clone());
            modules::codex_wakeup_scheduler::trigger_startup_tasks_if_needed_with_host(
                host_for_wakeup,
            );
        });
    }
}

/// Pha 3 (hậu cửa sổ): các bộ lập lịch tự động điểm danh Workbuddy, Trae, MiniMax Code.
pub(crate) fn start_post_window_services(host: &HostCtx) {
    if !try_claim_phase(&POST_WINDOW_SERVICES_STARTED) {
        return;
    }
    ensure_shared_async_runtime();

    modules::workbuddy_auto_checkin::start_auto_checkin_scheduler_with_host(host.clone());
    modules::trae_auto_checkin::start_trae_auto_checkin_scheduler_with_host(host.clone());
    modules::minimax_code_auto_checkin::start_auto_checkin_scheduler_with_host(host.clone());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn boot_options_match_ui_defaults() {
        assert!(BootOptions::for_tauri().run_webkit_checkpoint);
        assert!(BootOptions::default().run_webkit_checkpoint);
        assert!(!BootOptions::for_gpui().run_webkit_checkpoint);
    }

    #[test]
    fn phase_guard_claims_only_once() {
        let flag = AtomicBool::new(false);
        assert!(try_claim_phase(&flag));
        assert!(!try_claim_phase(&flag));
        assert!(!try_claim_phase(&flag));
    }

    #[test]
    fn ensure_shared_async_runtime_is_idempotent() {
        ensure_shared_async_runtime();
        ensure_shared_async_runtime();
    }
}
