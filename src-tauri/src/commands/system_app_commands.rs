#[tauri::command(async)]
pub fn save_refresh_interval_config(
    auto_refresh_minutes: Option<i32>,
    codex_auto_refresh_minutes: Option<i32>,
) -> Result<(), String> {
    config::patch_user_config(|current| {
        if let Some(value) = auto_refresh_minutes {
            current.auto_refresh_minutes = value;
        }
        if let Some(value) = codex_auto_refresh_minutes {
            current.codex_auto_refresh_minutes = value;
        }
        Ok(())
    })?;
    Ok(())
}

#[tauri::command(async)]
pub fn save_tray_platform_layout(
    app: tauri::AppHandle,
    sort_mode: String,
    ordered_platform_ids: Vec<String>,
    tray_platform_ids: Vec<String>,
    ordered_entry_ids: Option<Vec<String>>,
    platform_groups: Option<Vec<modules::tray_layout::TrayLayoutGroup>>,
    hidden_platform_ids: Option<Vec<String>>,
    disabled_platform_ids: Option<Vec<String>>,
) -> Result<(), String> {
    modules::tray_layout::save_tray_layout(
        sort_mode,
        ordered_platform_ids,
        tray_platform_ids,
        ordered_entry_ids,
        platform_groups,
        hidden_platform_ids,
        disabled_platform_ids,
    )?;
    modules::tray::update_tray_menu(&app)?;
    Ok(())
}

/// Explicit launch validation; settings may still save an unfinished or empty path.
#[tauri::command]
pub async fn validate_codex_app_path(path: String) -> Result<(), String> {
    static VALIDATION_SLOT: std::sync::LazyLock<std::sync::Arc<tokio::sync::Semaphore>> =
        std::sync::LazyLock::new(|| std::sync::Arc::new(tokio::sync::Semaphore::new(1)));
    let selected = modules::process::normalize_windows_user_facing_path(&path);
    // A network-mounted selection can block metadata/PE reads. The timed
    // worker is read-only and can never save a stale path after timeout.
    run_codex_path_validation(
        VALIDATION_SLOT.clone(),
        move || modules::process::validate_codex_app_path(&selected),
        Duration::from_secs(5),
    )
    .await
}

