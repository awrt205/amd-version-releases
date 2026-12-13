use tauri::{ActivationPolicy, AppHandle, Runtime};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PresencePolicy {
    Regular,
    Accessory,
}

pub fn desired_policy(hide_dock_icon: bool) -> PresencePolicy {
    if hide_dock_icon {
        PresencePolicy::Accessory
    } else {
        PresencePolicy::Regular
    }
}

pub fn apply_policy<R: Runtime>(app: &AppHandle<R>, policy: PresencePolicy) -> tauri::Result<()> {
    let tauri_policy = match policy {
        PresencePolicy::Regular => ActivationPolicy::Regular,
        PresencePolicy::Accessory => ActivationPolicy::Accessory,
    };

    app.set_activation_policy(tauri_policy)?;

    let label = match policy {
        PresencePolicy::Regular => "visible",
        PresencePolicy::Accessory => "hidden",
    };
    crate::modules::logger::log_info(&format!(
        "[Window] Đã áp dụng chính sách biểu tượng macOS Dock: {}",
        label
    ));
    Ok(())
}

pub fn apply_configured_policy<R: Runtime>(app: &AppHandle<R>) {
    let config = crate::modules::config::get_user_config();
    let policy = desired_policy(config.hide_dock_icon);
    if let Err(err) = apply_policy(app, policy) {
        crate::modules::logger::log_warn(&format!("[Window] Áp dụng chính sách biểu tượng macOS Dock thất bại: {}", err));
    }
}
