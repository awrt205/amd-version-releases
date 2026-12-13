# Đối chiếu đợt 5 · antigravity

## Lệnh và sự kiện

| # | Trang/Lệnh/Sự kiện | Hành vi cũ (React) | Bản GPUI | Test tự động | Test tay | Trạng thái |
|---|---|---|---|---|---|---|
| 1 | antigravity-usage · Lệnh `antigravity_analyze_quota_capacity` | Gọi từ `src/services/antigravityTokenUsageService.ts` | | | | ⬜ |
| 2 | antigravity-ui-upgrade, antigravity-usage · Lệnh `antigravity_get_byok_token_usage` | Gọi từ `src/components/usage/ByokApiUsageCard.tsx` | | | | ⬜ |
| 3 | antigravity-usage · Lệnh `antigravity_get_conversation_token_detail` | Gọi từ `src/services/antigravityTokenUsageService.ts` | | | | ⬜ |
| 4 | antigravity-usage · Lệnh `antigravity_get_token_usage_settings` | Gọi từ `src/services/antigravityTokenUsageService.ts` | | | | ⬜ |
| 5 | instances · Lệnh `antigravity_legacy_close_all_instances` | Qua `src/services/antigravityLegacyInstanceService.ts` | | | | ⬜ |
| 6 | instances · Lệnh `antigravity_legacy_create_instance` | Qua `src/services/antigravityLegacyInstanceService.ts` | | | | ⬜ |
| 7 | instances · Lệnh `antigravity_legacy_delete_instance` | Qua `src/services/antigravityLegacyInstanceService.ts` | | | | ⬜ |
| 8 | instances · Lệnh `antigravity_legacy_get_instance_defaults` | Qua `src/services/antigravityLegacyInstanceService.ts` | | | | ⬜ |
| 9 | instances · Lệnh `antigravity_legacy_list_instances` | Qua `src/services/antigravityLegacyInstanceService.ts` | | | | ⬜ |
| 10 | instances · Lệnh `antigravity_legacy_open_instance_window` | Qua `src/services/antigravityLegacyInstanceService.ts` | | | | ⬜ |
| 11 | instances · Lệnh `antigravity_legacy_start_instance` | Qua `src/services/antigravityLegacyInstanceService.ts` | | | | ⬜ |
| 12 | instances · Lệnh `antigravity_legacy_stop_instance` | Qua `src/services/antigravityLegacyInstanceService.ts` | | | | ⬜ |
| 13 | instances · Lệnh `antigravity_legacy_update_instance` | Qua `src/services/antigravityLegacyInstanceService.ts` | | | | ⬜ |
| 14 | antigravity-ui-upgrade, antigravity-usage · Lệnh `antigravity_query_token_usage` | Gọi từ `src/services/antigravityTokenUsageService.ts` | | | | ⬜ |
| 15 | antigravity-usage · Lệnh `antigravity_set_rehydrate_enabled` | Gọi từ `src/services/antigravityTokenUsageService.ts` | | | | ⬜ |
| 16 | antigravity-usage · Lệnh `antigravity_set_token_usage_data_dir` | Gọi từ `src/services/antigravityTokenUsageService.ts` | | | | ⬜ |
| 17 | antigravity-usage · Lệnh `antigravity_sync_token_usage` | Gọi từ `src/services/antigravityTokenUsageService.ts` | | | | ⬜ |
| 18 | antigravity-ui-upgrade · Lệnh `antigravity_ui_check_release` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 19 | antigravity-ui-upgrade · Lệnh `antigravity_ui_create_backup` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 20 | antigravity-ui-upgrade · Lệnh `antigravity_ui_create_plugin` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 21 | antigravity-ui-upgrade · Lệnh `antigravity_ui_delete_backup` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 22 | antigravity-ui-upgrade · Lệnh `antigravity_ui_delete_plugin` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 23 | antigravity-ui-upgrade · Lệnh `antigravity_ui_delete_theme` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 24 | antigravity-ui-upgrade · Lệnh `antigravity_ui_delete_wallpaper` | Gọi từ `src/components/antigravity/AntigravityLangpackAndStudioSection.tsx` | | | | ⬜ |
| 25 | antigravity-ui-upgrade · Lệnh `antigravity_ui_get_pet_spritesheet` | Gọi từ `src/components/antigravity/PetLiveDemoCard.tsx` | | | | ⬜ |
| 26 | antigravity-ui-upgrade · Lệnh `antigravity_ui_get_state` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 27 | antigravity-ui-upgrade · Lệnh `antigravity_ui_import_wallpaper` | Gọi từ `src/components/antigravity/AntigravityLangpackAndStudioSection.tsx` | | | | ⬜ |
| 28 | antigravity-ui-upgrade · Lệnh `antigravity_ui_read_plugin_files` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 29 | antigravity-ui-upgrade · Lệnh `antigravity_ui_read_theme` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 30 | antigravity-ui-upgrade · Lệnh `antigravity_ui_restore_backup` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 31 | antigravity-ui-upgrade · Lệnh `antigravity_ui_run_patcher` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 32 | antigravity-ui-upgrade · Lệnh `antigravity_ui_save_plugin_files` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 33 | antigravity-ui-upgrade · Lệnh `antigravity_ui_save_theme` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 34 | antigravity-ui-upgrade · Lệnh `antigravity_ui_seed_default_pets` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 35 | antigravity-ui-upgrade · Lệnh `antigravity_ui_select_active_pet` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 36 | antigravity-ui-upgrade · Lệnh `antigravity_ui_stop_legacy_langpack` | Gọi từ `src/components/antigravity/AntigravityLangpackAndStudioSection.tsx` | | | | ⬜ |
| 37 | antigravity-ui-upgrade · Lệnh `antigravity_ui_sync_langpack_config` | Gọi từ `src/components/antigravity/AntigravityLangpackAndStudioSection.tsx` | | | | ⬜ |
| 38 | antigravity-ui-upgrade · Lệnh `antigravity_ui_update_plugin_storage` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 39 | antigravity-ui-upgrade · Lệnh `antigravity_ui_update_settings` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 40 | wakeup · Lệnh `cancel_wakeup_task` | Gọi từ `src/utils/wakeupNotificationListener.ts` | | | | ⬜ |
| 41 | wakeup · Lệnh `check_wakeup_timeouts` | Gọi từ `src/utils/wakeupNotificationListener.ts` | | | | ⬜ |
| 42 | antigravity-ui-upgrade · Lệnh `cli_get_deep_scan_state` | Gọi từ `src/stores/useAppPreloadStore.ts` | | | | ⬜ |
| 43 | instances · Lệnh `close_all_instances` | Qua `src/services/instanceService.ts` | | | | ⬜ |
| 44 | wakeup · Lệnh `confirm_wakeup_task` | Gọi từ `src/utils/wakeupNotificationListener.ts` | | | | ⬜ |
| 45 | instances · Lệnh `create_instance` | Qua `src/services/instanceService.ts` | | | | ⬜ |
| 46 | gemini-desktop · Lệnh `delete_codex_recycled_account` | Gọi từ `src/services/accountRecycleBinService.ts` | | | | ⬜ |
| 47 | gemini-desktop · Lệnh `delete_gemini_desktop_account` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 48 | gemini-desktop · Lệnh `delete_gemini_desktop_accounts` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 49 | gemini-desktop · Lệnh `delete_gemini_desktop_recycled_accounts` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 50 | instances · Lệnh `delete_group` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 51 | instances · Lệnh `delete_instance` | Qua `src/services/instanceService.ts` | | | | ⬜ |
| 52 | antigravity-ui-upgrade · Lệnh `discord_presence_connect` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 53 | antigravity-ui-upgrade · Lệnh `discord_presence_disconnect` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 54 | antigravity-ui-upgrade · Lệnh `discord_presence_get_status` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 55 | antigravity-ui-upgrade · Lệnh `discord_presence_save_config` | Gọi từ `src/pages/AntigravityUiUpgradePage.tsx` | | | | ⬜ |
| 56 | gemini-desktop · Lệnh `empty_codex_recycle_bin` | Gọi từ `src/services/accountRecycleBinService.ts` | | | | ⬜ |
| 57 | verification, wakeup · Lệnh `fetch_available_models` | Gọi từ `src/pages/AccountsPage.tsx` | | | | ⬜ |
| 58 | antigravity-ui-upgrade · Lệnh `free_claude_get_status` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 59 | gemini-desktop · Lệnh `gemini_desktop_client_info` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 60 | gemini-desktop · Lệnh `gemini_desktop_launch` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 61 | gemini-desktop · Lệnh `gemini_desktop_oauth_cancel` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 62 | gemini-desktop · Lệnh `gemini_desktop_oauth_complete` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 63 | gemini-desktop · Lệnh `gemini_desktop_oauth_peek` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 64 | gemini-desktop · Lệnh `gemini_desktop_oauth_start` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 65 | gemini-desktop · Lệnh `gemini_desktop_oauth_submit_callback` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 66 | gemini-desktop · Lệnh `gemini_desktop_open_account_picker` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 67 | gemini-desktop · Lệnh `gemini_desktop_status` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 68 | gemini-desktop · Lệnh `gemini_desktop_windows_login_cancel` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 69 | gemini-desktop · Lệnh `gemini_desktop_windows_login_complete` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 70 | gemini-desktop · Lệnh `gemini_desktop_windows_login_start` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 71 | instances, wakeup · Lệnh `get_antigravity_installed_version_info` | Gọi từ `src/services/antigravityRuntimeService.ts` | | | | ⬜ |
| 72 | antigravity-call-details, antigravity-ui-upgrade · Lệnh `get_call_details` | Gọi từ `src/components/CallDetailsPanel.tsx` | | | | ⬜ |
| 73 | gemini-desktop · Lệnh `get_current_gemini_desktop_account_id` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 74 | instances · Lệnh `get_floating_card_context` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 75 | instances · Lệnh `get_floating_card_native_gpui_enabled` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 76 | gemini-desktop · Lệnh `get_gemini_desktop_account_note` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 77 | antigravity-ui-upgrade, wakeup · Lệnh `get_general_config` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 78 | instances · Lệnh `get_group_settings` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 79 | instances · Lệnh `get_instance_defaults` | Qua `src/services/instanceService.ts` | | | | ⬜ |
| 80 | antigravity-ui-upgrade · Lệnh `get_network_config` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 81 | antigravity-ui-upgrade · Lệnh `get_update_settings` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 82 | antigravity-ui-upgrade · Lệnh `handoff_get_dashboard_state` | Gọi từ `src/services/handoffMeshService.ts` | | | | ⬜ |
| 83 | instances · Lệnh `hide_current_floating_card_window` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 84 | instances · Lệnh `hide_floating_card_window` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 85 | antigravity-ui-upgrade · Lệnh `http_toolkit_clear_entries` | Gọi từ `src/services/httpToolkitService.ts` | | | | ⬜ |
| 86 | antigravity-ui-upgrade · Lệnh `http_toolkit_export_har` | Gọi từ `src/services/httpToolkitService.ts` | | | | ⬜ |
| 87 | antigravity-ui-upgrade · Lệnh `http_toolkit_get_entry_detail` | Gọi từ `src/services/httpToolkitService.ts` | | | | ⬜ |
| 88 | antigravity-ui-upgrade · Lệnh `http_toolkit_get_status` | Gọi từ `src/services/httpToolkitService.ts` | | | | ⬜ |
| 89 | antigravity-ui-upgrade · Lệnh `http_toolkit_install_ca_cert` | Gọi từ `src/services/httpToolkitService.ts` | | | | ⬜ |
| 90 | antigravity-ui-upgrade · Lệnh `http_toolkit_query_entries` | Gọi từ `src/services/httpToolkitService.ts` | | | | ⬜ |
| 91 | antigravity-ui-upgrade · Lệnh `http_toolkit_set_capture` | Gọi từ `src/services/httpToolkitService.ts` | | | | ⬜ |
| 92 | antigravity-ui-upgrade · Lệnh `http_toolkit_uninstall_ca_cert` | Gọi từ `src/services/httpToolkitService.ts` | | | | ⬜ |
| 93 | antigravity-ui-upgrade · Lệnh `jailbreaks_list` | Gọi từ `src/pages/JailbreaksPage.tsx` | | | | ⬜ |
| 94 | gemini-desktop · Lệnh `list_gemini_desktop_accounts` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 95 | gemini-desktop · Lệnh `list_gemini_desktop_recycled_accounts` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 96 | instances · Lệnh `list_instances` | Qua `src/services/instanceService.ts` | | | | ⬜ |
| 97 | verification, wakeup · Lệnh `load_account_group_snapshot` | Gọi từ `src/services/accountGroupService.ts` | | | | ⬜ |
| 98 | instances · Lệnh `load_user_memory` | Gọi từ `src/utils/userMemory.ts` | | | | ⬜ |
| 99 | instances · Lệnh `mark_user_memory_dismissed` | Gọi từ `src/utils/userMemory.ts` | | | | ⬜ |
| 100 | antigravity-ui-upgrade · Lệnh `muse_get_dashboard_state` | Gọi từ `src/services/museService.ts` | | | | ⬜ |
| 101 | instances · Lệnh `open_instance_window` | Qua `src/services/instanceService.ts` | | | | ⬜ |
| 102 | antigravity-ui-upgrade · Lệnh `qwen_get_dashboard_state` | Gọi từ `src/services/qwenService.ts` | | | | ⬜ |
| 103 | gemini-desktop · Lệnh `refresh_all_gemini_desktop_accounts` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 104 | gemini-desktop · Lệnh `refresh_gemini_desktop_account` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 105 | instances · Lệnh `remove_model_group` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 106 | instances · Lệnh `resize_current_floating_card_window` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 107 | gemini-desktop · Lệnh `restore_gemini_desktop_recycled_account` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 108 | verification, wakeup · Lệnh `save_account_groups` | Gọi từ `src/services/accountGroupService.ts` | | | | ⬜ |
| 109 | instances · Lệnh `save_floating_card_position` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 110 | instances · Lệnh `save_group_settings` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 111 | wakeup · Lệnh `save_refresh_interval_config` | Gọi từ `src/hooks/useAutoRefresh.ts` | | | | ⬜ |
| 112 | instances · Lệnh `save_user_memory_list` | Gọi từ `src/utils/userMemory.ts` | | | | ⬜ |
| 113 | verification, wakeup · Lệnh `seed_account_groups` | Gọi từ `src/services/accountGroupService.ts` | | | | ⬜ |
| 114 | instances · Lệnh `set_current_floating_card_window_always_on_top` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 115 | instances · Lệnh `set_floating_card_always_on_top` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 116 | instances · Lệnh `set_floating_card_confirm_on_close` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 117 | instances · Lệnh `set_floating_card_native_gpui_enabled` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 118 | instances · Lệnh `set_group_name` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 119 | instances · Lệnh `set_model_group` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 120 | instances · Lệnh `show_floating_card_window` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 121 | instances · Lệnh `show_instance_floating_card_window` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 122 | instances · Lệnh `show_main_window_and_navigate` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 123 | antigravity-ui-upgrade · Lệnh `skills_plugins_get_state` | Gọi từ `src/pages/SkillsPluginsPage.tsx` | | | | ⬜ |
| 124 | instances · Lệnh `start_instance` | Qua `src/services/instanceService.ts` | | | | ⬜ |
| 125 | instances · Lệnh `stop_instance` | Qua `src/services/instanceService.ts` | | | | ⬜ |
| 126 | gemini-desktop · Lệnh `switch_gemini_desktop_account` | Gọi từ `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 127 | wakeup · Lệnh `trigger_wakeup` | Gọi từ `src/pages/AccountsPage.tsx` | | | | ⬜ |
| 128 | instances · Lệnh `update_floating_card_appearance` | Gọi từ `src/services/floatingCardService.ts` | | | | ⬜ |
| 129 | gemini-desktop · Lệnh `update_gemini_desktop_account_note` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 130 | gemini-desktop · Lệnh `update_gemini_desktop_account_tags` | Qua `src/services/geminiDesktopService.ts` | | | | ⬜ |
| 131 | instances · Lệnh `update_group_order` | Gọi từ `src/services/groupService.ts` | | | | ⬜ |
| 132 | instances · Lệnh `update_instance` | Qua `src/services/instanceService.ts` | | | | ⬜ |
| 133 | wakeup · Lệnh `wakeup_add_history` | Gọi từ `src/pages/WakeupTasksPage.tsx` | | | | ⬜ |
| 134 | wakeup · Lệnh `wakeup_clear_history` | Gọi từ `src/pages/WakeupTasksPage.tsx` | | | | ⬜ |
| 135 | verification, wakeup · Lệnh `wakeup_ensure_runtime_ready` | Gọi từ `src/pages/AccountsPage.tsx` | | | | ⬜ |
| 136 | wakeup · Lệnh `wakeup_get_default_transport_mode` | Gọi từ `src/services/antigravityWakeupStateService.ts` | | | | ⬜ |
| 137 | wakeup · Lệnh `wakeup_initialize_state` | Gọi từ `src/services/antigravityWakeupStateService.ts` | | | | ⬜ |
| 138 | wakeup · Lệnh `wakeup_load_history` | Gọi từ `src/pages/WakeupTasksPage.tsx` | | | | ⬜ |
| 139 | wakeup · Lệnh `wakeup_load_state` | Gọi từ `src/services/antigravityWakeupStateService.ts` | | | | ⬜ |
| 140 | wakeup · Lệnh `wakeup_sync_state` | Gọi từ `src/services/antigravityWakeupStateService.ts` | | | | ⬜ |
| 141 | wakeup · Lệnh `wakeup_take_failure_alerts` | Gọi từ `src/components/WakeupFailureAlert.tsx` | | | | ⬜ |
| 142 | wakeup · Lệnh `wakeup_validate_crontab` | Gọi từ `src/pages/WakeupTasksPage.tsx` | | | | ⬜ |
| 143 | verification · Lệnh `wakeup_verification_delete_history` | Gọi từ `src/pages/WakeupVerificationPage.tsx` | | | | ⬜ |
| 144 | verification · Lệnh `wakeup_verification_load_history` | Gọi từ `src/pages/AccountsPage.tsx` | | | | ⬜ |
| 145 | verification · Lệnh `wakeup_verification_run_batch` | Gọi từ `src/pages/WakeupVerificationPage.tsx` | | | | ⬜ |
| 146 | antigravity-ui-upgrade · Sự kiện `antigravity-ui-state-changed` | Nghe tại `src/pages/AntigravityUiUpgradePage.tsx:503` | | | | ⬜ |
| 147 | antigravity-usage · Sự kiện `antigravity:live-quota-bridge-updated` | Nghe tại `src/App.tsx:3882` | | | | ⬜ |
| 148 | antigravity-usage · Sự kiện `antigravity:token-usage-live-updated` | Nghe tại `src/pages/AntigravityTokenUsagePage.tsx:376` | | | | ⬜ |
| 149 | antigravity-ui-upgrade · Sự kiện `discord-presence-status-changed` | Nghe tại `src/pages/AntigravityUiUpgradePage.tsx:512` | | | | ⬜ |
| 150 | antigravity-ui-upgrade · Sự kiện `handoff-mesh-updated` | Nghe tại `src/stores/useAppPreloadStore.ts:464` | | | | ⬜ |
| 151 | antigravity-ui-upgrade · Sự kiện `http-toolkit:update` | Nghe tại `src/components/httpToolkit/HttpToolkitPanel.tsx:247` | | | | ⬜ |
| 152 | wakeup · Sự kiện `notification://action` | Nghe tại `src/utils/wakeupNotificationListener.ts:28` | | | | ⬜ |
| 153 | wakeup · Sự kiện `wakeup://failure-alerts-available` | Nghe tại `src/components/WakeupFailureAlert.tsx:50` | | | | ⬜ |
| 154 | wakeup · Sự kiện `wakeup://notification-mapping` | Nghe tại `src/utils/wakeupNotificationListener.ts:58` | | | | ⬜ |
| 155 | verification · Sự kiện `wakeup://verification-progress` | Nghe tại `src/pages/WakeupVerificationPage.tsx:633` | | | | ⬜ |
