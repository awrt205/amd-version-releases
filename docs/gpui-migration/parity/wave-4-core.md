# Đối chiếu đợt 4 · core

## Lệnh và sự kiện

| # | Trang/Lệnh/Sự kiện | Hành vi cũ (React) | Bản GPUI | Test tự động | Test tay | Trạng thái |
|---|---|---|---|---|---|---|
| 1 | accounts, dashboard, overview, settings · Lệnh `add_account` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 2 | settings · Lệnh `add_codex_account_from_grok` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 3 | settings · Lệnh `add_codex_account_from_workbuddy` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 4 | settings · Lệnh `add_codex_account_from_zcode` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 5 | settings · Lệnh `add_codex_account_with_api_key` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 6 | settings · Lệnh `add_codex_account_with_token` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 7 | dashboard · Lệnh `announcement_force_refresh` | Gọi từ `src/services/announcementService.ts` | | | | ⬜ |
| 8 | dashboard · Lệnh `announcement_force_refresh_sponsor_module` | Gọi từ `src/services/sponsorService.ts` | | | | ⬜ |
| 9 | dashboard · Lệnh `announcement_get_sponsor_module` | Gọi từ `src/services/sponsorService.ts` | | | | ⬜ |
| 10 | dashboard · Lệnh `announcement_get_state` | Gọi từ `src/services/announcementService.ts` | | | | ⬜ |
| 11 | dashboard · Lệnh `announcement_mark_all_as_read` | Gọi từ `src/services/announcementService.ts` | | | | ⬜ |
| 12 | dashboard · Lệnh `announcement_mark_as_read` | Gọi từ `src/services/announcementService.ts` | | | | ⬜ |
| 13 | dashboard · Lệnh `announcement_sync_sponsor_routes` | Gọi từ `src/services/sponsorService.ts` | | | | ⬜ |
| 14 | accounts, overview · Lệnh `antigravity_cli_install_cancel` | Gọi từ `src/services/antigravityCliInstallService.ts` | | | | ⬜ |
| 15 | accounts, overview · Lệnh `antigravity_cli_install_estimate` | Gọi từ `src/services/antigravityCliInstallService.ts` | | | | ⬜ |
| 16 | accounts, overview · Lệnh `antigravity_cli_install_start` | Gọi từ `src/services/antigravityCliInstallService.ts` | | | | ⬜ |
| 17 | accounts, overview · Lệnh `antigravity_cli_install_status` | Gọi từ `src/services/antigravityCliInstallService.ts` | | | | ⬜ |
| 18 | accounts, dashboard, overview, settings · Lệnh `antigravity_cli_launch_command` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 19 | accounts, overview · Lệnh `antigravity_cli_uninstall` | Gọi từ `src/services/antigravityCliInstallService.ts` | | | | ⬜ |
| 20 | settings · Lệnh `antigravity_get_byok_token_usage` | Gọi từ `src/components/usage/ByokApiUsageCard.tsx` | | | | ⬜ |
| 21 | accounts, dashboard, overview · Lệnh `antigravity_launch_current` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 22 | accounts, overview · Lệnh `antigravity_proxy_bind` | Gọi từ `src/services/antigravityProxyService.ts` | | | | ⬜ |
| 23 | accounts, overview · Lệnh `antigravity_proxy_bind_direct` | Gọi từ `src/services/antigravityProxyService.ts` | | | | ⬜ |
| 24 | accounts, overview · Lệnh `antigravity_proxy_clear` | Gọi từ `src/services/antigravityProxyService.ts` | | | | ⬜ |
| 25 | accounts, overview · Lệnh `antigravity_proxy_get` | Gọi từ `src/services/antigravityProxyService.ts` | | | | ⬜ |
| 26 | accounts, overview · Lệnh `antigravity_proxy_list` | Gọi từ `src/services/antigravityProxyService.ts` | | | | ⬜ |
| 27 | accounts, overview · Lệnh `antigravity_proxy_set_mode` | Gọi từ `src/services/antigravityProxyService.ts` | | | | ⬜ |
| 28 | settings · Lệnh `antigravity_ui_get_state` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 29 | accounts, overview · Lệnh `authorization_list_browsers` | Gọi từ `src/services/authorizationBrowserService.ts` | | | | ⬜ |
| 30 | accounts, overview · Lệnh `authorization_open_link` | Gọi từ `src/services/authorizationBrowserService.ts` | | | | ⬜ |
| 31 | accounts, overview · Lệnh `authorization_validate_browser` | Gọi từ `src/services/authorizationBrowserService.ts` | | | | ⬜ |
| 32 | settings · Lệnh `cancel_codex_batch_import` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 33 | accounts, dashboard, overview, settings · Lệnh `cancel_oauth_login` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 34 | accounts, overview · Lệnh `change_mfa_vault` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 35 | accounts, dashboard, overview, settings · Lệnh `clear_antigravity_switch_history` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 36 | settings · Lệnh `clear_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 37 | settings · Lệnh `cli_get_deep_scan_state` | Gọi từ `src/stores/useAppPreloadStore.ts` | | | | ⬜ |
| 38 | settings · Lệnh `close_codex_oauth_port` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 39 | settings · Lệnh `codex_discover_remote_service` | Gọi từ `src/services/codexRemoteServiceDiscovery.ts` | | | | ⬜ |
| 40 | dashboard · Lệnh `codex_list_model_provider_models` | Gọi từ `src/services/modelProviderUsageService.ts` | | | | ⬜ |
| 41 | settings · Lệnh `codex_oauth_device_auth_start` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 42 | settings · Lệnh `codex_oauth_login_cancel` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 43 | settings · Lệnh `codex_oauth_login_completed` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 44 | settings · Lệnh `codex_oauth_login_start` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 45 | settings · Lệnh `codex_oauth_open_browser` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 46 | settings · Lệnh `codex_oauth_open_incognito_browser` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 47 | settings · Lệnh `codex_oauth_open_incognito_window` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 48 | settings · Lệnh `codex_oauth_submit_callback_url` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 49 | dashboard · Lệnh `codex_query_model_provider_usage` | Gọi từ `src/services/modelProviderUsageService.ts` | | | | ⬜ |
| 50 | accounts, dashboard, overview, settings · Lệnh `complete_oauth_login` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 51 | settings · Lệnh `confirm_codex_batch_import` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 52 | settings · Lệnh `consume_codex_reset_credit` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 53 | settings · Lệnh `create_codex_workbuddy_delegate_profile` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 54 | accounts, overview · Lệnh `create_mfa_recovery_checkpoint` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 55 | settings · Lệnh `create_pending_codex_oauth_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 56 | accounts, dashboard, overview, settings · Lệnh `create_pending_oauth_account` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 57 | settings · Lệnh `data_transfer_apply_user_config` | Gọi từ `src/services/dataTransferService.ts` | | | | ⬜ |
| 58 | settings · Lệnh `data_transfer_get_instance_store` | Gọi từ `src/services/dataTransferService.ts` | | | | ⬜ |
| 59 | settings · Lệnh `data_transfer_get_user_config` | Gọi từ `src/services/dataTransferService.ts` | | | | ⬜ |
| 60 | settings · Lệnh `data_transfer_replace_instance_store` | Gọi từ `src/services/dataTransferService.ts` | | | | ⬜ |
| 61 | accounts, dashboard, overview, settings · Lệnh `delete_account` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 62 | accounts, dashboard, overview, settings · Lệnh `delete_accounts` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 63 | settings · Lệnh `delete_codex_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 64 | settings · Lệnh `delete_codex_accounts` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 65 | accounts, overview · Lệnh `delete_codex_recycled_account` | Gọi từ `src/services/accountRecycleBinService.ts` | | | | ⬜ |
| 66 | dashboard · Lệnh `delete_gemini_desktop_account` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 67 | dashboard · Lệnh `delete_gemini_desktop_accounts` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 68 | dashboard · Lệnh `delete_gemini_desktop_recycled_accounts` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 69 | accounts, dashboard, overview · Lệnh `delete_group` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 70 | settings · Lệnh `delete_webdav_backup_file` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 71 | settings · Lệnh `desktop_cli_export_skill` | Gọi từ `src/components/SettingsDesktopCliSection.tsx` | | | | ⬜ |
| 72 | settings · Lệnh `desktop_cli_mcp_config` | Gọi từ `src/components/SettingsDesktopCliSection.tsx` | | | | ⬜ |
| 73 | settings · Lệnh `desktop_cli_status` | Gọi từ `src/components/SettingsDesktopCliSection.tsx` | | | | ⬜ |
| 74 | settings · Lệnh `detect_app_path` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 75 | settings · Lệnh `diagnostics_capture_event` | Gọi từ `src/utils/errorReporter.ts` | | | | ⬜ |
| 76 | settings · Lệnh `diagnostics_frontend_ready` | Gọi từ `src/utils/errorReporter.ts` | | | | ⬜ |
| 77 | settings · Lệnh `diagnostics_frontend_stage` | Gọi từ `src/utils/errorReporter.ts` | | | | ⬜ |
| 78 | settings · Lệnh `discord_presence_get_status` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 79 | accounts, overview · Lệnh `empty_codex_recycle_bin` | Gọi từ `src/services/accountRecycleBinService.ts` | | | | ⬜ |
| 80 | accounts, dashboard, overview, settings · Lệnh `export_accounts` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 81 | settings · Lệnh `export_codex_accounts` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 82 | settings · Lệnh `export_codex_model_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 83 | accounts, dashboard, overview, settings · Lệnh `fetch_account_note_mail_url` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 84 | accounts, dashboard, overview, settings · Lệnh `fetch_account_quota` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 85 | accounts, overview · Lệnh `fetch_available_models` | Gọi từ `src/pages/AccountsPage.tsx` | | | | ⬜ |
| 86 | settings · Lệnh `fetch_codex_account_note_mail_url` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 87 | accounts, overview · Lệnh `find_mfa_recovery_records` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 88 | settings · Lệnh `force_refresh_codex_tokens` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 89 | settings · Lệnh `free_claude_get_status` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 90 | dashboard · Lệnh `gemini_desktop_client_info` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 91 | dashboard · Lệnh `gemini_desktop_launch` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 92 | dashboard · Lệnh `gemini_desktop_oauth_cancel` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 93 | dashboard · Lệnh `gemini_desktop_oauth_complete` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 94 | dashboard · Lệnh `gemini_desktop_oauth_peek` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 95 | dashboard · Lệnh `gemini_desktop_oauth_start` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 96 | dashboard · Lệnh `gemini_desktop_oauth_submit_callback` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 97 | dashboard · Lệnh `gemini_desktop_open_account_picker` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 98 | dashboard · Lệnh `gemini_desktop_status` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 99 | dashboard · Lệnh `gemini_desktop_windows_login_cancel` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 100 | dashboard · Lệnh `gemini_desktop_windows_login_complete` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 101 | dashboard · Lệnh `gemini_desktop_windows_login_start` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 102 | accounts, dashboard, overview, settings · Lệnh `get_antigravity_installed_version_info` | Gọi từ `src/services/antigravityRuntimeService.ts` | | | | ⬜ |
| 103 | accounts, dashboard, overview, settings · Lệnh `get_antigravity_quota_capsule_sync_status` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 104 | settings · Lệnh `get_available_terminals` | Gọi từ `src/hooks/useLaunchTerminalOptions.ts` | | | | ⬜ |
| 105 | settings · Lệnh `get_codex_api_service_app_speed_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 106 | settings · Lệnh `get_codex_app_speed_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 107 | settings · Lệnh `get_codex_base_catalog_source` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 108 | settings · Lệnh `get_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 109 | settings · Lệnh `get_codex_batch_import_preview` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 110 | settings · Lệnh `get_codex_config_toml_path` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 111 | settings · Lệnh `get_codex_model_instructions` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 112 | settings · Lệnh `get_codex_model_reasoning_efforts` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 113 | settings · Lệnh `get_codex_profile_lifetime_tokens` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 114 | settings · Lệnh `get_codex_quick_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 115 | settings · Lệnh `get_codex_reset_credit_confirmation` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 116 | settings · Lệnh `get_codex_reset_credits` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 117 | settings · Lệnh `get_codex_storage_paths` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 118 | settings · Lệnh `get_codex_subagent_defaults` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 119 | settings · Lệnh `get_codex_workbuddy_delegate_catalog` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 120 | accounts, dashboard, overview, settings · Lệnh `get_current_account` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 121 | settings · Lệnh `get_current_codex_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 122 | dashboard · Lệnh `get_current_gemini_desktop_account_id` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 123 | settings · Lệnh `get_data_directory_settings` | Gọi từ `src/pages/settings/DataDirectorySetting.tsx` | | | | ⬜ |
| 124 | settings · Lệnh `get_diagnostics_config` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 125 | accounts, overview · Lệnh `get_downloads_dir` | Gọi từ `src/hooks/useExportJsonModal.ts` | | | | ⬜ |
| 126 | Lệnh `get_floating_card_context` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 127 | Lệnh `get_floating_card_native_gpui_enabled` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 128 | dashboard · Lệnh `get_gemini_desktop_account_note` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 129 | settings · Lệnh `get_general_config` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 130 | accounts, dashboard, overview · Lệnh `get_group_settings` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 131 | accounts, overview · Lệnh `get_local_timezone` | Gọi từ `src/utils/localTimeZone.ts` | | | | ⬜ |
| 132 | settings · Lệnh `get_network_config` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 133 | settings · Lệnh `get_perf_stats` | Gọi từ `src/components/SettingsPerfMonitorPanel.tsx` | | | | ⬜ |
| 134 | accounts, dashboard, overview · Lệnh `get_platform_launch_path` | Gọi từ `src/utils/platformLaunchPath.ts` | | | | ⬜ |
| 135 | settings · Lệnh `get_release_history` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 136 | settings · Lệnh `get_update_settings` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 137 | settings · Lệnh `get_webdav_sync_settings` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 138 | settings · Lệnh `grok_get_cli_status` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 139 | settings · Lệnh `grok_update_cli_runtime_config` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 140 | settings · Lệnh `handoff_get_dashboard_state` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 141 | Lệnh `hide_current_floating_card_window` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 142 | Lệnh `hide_floating_card_window` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 143 | settings · Lệnh `import_codex_access_token_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 144 | settings · Lệnh `import_codex_from_files` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 145 | settings · Lệnh `import_codex_from_json` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 146 | settings · Lệnh `import_codex_from_local` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 147 | settings · Lệnh `import_codex_model_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 148 | accounts, dashboard, overview, settings · Lệnh `import_from_files` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 149 | accounts, dashboard, overview, settings · Lệnh `import_from_json` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 150 | accounts, dashboard, overview, settings · Lệnh `import_from_local` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 151 | accounts, dashboard, overview, settings · Lệnh `import_from_old_tools` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 152 | accounts, overview · Lệnh `import_mfa_vault_batch` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 153 | settings · Lệnh `is_codex_oauth_port_in_use` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 154 | settings · Lệnh `jailbreaks_list` | Gọi từ `src/pages/JailbreaksPage.tsx` | | | | ⬜ |
| 155 | accounts, dashboard, overview, settings · Lệnh `launch_antigravity_cli` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 156 | accounts, dashboard, overview, settings · Lệnh `list_accounts` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 157 | settings · Lệnh `list_codex_accounts` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 158 | settings · Lệnh `list_codex_workbuddy_delegate_profiles` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 159 | dashboard · Lệnh `list_gemini_desktop_accounts` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 160 | dashboard · Lệnh `list_gemini_desktop_recycled_accounts` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 161 | settings · Lệnh `list_webdav_backup_files` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 162 | accounts, overview, settings · Lệnh `load_account_group_snapshot` | Gọi từ `src/services/accountGroupService.ts` | | | | ⬜ |
| 163 | accounts, dashboard, overview, settings · Lệnh `load_antigravity_switch_history` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 164 | accounts, dashboard, overview, settings · Lệnh `load_ui_preferences` | Gọi từ `src/utils/durableUiSettings.ts` | | | | ⬜ |
| 165 | accounts, overview · Lệnh `load_user_memory` | Gọi từ `src/utils/userMemory.ts` | | | | ⬜ |
| 166 | accounts, overview · Lệnh `mark_user_memory_dismissed` | Gọi từ `src/utils/userMemory.ts` | | | | ⬜ |
| 167 | accounts, overview · Lệnh `migrate_ui_preference_values` | Gọi từ `src/utils/durableUiSettings.ts` | | | | ⬜ |
| 168 | settings · Lệnh `muse_get_dashboard_state` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 169 | settings · Lệnh `open_codex_config_toml` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 170 | accounts, dashboard, overview, settings · Lệnh `open_data_folder` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 171 | accounts, overview · Lệnh `open_folder` | Gọi từ `src/components/FileCorruptedModal.tsx` | | | | ⬜ |
| 172 | settings · Lệnh `patch_general_config` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 173 | settings · Lệnh `patch_update_settings` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 174 | settings · Lệnh `pause_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 175 | accounts, dashboard, overview, settings · Lệnh `prepare_oauth_url` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 176 | settings · Lệnh `preview_codex_model_config_import` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 177 | Lệnh `push_native_floating_card_snapshot` | Chưa rõ nơi gọi · `src-tauri/src/commands/system_app_commands.rs:504` | | | | ⬜ |
| 178 | settings · Lệnh `qwen_get_dashboard_state` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 179 | accounts, overview · Lệnh `read_legacy_webkit_vault` | Gọi từ `src/services/apiKeyFunVault.ts` | | | | ⬜ |
| 180 | accounts, overview · Lệnh `read_mfa_vault` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 181 | settings · Lệnh `read_webdav_backup_file` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 182 | settings · Lệnh `refresh_all_codex_quotas` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 183 | dashboard · Lệnh `refresh_all_gemini_desktop_accounts` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 184 | accounts, dashboard, overview, settings · Lệnh `refresh_all_quotas` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 185 | settings · Lệnh `refresh_codex_account_profile` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 186 | settings · Lệnh `refresh_codex_quota` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 187 | settings · Lệnh `refresh_codex_quotas_batch` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 188 | settings · Lệnh `refresh_codex_subscription_info` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 189 | dashboard · Lệnh `refresh_gemini_desktop_account` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 190 | dashboard · Lệnh `remote_config_force_refresh` | Gọi từ `src/services/remoteConfigService.ts` | | | | ⬜ |
| 191 | dashboard · Lệnh `remote_config_get_state` | Gọi từ `src/services/remoteConfigService.ts` | | | | ⬜ |
| 192 | accounts, dashboard, overview · Lệnh `remove_model_group` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 193 | accounts, dashboard, overview, settings · Lệnh `reorder_accounts` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 194 | settings · Lệnh `reset_app_data` | Gọi từ `src/pages/settings/ResetAppSetting.tsx` | | | | ⬜ |
| 195 | settings · Lệnh `reset_perf_stats` | Gọi từ `src/components/SettingsPerfMonitorPanel.tsx` | | | | ⬜ |
| 196 | Lệnh `resize_current_floating_card_window` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 197 | settings · Lệnh `restore_codex_active_takeover_if_enabled` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 198 | settings · Lệnh `restore_codex_workbuddy_delegate_profile` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 199 | dashboard · Lệnh `restore_gemini_desktop_recycled_account` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 200 | accounts, overview · Lệnh `restore_mfa_recovery_checkpoint` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 201 | settings · Lệnh `resume_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 202 | settings · Lệnh `resume_codex_batch_import` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 203 | settings · Lệnh `retry_failed_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 204 | settings · Lệnh `save_account_groups` | Gọi từ `src/services/accountGroupService.ts` | | | | ⬜ |
| 205 | settings · Lệnh `save_codex_account_groups` | Gọi từ `src/services/codexAccountGroupService.ts` | | | | ⬜ |
| 206 | settings · Lệnh `save_codex_api_service_app_speed` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 207 | settings · Lệnh `save_codex_app_speed` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 208 | settings · Lệnh `save_codex_context_management` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 209 | settings · Lệnh `save_codex_model_catalog` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 210 | settings · Lệnh `save_codex_model_providers` | Gọi từ `src/services/codexModelProviderService.ts` | | | | ⬜ |
| 211 | settings · Lệnh `save_codex_quick_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 212 | settings · Lệnh `save_diagnostics_config` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 213 | Lệnh `save_floating_card_position` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 214 | accounts, dashboard, overview · Lệnh `save_group_settings` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 215 | settings · Lệnh `save_network_config` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 216 | accounts, overview, settings · Lệnh `save_platform_account_groups` | Gọi từ `src/services/dataTransferService.ts` | | | | ⬜ |
| 217 | accounts, overview · Lệnh `save_text_file` | Gọi từ `src/components/codex/ProxyScannerSection.tsx` | | | | ⬜ |
| 218 | dashboard, settings · Lệnh `save_tray_platform_layout` | Gọi từ `src/stores/usePlatformLayoutStore.ts` | | | | ⬜ |
| 219 | accounts, overview · Lệnh `save_user_memory_list` | Gọi từ `src/utils/userMemory.ts` | | | | ⬜ |
| 220 | settings · Lệnh `save_webdav_sync_settings` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 221 | settings · Lệnh `scan_app_launch_targets` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 222 | settings · Lệnh `scan_auto_local_import` | Gọi từ `src/pages/SettingsGeneralPanel.tsx` | | | | ⬜ |
| 223 | accounts, dashboard, overview · Lệnh `scan_platform_launch_paths` | Gọi từ `src/utils/platformLaunchPath.ts` | | | | ⬜ |
| 224 | settings · Lệnh `seed_account_groups` | Gọi từ `src/services/accountGroupService.ts` | | | | ⬜ |
| 225 | accounts, dashboard, overview · Lệnh `set_app_path` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 226 | settings · Lệnh `set_codex_model_instructions` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 227 | settings · Lệnh `set_codex_subagent_defaults` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 228 | accounts, dashboard, overview, settings · Lệnh `set_current_account` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 229 | Lệnh `set_current_floating_card_window_always_on_top` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 230 | settings · Lệnh `set_data_directory` | Gọi từ `src/pages/settings/DataDirectorySetting.tsx` | | | | ⬜ |
| 231 | Lệnh `set_floating_card_always_on_top` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 232 | Lệnh `set_floating_card_confirm_on_close` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 233 | Lệnh `set_floating_card_native_gpui_enabled` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 234 | accounts, dashboard, overview · Lệnh `set_group_name` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 235 | accounts, dashboard, overview · Lệnh `set_model_group` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 236 | Lệnh `show_floating_card_window` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 237 | Lệnh `show_instance_floating_card_window` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 238 | settings · Lệnh `skills_plugins_get_state` | Gọi từ `src/pages/SkillsPluginsPage.tsx` | | | | ⬜ |
| 239 | accounts, overview · Lệnh `start_antigravity_batch_delete` | Gọi từ `src/hooks/useAntigravityRecycleJob.ts` | | | | ⬜ |
| 240 | settings · Lệnh `start_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 241 | settings · Lệnh `start_codex_batch_import_from_files` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 242 | accounts, dashboard, overview, settings · Lệnh `start_oauth_login` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 243 | accounts, dashboard, overview, settings · Lệnh `submit_oauth_callback_url` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 244 | accounts, dashboard, overview, settings · Lệnh `switch_account` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 245 | accounts, dashboard, overview, settings · Lệnh `switch_antigravity_account_from_dialog` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 246 | accounts, dashboard, overview, settings · Lệnh `switch_antigravity_cli` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 247 | settings · Lệnh `switch_codex_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 248 | dashboard · Lệnh `switch_gemini_desktop_account` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 249 | accounts, dashboard, overview, settings · Lệnh `sync_antigravity_standalone_acp` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 250 | settings · Lệnh `sync_codex_api_key_provider_accounts` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 251 | accounts, dashboard, overview, settings · Lệnh `sync_current_from_client` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 252 | accounts, dashboard, overview, settings · Lệnh `sync_from_extension` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 253 | settings · Lệnh `test_webdav_sync_connection` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 254 | accounts, overview · Lệnh `trigger_wakeup` | Gọi từ `src/pages/AccountsPage.tsx` | | | | ⬜ |
| 255 | accounts, dashboard, overview, settings · Lệnh `update_account_note` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 256 | accounts, dashboard, overview, settings · Lệnh `update_account_notes` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 257 | accounts, dashboard, overview, settings · Lệnh `update_account_tags` | Gọi từ `src/services/accountService.ts` | | | | ⬜ |
| 258 | settings · Lệnh `update_codex_account_api_model_mappings` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 259 | settings · Lệnh `update_codex_account_app_speed` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 260 | settings · Lệnh `update_codex_account_egress_proxy` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 261 | settings · Lệnh `update_codex_account_instance_access` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 262 | settings · Lệnh `update_codex_account_name` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 263 | settings · Lệnh `update_codex_account_note` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 264 | settings · Lệnh `update_codex_account_tags` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 265 | settings · Lệnh `update_codex_api_key_bound_oauth_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 266 | settings · Lệnh `update_codex_api_key_credentials` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 267 | Lệnh `update_floating_card_appearance` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 268 | dashboard · Lệnh `update_gemini_desktop_account_note` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 269 | dashboard · Lệnh `update_gemini_desktop_account_tags` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 270 | accounts, dashboard, overview · Lệnh `update_group_order` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 271 | accounts, dashboard, overview, settings · Lệnh `update_ui_preference` | Gọi từ `src/utils/durableUiSettings.ts` | | | | ⬜ |
| 272 | settings · Lệnh `upload_auto_backup_to_webdav` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 273 | accounts, overview · Lệnh `wakeup_ensure_runtime_ready` | Gọi từ `src/pages/AccountsPage.tsx` | | | | ⬜ |
| 274 | settings · Lệnh `wakeup_get_default_transport_mode` | Gọi từ `src/services/antigravityWakeupStateService.ts` | | | | ⬜ |
| 275 | settings · Lệnh `wakeup_initialize_state` | Gọi từ `src/services/antigravityWakeupStateService.ts` | | | | ⬜ |
| 276 | settings · Lệnh `wakeup_load_state` | Gọi từ `src/services/antigravityWakeupStateService.ts` | | | | ⬜ |
| 277 | settings · Lệnh `wakeup_sync_state` | Gọi từ `src/services/antigravityWakeupStateService.ts` | | | | ⬜ |
| 278 | accounts, overview · Lệnh `wakeup_verification_load_history` | Gọi từ `src/pages/AccountsPage.tsx` | | | | ⬜ |
| 279 | settings · Sự kiện `accounts:changed` | Nghe tại `src/App.tsx:3946` | | | | ⬜ |
| 280 | accounts, overview · Sự kiện `accounts:extension-import-progress` | Nghe tại `src/pages/AccountsPage.tsx:2008` | | | | ⬜ |
| 281 | accounts, overview · Sự kiện `accounts:file-import-progress` | Nghe tại `src/pages/AccountsPage.tsx:1953` | | | | ⬜ |
| 282 | accounts, overview · Sự kiện `accounts:refresh` | Nghe tại `src/App.tsx:3810` | | | | ⬜ |
| 283 | settings · Sự kiện `antigravity-ui-state-changed` | Nghe tại `src/pages/AntigravityUiUpgradePage.tsx:503` | | | | ⬜ |
| 284 | settings · Sự kiện `antigravity:quota-capsule-sync-changed` | Nghe tại `src/hooks/useAntigravityQuotaCapsuleSyncStatus.ts:44` | | | | ⬜ |
| 285 | settings · Sự kiện `backup-directory-migration-progress` | Nghe tại `src/components/SettingsAccountTransferSection.tsx:691` | | | | ⬜ |
| 286 | accounts, dashboard, overview · Sự kiện `client-initialization-progress` | Nghe tại `src/components/ClientInitializationStatus.tsx:18` | | | | ⬜ |
| 287 | settings · Sự kiện `floating-card:appearance-changed` | Nghe tại `src/hooks/useFloatingCardAppearance.ts:40` | | | | ⬜ |
| 288 | Sự kiện `floating-card:context-changed` | Phát tại `src-tauri/src/modules/floating_card_window.rs:138` | | | | ⬜ |
| 289 | settings · Sự kiện `handoff-mesh-updated` | Nghe tại `src/stores/useAppPreloadStore.ts:464` | | | | ⬜ |
| 290 | Sự kiện `native-floating-card:action` | Phát tại `src-tauri/src/modules/native_surface.rs:418` | | | | ⬜ |
| 291 | accounts, overview · Sự kiện `oauth-callback-received` | Nghe tại `src/pages/AccountsPage.tsx:1426` | | | | ⬜ |
| 292 | accounts, overview · Sự kiện `oauth-url-generated` | Nghe tại `src/pages/AccountsPage.tsx:1422` | | | | ⬜ |
| 293 | settings · Sự kiện `tauri://focus` | Nghe tại `src/hooks/useFloatingCardAppearance.ts:47` | | | | ⬜ |