async fn run_codex_path_validation(
    slot: std::sync::Arc<tokio::sync::Semaphore>,
    validate: impl FnOnce() -> Result<(), String> + Send + 'static,
    timeout: Duration,
) -> Result<(), String> {
    let permit = slot
        .try_acquire_owned()
        .map_err(|_| "CODEX_APP_PATH_VALIDATION_BUSY".to_string())?;
    let validation = tauri::async_runtime::spawn_blocking(move || {
        // Cancellation or timeout ends only the caller's wait. Retain the slot
        // until the OS file read really returns, so retries cannot pile up workers.
        let _permit = permit;
        validate()
    });
    tokio::time::timeout(timeout, validation)
        .await
        .map_err(|_| "CODEX_APP_PATH_VALIDATION_TIMEOUT".to_string())?
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn set_app_path(app: String, path: String, validate: Option<bool>) -> Result<(), String> {
    let normalized_path = modules::process::normalize_windows_user_facing_path(path.trim());
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "windows")]
        if app == "workbuddy" {
            modules::process::validate_workbuddy_app_path(std::path::Path::new(&normalized_path))
                .map_err(|error| {
                    modules::process::format_workbuddy_app_path_error(
                        error,
                        &config::get_user_config().language,
                    )
                })?;
        }
        if app == "workbuddy_ai" && !normalized_path.is_empty()
            && modules::workbuddy_ai_account::executable_at(std::path::Path::new(&normalized_path)).is_none()
        {
            return Err(modules::workbuddy_ai_account::MISSING_APP_PATH.to_string());
        }
        if app == "qoder_cn_ide" && !normalized_path.is_empty()
            && modules::qoder_cn_clients::resolve_ide(Some(&normalized_path)).is_none()
        {
            return Err(format!("APP_PATH_NOT_FOUND:{app}"));
        }
        if app == "qoder" && !normalized_path.is_empty() && validate.unwrap_or(false)
            && modules::process::qoder_ide_launch_candidate(Some(&normalized_path)).is_none()
        {
            return Err(format!("APP_PATH_NOT_FOUND:{app}"));
        }
        if app == "qoder_desktop" && !normalized_path.is_empty()
            && modules::qoder_cn_clients::resolve_global_desktop(Some(&normalized_path)).is_none()
        {
            return Err(format!("APP_PATH_NOT_FOUND:{app}"));
        }
        #[cfg(target_os = "macos")]
        if app == "qoder_cn" && !normalized_path.is_empty()
            && modules::qoder_cn_clients::mac_executable(
                std::path::Path::new(&normalized_path), modules::qoder_cn_clients::Client::Desktop,
            ).is_none()
        {
            return Err(format!("APP_PATH_NOT_FOUND:{app}"));
        }
        if validate.unwrap_or(false) && !normalized_path.is_empty()
            && !(cfg!(windows) && app == "claude" && normalized_path.starts_with("shell:AppsFolder\\"))
        {
            let selected = std::path::Path::new(&normalized_path);
            let usable = selected.is_file()
                || cfg!(target_os = "macos") && selected.is_dir()
                    && selected.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("app"));
            if !usable {
                return Err(format!("APP_PATH_NOT_FOUND:{app}"));
            }
        }
        config::patch_user_config(move |current| {
            match app.as_str() {
                "antigravity" | "antigravity_ide" => {
                    current.antigravity_app_path = normalized_path
                }
                "antigravity_legacy" => current.antigravity_legacy_app_path = normalized_path,
                "codex" => current.codex_app_path = normalized_path,
                "claude" => current.claude_app_path = normalized_path,
                "zed" => current.zed_app_path = normalized_path,
                "vscode" => current.vscode_app_path = normalized_path,
                "windsurf" => current.windsurf_app_path = normalized_path,
                "kiro" => current.kiro_app_path = normalized_path,
                "cursor" => current.cursor_app_path = normalized_path,
                "codebuddy" => current.codebuddy_app_path = normalized_path,
                "codebuddy_cn" => current.codebuddy_cn_app_path = normalized_path,
                "qoder" => current.qoder_app_path = normalized_path,
                "qoder_desktop" => current.qoder_desktop_app_path = normalized_path,
                "qoder_cn" => current.qoder_cn_app_path = normalized_path,
                "qoder_cn_ide" => current.qoder_cn_ide_path = normalized_path,
                "zcode" => current.zcode_app_path = normalized_path,
                "t3code" => current.t3code_app_path = normalized_path,
                "trae" => current.trae_app_path = normalized_path,
                "trae_solo" => current.trae_solo_app_path = normalized_path,
                "trae_cn" => current.trae_cn_app_path = normalized_path,
                "trae_solo_cn" => current.trae_solo_cn_app_path = normalized_path,
                "workbuddy" => current.workbuddy_app_path = normalized_path,
                "workbuddy_ai" => current.workbuddy_ai_app_path = normalized_path,
                "minimaxcode" | "minimax_code" => current.minimax_code_app_path = normalized_path,
                "opencode" => current.opencode_app_path = normalized_path,
                _ => return Err("Loại ứng dụng không xác định".to_string()),
            }
            Ok(())
        })?;
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command(async)]
pub fn set_claude_app_scan_roots(scan_roots: String) -> Result<(), String> {
    let normalized = scan_roots.trim().to_string();
    config::patch_user_config(move |current| {
        current.claude_app_scan_roots = normalized;
        Ok(())
    })?;
    Ok(())
}

#[tauri::command(async)]
pub fn set_trae_app_scan_roots(app: Option<String>, scan_roots: String) -> Result<(), String> {
    let normalized = scan_roots.trim().to_string();
    let target = app
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("trae")
        .to_string();
    config::patch_user_config(move |current| {
        match target.as_str() {
            "trae" => current.trae_app_scan_roots = normalized,
            "trae_solo" => current.trae_solo_app_scan_roots = normalized,
            "trae_cn" => current.trae_cn_app_scan_roots = normalized,
            "trae_solo_cn" => current.trae_solo_cn_app_scan_roots = normalized,
            _ => return Err("Loại ứng dụng không xác định".to_string()),
        }
        Ok(())
    })?;
    Ok(())
}

#[tauri::command(async)]
pub fn set_codex_launch_on_switch(enabled: bool) -> Result<(), String> {
    config::patch_user_config(|current| {
        current.codex_launch_on_switch = enabled;
        Ok(())
    })?;
    Ok(())
}

#[tauri::command(async)]
pub fn set_codex_local_access_entry_visible(enabled: bool) -> Result<(), String> {
    config::patch_user_config(|current| {
        current.codex_local_access_entry_visible = enabled;
        Ok(())
    })?;
    Ok(())
}

