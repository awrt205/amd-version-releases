# Đối chiếu đợt 9 · system

## Tích hợp hệ thống và cập nhật

| # | Trang/Lệnh/Sự kiện | Hành vi cũ (React) | Bản GPUI | Test tự động | Test tay | Trạng thái |
|---|---|---|---|---|---|---|
| 1 | Lệnh `get_release_history` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 2 | Lệnh `get_update_settings` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 3 | Lệnh `patch_update_settings` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 4 | Sự kiện `main-window-content-visibility` | Nghe tại `src/utils/mainWindowContentVisibility.ts:47` | | | | ⬜ |
| 5 | Sự kiện `notification://action` | Nghe tại `src/utils/wakeupNotificationListener.ts:28` | | | | ⬜ |
| 6 | Sự kiện `tauri://focus` | Nghe tại `src/hooks/useFloatingCardAppearance.ts:47` | | | | ⬜ |

## Chưa phân loại

| # | Trang/Lệnh/Sự kiện | Hành vi cũ (React) | Bản GPUI | Test tự động | Test tay | Trạng thái |
|---|---|---|---|---|---|---|
| 7 | Lệnh `announcement_force_refresh_top_right_ad` | Gọi từ `src/services/topRightAdService.ts` | | | | ⬜ |
| 8 | Lệnh `announcement_get_top_right_ad` | Gọi từ `src/services/topRightAdService.ts` | | | | ⬜ |
| 9 | Lệnh `antigravity_ide_needs_initialization` | Gọi từ `src/hooks/useAntigravityIdeInitialization.ts` | | | | ⬜ |
| 10 | Lệnh `antigravity_legacy_active_accounts` | Chưa rõ nơi gọi · `src-tauri/src/commands/antigravity_legacy_instance.rs:97` | | | | ⬜ |
| 11 | Lệnh `antigravity_query_account_window_costs` | Chưa rõ nơi gọi · `src-tauri/src/commands/antigravity_token_usage.rs:10` | | | | ⬜ |
| 12 | Lệnh `antigravity_ui_get_wallpaper_data_url` | Chưa rõ nơi gọi · `src-tauri/src/commands/antigravity_ui_upgrade.rs:408` | | | | ⬜ |
| 13 | Lệnh `antigravity_ui_install_community_item` | Chưa rõ nơi gọi · `src-tauri/src/commands/antigravity_ui_upgrade.rs:293` | | | | ⬜ |
| 14 | Lệnh `antigravity_ui_probe_external_api` | Chưa rõ nơi gọi · `src-tauri/src/commands/antigravity_ui_upgrade.rs:557` | | | | ⬜ |
| 15 | Lệnh `antigravity_ui_refresh_catalog` | Chưa rõ nơi gọi · `src-tauri/src/commands/antigravity_ui_upgrade.rs:282` | | | | ⬜ |
| 16 | Lệnh `check_version_jump` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 17 | Lệnh `cli_deep_scan_machine` | Chưa rõ nơi gọi · `src-tauri/src/commands/in_app_terminal.rs:73` | | | | ⬜ |
| 18 | Lệnh `codebuddy_cli_available` | Chưa rõ nơi gọi · `src-tauri/src/commands/codebuddy_cli.rs:9` | | | | ⬜ |
| 19 | Lệnh `codebuddy_cli_list_instances` | Chưa rõ nơi gọi · `src-tauri/src/commands/codebuddy_cli.rs:25` | | | | ⬜ |
| 20 | Lệnh `codebuddy_cli_remove_instance` | Chưa rõ nơi gọi · `src-tauri/src/commands/codebuddy_cli.rs:41` | | | | ⬜ |
| 21 | Lệnh `codebuddy_cli_save_instance` | Chưa rõ nơi gọi · `src-tauri/src/commands/codebuddy_cli.rs:32` | | | | ⬜ |
| 22 | Lệnh `codebuddy_cn_launch_current` | Chưa rõ nơi gọi · `src-tauri/src/commands/codebuddy_cn_instance.rs:374` | | | | ⬜ |
| 23 | Lệnh `codebuddy_launch_current` | Chưa rõ nơi gọi · `src-tauri/src/commands/codebuddy_instance.rs:388` | | | | ⬜ |
| 24 | Lệnh `codebuddy_list_sessions` | Chưa rõ nơi gọi · `src-tauri/src/commands/codebuddy_session.rs:6` | | | | ⬜ |
| 25 | Lệnh `codex_local_access_resume_after_failed_update` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 26 | Lệnh `codex_local_access_update_capability_fallback` | Chưa rõ nơi gọi · `src-tauri/src/commands/codex_capability_fallback.rs:1` | | | | ⬜ |
| 27 | Lệnh `codex_local_access_update_multi_agent` | Chưa rõ nơi gọi · `src-tauri/src/commands/codex_multi_agent.rs:1` | | | | ⬜ |
| 28 | Lệnh `codex_managed_lb_provider_id` | Chưa rõ nơi gọi · `src-tauri/src/commands/system_network_general.rs:909` | | | | ⬜ |
| 29 | Lệnh `codex_wakeup_run_enabled_tasks` | Chưa rõ nơi gọi · `src-tauri/src/commands/codex_account_commands.rs:3240` | | | | ⬜ |
| 30 | Lệnh `cursor_launch_current` | Chưa rõ nơi gọi · `src-tauri/src/commands/cursor_instance.rs:201` | | | | ⬜ |
| 31 | Lệnh `delete_antigravity_recycled_accounts` | Chưa rõ nơi gọi · `src-tauri/src/commands/account.rs:379` | | | | ⬜ |
| 32 | Lệnh `delete_corrupted_file` | Chưa rõ nơi gọi · `src-tauri/src/commands/system_app_commands.rs:656` | | | | ⬜ |
| 33 | Lệnh `desktop_cli_add_to_path` | Chưa rõ nơi gọi · `src-tauri/src/commands/desktop_cli.rs:396` | | | | ⬜ |
| 34 | Lệnh `desktop_cli_install_cancel` | Chưa rõ nơi gọi · `src-tauri/src/commands/desktop_cli.rs:311` | | | | ⬜ |
| 35 | Lệnh `desktop_cli_uninstall` | Chưa rõ nơi gọi · `src-tauri/src/commands/desktop_cli.rs:336` | | | | ⬜ |
| 36 | Lệnh `export_antigravity_recycled_accounts` | Chưa rõ nơi gọi · `src-tauri/src/commands/account.rs:372` | | | | ⬜ |
| 37 | Lệnh `export_codex_recycled_accounts` | Chưa rõ nơi gọi · `src-tauri/src/commands/codex_recycle_bin_commands.rs:9` | | | | ⬜ |
| 38 | Lệnh `external_import_take_pending` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 39 | Lệnh `force_refresh_grok_account` | Chưa rõ nơi gọi · `src-tauri/src/commands/grok.rs:392` | | | | ⬜ |
| 40 | Lệnh `get_bundled_release_notes` | Gọi từ `src/components/VersionJumpNotification.tsx` | | | | ⬜ |
| 41 | Lệnh `get_display_groups` | Chưa rõ nơi gọi · `src-tauri/src/commands/group.rs:98` | | | | ⬜ |
| 42 | Lệnh `get_pending_release_notes` | Gọi từ `src/components/VersionJumpNotification.tsx` | | | | ⬜ |
| 43 | Lệnh `get_update_runtime_info` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 44 | Lệnh `handle_window_close` | Gọi từ `src/components/CloseConfirmDialog.tsx` | | | | ⬜ |
| 45 | Lệnh `http_toolkit_get_ca_cert_path` | Chưa rõ nơi gọi · `src-tauri/src/commands/http_toolkit.rs:79` | | | | ⬜ |
| 46 | Lệnh `initialize_antigravity_ide` | Chưa rõ nơi gọi · `src-tauri/src/commands/antigravity_ide_initialization.rs:72` | | | | ⬜ |
| 47 | Lệnh `install_linux_update` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 48 | Lệnh `launch_opencode_current` | Chưa rõ nơi gọi · `src-tauri/src/commands/system_app_commands.rs:242` | | | | ⬜ |
| 49 | Lệnh `list_antigravity_recycled_accounts` | Chưa rõ nơi gọi · `src-tauri/src/commands/account.rs:356` | | | | ⬜ |
| 50 | Lệnh `list_codex_recycled_accounts` | Chưa rõ nơi gọi · `src-tauri/src/commands/codex_recycle_bin_commands.rs:1` | | | | ⬜ |
| 51 | Lệnh `load_account_groups` | Chưa rõ nơi gọi · `src-tauri/src/commands/account.rs:1146` | | | | ⬜ |
| 52 | Lệnh `load_codex_account_groups` | Chưa rõ nơi gọi · `src-tauri/src/commands/codex_model_provider_commands.rs:37` | | | | ⬜ |
| 53 | Lệnh `load_platform_account_groups` | Chưa rõ nơi gọi · `src-tauri/src/commands/account.rs:1156` | | | | ⬜ |
| 54 | Lệnh `main_window_take_pending_navigation` | Gọi từ `src/hooks/useMainWindowNavigation.ts` | | | | ⬜ |
| 55 | Lệnh `migrate_minimax_code_auto_checkin_config` | Chưa rõ nơi gọi · `src-tauri/src/commands/minimax_code.rs:234` | | | | ⬜ |
| 56 | Lệnh `migrate_trae_auto_checkin_config` | Chưa rõ nơi gọi · `src-tauri/src/commands/trae.rs:539` | | | | ⬜ |
| 57 | Lệnh `migrate_workbuddy_auto_checkin_config` | Chưa rõ nơi gọi · `src-tauri/src/commands/workbuddy.rs:509` | | | | ⬜ |
| 58 | Lệnh `online_updater_apply_and_restart` | Gọi từ `src/services/onlineUpdaterService.ts` | | | | ⬜ |
| 59 | Lệnh `online_updater_cancel_download` | Gọi từ `src/services/onlineUpdaterService.ts` | | | | ⬜ |
| 60 | Lệnh `online_updater_check` | Gọi từ `src/services/onlineUpdaterService.ts` | | | | ⬜ |
| 61 | Lệnh `online_updater_download` | Gọi từ `src/services/onlineUpdaterService.ts` | | | | ⬜ |
| 62 | Lệnh `online_updater_get_info` | Gọi từ `src/services/onlineUpdaterService.ts` | | | | ⬜ |
| 63 | Lệnh `push_native_floating_card_snapshot` | Chưa rõ nơi gọi · `src-tauri/src/commands/system_app_commands.rs:504` | | | | ⬜ |
| 64 | Lệnh `refresh_current_codex_quota` | Gọi từ `src/hooks/useAutoRefresh.ts` | | | | ⬜ |
| 65 | Lệnh `refresh_current_quota` | Chưa rõ nơi gọi · `src-tauri/src/commands/account.rs:693` | | | | ⬜ |
| 66 | Lệnh `relaunch_after_update` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 67 | Lệnh `restore_antigravity_recycled_account` | Chưa rõ nơi gọi · `src-tauri/src/commands/account.rs:363` | | | | ⬜ |
| 68 | Lệnh `restore_codex_recycled_account` | Chưa rõ nơi gọi · `src-tauri/src/commands/codex_recycle_bin_commands.rs:21` | | | | ⬜ |
| 69 | Lệnh `save_pending_update_notes` | Gọi từ `src/services/localUpdateNotes.ts` | | | | ⬜ |
| 70 | Lệnh `save_ui_preferences` | Chưa rõ nơi gọi · `src-tauri/src/commands/system.rs:19` | | | | ⬜ |
| 71 | Lệnh `scan_claude_desktop_launch_targets` | Chưa rõ nơi gọi · `src-tauri/src/commands/system_app_commands.rs:252` | | | | ⬜ |
| 72 | Lệnh `set_claude_app_scan_roots` | Chưa rõ nơi gọi · `src-tauri/src/commands/system_app_commands.rs:170` | | | | ⬜ |
| 73 | Lệnh `set_trae_app_scan_roots` | Chưa rõ nơi gọi · `src-tauri/src/commands/system_app_commands.rs:180` | | | | ⬜ |
| 74 | Lệnh `set_wakeup_override` | Chưa rõ nơi gọi · `src-tauri/src/commands/system_app_commands.rs:345` | | | | ⬜ |
| 75 | Lệnh `should_check_updates` | Chưa rõ nơi gọi · `src-tauri/src/commands/update.rs:12` | | | | ⬜ |
| 76 | Lệnh `trae_launch_current` | Chưa rõ nơi gọi · `src-tauri/src/commands/trae_instance.rs:294` | | | | ⬜ |
| 77 | Lệnh `update_last_check_time` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 78 | Lệnh `update_log` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 79 | Lệnh `verify_mfa_recovery_checkpoint` | Chưa rõ nơi gọi · `src-tauri/src/commands/system_mfa_vault.rs:19` | | | | ⬜ |
| 80 | Lệnh `wakeup_run_enabled_tasks` | Chưa rõ nơi gọi · `src-tauri/src/commands/wakeup.rs:99` | | | | ⬜ |
| 81 | Lệnh `wakeup_verification_load_state` | Chưa rõ nơi gọi · `src-tauri/src/commands/wakeup.rs:144` | | | | ⬜ |
| 82 | Lệnh `workbuddy_ai_launch_current` | Chưa rõ nơi gọi · `src-tauri/src/commands/workbuddy_ai.rs:224` | | | | ⬜ |
| 83 | Lệnh `zcode_launch_current` | Chưa rõ nơi gọi · `src-tauri/src/commands/zcode.rs:158` | | | | ⬜ |
| 84 | Sự kiện `antigravity:auto-switched` | Phát tại `src-tauri/src/modules/antigravity_auto_switch_notify.rs:82` | | | | ⬜ |
| 85 | Sự kiện `antigravity:desktop-usage-changed` | Phát tại `src-tauri/src/commands/antigravity_legacy_instance_accounts.rs:187` | | | | ⬜ |
| 86 | Sự kiện `app:path_missing` | Nghe tại `src/App.tsx:3542` | | | | ⬜ |
| 87 | Sự kiện `auto_local_import:completed` | Phát tại `src-tauri/src/modules/auto_local_import.rs:804` | | | | ⬜ |
| 88 | Sự kiện `chatgpt-plan-updated` | Phát tại `src-tauri/src/modules/chatgpt_plan_status.rs:35` | | | | ⬜ |
| 89 | Sự kiện `cli-deep-scan-updated` | Nghe tại `src/App.tsx:3927` | | | | ⬜ |
| 90 | Sự kiện `codex:file-import-progress` | Phát tại `src-tauri/src/modules/codex_account_mutations_quota.rs:141` | | | | ⬜ |
| 91 | Sự kiện `codex:mixed-model-routing-unavailable` | Phát tại `src-tauri/src/commands/codex_instance_gateway_watchdog.rs:317` | | | | ⬜ |
| 92 | Sự kiện `codex:model-config-imported` | Phát tại `src-tauri/src/commands/codex_account_commands.rs:1074` | | | | ⬜ |
| 93 | Sự kiện `cursor:index-recovered` | Nghe tại `src/App.tsx:3879` | | | | ⬜ |
| 94 | Sự kiện `external:provider-import` | Nghe tại `src/App.tsx:3966` | | | | ⬜ |
| 95 | Sự kiện `floating-card:context-changed` | Phát tại `src-tauri/src/modules/floating_card_window.rs:138` | | | | ⬜ |
| 96 | Sự kiện `ghcp-oauth-login-completed` | Phát tại `src-tauri/src/commands/codex_account_commands.rs:2654` | | | | ⬜ |
| 97 | Sự kiện `ghcp-oauth-login-timeout` | Phát tại `src-tauri/src/modules/codex_oauth.rs:1817` | | | | ⬜ |
| 98 | Sự kiện `minimaxcode:checkin_completed` | Phát tại `src-tauri/src/commands/minimax_code.rs:220` | | | | ⬜ |
| 99 | Sự kiện `native-floating-card:action` | Phát tại `src-tauri/src/modules/native_surface.rs:418` | | | | ⬜ |
| 100 | Sự kiện `online-update://progress` | Nghe tại `src/services/onlineUpdaterService.ts:66` | | | | ⬜ |
| 101 | Sự kiện `platform:active-focus` | Nghe tại `src/pages/FloatingCardWindow.tsx:657` | | | | ⬜ |
| 102 | Sự kiện `quota:alert` | Nghe tại `src/App.tsx:3033` | | | | ⬜ |
| 103 | Sự kiện `settings:language_changed` | Nghe tại `src/App.tsx:3006` | | | | ⬜ |
| 104 | Sự kiện `t3code-accounts-updated` | Phát tại `src-tauri/src/modules/t3code_account.rs:78` | | | | ⬜ |
| 105 | Sự kiện `tauri://resize` | Nghe tại `src/components/layout/LinuxWindowTitlebar.tsx:24` | | | | ⬜ |
| 106 | Sự kiện `tray:navigate` | Nghe tại `src/hooks/useMainWindowNavigation.ts:29` | | | | ⬜ |
| 107 | Sự kiện `tray:refresh_quota` | Nghe tại `src/App.tsx:3500` | | | | ⬜ |
| 108 | Sự kiện `ui-preferences:updated` | Nghe tại `src/main.tsx:186` | | | | ⬜ |
| 109 | Sự kiện `update://linux-progress` | Nghe tại `src/App.tsx:3359` | | | | ⬜ |
| 110 | Sự kiện `wakeup://task-result` | Nghe tại `src/App.tsx:3211` | | | | ⬜ |
| 111 | Sự kiện `window:close_requested` | Nghe tại `src/App.tsx:3804` | | | | ⬜ |
| 112 | Sự kiện `workbuddy:checkin_completed` | Phát tại `src-tauri/src/commands/workbuddy.rs:477` | | | | ⬜ |
