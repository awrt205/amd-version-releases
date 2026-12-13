# Đối chiếu đợt 8 · tools

## Lệnh và sự kiện

| # | Trang/Lệnh/Sự kiện | Hành vi cũ (React) | Bản GPUI | Test tự động | Test tay | Trạng thái |
|---|---|---|---|---|---|---|
| 1 | activity-history · Lệnh `activity_clear` | Gọi từ `src/services/activityService.ts` | | | | ⬜ |
| 2 | activity-history · Lệnh `activity_export` | Gọi từ `src/services/activityService.ts` | | | | ⬜ |
| 3 | activity-history · Lệnh `activity_list` | Gọi từ `src/services/activityService.ts` | | | | ⬜ |
| 4 | activity-history · Lệnh `activity_open_directory` | Gọi từ `src/services/activityService.ts` | | | | ⬜ |
| 5 | activity-history · Lệnh `activity_record` | Gọi từ `src/services/activityService.ts` | | | | ⬜ |
| 6 | activity-history · Lệnh `activity_stats` | Gọi từ `src/services/activityService.ts` | | | | ⬜ |
| 7 | Lệnh `announcement_force_refresh` | Gọi từ `src/services/announcementService.ts` | | | | ⬜ |
| 8 | api-relay · Lệnh `announcement_force_refresh_sponsor_module` | Gọi từ `src/services/sponsorService.ts` | | | | ⬜ |
| 9 | Lệnh `announcement_force_refresh_top_right_ad` | Gọi từ `src/services/topRightAdService.ts` | | | | ⬜ |
| 10 | api-relay · Lệnh `announcement_get_sponsor_module` | Gọi từ `src/services/sponsorService.ts` | | | | ⬜ |
| 11 | Lệnh `announcement_get_state` | Gọi từ `src/services/announcementService.ts` | | | | ⬜ |
| 12 | Lệnh `announcement_get_top_right_ad` | Gọi từ `src/services/topRightAdService.ts` | | | | ⬜ |
| 13 | Lệnh `announcement_mark_all_as_read` | Gọi từ `src/services/announcementService.ts` | | | | ⬜ |
| 14 | Lệnh `announcement_mark_as_read` | Gọi từ `src/services/announcementService.ts` | | | | ⬜ |
| 15 | api-relay · Lệnh `announcement_sync_sponsor_routes` | Gọi từ `src/services/sponsorService.ts` | | | | ⬜ |
| 16 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `antigravity_get_byok_token_usage` | Gọi từ `src/components/usage/ByokApiUsageCard.tsx` | | | | ⬜ |
| 17 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `antigravity_ui_get_state` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 18 | storage-usage · Lệnh `app_footprint_clear` | Gọi từ `src/services/appFootprintService.ts` | | | | ⬜ |
| 19 | storage-usage · Lệnh `app_footprint_open` | Gọi từ `src/services/appFootprintService.ts` | | | | ⬜ |
| 20 | storage-usage · Lệnh `app_footprint_scan` | Gọi từ `src/services/appFootprintService.ts` | | | | ⬜ |
| 21 | api-relay · Lệnh `apply_apikey_fun_gemini_cli_env` | Gọi từ `src/services/apiKeyFunGeminiCli.ts` | | | | ⬜ |
| 22 | storage-usage · Lệnh `cancel_storage_overview_scan` | Gọi từ `src/components/SettingsStorageOverviewSection.tsx` | | | | ⬜ |
| 23 | 2fa · Lệnh `change_mfa_vault` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 24 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `cli_get_deep_scan_state` | Gọi từ `src/stores/useAppPreloadStore.ts` | | | | ⬜ |
| 25 | free-claude, handoff-mesh · Lệnh `cli_list_quick_tools` | Gọi từ `src/components/terminal/InAppTerminalHub.tsx` | | | | ⬜ |
| 26 | api-relay · Lệnh `codex_list_model_provider_models` | Gọi từ `src/services/modelProviderUsageService.ts` | | | | ⬜ |
| 27 | api-relay · Lệnh `codex_query_model_provider_usage` | Gọi từ `src/services/modelProviderUsageService.ts` | | | | ⬜ |
| 28 | handoff-mesh · Lệnh `context_engine_get_doctor` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 29 | handoff-mesh · Lệnh `context_engine_install_v2_plugin` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 30 | handoff-mesh · Lệnh `context_engine_uninstall_v2_plugin` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 31 | 2fa · Lệnh `create_mfa_recovery_checkpoint` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 32 | storage-usage · Lệnh `delete_orphan_instance_dirs` | Gọi từ `src/components/SettingsInstanceCleanupSection.tsx` | | | | ⬜ |
| 33 | handoff-mesh · Lệnh `desktop_cli_install` | Gọi từ `src/pages/HandoffMeshPage.tsx` | | | | ⬜ |
| 34 | handoff-mesh · Lệnh `desktop_cli_status` | Gọi từ `src/components/SettingsDesktopCliSection.tsx` | | | | ⬜ |
| 35 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `discord_presence_get_status` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 36 | api-relay · Lệnh `export_legacy_apikey_fun_vault` | Gọi từ `src/services/apiKeyFunVault.ts` | | | | ⬜ |
| 37 | 2fa · Lệnh `find_mfa_recovery_records` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 38 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `free_claude_get_status` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 39 | free-claude · Lệnh `free_claude_probe_provider` | Gọi từ `src/pages/FreeClaudePage.tsx` | | | | ⬜ |
| 40 | free-claude · Lệnh `free_claude_save_env` | Gọi từ `src/pages/FreeClaudePage.tsx` | | | | ⬜ |
| 41 | free-claude · Lệnh `free_claude_start_server` | Gọi từ `src/pages/FreeClaudePage.tsx` | | | | ⬜ |
| 42 | free-claude · Lệnh `free_claude_stop_server` | Gọi từ `src/pages/FreeClaudePage.tsx` | | | | ⬜ |
| 43 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `get_general_config` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 44 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `get_network_config` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 45 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `get_update_settings` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 46 | handoff-mesh · Lệnh `handoff_continue_in_app` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 47 | handoff-mesh · Lệnh `handoff_create_manual_snapshot` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 48 | handoff-mesh · Lệnh `handoff_delete_snapshot` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 49 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `handoff_get_dashboard_state` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 50 | handoff-mesh · Lệnh `handoff_save_settings` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 51 | handoff-mesh · Lệnh `handoff_scan_live_sessions` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 52 | 2fa · Lệnh `import_mfa_vault_batch` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 53 | free-claude, handoff-mesh · Lệnh `in_app_launch_ide` | Gọi từ `src/stores/useInAppTerminalStore.ts` | | | | ⬜ |
| 54 | free-claude, handoff-mesh · Lệnh `in_app_terminal_create` | Gọi từ `src/stores/useInAppTerminalStore.ts` | | | | ⬜ |
| 55 | free-claude, handoff-mesh · Lệnh `in_app_terminal_kill` | Gọi từ `src/stores/useInAppTerminalStore.ts` | | | | ⬜ |
| 56 | free-claude, handoff-mesh · Lệnh `in_app_terminal_list` | Gọi từ `src/stores/useInAppTerminalStore.ts` | | | | ⬜ |
| 57 | free-claude, handoff-mesh · Lệnh `in_app_terminal_resize` | Gọi từ `src/stores/useInAppTerminalStore.ts` | | | | ⬜ |
| 58 | free-claude, handoff-mesh · Lệnh `in_app_terminal_write` | Gọi từ `src/stores/useInAppTerminalStore.ts` | | | | ⬜ |
| 59 | jailbreaks · Lệnh `jailbreaks_get_content` | Gọi từ `src/pages/JailbreaksPage.tsx` | | | | ⬜ |
| 60 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `jailbreaks_list` | Gọi từ `src/pages/JailbreaksPage.tsx` | | | | ⬜ |
| 61 | api-relay · Lệnh `load_apikey_fun_vault` | Gọi từ `src/services/apiKeyFunVault.ts` | | | | ⬜ |
| 62 | free-claude, muse, qwen · Lệnh `load_ui_preferences` | Gọi từ `src/utils/durableUiSettings.ts` | | | | ⬜ |
| 63 | system-logs · Lệnh `logs_get_snapshot` | Gọi từ `src/services/logService.ts` | | | | ⬜ |
| 64 | system-logs · Lệnh `logs_open_log_directory` | Gọi từ `src/services/logService.ts` | | | | ⬜ |
| 65 | handoff-mesh · Lệnh `mcp_bridge_connect_target` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 66 | handoff-mesh · Lệnh `mcp_bridge_disconnect_target` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 67 | handoff-mesh · Lệnh `mcp_bridge_get_overview` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 68 | handoff-mesh · Lệnh `mesh_create_artifact_from_ui` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 69 | handoff-mesh · Lệnh `mesh_create_task_from_ui` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 70 | handoff-mesh · Lệnh `mesh_delete_artifact` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 71 | handoff-mesh · Lệnh `mesh_delete_task` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 72 | handoff-mesh · Lệnh `mesh_force_release_lock` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 73 | handoff-mesh · Lệnh `mesh_update_task_status_from_ui` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 74 | muse · Lệnh `muse_browser_close_tab` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 75 | muse · Lệnh `muse_browser_hide_all` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 76 | muse · Lệnh `muse_browser_navigate` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 77 | muse · Lệnh `muse_browser_set_bounds` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 78 | muse · Lệnh `muse_cancel_job` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 79 | muse · Lệnh `muse_check_account` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 80 | muse · Lệnh `muse_clear_studio_chat` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 81 | muse · Lệnh `muse_create_account` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 82 | muse · Lệnh `muse_create_api_key` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 83 | muse · Lệnh `muse_create_employee` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 84 | muse · Lệnh `muse_create_employee_snapshot` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 85 | muse · Lệnh `muse_create_employee_task` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 86 | muse · Lệnh `muse_create_proxy` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 87 | muse · Lệnh `muse_delete_account` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 88 | muse · Lệnh `muse_delete_asset` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 89 | muse · Lệnh `muse_delete_employee` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 90 | muse · Lệnh `muse_delete_proxy` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 91 | muse · Lệnh `muse_export_employee_zip` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 92 | muse · Lệnh `muse_generate_pairing_code` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 93 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `muse_get_dashboard_state` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 94 | muse · Lệnh `muse_import_employee_zip` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 95 | muse · Lệnh `muse_list_employee_files` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 96 | muse · Lệnh `muse_list_employee_snapshots` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 97 | muse · Lệnh `muse_list_employee_swaps` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 98 | muse · Lệnh `muse_list_task_turns` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 99 | muse · Lệnh `muse_open_asset_folder` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 100 | muse · Lệnh `muse_open_login_window` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 101 | muse · Lệnh `muse_parse_and_save_quota` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 102 | muse · Lệnh `muse_read_employee_file` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 103 | muse · Lệnh `muse_reply_employee_task` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 104 | muse · Lệnh `muse_rescan_library` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 105 | muse · Lệnh `muse_reset_circuit_breaker` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 106 | muse · Lệnh `muse_restore_employee_snapshot` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 107 | muse · Lệnh `muse_retry_job` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 108 | muse · Lệnh `muse_revoke_api_key` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 109 | muse · Lệnh `muse_run_employee_swap` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 110 | muse · Lệnh `muse_start_extend_chain` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 111 | muse · Lệnh `muse_start_gateway` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 112 | muse · Lệnh `muse_stop_gateway` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 113 | muse · Lệnh `muse_studio_close` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 114 | muse · Lệnh `muse_studio_frame` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 115 | muse · Lệnh `muse_studio_hide` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 116 | muse · Lệnh `muse_studio_list_projects` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 117 | muse · Lệnh `muse_studio_new_project_from_assets` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 118 | muse · Lệnh `muse_studio_open` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 119 | muse · Lệnh `muse_studio_render` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 120 | muse · Lệnh `muse_studio_set_bounds` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 121 | muse · Lệnh `muse_studio_status` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 122 | muse · Lệnh `muse_submit_batch` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 123 | muse · Lệnh `muse_submit_job` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 124 | muse · Lệnh `muse_sync_login_cookies` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 125 | muse · Lệnh `muse_sync_remote_media` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 126 | muse · Lệnh `muse_test_proxy` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 127 | muse · Lệnh `muse_toggle_asset_favorite` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 128 | muse · Lệnh `muse_update_account_cookies` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 129 | muse · Lệnh `muse_update_account_settings` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 130 | muse · Lệnh `muse_write_employee_file` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 131 | skills-plugins · Lệnh `open_folder` | Gọi từ `src/components/FileCorruptedModal.tsx` | | | | ⬜ |
| 132 | qwen · Lệnh `qwen_add_memory` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 133 | qwen · Lệnh `qwen_cancel_llama_install` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 134 | qwen · Lệnh `qwen_cancel_model_download` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 135 | qwen · Lệnh `qwen_chat_send` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 136 | qwen · Lệnh `qwen_chat_stop` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 137 | qwen · Lệnh `qwen_compact_conversation` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 138 | qwen · Lệnh `qwen_create_conversation` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 139 | qwen · Lệnh `qwen_delete_conversation` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 140 | qwen · Lệnh `qwen_delete_memory` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 141 | qwen · Lệnh `qwen_delete_project` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 142 | qwen · Lệnh `qwen_delete_skill` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 143 | qwen · Lệnh `qwen_detect_hardware` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 144 | qwen · Lệnh `qwen_download_gguf_model` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 145 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `qwen_get_dashboard_state` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 146 | qwen · Lệnh `qwen_get_llama_install_status` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 147 | qwen · Lệnh `qwen_get_messages` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 148 | qwen · Lệnh `qwen_install_llama_server` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 149 | qwen · Lệnh `qwen_list_conversations` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 150 | qwen · Lệnh `qwen_list_llama_engines` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 151 | qwen · Lệnh `qwen_list_local_models` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 152 | qwen · Lệnh `qwen_list_memories` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 153 | qwen · Lệnh `qwen_list_projects` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 154 | qwen · Lệnh `qwen_list_skills` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 155 | qwen · Lệnh `qwen_rename_conversation` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 156 | qwen · Lệnh `qwen_run_benchmark` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 157 | qwen · Lệnh `qwen_save_config` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 158 | qwen · Lệnh `qwen_save_project` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 159 | qwen · Lệnh `qwen_save_skill` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 160 | qwen · Lệnh `qwen_select_llama_engine` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 161 | qwen · Lệnh `qwen_server_start` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 162 | qwen · Lệnh `qwen_server_status` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 163 | qwen · Lệnh `qwen_server_stop` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 164 | qwen · Lệnh `qwen_toggle_skill` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 165 | qwen · Lệnh `qwen_uninstall_llama_engine` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 166 | qwen · Lệnh `qwen_update_memory` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 167 | storage-usage · Lệnh `read_cached_storage_overview` | Gọi từ `src/components/SettingsStorageOverviewSection.tsx` | | | | ⬜ |
| 168 | 2fa, api-relay · Lệnh `read_legacy_webkit_vault` | Gọi từ `src/services/apiKeyFunVault.ts` | | | | ⬜ |
| 169 | 2fa · Lệnh `read_mfa_vault` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 170 | storage-usage · Lệnh `refresh_storage_overview` | Gọi từ `src/components/SettingsStorageOverviewSection.tsx` | | | | ⬜ |
| 171 | free-claude · Lệnh `remote_config_force_refresh` | Gọi từ `src/services/remoteConfigService.ts` | | | | ⬜ |
| 172 | free-claude · Lệnh `remote_config_get_state` | Gọi từ `src/services/remoteConfigService.ts` | | | | ⬜ |
| 173 | api-relay · Lệnh `restore_apikey_fun_vault` | Gọi từ `src/services/apiKeyFunVault.ts` | | | | ⬜ |
| 174 | 2fa · Lệnh `restore_mfa_recovery_checkpoint` | Gọi từ `src/services/mfaRecoveryService.ts` | | | | ⬜ |
| 175 | free-claude, muse, qwen · Lệnh `save_tray_platform_layout` | Gọi từ `src/stores/usePlatformLayoutStore.ts` | | | | ⬜ |
| 176 | storage-usage · Lệnh `scan_orphan_instance_dirs` | Gọi từ `src/components/SettingsInstanceCleanupSection.tsx` | | | | ⬜ |
| 177 | api-relay · Lệnh `schedule_apikey_fun_recovery_checkpoint` | Gọi từ `src/services/apiKeyFunVault.ts` | | | | ⬜ |
| 178 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Lệnh `skills_plugins_get_state` | Gọi từ `src/pages/SkillsPluginsPage.tsx` | | | | ⬜ |
| 179 | skills-plugins · Lệnh `skills_plugins_remove_custom_skill` | Gọi từ `src/pages/SkillsPluginsPage.tsx` | | | | ⬜ |
| 180 | skills-plugins · Lệnh `skills_plugins_toggle_detected_item` | Gọi từ `src/pages/SkillsPluginsPage.tsx` | | | | ⬜ |
| 181 | skills-plugins · Lệnh `skills_plugins_toggle_extra_pack` | Gọi từ `src/pages/SkillsPluginsPage.tsx` | | | | ⬜ |
| 182 | skills-plugins · Lệnh `skills_plugins_toggle_extra_pack_skill` | Gọi từ `src/pages/SkillsPluginsPage.tsx` | | | | ⬜ |
| 183 | skills-plugins · Lệnh `skills_plugins_toggle_native_plugin` | Gọi từ `src/pages/SkillsPluginsPage.tsx` | | | | ⬜ |
| 184 | skills-plugins · Lệnh `skills_plugins_toggle_pack` | Gọi từ `src/pages/SkillsPluginsPage.tsx` | | | | ⬜ |
| 185 | skills-plugins · Lệnh `skills_plugins_toggle_skill` | Gọi từ `src/pages/SkillsPluginsPage.tsx` | | | | ⬜ |
| 186 | free-claude, muse, qwen · Lệnh `update_ui_preference` | Gọi từ `src/utils/durableUiSettings.ts` | | | | ⬜ |
| 187 | api-relay · Lệnh `write_apikey_fun_vault` | Gọi từ `src/services/apiKeyFunVault.ts` | | | | ⬜ |
| 188 | activity-history · Sự kiện `activity-log-appended` | Nghe tại `src/pages/ActivityHistoryPage.tsx:192` | | | | ⬜ |
| 189 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Sự kiện `antigravity-ui-state-changed` | Nghe tại `src/pages/AntigravityUiUpgradePage.tsx:503` | | | | ⬜ |
| 190 | free-claude, handoff-mesh, jailbreaks, muse, qwen, skills-plugins · Sự kiện `handoff-mesh-updated` | Nghe tại `src/stores/useAppPreloadStore.ts:464` | | | | ⬜ |
| 191 | handoff-mesh · Sự kiện `handoff-mesh:auto-handoff-created` | Nghe tại `src/services/handoffMeshService.ts:360` | | | | ⬜ |
| 192 | handoff-mesh · Sự kiện `handoff-mesh:updated` | Nghe tại `src/services/handoffMeshService.ts:355` | | | | ⬜ |
| 193 | free-claude, handoff-mesh · Sự kiện `in-app-terminal:exit` | Nghe tại `src/stores/useInAppTerminalStore.ts:135` | | | | ⬜ |
| 194 | free-claude, handoff-mesh · Sự kiện `in-app-terminal:output` | Nghe tại `src/stores/useInAppTerminalStore.ts:127` | | | | ⬜ |
| 195 | muse, qwen · Sự kiện `main-window-content-visibility` | Nghe tại `src/utils/mainWindowContentVisibility.ts:47` | | | | ⬜ |
| 196 | muse · Sự kiện `muse-studio-progress` | Nghe tại `src/components/muse/MuseVideoStudioView.tsx:315` | | | | ⬜ |
| 197 | qwen · Sự kiện `qwen://llama-install-progress` | Nghe tại `src/services/qwenService.ts:198` | | | | ⬜ |
| 198 | qwen · Sự kiện `qwen://model-download-progress` | Nghe tại `src/services/qwenService.ts:183` | | | | ⬜ |
| 199 | qwen · Sự kiện `qwen://stream` | Nghe tại `src/services/qwenService.ts:191` | | | | ⬜ |