#[tauri::command(async)]
pub fn detect_app_path(app: String, force: Option<bool>) -> Result<Option<String>, String> {
    let force = force.unwrap_or(false);
    match app.as_str() {
        "workbuddy_ai" => Ok(modules::workbuddy_ai_account::detect_executable()
            .map(|path| path.to_string_lossy().into_owned())),
        "windsurf" => Ok(modules::windsurf_instance::detect_and_save_windsurf_launch_path(force)),
        "kiro" => Ok(modules::kiro_instance::detect_and_save_kiro_launch_path(
            force,
        )),
        "cursor" => Ok(modules::cursor_instance::detect_and_save_cursor_launch_path(force)),
        "claude" => Ok(modules::claude_instance::detect_and_save_claude_launch_path(force)),
        "t3code" => Ok(modules::t3code_instance::detect_and_save_t3code_launch_path(force)),
        "antigravity" | "antigravity_ide" | "antigravity_legacy" | "codex" | "zed" | "vscode"
        | "codebuddy" | "codebuddy_cn" | "qoder" | "qoder_cn" | "zcode" | "trae" | "trae_solo"
        | "trae_cn" | "trae_solo_cn" | "opencode" | "workbuddy" | "minimaxcode" | "minimax_code" => {
            Ok(modules::process::detect_and_save_app_path(app.as_str(), force))
        }
        _ => Err("Loại ứng dụng không xác định".to_string()),
    }
}

#[tauri::command]
pub async fn launch_opencode_current() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let config = config::get_user_config();
        modules::process::start_opencode_with_path(Some(&config.opencode_app_path))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn scan_claude_desktop_launch_targets(
    scan_roots: Option<String>,
) -> Result<Vec<modules::claude_instance::ClaudeDesktopLaunchCandidate>, String> {
    #[cfg(target_os = "windows")]
    {
        let _ = scan_roots;
        let task = tauri::async_runtime::spawn_blocking(|| {
            modules::process::scan_app_launch_targets("claude", None)
        });
        let candidates = match tokio::time::timeout(Duration::from_secs(2), task).await {
            Ok(Ok(result)) => result?,
            Ok(Err(error)) => return Err(format!("Tác vụ kiểm tra Claude đang chạy thất bại: {error}")),
            Err(_) => return Err("Kiểm tra Claude đang chạy quá thời gian chờ, vui lòng thử lại".to_string()),
        };
        return Ok(candidates
            .into_iter()
            .map(
                |candidate| modules::claude_instance::ClaudeDesktopLaunchCandidate {
                    target_type: candidate.target_type,
                    label: candidate.label,
                    target: candidate.target,
                    source: candidate.source,
                    supports_multi_instance: candidate.supports_multi_instance,
                },
            )
            .collect());
    }

    #[cfg(not(target_os = "windows"))]
    {
        let roots = scan_roots
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty());
        Ok(modules::claude_instance::scan_claude_desktop_launch_targets(roots))
    }
}

#[tauri::command]
pub async fn scan_app_launch_targets(
    app: String,
    scan_roots: Option<String>,
) -> Result<Vec<modules::process::AppLaunchCandidate>, String> {
    match app.as_str() {
        "antigravity" | "antigravity_ide" | "antigravity_legacy" | "codex" | "claude"
        | "vscode" | "windsurf" | "kiro" | "cursor" | "codebuddy" | "codebuddy_cn" | "qoder"
        | "qoder_cn" | "zcode" | "trae" | "trae_solo"
        | "trae_cn" | "trae_solo_cn" | "workbuddy" | "zed"
        | "opencode" | "minimaxcode" | "minimax_code" | "workbuddy_ai" | "t3code" => {}
        _ => return Err("Loại ứng dụng không xác định".to_string()),
    }
    let _ = scan_roots;

    let task = tauri::async_runtime::spawn_blocking(move || {
        modules::process::scan_app_launch_targets(app.as_str(), None)
    });
    match tokio::time::timeout(Duration::from_secs(2), task).await {
        Ok(Ok(result)) => result,
        Ok(Err(error)) => Err(format!("Tác vụ kiểm tra ứng dụng đang chạy thất bại: {error}")),
        Err(_) => Err("Kiểm tra ứng dụng đang chạy quá thời gian chờ, vui lòng thử lại".to_string()),
    }
}

