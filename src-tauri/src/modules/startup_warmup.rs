//! Background Startup Warmup Engine.
//! Chạy song song ngay khi AMD+.exe khởi động để làm ấm toàn bộ cache trong RAM
//! (Skill & Plugin, Nâng cấp giao diện, Free Claude, Handoff Runtime, Discord User Presence),
//! giúp mọi tab hiển thị đầy đủ dữ liệu ngay lập tức (<5ms) khi người dùng mở.

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Emitter;

use super::amd_live_telemetry;
use super::antigravity_ui_upgrade;
use super::cli_discovery;
use super::discord_user_presence::{self, DiscordPresenceConfig};
use super::free_claude;
use super::handoff_runtime;
use super::skills_plugins;

static WARMUP_STARTED: AtomicBool = AtomicBool::new(false);

/// Disk-heavy warmups start after the first window paint and the first account
/// loads, instead of competing with them for disk and CPU during startup.
const HEAVY_WARMUP_DELAY: std::time::Duration = std::time::Duration::from_millis(3500);

pub fn spawn_background_warmup(app_handle: tauri::AppHandle) {
    if WARMUP_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }

    // 0. Start live 2-way file sync watcher, live Pets telemetry publisher & continuous ultra-fast CLI deep scanner
    antigravity_ui_upgrade::spawn_settings_sync_watcher(app_handle.clone());
    amd_live_telemetry::spawn_telemetry_publisher();
    cli_discovery::spawn_continuous_deep_scanner(app_handle.clone());

    // 1. Pre-warm Skills & Plugins (parallel 10-AI scan)
    std::thread::Builder::new()
        .name("amd-warmup-skills".to_string())
        .spawn(|| {
            std::thread::sleep(HEAVY_WARMUP_DELAY);
            let _ = skills_plugins::get_state("antigravity");
        })
        .ok();

    // 2. Pre-warm Antigravity UI Upgrade (auto-upgrade AMD+ Unified Runtime 3.1.0-amd + auto-seed Rocky + cache Node/ASAR)
    let app_for_discord = app_handle.clone();
    std::thread::Builder::new()
        .name("amd-warmup-agui".to_string())
        .spawn(move || {
            std::thread::sleep(HEAVY_WARMUP_DELAY);
            let _ = antigravity_ui_upgrade::sync_amd_runtime_to_installation(None);
            if let Ok(state) = antigravity_ui_upgrade::get_state(None) {
                // Auto-connect Discord Rich Presence only if plugin is enabled + autoConnect + saved User Token
                let discord_plugin_enabled = state
                    .settings
                    .plugins
                    .enabled
                    .iter()
                    .any(|id| id == "discord-rich-presence");
                if discord_plugin_enabled {
                if let Some(ns) = state
                    .plugin_storage
                    .get("discord-rich-presence")
                    .and_then(|v| v.as_object())
                {
                    let auto_connect = ns
                        .get("setting:autoConnect")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let token = ns
                        .get("setting:userToken")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    if auto_connect && !token.is_empty() {
                        let cfg = DiscordPresenceConfig {
                            user_token: token,
                            activity_name: ns
                                .get("setting:activityName")
                                .and_then(|v| v.as_str())
                                .unwrap_or("Antigravity")
                                .to_string(),
                            details: ns
                                .get("setting:details")
                                .and_then(|v| v.as_str())
                                .unwrap_or("Đang lập trình cùng AI")
                                .to_string(),
                            state: ns
                                .get("setting:state")
                                .and_then(|v| v.as_str())
                                .unwrap_or("AMD+ Workspace")
                                .to_string(),
                            activity_type: ns
                                .get("setting:activityType")
                                .and_then(|v| v.as_u64())
                                .unwrap_or(0) as u8,
                            online_status: ns
                                .get("setting:onlineStatus")
                                .and_then(|v| v.as_str())
                                .unwrap_or("online")
                                .to_string(),
                            auto_connect: true,
                            application_id: ns
                                .get("setting:applicationId")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string()),
                            large_image_url: ns
                                .get("setting:largeImageUrl")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string()),
                        };
                        tauri::async_runtime::spawn(async move {
                            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                            let status = match discord_user_presence::connect(cfg).await {
                                Ok(st) => st,
                                Err(_) => discord_user_presence::get_status(),
                            };
                            let _ = app_for_discord.emit("discord-presence-status-changed", &status);
                        });
                    }
                }
                }
            }
        })
        .ok();

    // 3. Pre-warm Handoff AI Runtimes
    std::thread::Builder::new()
        .name("amd-warmup-handoff".to_string())
        .spawn(|| {
            std::thread::sleep(HEAVY_WARMUP_DELAY);
            let _ = handoff_runtime::detect_all_tools();
        })
        .ok();

    // 4. Pre-warm Free Claude status
    tauri::async_runtime::spawn(async {
        let _ = free_claude::get_status().await;
    });
}