#[tauri::command]
pub async fn get_antigravity_installed_version_info(
    target: Option<String>,
    scan_mode: Option<String>,
) -> Result<Option<AntigravityInstalledVersionInfo>, String> {
    let scan_mode = normalize_antigravity_version_scan_mode(scan_mode.as_deref());
    let timeout_ms = match scan_mode {
        AntigravityVersionScanMode::Quick => ANTIGRAVITY_VERSION_BADGE_TIMEOUT_MS,
        AntigravityVersionScanMode::Full => ANTIGRAVITY_VERSION_FULL_SCAN_TIMEOUT_MS,
    };
    let target_for_task = target.clone();

    let task = tauri::async_runtime::spawn_blocking(move || match scan_mode {
        AntigravityVersionScanMode::Quick => {
            resolve_antigravity_installed_version_info_quick_for_target(target_for_task.as_deref())
        }
        AntigravityVersionScanMode::Full => {
            resolve_antigravity_installed_version_info_for_target(target_for_task.as_deref())
        }
    });

    match tokio::time::timeout(Duration::from_millis(timeout_ms), task).await {
        Ok(Ok(result)) => Ok(result),
        Ok(Err(error)) => Err(format!("Tác vụ kiểm tra phiên bản Antigravity thất bại: {}", error)),
        Err(_) => Ok(None),
    }
}

/// 通知插件关闭/开启唤醒功能（互斥）
#[tauri::command(async)]
pub fn set_wakeup_override(enabled: bool) -> Result<(), String> {
    websocket::broadcast_wakeup_override(enabled);
    Ok(())
}

/// 执行窗口关闭操作
/// action: "minimize" | "quit"
/// remember: 是否记住选择
#[tauri::command]
pub fn handle_window_close(
    window: tauri::Window,
    action: String,
    remember: bool,
) -> Result<(), String> {
    modules::logger::log_info(&format!(
        "[Window] Lựa chọn của người dùng: action={}, remember={}",
        action, remember
    ));

    // 如果需要记住选择，更新配置（"restart" 是一次性操作，不保存为默认行为）
    if remember && action != "restart" {
        let close_behavior = match action.as_str() {
            "minimize" => CloseWindowBehavior::Minimize,
            "quit" => CloseWindowBehavior::Quit,
            _ => CloseWindowBehavior::Ask,
        };
        config::patch_user_config(move |current| {
            current.close_behavior = close_behavior;
            Ok(())
        })?;
        modules::logger::log_info(&format!("[Window] Đã lưu cài đặt hành vi đóng cửa sổ: {}", action));
    }

    // 执行操作
    match action.as_str() {
        "minimize" => {
            if !config::get_user_config().show_tray_icon {
                return window.minimize().map_err(|err| err.to_string());
            }
            if let Err(err) = modules::floating_card_window::destroy_main_window_to_tray(&window) {
                modules::logger::log_warn(&format!("[Window] Hủy cửa sổ chính thất bại, chuyển sang ẩn: {}", err));
                let _ = window.hide();
                modules::process_memory::trim_idle_process_memory();
            }
            modules::logger::log_info("[Window] Cửa sổ đã được đóng xuống khay hệ thống");
        }
        "quit" => {
            modules::floating_card_window::request_app_exit();
            modules::app_lifecycle::arm_force_exit_watchdog(std::time::Duration::from_secs(15));
            window.app_handle().exit(0);
        }
        "restart" => {
            modules::activity_log::record(modules::activity_log::ActivityRecord::new(
                "system",
                "Khởi động lại AMD+",
                "info",
            ));
            modules::floating_card_window::request_app_exit();
            modules::app_lifecycle::arm_force_exit_watchdog(std::time::Duration::from_secs(15));
            window.app_handle().request_restart();
        }
        _ => {
            return Err("Thao tác không hợp lệ".to_string());
        }
    }

    Ok(())
}

#[tauri::command]
pub fn main_window_take_pending_navigation() -> Result<Option<String>, String> {
    modules::floating_card_window::take_pending_main_window_navigation()
}

#[tauri::command]
pub fn show_floating_card_window(app: tauri::AppHandle) -> Result<(), String> {
    modules::floating_card_window::show_floating_card_window(&app, true)
}

#[tauri::command]
pub fn show_instance_floating_card_window(
    app: tauri::AppHandle,
    context: modules::floating_card_window::FloatingCardInstanceContext,
) -> Result<(), String> {
    modules::floating_card_window::show_instance_floating_card_window(&app, context, true)
}

#[tauri::command]
pub fn get_floating_card_context(
    window_label: String,
) -> Result<Option<modules::floating_card_window::FloatingCardInstanceContext>, String> {
    modules::floating_card_window::get_floating_card_context(&window_label)
}

#[tauri::command]
pub fn hide_floating_card_window(app: tauri::AppHandle) -> Result<(), String> {
    modules::floating_card_window::hide_floating_card_window(&app, false)
}

#[tauri::command]
pub fn hide_current_floating_card_window(window: tauri::Window) -> Result<(), String> {
    window.hide().map_err(|err| err.to_string())
}

#[tauri::command]
pub fn set_floating_card_always_on_top(
    app: tauri::AppHandle,
    always_on_top: bool,
) -> Result<(), String> {
    config::patch_user_config(|current| {
        current.floating_card_always_on_top = always_on_top;
        Ok(())
    })?;
    modules::floating_card_window::apply_floating_card_always_on_top(&app)
}

#[tauri::command]
pub fn set_current_floating_card_window_always_on_top(
    window: tauri::Window,
    always_on_top: bool,
) -> Result<(), String> {
    window
        .set_always_on_top(always_on_top)
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub fn set_floating_card_confirm_on_close(confirm_on_close: bool) -> Result<(), String> {
    config::patch_user_config(|current| {
        current.floating_card_confirm_on_close = confirm_on_close;
        Ok(())
    })?;
    Ok(())
}

#[tauri::command]
pub fn get_floating_card_native_gpui_enabled() -> Result<bool, String> {
    Ok(config::get_user_config().floating_card_native_gpui_enabled)
}

#[tauri::command]
pub fn set_floating_card_native_gpui_enabled(
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<(), String> {
    config::patch_user_config(|current| {
        current.floating_card_native_gpui_enabled = enabled;
        Ok(())
    })?;
    if enabled {
        modules::native_surface::reset_fallback_latch();
    } else {
        modules::native_surface::hide_floating_card();
    }
    let _ = app;
    Ok(())
}

#[tauri::command]
pub fn push_native_floating_card_snapshot(state: serde_json::Value) -> Result<(), String> {
    modules::native_surface::push_snapshot_json(state)
}

#[tauri::command]
pub async fn update_floating_card_appearance(
    app: tauri::AppHandle,
    minimal: Option<bool>,
    background_opacity: Option<f64>,
) -> Result<modules::floating_card_window::FloatingCardAppearance, String> {
    use std::sync::atomic::{AtomicBool, Ordering};
    static SAVING: AtomicBool = AtomicBool::new(false);
    if SAVING.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire).is_err() {
        return Err("common.configSaveTimeout".into());
    }
    struct SaveGuard;
    impl Drop for SaveGuard { fn drop(&mut self) { SAVING.store(false, Ordering::Release); } }
    let task = tauri::async_runtime::spawn_blocking(move || {
        let _save_guard = SaveGuard;
        let updated = config::patch_user_config(|current| {
            if let Some(value) = minimal { current.floating_card_minimal = value; }
            if let Some(value) = background_opacity {
                current.floating_card_background_opacity = config::normalize_floating_card_background_opacity(value);
            }
            Ok(())
        })?;
        let appearance = modules::floating_card_window::FloatingCardAppearance::from(&updated);
        use tauri::Emitter;
        // Notify even if a slow disk completes after the caller's timeout.
        if let Err(err) = app.emit(modules::floating_card_window::FLOATING_CARD_APPEARANCE_CHANGED_EVENT, &appearance) {
            modules::logger::log_warn(&format!("[FloatingCard] Gửi thông báo cập nhật giao diện thất bại: {}", err));
        }
        Ok::<_, String>(appearance)
    });
    tokio::time::timeout(std::time::Duration::from_secs(5), task).await
        .map_err(|_| "common.configSaveTimeout".to_string())?
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub fn resize_current_floating_card_window(window: tauri::Window, height: f64) -> Result<(), String> {
    modules::floating_card_window::resize_floating_card_window(&window, height)
}

#[tauri::command]
pub fn save_floating_card_position(x: i32, y: i32) -> Result<(), String> {
    config::patch_user_config(|current| {
        current.floating_card_position_x = Some(x);
        current.floating_card_position_y = Some(y);
        Ok(())
    })?;
    Ok(())
}

/// Must run window recreate on the UI/main thread. Sync invoke handlers run on a
/// worker pool; building a WebView there hangs on Windows after tray destroy.
#[tauri::command]
pub async fn show_main_window_and_navigate(
    app: tauri::AppHandle,
    page: String,
) -> Result<(), String> {
    modules::floating_card_window::show_main_window_and_navigate_async(app, page).await
}

#[tauri::command(async)]
pub fn external_import_take_pending(
) -> Option<modules::external_import::ExternalProviderImportPayload> {
    modules::external_import::take_pending_external_import()
}

#[tauri::command]
pub async fn external_import_fetch_import_url(import_url: String) -> Result<String, String> {
    const MAX_IMPORT_BUNDLE_BYTES: usize = 8 * 1024 * 1024;

    let import_url = import_url.trim();
    if import_url.is_empty() {
        return Err("Địa chỉ gói nhập trống".to_string());
    }

    let parsed = Url::parse(import_url).map_err(|err| format!("Địa chỉ gói nhập không hợp lệ: {}", err))?;
    if !matches!(parsed.scheme(), "https" | "http") {
        return Err("Địa chỉ gói nhập chỉ hỗ trợ http/https".to_string());
    }

    let response = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|err| format!("Tạo client mạng thất bại: {}", err))?
        .get(parsed)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .map_err(|err| format!("Tải gói nhập thất bại: {}", err))?;

    let status = response.status();
    if !status.is_success() {
        return Err(format!("Tải gói nhập thất bại: HTTP {}", status.as_u16()));
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|err| format!("Đọc gói nhập thất bại: {}", err))?;
    if bytes.len() > MAX_IMPORT_BUNDLE_BYTES {
        return Err("Gói nhập quá lớn".to_string());
    }

    String::from_utf8(bytes.to_vec()).map_err(|_| "Gói nhập không phải văn bản UTF-8 hợp lệ".to_string())
}

/// 打开指定文件夹（如不存在则创建）
#[tauri::command]
pub async fn open_folder(path: String) -> Result<(), String> {
    let folder_path = std::path::Path::new(&path);

    // 如果目录不存在则创建
    if !folder_path.exists() {
        std::fs::create_dir_all(folder_path).map_err(|e| format!("Tạo thư mục thất bại: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map(crate::modules::process::background_child_pid)
            .map_err(|e| format!("Mở thư mục thất bại: {}", e))?;
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&path)
            .spawn()
            .map(crate::modules::process::background_child_pid)
            .map_err(|e| format!("Mở thư mục thất bại: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map(crate::modules::process::background_child_pid)
            .map_err(|e| format!("Mở thư mục thất bại: {}", e))?;
    }

    Ok(())
}

/// 删除损坏的文件（会先备份）
#[tauri::command]
pub async fn delete_corrupted_file(path: String) -> Result<(), String> {
    let file_path = std::path::Path::new(&path);

    if !file_path.exists() {
        // 文件不存在，直接返回成功
        return Ok(());
    }

    // 创建备份文件名
    let timestamp = chrono::Utc::now().timestamp();
    let backup_name = format!("{}.corrupted.{}", path, timestamp);

    // 备份文件
    std::fs::rename(&path, &backup_name).map_err(|e| format!("Sao lưu tệp bị hỏng thất bại: {}", e))?;

    modules::logger::log_info(&format!(
        "Đã sao lưu và xóa tệp bị hỏng: {} -> {}",
        path, backup_name
    ));

    Ok(())
}

#[tauri::command]
pub async fn load_user_memory(
    legacy: Option<modules::user_memory::UserMemory>,
) -> Result<modules::user_memory::UserMemory, String> {
    tauri::async_runtime::spawn_blocking(move || modules::user_memory::load_user_memory(legacy))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn mark_user_memory_dismissed(id: String) -> Result<modules::user_memory::UserMemory, String> {
    tauri::async_runtime::spawn_blocking(move || modules::user_memory::mark_user_memory_dismissed(&id))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn save_user_memory_list(
    id: String,
    items: Vec<String>,
) -> Result<modules::user_memory::UserMemory, String> {
    tauri::async_runtime::spawn_blocking(move || modules::user_memory::save_user_memory_list(&id, items))
        .await
        .map_err(|error| error.to_string())?
}

/// 返回操作系统真实时区相对 UTC 的偏移（分钟），如 `+08:00` -> `480`。
///
/// WebView 的 `Intl` 默认时区在部分环境会解析成 `UTC`，且部分 webview 的 ICU
/// 时区库无法解析 IANA 名称（如 `Asia/Shanghai`）而再次静默回退 UTC，导致时间
/// 偏移 N 小时。因此直接由 Rust 侧用 `chrono::Local` 读取 OS 真实偏移（与日志
/// 本地时间一致），前端以 `UTC + offset` 方式渲染，彻底绕开 webview 时区库。
/// ponytail: 仅在启动时取一次并缓存到前端，单一事实源；DST 边界的极旧时间戳
/// 可能偏差 1 小时（用“当前”偏移近似），对“最近切换时间”无影响。
#[tauri::command]
pub fn get_local_timezone() -> i64 {
    chrono::Local::now().offset().local_minus_utc() as i64 / 60
}

fn clear_directory_contents_best_effort(dir: &std::path::Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            let _ = std::fs::remove_file(&path).or_else(|_| std::fs::remove_dir(&path));
        } else if file_type.is_dir() {
            clear_directory_contents_best_effort(&path);
            let _ = std::fs::remove_dir(&path);
        } else {
            let _ = std::fs::remove_file(&path);
        }
    }
}

fn remove_file_best_effort(path: &std::path::Path) {
    if path.exists() || path.symlink_metadata().is_ok() {
        let _ = std::fs::remove_file(path);
    }
}

#[cfg(target_os = "windows")]
fn ps_single_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

/// Xóa toàn bộ dữ liệu ứng dụng AMD+, cache WebView2, thư mục cũ và khởi động lại sạch như mới cài đặt
#[tauri::command]
pub async fn reset_app_data(app: tauri::AppHandle) -> Result<(), String> {
    config::begin_app_reset();
    modules::antigravity_token_usage::clear_in_memory_cache();
    let _ = apply_app_auto_launch_enabled(&app, false);

    let reset_at_ms = chrono::Utc::now().timestamp_millis();
    let mut dirs_to_remove: Vec<PathBuf> = Vec::new();
    let mut files_to_remove: Vec<PathBuf> = Vec::new();

    let mut fresh_data_dir: Option<PathBuf> = None;
    if let Some(home) = dirs::home_dir() {
        files_to_remove.push(home.join(".amd+-data-root.json"));
        files_to_remove.push(home.join(".amd+_dev-data-root.json"));
        files_to_remove.push(home.join(".amd+.backup-directory.json"));

        let default_dir_name = if modules::data_paths::is_dev_profile() {
            modules::data_paths::DEV_DATA_DIR
        } else {
            modules::data_paths::DATA_DIR
        };
        fresh_data_dir = Some(home.join(default_dir_name));

        // Always remove junction/alias entries (.amd+) BEFORE removing legacy directories (.amdpit_tools)
        dirs_to_remove.push(home.join(modules::data_paths::DATA_DIR));
        dirs_to_remove.push(home.join(modules::data_paths::DEV_DATA_DIR));
        dirs_to_remove.push(home.join(".amdpit_tools"));
        dirs_to_remove.push(home.join(".amdpit_tools_dev"));
    }

    if let Ok(active_data_dir) = modules::account::get_data_dir() {
        dirs_to_remove.push(active_data_dir);
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(roaming) = std::env::var_os("APPDATA") {
            let roaming_path = PathBuf::from(roaming);
            dirs_to_remove.push(roaming_path.join(modules::data_paths::DATA_DIR));
            dirs_to_remove.push(roaming_path.join(".amdpit_tools"));
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let local_path = PathBuf::from(local);
            dirs_to_remove.push(local_path.join("AMD+"));
        }
    }

    if let Ok(local_dir) = app.path().app_local_data_dir() {
        dirs_to_remove.push(local_dir);
    }
    if let Ok(cache_dir) = app.path().app_cache_dir() {
        dirs_to_remove.push(cache_dir);
    }
    if let Ok(data_dir) = app.path().app_data_dir() {
        dirs_to_remove.push(data_dir);
    }
    if let Ok(config_dir) = app.path().app_config_dir() {
        dirs_to_remove.push(config_dir);
    }

    // Deduplicate while preserving order (.amd+ before .amdpit_tools)
    let mut unique_dirs: Vec<PathBuf> = Vec::new();
    for dir in dirs_to_remove {
        if !unique_dirs.iter().any(|existing| existing == &dir) {
            unique_dirs.push(dir);
        }
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;

        let exe_path = std::env::current_exe()
            .map_err(|error| format!("Không xác định được đường dẫn ứng dụng: {error}"))?;
        let pid = std::process::id();
        let cutoff_dir = fresh_data_dir
            .unwrap_or_else(|| PathBuf::from(".amd+"))
            .join("antigravity_token_usage");

        let dirs_ps = unique_dirs
            .iter()
            .map(|p| ps_single_quote(&p.to_string_lossy()))
            .collect::<Vec<_>>()
            .join(", ");
        let files_ps = files_to_remove
            .iter()
            .map(|p| ps_single_quote(&p.to_string_lossy()))
            .collect::<Vec<_>>()
            .join(", ");

        let script = format!(
            "\u{FEFF}$ErrorActionPreference = 'SilentlyContinue'\r\n\
$targetPid = {pid}\r\n\
for ($i = 0; $i -lt 40; $i++) {{\r\n\
  if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) {{ break }}\r\n\
  Start-Sleep -Milliseconds 250\r\n\
}}\r\n\
Start-Sleep -Milliseconds 800\r\n\
$dirs = @({dirs_ps})\r\n\
$files = @({files_ps})\r\n\
for ($pass = 0; $pass -lt 4; $pass++) {{\r\n\
  foreach ($f in $files) {{\r\n\
    if ($f -and (Test-Path -LiteralPath $f)) {{ Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue }}\r\n\
  }}\r\n\
  foreach ($d in $dirs) {{\r\n\
    if ($d) {{\r\n\
      $item = Get-Item -LiteralPath $d -Force -ErrorAction SilentlyContinue\r\n\
      if ($item) {{\r\n\
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {{\r\n\
          [IO.Directory]::Delete($d, $false)\r\n\
        }} else {{\r\n\
          Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction SilentlyContinue\r\n\
        }}\r\n\
      }}\r\n\
    }}\r\n\
  }}\r\n\
  Start-Sleep -Milliseconds 400\r\n\
}}\r\n\
$cutoffDir = {cutoff_dir}\r\n\
New-Item -ItemType Directory -Path $cutoffDir -Force | Out-Null\r\n\
[IO.File]::WriteAllText((Join-Path $cutoffDir 'reset_cutoff.json'), '{{\"reset_at_ms\":{reset_at_ms}}}', [Text.UTF8Encoding]::new($false))\r\n\
Start-Process -FilePath {exe_path}\r\n\
Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue\r\n",
            pid = pid,
            dirs_ps = dirs_ps,
            files_ps = files_ps,
            cutoff_dir = ps_single_quote(&cutoff_dir.to_string_lossy()),
            reset_at_ms = reset_at_ms,
            exe_path = ps_single_quote(&exe_path.to_string_lossy()),
        );

        let script_path = std::env::temp_dir().join(format!("amd_plus_reset_{pid}_{reset_at_ms}.ps1"));
        std::fs::write(&script_path, script.as_bytes())
            .map_err(|error| format!("Không tạo được tiến trình đặt lại ứng dụng: {error}"))?;

        std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-WindowStyle",
                "Hidden",
                "-File",
            ])
            .arg(&script_path)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|error| format!("Không khởi chạy được tiến trình đặt lại ứng dụng: {error}"))?;

        modules::floating_card_window::request_app_exit();
        app.exit(0);
        return Ok(());
    }

    #[cfg(not(target_os = "windows"))]
    {
        let cutoff_dir = fresh_data_dir
            .unwrap_or_else(|| PathBuf::from(".amd+"))
            .join("antigravity_token_usage");
        tauri::async_runtime::spawn_blocking(move || {
            for file in &files_to_remove {
                remove_file_best_effort(file);
            }
            for dir in &unique_dirs {
                if let Ok(meta) = std::fs::symlink_metadata(dir) {
                    if meta.file_type().is_symlink() {
                        let _ = std::fs::remove_file(dir).or_else(|_| std::fs::remove_dir(dir));
                    } else if meta.is_dir() {
                        clear_directory_contents_best_effort(dir);
                        let _ = std::fs::remove_dir(dir);
                    }
                }
            }
            let _ = std::fs::create_dir_all(&cutoff_dir);
            let _ = std::fs::write(
                cutoff_dir.join("reset_cutoff.json"),
                format!("{{\"reset_at_ms\":{reset_at_ms}}}"),
            );
        })
        .await
        .map_err(|error| format!("Đặt lại dữ liệu ứng dụng thất bại: {error}"))?;

        modules::floating_card_window::request_app_exit();
        app.request_restart();
        Ok(())
    }
}
