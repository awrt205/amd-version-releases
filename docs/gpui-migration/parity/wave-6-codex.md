# Đối chiếu đợt 6 · codex

## Lệnh và sự kiện

| # | Trang/Lệnh/Sự kiện | Hành vi cũ (React) | Bản GPUI | Test tự động | Test tay | Trạng thái |
|---|---|---|---|---|---|---|
| 1 | codex, codex-api-service · Lệnh `add_codex_account_from_grok` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 2 | codex, codex-api-service · Lệnh `add_codex_account_from_workbuddy` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 3 | codex, codex-api-service · Lệnh `add_codex_account_from_zcode` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 4 | codex, codex-api-service · Lệnh `add_codex_account_with_api_key` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 5 | codex, codex-api-service · Lệnh `add_codex_account_with_token` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 6 | codex-instances · Lệnh `cancel_backup_directory_change` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 7 | codex, proxy-management · Lệnh `cancel_codex_account_egress_proxy` | Gọi từ `src/services/codexAccountProxyService.ts` | | | | ⬜ |
| 8 | codex, codex-api-service · Lệnh `cancel_codex_batch_import` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 9 | codex · Lệnh `cancel_codex_temp_login` | Gọi từ `src/services/codexTempLoginService.ts` | | | | ⬜ |
| 10 | codex-instances · Lệnh `change_backup_directory` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 11 | codex, codex-api-service · Lệnh `chatgpt_plan_bind_account` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 12 | codex, codex-api-service · Lệnh `chatgpt_plan_cancel_login` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 13 | codex, codex-api-service · Lệnh `chatgpt_plan_check_authorization` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 14 | codex, codex-api-service · Lệnh `chatgpt_plan_disconnect` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 15 | codex, codex-api-service · Lệnh `chatgpt_plan_join` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 16 | codex, codex-api-service · Lệnh `chatgpt_plan_list_accounts` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 17 | codex, codex-api-service · Lệnh `chatgpt_plan_list_models` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 18 | codex, codex-api-service · Lệnh `chatgpt_plan_open_incognito_window` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 19 | codex, codex-api-service · Lệnh `chatgpt_plan_poll_login` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 20 | codex, codex-api-service · Lệnh `chatgpt_plan_release_authorization` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 21 | codex, codex-api-service · Lệnh `chatgpt_plan_remove_from_service` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 22 | codex, codex-api-service · Lệnh `chatgpt_plan_set_service_mode` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 23 | codex, codex-api-service · Lệnh `chatgpt_plan_start_login` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 24 | codex, codex-api-service · Lệnh `chatgpt_plan_submit_callback_url` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 25 | codex, codex-api-service · Lệnh `chatgpt_plan_unbind_account` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 26 | codex, codex-api-service · Lệnh `chatgpt_plan_verify` | Gọi từ `src/services/chatgptPlanService.ts` | | | | ⬜ |
| 27 | proxy-management · Lệnh `check_codex_proxy_country` | Gọi từ `src/services/codexProxyCountryService.ts` | | | | ⬜ |
| 28 | codex-instances · Lệnh `cleanup_auto_backup_files` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 29 | codex-instances · Lệnh `cleanup_behavior_backups` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 30 | codex · Lệnh `cleanup_codex_temp_login_artifacts` | Gọi từ `src/services/codexTempLoginService.ts` | | | | ⬜ |
| 31 | codex, codex-api-service · Lệnh `clear_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 32 | codex, codex-api-service · Lệnh `close_codex_oauth_port` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 33 | codex, proxy-management · Lệnh `codex_account_proxy_recent_requests` | Gọi từ `src/services/codexAccountProxyService.ts` | | | | ⬜ |
| 34 | codex · Lệnh `codex_allow_device_restriction_retry` | Gọi từ `src/stores/useCodexDeviceRestrictions.ts` | | | | ⬜ |
| 35 | codex-instances · Lệnh `codex_cancel_account_switch` | Gọi từ `src/components/CodexInstanceLaunchProgressModal.tsx` | | | | ⬜ |
| 36 | codex-api-service, codex-instances · Lệnh `codex_cancel_instance_start` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 37 | codex · Lệnh `codex_cancel_j2team_cookie_import` | Gọi từ `src/services/codexCookieImportService.ts` | | | | ⬜ |
| 38 | codex · Lệnh `codex_cancel_model_provider_chat_test` | Gọi từ `src/services/codexModelProviderService.ts` | | | | ⬜ |
| 39 | codex-api-service, codex-instances · Lệnh `codex_close_all_instances` | Qua `src/services/codexInstanceService.ts` | | | | ⬜ |
| 40 | codex-api-service, codex-instances · Lệnh `codex_create_instance` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 41 | codex-api-service, codex-instances · Lệnh `codex_delete_instance` | Qua `src/services/codexInstanceService.ts` | | | | ⬜ |
| 42 | codex · Lệnh `codex_delete_saved_j2team_cookies` | Gọi từ `src/services/codexCookieImportService.ts` | | | | ⬜ |
| 43 | codex-api-service, codex-instances · Lệnh `codex_delete_trashed_sessions_across_instances` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 44 | codex-api-service · Lệnh `codex_discover_remote_service` | Gọi từ `src/services/codexRemoteServiceDiscovery.ts` | | | | ⬜ |
| 45 | codex-api-service, codex-instances · Lệnh `codex_empty_session_trash_across_instances` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 46 | codex-api-service, codex-instances · Lệnh `codex_execute_instance_launch_command` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 47 | codex-api-service, codex-instances · Lệnh `codex_export_sessions` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 48 | codex-instances · Lệnh `codex_focus_runtime_owner` | Gọi từ `src/components/CodexInstanceLaunchProgressModal.tsx` | | | | ⬜ |
| 49 | codex-api-service, codex-instances · Lệnh `codex_get_instance_defaults` | Qua `src/services/codexInstanceService.ts` | | | | ⬜ |
| 50 | codex-api-service, codex-instances · Lệnh `codex_get_instance_launch_command` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 51 | codex-api-service, codex-instances · Lệnh `codex_get_instance_quick_config` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 52 | codex-api-service, codex-instances · Lệnh `codex_get_session_resume_settings` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 53 | codex-api-service, codex-instances · Lệnh `codex_get_session_token_stats_across_instances` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 54 | codex · Lệnh `codex_import_j2team_cookies` | Gọi từ `src/services/codexCookieImportService.ts` | | | | ⬜ |
| 55 | codex-api-service, codex-instances · Lệnh `codex_import_sessions` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 56 | codex · Lệnh `codex_list_device_restrictions` | Gọi từ `src/stores/useCodexDeviceRestrictions.ts` | | | | ⬜ |
| 57 | codex-api-service · Lệnh `codex_list_instance_gateways` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 58 | codex-api-service, codex-instances · Lệnh `codex_list_instances` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 59 | codex · Lệnh `codex_list_saved_j2team_cookie_accounts` | Gọi từ `src/services/codexCookieImportService.ts` | | | | ⬜ |
| 60 | codex-api-service, codex-instances · Lệnh `codex_list_session_visibility_repair_instances` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 61 | codex-api-service, codex-instances · Lệnh `codex_list_session_visibility_repair_providers` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 62 | codex-api-service, codex-instances · Lệnh `codex_list_sessions_across_instances` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 63 | codex-api-service, codex-instances · Lệnh `codex_list_trashed_sessions_across_instances` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 64 | codex-api-service · Lệnh `codex_local_access_activate` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 65 | codex-api-service · Lệnh `codex_local_access_append_accounts` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 66 | codex-api-service · Lệnh `codex_local_access_apply_claude_code_settings` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 67 | codex-api-service · Lệnh `codex_local_access_change_random_port` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 68 | codex-api-service · Lệnh `codex_local_access_chat_test` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 69 | codex-api-service · Lệnh `codex_local_access_chat_test_stream` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 70 | codex-api-service · Lệnh `codex_local_access_clear_pool_failure` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 71 | codex-api-service · Lệnh `codex_local_access_clear_request_payloads` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 72 | codex-api-service · Lệnh `codex_local_access_clear_stats` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 73 | codex-api-service · Lệnh `codex_local_access_create_api_key` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 74 | codex-api-service · Lệnh `codex_local_access_delete_account_pool` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 75 | codex-api-service · Lệnh `codex_local_access_delete_api_key` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 76 | codex-api-service · Lệnh `codex_local_access_detach_api_key_from_pool` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 77 | codex-api-service · Lệnh `codex_local_access_get_request_detail` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 78 | codex-api-service · Lệnh `codex_local_access_get_request_payload_logging` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 79 | codex-api-service · Lệnh `codex_local_access_get_request_payload_logging_status` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 80 | codex-api-service · Lệnh `codex_local_access_get_state` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 81 | codex-api-service · Lệnh `codex_local_access_kill_port` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 82 | codex-api-service · Lệnh `codex_local_access_monthly_token_alert` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 83 | codex-api-service · Lệnh `codex_local_access_prepare_restart` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 84 | codex-api-service · Lệnh `codex_local_access_preview_claude_code_settings` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 85 | codex-api-service · Lệnh `codex_local_access_query_account_window_stats` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 86 | codex-api-service · Lệnh `codex_local_access_query_overload_attempts` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 87 | codex-api-service · Lệnh `codex_local_access_query_overload_counts` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 88 | codex-api-service · Lệnh `codex_local_access_query_request_logs` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 89 | codex-api-service · Lệnh `codex_local_access_query_stats` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 90 | codex-api-service · Lệnh `codex_local_access_recover_accounts` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 91 | codex-api-service · Lệnh `codex_local_access_refresh_model_data` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 92 | codex-api-service · Lệnh `codex_local_access_remove_account` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 93 | codex-api-service · Lệnh `codex_local_access_reprice_request_logs` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 94 | codex-api-service · Lệnh `codex_local_access_restart_sidecar` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 95 | codex-api-service · Lệnh `codex_local_access_restore_claude_code_settings` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 96 | codex-api-service · Lệnh `codex_local_access_rotate_api_key` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 97 | codex-api-service · Lệnh `codex_local_access_rotate_named_api_key` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 98 | codex-api-service · Lệnh `codex_local_access_save_account_pool` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 99 | codex-api-service · Lệnh `codex_local_access_save_accounts` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 100 | codex-api-service · Lệnh `codex_local_access_set_api_key_account_priority` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 101 | codex-api-service · Lệnh `codex_local_access_set_enabled` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 102 | codex-api-service · Lệnh `codex_local_access_test` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 103 | codex-api-service · Lệnh `codex_local_access_update_access_scope` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 104 | codex-api-service · Lệnh `codex_local_access_update_account_concurrency_limit` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 105 | codex-api-service · Lệnh `codex_local_access_update_account_model_rules` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 106 | codex-api-service · Lệnh `codex_local_access_update_account_quota_floor` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 107 | codex-api-service · Lệnh `codex_local_access_update_account_speed` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 108 | codex-api-service · Lệnh `codex_local_access_update_api_key` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 109 | codex-api-service · Lệnh `codex_local_access_update_bound_oauth_account` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 110 | codex-api-service · Lệnh `codex_local_access_update_client_base_url_host` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 111 | codex-api-service · Lệnh `codex_local_access_update_custom_routing` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 112 | codex-api-service · Lệnh `codex_local_access_update_debug_logs` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 113 | codex-api-service · Lệnh `codex_local_access_update_image_generation_accounts` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 114 | codex-api-service · Lệnh `codex_local_access_update_image_generation_main_model` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 115 | codex-api-service · Lệnh `codex_local_access_update_image_generation_model` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 116 | codex-api-service · Lệnh `codex_local_access_update_image_generation_model_catalog` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 117 | codex-api-service · Lệnh `codex_local_access_update_model_pricings` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 118 | codex-api-service · Lệnh `codex_local_access_update_model_rules` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 119 | codex-api-service · Lệnh `codex_local_access_update_port` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 120 | codex-api-service · Lệnh `codex_local_access_update_request_payload_logging` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 121 | codex-api-service · Lệnh `codex_local_access_update_routing_options` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 122 | codex-api-service · Lệnh `codex_local_access_update_routing_strategy` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 123 | codex-api-service · Lệnh `codex_local_access_update_timeout_presets` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 124 | codex-api-service · Lệnh `codex_local_access_update_timeouts` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 125 | codex-api-service · Lệnh `codex_local_access_update_upstream_proxy_config` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 126 | codex · Lệnh `codex_model_provider_chat_test_batch` | Gọi từ `src/services/codexModelProviderService.ts` | | | | ⬜ |
| 127 | codex-api-service, codex-instances · Lệnh `codex_move_sessions_to_trash_across_instances` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 128 | codex, codex-api-service · Lệnh `codex_oauth_device_auth_start` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 129 | codex, codex-api-service · Lệnh `codex_oauth_login_cancel` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 130 | codex, codex-api-service · Lệnh `codex_oauth_login_completed` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 131 | codex, codex-api-service · Lệnh `codex_oauth_login_start` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 132 | codex, codex-api-service · Lệnh `codex_oauth_open_browser` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 133 | codex, codex-api-service · Lệnh `codex_oauth_open_incognito_browser` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 134 | codex, codex-api-service · Lệnh `codex_oauth_open_incognito_window` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 135 | codex, codex-api-service · Lệnh `codex_oauth_submit_callback_url` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 136 | codex-api-service, codex-instances · Lệnh `codex_open_instance_config_toml` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 137 | codex-api-service, codex-instances · Lệnh `codex_open_instance_window` | Qua `src/services/codexInstanceService.ts` | | | | ⬜ |
| 138 | codex-api-service, codex-instances · Lệnh `codex_open_session_location` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 139 | codex-api-service, codex-instances · Lệnh `codex_open_session_rollout` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 140 | codex · Lệnh `codex_pelican_active` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 141 | codex · Lệnh `codex_pelican_artifact` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 142 | codex · Lệnh `codex_pelican_browser` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 143 | codex · Lệnh `codex_pelican_cancel` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 144 | codex · Lệnh `codex_pelican_cleanup_expired` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 145 | codex · Lệnh `codex_pelican_clear_all` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 146 | codex · Lệnh `codex_pelican_delete` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 147 | codex · Lệnh `codex_pelican_dismiss` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 148 | codex · Lệnh `codex_pelican_get` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 149 | codex · Lệnh `codex_pelican_history` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 150 | codex · Lệnh `codex_pelican_preview` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 151 | codex · Lệnh `codex_pelican_retention_settings` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 152 | codex · Lệnh `codex_pelican_retry` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 153 | codex · Lệnh `codex_pelican_start` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 154 | codex · Lệnh `codex_pelican_update_retention_days` | Gọi từ `src/services/codexPelicanService.ts` | | | | ⬜ |
| 155 | codex-api-service, codex-instances · Lệnh `codex_preview_instance_launch_command` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 156 | codex-api-service, codex-instances · Lệnh `codex_preview_session_export` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 157 | codex-api-service, codex-instances · Lệnh `codex_preview_session_import` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 158 | proxy-management · Lệnh `codex_proxy_activity_clear` | Gọi từ `src/services/codexProxyActivityService.ts` | | | | ⬜ |
| 159 | proxy-management · Lệnh `codex_proxy_activity_set_enabled` | Gọi từ `src/services/codexProxyActivityService.ts` | | | | ⬜ |
| 160 | proxy-management · Lệnh `codex_proxy_activity_snapshot` | Gọi từ `src/services/codexProxyActivityService.ts` | | | | ⬜ |
| 161 | proxy-management · Lệnh `codex_proxy_activity_summary` | Gọi từ `src/services/codexProxyActivityService.ts` | | | | ⬜ |
| 162 | proxy-management · Lệnh `codex_proxy_catalog_bind` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 163 | proxy-management · Lệnh `codex_proxy_catalog_cancel` | Gọi từ `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 164 | proxy-management · Lệnh `codex_proxy_catalog_clear_default` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 165 | proxy-management · Lệnh `codex_proxy_catalog_dependencies` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 166 | proxy-management · Lệnh `codex_proxy_catalog_group_insecure` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 167 | proxy-management · Lệnh `codex_proxy_catalog_import` | Gọi từ `src/components/codex/ProxyScannerSection.tsx` | | | | ⬜ |
| 168 | proxy-management · Lệnh `codex_proxy_catalog_insecure` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 169 | proxy-management · Lệnh `codex_proxy_catalog_latency` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 170 | proxy-management · Lệnh `codex_proxy_catalog_list` | Gọi từ `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 171 | proxy-management · Lệnh `codex_proxy_catalog_network` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 172 | proxy-management · Lệnh `codex_proxy_catalog_preview` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 173 | proxy-management · Lệnh `codex_proxy_catalog_probe` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 174 | proxy-management · Lệnh `codex_proxy_catalog_refresh` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 175 | proxy-management · Lệnh `codex_proxy_catalog_remove` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 176 | proxy-management · Lệnh `codex_proxy_catalog_rename` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 177 | proxy-management · Lệnh `codex_proxy_catalog_reorder` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 178 | proxy-management · Lệnh `codex_proxy_catalog_set_auto_update` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 179 | proxy-management · Lệnh `codex_proxy_catalog_set_default` | Qua `src/services/codexProxyCatalogService.ts` | | | | ⬜ |
| 180 | codex · Lệnh `codex_proxy_direct_hosts_get` | Gọi từ `src/components/codex/CodexProxyDirectHosts.tsx` | | | | ⬜ |
| 181 | codex · Lệnh `codex_proxy_direct_hosts_save` | Gọi từ `src/components/codex/CodexProxyDirectHosts.tsx` | | | | ⬜ |
| 182 | codex · Lệnh `codex_proxy_engine_cancel` | Gọi từ `src/services/codexProxyEngineService.ts` | | | | ⬜ |
| 183 | codex · Lệnh `codex_proxy_engine_install` | Gọi từ `src/services/codexProxyEngineService.ts` | | | | ⬜ |
| 184 | codex · Lệnh `codex_proxy_engine_preflight` | Gọi từ `src/services/codexProxyEngineService.ts` | | | | ⬜ |
| 185 | codex · Lệnh `codex_proxy_engine_status` | Gọi từ `src/services/codexProxyEngineService.ts` | | | | ⬜ |
| 186 | codex · Lệnh `codex_proxy_engine_uninstall` | Gọi từ `src/services/codexProxyEngineService.ts` | | | | ⬜ |
| 187 | codex · Lệnh `codex_proxy_instance_preflight` | Gọi từ `src/services/codexProxyEngineService.ts` | | | | ⬜ |
| 188 | proxy-management · Lệnh `codex_proxy_strategy_remove` | Gọi từ `src/services/codexProxyStrategyService.ts` | | | | ⬜ |
| 189 | proxy-management · Lệnh `codex_proxy_strategy_save` | Gọi từ `src/services/codexProxyStrategyService.ts` | | | | ⬜ |
| 190 | codex, proxy-management · Lệnh `codex_proxy_target_get` | Gọi từ `src/services/codexProxyTargetService.ts` | | | | ⬜ |
| 191 | codex · Lệnh `codex_query_remote_key_data` | Gọi từ `src/services/codexRemoteKeyData.ts` | | | | ⬜ |
| 192 | codex-api-service, codex-instances · Lệnh `codex_query_session_usage` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 193 | codex-api-service, codex-instances · Lệnh `codex_query_session_usage_requests` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 194 | codex · Lệnh `codex_quota_history_cleanup` | Gọi từ `src/components/codex/CodexQuotaHistorySettings.tsx` | | | | ⬜ |
| 195 | codex · Lệnh `codex_quota_history_cleanup_preview` | Gọi từ `src/components/codex/CodexQuotaHistorySettings.tsx` | | | | ⬜ |
| 196 | codex · Lệnh `codex_quota_history_settings` | Gọi từ `src/components/codex/CodexQuotaHistoryPage.tsx` | | | | ⬜ |
| 197 | codex · Lệnh `codex_quota_history_stats` | Gọi từ `src/components/codex/CodexQuotaHistorySettings.tsx` | | | | ⬜ |
| 198 | codex · Lệnh `codex_quota_recovery_enabled` | Gọi từ `src/components/codex/CodexQuotaRecoverySettings.tsx` | | | | ⬜ |
| 199 | codex · Lệnh `codex_quota_recovery_set_token` | Gọi từ `src/components/codex/CodexQuotaRecoverySettings.tsx` | | | | ⬜ |
| 200 | codex · Lệnh `codex_refresh_from_saved_j2team_cookies` | Gọi từ `src/services/codexCookieImportService.ts` | | | | ⬜ |
| 201 | codex-api-service, codex-instances · Lệnh `codex_repair_session_visibility_across_instances` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 202 | codex · Lệnh `codex_restart_cli_daemon` | Gọi từ `src/components/CodexCliDaemonNotice.tsx` | | | | ⬜ |
| 203 | codex-api-service · Lệnh `codex_restart_instance_gateway` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 204 | codex-api-service, codex-instances · Lệnh `codex_restore_sessions_from_trash_across_instances` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 205 | codex-instances · Lệnh `codex_retry_desktop_resume` | Gọi từ `src/components/CodexInstanceLaunchProgressModal.tsx` | | | | ⬜ |
| 206 | codex-api-service, codex-instances · Lệnh `codex_save_instance_configuration` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 207 | codex-api-service, codex-instances · Lệnh `codex_save_instance_context_management` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 208 | codex-api-service, codex-instances · Lệnh `codex_save_instance_model_catalog` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 209 | codex-api-service, codex-instances · Lệnh `codex_save_instance_quick_config` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 210 | codex-api-service, codex-instances · Lệnh `codex_save_session_resume_settings` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 211 | codex · Lệnh `codex_ssh_delete_server` | Gọi từ `src/services/codexSshService.ts` | | | | ⬜ |
| 212 | codex · Lệnh `codex_ssh_list_servers` | Gọi từ `src/services/codexSshService.ts` | | | | ⬜ |
| 213 | codex · Lệnh `codex_ssh_select_server` | Gọi từ `src/services/codexSshService.ts` | | | | ⬜ |
| 214 | codex · Lệnh `codex_ssh_sync_current` | Gọi từ `src/services/codexSshService.ts` | | | | ⬜ |
| 215 | codex · Lệnh `codex_ssh_test_connection` | Gọi từ `src/services/codexSshService.ts` | | | | ⬜ |
| 216 | codex · Lệnh `codex_ssh_upsert_server` | Gọi từ `src/services/codexSshService.ts` | | | | ⬜ |
| 217 | codex-api-service, codex-instances · Lệnh `codex_start_instance` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 218 | codex-api-service, codex-instances · Lệnh `codex_stop_instance` | Qua `src/services/codexInstanceService.ts` | | | | ⬜ |
| 219 | codex-api-service · Lệnh `codex_stop_instance_gateway` | Gọi từ `src/services/codexLocalAccessService.ts` | | | | ⬜ |
| 220 | codex-api-service, codex-instances · Lệnh `codex_switch_instance_account` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 221 | codex-api-service, codex-instances · Lệnh `codex_sync_session_usage` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 222 | codex-api-service, codex-instances · Lệnh `codex_sync_sessions_to_instance` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 223 | codex-api-service, codex-instances · Lệnh `codex_sync_threads_across_instances` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 224 | codex · Lệnh `codex_team_accept_all_requests` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 225 | codex · Lệnh `codex_team_accept_request` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 226 | codex · Lệnh `codex_team_bulk_remove` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 227 | codex · Lệnh `codex_team_bulk_status` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 228 | codex · Lệnh `codex_team_cancel_email_check` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 229 | codex · Lệnh `codex_team_cancel_invite` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 230 | codex · Lệnh `codex_team_change_role` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 231 | codex · Lệnh `codex_team_change_seat` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 232 | codex · Lệnh `codex_team_check_emails` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 233 | codex · Lệnh `codex_team_clear_cache` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 234 | codex · Lệnh `codex_team_clear_web_session` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 235 | codex · Lệnh `codex_team_email_check_network` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 236 | codex · Lệnh `codex_team_invite` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 237 | codex · Lệnh `codex_team_list_invites` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 238 | codex · Lệnh `codex_team_list_join_requests` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 239 | codex · Lệnh `codex_team_list_members` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 240 | codex · Lệnh `codex_team_overview` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 241 | codex · Lệnh `codex_team_probe` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 242 | codex · Lệnh `codex_team_remove_member` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 243 | codex · Lệnh `codex_team_resend_invite` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 244 | codex · Lệnh `codex_team_start_web_session` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 245 | codex · Lệnh `codex_team_tasks` | Gọi từ `src/services/codexTeamService.ts` | | | | ⬜ |
| 246 | codex · Lệnh `codex_test_model_provider_connection` | Gọi từ `src/services/codexModelProviderService.ts` | | | | ⬜ |
| 247 | proxy-management · Lệnh `codex_unified_proxy_apply` | Gọi từ `src/services/codexUnifiedProxyService.ts` | | | | ⬜ |
| 248 | proxy-management · Lệnh `codex_unified_proxy_disable` | Gọi từ `src/services/codexUnifiedProxyService.ts` | | | | ⬜ |
| 249 | proxy-management · Lệnh `codex_unified_proxy_get` | Gọi từ `src/services/codexUnifiedProxyService.ts` | | | | ⬜ |
| 250 | proxy-management · Lệnh `codex_unified_proxy_preview` | Gọi từ `src/services/codexUnifiedProxyService.ts` | | | | ⬜ |
| 251 | codex-api-service, codex-instances · Lệnh `codex_update_instance` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 252 | codex-api-service, codex-instances · Lệnh `codex_validate_session_import_paths` | Gọi từ `src/services/codexInstanceService.ts` | | | | ⬜ |
| 253 | codex · Lệnh `codex_wakeup_cancel_scope` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 254 | codex · Lệnh `codex_wakeup_clear_history` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 255 | codex · Lệnh `codex_wakeup_get_cli_status` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 256 | codex · Lệnh `codex_wakeup_get_overview` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 257 | codex · Lệnh `codex_wakeup_get_pool_accounts` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 258 | codex · Lệnh `codex_wakeup_get_state` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 259 | codex · Lệnh `codex_wakeup_load_history` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 260 | codex · Lệnh `codex_wakeup_pending_confirmations` | Gọi từ `src/components/CodexWakeupConfirmation.tsx` | | | | ⬜ |
| 261 | codex · Lệnh `codex_wakeup_release_scope` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 262 | codex · Lệnh `codex_wakeup_respond_confirmation` | Gọi từ `src/components/CodexWakeupConfirmation.tsx` | | | | ⬜ |
| 263 | codex · Lệnh `codex_wakeup_run_task` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 264 | codex · Lệnh `codex_wakeup_save_state` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 265 | codex · Lệnh `codex_wakeup_test` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 266 | codex · Lệnh `codex_wakeup_update_runtime_config` | Gọi từ `src/services/codexWakeupService.ts` | | | | ⬜ |
| 267 | codex, codex-api-service · Lệnh `confirm_codex_batch_import` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 268 | codex, codex-api-service · Lệnh `consume_codex_reset_credit` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 269 | codex-instances · Lệnh `copy_auto_backup_file` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 270 | codex, codex-api-service · Lệnh `create_codex_workbuddy_delegate_profile` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 271 | codex, codex-api-service · Lệnh `create_pending_codex_oauth_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 272 | codex-instances · Lệnh `data_transfer_apply_user_config` | Gọi từ `src/services/dataTransferService.ts` | | | | ⬜ |
| 273 | codex-instances · Lệnh `data_transfer_get_instance_store` | Gọi từ `src/services/dataTransferService.ts` | | | | ⬜ |
| 274 | codex-instances · Lệnh `data_transfer_get_user_config` | Gọi từ `src/services/dataTransferService.ts` | | | | ⬜ |
| 275 | codex-instances · Lệnh `data_transfer_replace_instance_store` | Gọi từ `src/services/dataTransferService.ts` | | | | ⬜ |
| 276 | codex-instances · Lệnh `delete_auto_backup_file` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 277 | codex, codex-api-service · Lệnh `delete_codex_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 278 | codex, codex-api-service · Lệnh `delete_codex_accounts` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 279 | codex-instances · Lệnh `delete_webdav_backup_file` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 280 | codex, codex-api-service · Lệnh `detect_app_path` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 281 | codex, codex-api-service · Lệnh `export_codex_accounts` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 282 | codex, codex-api-service · Lệnh `export_codex_model_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 283 | codex, codex-api-service · Lệnh `fetch_codex_account_note_mail_url` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 284 | codex, codex-api-service · Lệnh `force_refresh_codex_tokens` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 285 | codex-instances · Lệnh `get_auto_backup_settings` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 286 | codex-instances · Lệnh `get_available_terminals` | Gọi từ `src/hooks/useLaunchTerminalOptions.ts` | | | | ⬜ |
| 287 | codex-instances · Lệnh `get_backup_usage` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 288 | codex, proxy-management · Lệnh `get_codex_account_proxy_status` | Gọi từ `src/services/codexAccountProxyService.ts` | | | | ⬜ |
| 289 | codex, codex-api-service · Lệnh `get_codex_api_service_app_speed_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 290 | codex, codex-api-service · Lệnh `get_codex_app_speed_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 291 | codex, codex-api-service · Lệnh `get_codex_base_catalog_source` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 292 | codex, codex-api-service · Lệnh `get_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 293 | codex, codex-api-service · Lệnh `get_codex_batch_import_preview` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 294 | codex, codex-api-service · Lệnh `get_codex_config_toml_path` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 295 | codex, codex-api-service · Lệnh `get_codex_model_instructions` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 296 | codex, codex-api-service · Lệnh `get_codex_model_reasoning_efforts` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 297 | codex, codex-api-service · Lệnh `get_codex_profile_lifetime_tokens` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 298 | proxy-management · Lệnh `get_codex_proxy_country_checks` | Gọi từ `src/services/codexProxyCountryService.ts` | | | | ⬜ |
| 299 | proxy-management · Lệnh `get_codex_proxy_country_policy` | Gọi từ `src/services/codexProxyCountryService.ts` | | | | ⬜ |
| 300 | proxy-management · Lệnh `get_codex_proxy_env` | Gọi từ `src/services/codexProxyCountryService.ts` | | | | ⬜ |
| 301 | codex, codex-api-service · Lệnh `get_codex_quick_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 302 | codex · Lệnh `get_codex_quota_history` | Gọi từ `src/components/codex/CodexQuotaHistoryPage.tsx` | | | | ⬜ |
| 303 | codex, codex-api-service · Lệnh `get_codex_reset_credit_confirmation` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 304 | codex · Lệnh `get_codex_reset_credit_history` | Gọi từ `src/services/codexResetHistoryService.ts` | | | | ⬜ |
| 305 | codex, codex-api-service · Lệnh `get_codex_reset_credits` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 306 | codex · Lệnh `get_codex_reset_usage_history` | Gọi từ `src/services/codexResetHistoryService.ts` | | | | ⬜ |
| 307 | codex, codex-api-service · Lệnh `get_codex_storage_paths` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 308 | codex, codex-api-service · Lệnh `get_codex_subagent_defaults` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 309 | codex, codex-api-service · Lệnh `get_codex_workbuddy_delegate_catalog` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 310 | codex, codex-api-service · Lệnh `get_current_codex_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 311 | codex · Lệnh `get_downloads_dir` | Gọi từ `src/hooks/useExportJsonModal.ts` | | | | ⬜ |
| 312 | codex, codex-instances · Lệnh `get_general_config` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 313 | proxy-management · Lệnh `get_global_proxy_config` | Gọi từ `src/components/codex/ProxyManagementSections.tsx` | | | | ⬜ |
| 314 | proxy-management · Lệnh `get_platform_proxy_overrides` | Gọi từ `src/components/codex/ProxyManagementSections.tsx` | | | | ⬜ |
| 315 | codex-instances · Lệnh `get_webdav_sync_settings` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 316 | codex-api-service, codex-instances · Lệnh `grok_get_cli_status` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 317 | codex-api-service, codex-instances · Lệnh `grok_update_cli_runtime_config` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 318 | codex, codex-api-service · Lệnh `import_codex_access_token_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 319 | codex, codex-api-service · Lệnh `import_codex_from_files` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 320 | codex, codex-api-service · Lệnh `import_codex_from_json` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 321 | codex, codex-api-service · Lệnh `import_codex_from_local` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 322 | codex, codex-api-service · Lệnh `import_codex_model_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 323 | codex-api-service, codex-instances · Lệnh `inspect_cli_launch_path` | Gọi từ `src/utils/cliLaunchPath.ts` | | | | ⬜ |
| 324 | codex, codex-api-service · Lệnh `is_codex_oauth_port_in_use` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 325 | codex-instances · Lệnh `list_auto_backup_files` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 326 | codex, codex-api-service · Lệnh `list_codex_accounts` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 327 | codex, codex-api-service · Lệnh `list_codex_workbuddy_delegate_profiles` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 328 | codex-instances · Lệnh `list_webdav_backup_files` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 329 | codex-api-service · Lệnh `load_account_group_snapshot` | Gọi từ `src/services/accountGroupService.ts` | | | | ⬜ |
| 330 | codex · Lệnh `load_codex_model_providers` | Gọi từ `src/services/codexModelProviderService.ts` | | | | ⬜ |
| 331 | codex-api-service · Lệnh `load_ui_preferences` | Gọi từ `src/utils/durableUiSettings.ts` | | | | ⬜ |
| 332 | codex, proxy-management · Lệnh `measure_codex_account_proxy_latency` | Gọi từ `src/services/codexAccountProxyService.ts` | | | | ⬜ |
| 333 | codex-api-service · Lệnh `migrate_ui_preference_values` | Gọi từ `src/utils/durableUiSettings.ts` | | | | ⬜ |
| 334 | codex-instances · Lệnh `open_auto_backup_dir` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 335 | codex, codex-api-service · Lệnh `open_codex_config_toml` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 336 | codex-api-service · Lệnh `open_local_path` | Gọi từ `src/utils/windowsOperationDialog.ts` | | | | ⬜ |
| 337 | codex · Lệnh `patch_general_config` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 338 | codex, codex-api-service · Lệnh `pause_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 339 | codex-instances · Lệnh `preview_backup_directory_change` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 340 | codex, codex-api-service · Lệnh `preview_codex_model_config_import` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 341 | proxy-management · Lệnh `proxy_scanner_check_single` | Gọi từ `src/components/codex/ProxyScannerSection.tsx` | | | | ⬜ |
| 342 | proxy-management · Lệnh `proxy_scanner_fetch_url` | Gọi từ `src/components/codex/ProxyScannerSection.tsx` | | | | ⬜ |
| 343 | proxy-management · Lệnh `proxy_scanner_harvest_free` | Gọi từ `src/components/codex/ProxyScannerSection.tsx` | | | | ⬜ |
| 344 | proxy-management · Lệnh `proxy_scanner_start` | Gọi từ `src/components/codex/ProxyScannerSection.tsx` | | | | ⬜ |
| 345 | proxy-management · Lệnh `proxy_scanner_stop` | Gọi từ `src/components/codex/ProxyScannerSection.tsx` | | | | ⬜ |
| 346 | codex-instances · Lệnh `read_auto_backup_file` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 347 | codex-instances · Lệnh `read_webdav_backup_file` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 348 | codex, codex-api-service · Lệnh `refresh_all_codex_quotas` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 349 | codex, codex-api-service · Lệnh `refresh_codex_account_profile` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 350 | codex, codex-api-service · Lệnh `refresh_codex_quota` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 351 | codex, codex-api-service · Lệnh `refresh_codex_quotas_batch` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 352 | codex, codex-api-service · Lệnh `refresh_codex_subscription_info` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 353 | proxy-management · Lệnh `reset_damaged_codex_proxy_country_policies` | Gọi từ `src/services/codexProxyCountryService.ts` | | | | ⬜ |
| 354 | codex, proxy-management · Lệnh `restore_codex_account_proxy_entry` | Gọi từ `src/services/codexAccountProxyService.ts` | | | | ⬜ |
| 355 | codex, codex-api-service · Lệnh `restore_codex_active_takeover_if_enabled` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 356 | codex, codex-api-service · Lệnh `restore_codex_workbuddy_delegate_profile` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 357 | codex, codex-api-service · Lệnh `resume_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 358 | codex, codex-api-service · Lệnh `resume_codex_batch_import` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 359 | codex · Lệnh `retry_codex_temp_login_import` | Gọi từ `src/services/codexTempLoginService.ts` | | | | ⬜ |
| 360 | codex, codex-api-service · Lệnh `retry_failed_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 361 | codex-instances · Lệnh `save_account_groups` | Gọi từ `src/services/accountGroupService.ts` | | | | ⬜ |
| 362 | codex-instances · Lệnh `save_auto_backup_settings` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 363 | codex-api-service, codex-instances · Lệnh `save_cli_launch_path` | Gọi từ `src/utils/cliLaunchPath.ts` | | | | ⬜ |
| 364 | codex-api-service, codex-instances · Lệnh `save_codex_account_groups` | Gọi từ `src/services/codexAccountGroupService.ts` | | | | ⬜ |
| 365 | codex, codex-api-service · Lệnh `save_codex_api_service_app_speed` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 366 | codex, codex-api-service · Lệnh `save_codex_app_speed` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 367 | codex, codex-api-service · Lệnh `save_codex_context_management` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 368 | codex, codex-api-service · Lệnh `save_codex_model_catalog` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 369 | codex, codex-instances · Lệnh `save_codex_model_providers` | Gọi từ `src/services/codexModelProviderService.ts` | | | | ⬜ |
| 370 | codex, codex-api-service · Lệnh `save_codex_quick_config` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 371 | proxy-management · Lệnh `save_global_proxy_config` | Gọi từ `src/components/codex/ProxyManagementSections.tsx` | | | | ⬜ |
| 372 | codex-instances · Lệnh `save_platform_account_groups` | Gọi từ `src/services/dataTransferService.ts` | | | | ⬜ |
| 373 | codex, proxy-management · Lệnh `save_text_file` | Gọi từ `src/components/codex/ProxyScannerSection.tsx` | | | | ⬜ |
| 374 | codex-api-service · Lệnh `save_tray_platform_layout` | Gọi từ `src/stores/usePlatformLayoutStore.ts` | | | | ⬜ |
| 375 | codex-instances · Lệnh `save_webdav_sync_settings` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 376 | codex · Lệnh `scan_app_launch_targets` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 377 | codex · Lệnh `set_app_path` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 378 | codex · Lệnh `set_codex_launch_on_switch` | Gọi từ `src/components/codex/CodexPathRecoveryDialog.tsx` | | | | ⬜ |
| 379 | codex · Lệnh `set_codex_local_access_entry_visible` | Gọi từ `src/pages/useCodexAccountsBaseController.tsx` | | | | ⬜ |
| 380 | codex, codex-api-service · Lệnh `set_codex_model_instructions` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 381 | proxy-management · Lệnh `set_codex_proxy_country_policy` | Gọi từ `src/services/codexProxyCountryService.ts` | | | | ⬜ |
| 382 | proxy-management · Lệnh `set_codex_proxy_env` | Gọi từ `src/services/codexProxyCountryService.ts` | | | | ⬜ |
| 383 | codex · Lệnh `set_codex_quota_history_settings` | Gọi từ `src/components/codex/CodexQuotaHistorySettings.tsx` | | | | ⬜ |
| 384 | codex · Lệnh `set_codex_quota_sync_disabled_emails` | Gọi từ `src/hooks/useCodexQuotaSync.ts` | | | | ⬜ |
| 385 | codex, codex-api-service · Lệnh `set_codex_subagent_defaults` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 386 | codex, codex-api-service · Lệnh `start_codex_batch_delete` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 387 | codex, codex-api-service · Lệnh `start_codex_batch_import_from_files` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 388 | codex · Lệnh `start_codex_temp_login` | Gọi từ `src/services/codexTempLoginService.ts` | | | | ⬜ |
| 389 | codex, codex-api-service · Lệnh `switch_codex_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 390 | codex, codex-api-service · Lệnh `sync_codex_api_key_provider_accounts` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 391 | codex, proxy-management · Lệnh `test_codex_account_egress_proxy` | Gọi từ `src/services/codexAccountProxyService.ts` | | | | ⬜ |
| 392 | codex-instances · Lệnh `test_webdav_sync_connection` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 393 | codex-instances · Lệnh `update_auto_backup_last_run` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 394 | codex, codex-api-service · Lệnh `update_codex_account_api_model_mappings` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 395 | codex, codex-api-service · Lệnh `update_codex_account_app_speed` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 396 | codex, codex-api-service · Lệnh `update_codex_account_egress_proxy` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 397 | codex, codex-api-service · Lệnh `update_codex_account_instance_access` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 398 | codex, codex-api-service · Lệnh `update_codex_account_name` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 399 | codex, codex-api-service · Lệnh `update_codex_account_note` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 400 | codex, codex-api-service · Lệnh `update_codex_account_tags` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 401 | codex, codex-api-service · Lệnh `update_codex_api_key_bound_oauth_account` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 402 | codex, codex-api-service · Lệnh `update_codex_api_key_credentials` | Gọi từ `src/services/codexService.ts` | | | | ⬜ |
| 403 | codex-api-service · Lệnh `update_ui_preference` | Gọi từ `src/utils/durableUiSettings.ts` | | | | ⬜ |
| 404 | codex-instances · Lệnh `upload_auto_backup_to_webdav` | Gọi từ `src/services/webdavSyncService.ts` | | | | ⬜ |
| 405 | codex, proxy-management · Lệnh `use_codex_client_proxy_defaults` | Gọi từ `src/services/codexProxyTargetService.ts` | | | | ⬜ |
| 406 | codex · Lệnh `validate_codex_app_path` | Gọi từ `src/components/codex/CodexPathRecoveryDialog.tsx` | | | | ⬜ |
| 407 | codex-instances · Lệnh `wakeup_sync_state` | Gọi từ `src/services/antigravityWakeupStateService.ts` | | | | ⬜ |
| 408 | codex-api-service · Lệnh `windows_elevated_close_processes` | Gọi từ `src/utils/windowsOperationDialog.ts` | | | | ⬜ |
| 409 | codex-instances · Lệnh `write_auto_backup_file` | Gọi từ `src/services/scheduledBackupService.ts` | | | | ⬜ |
| 410 | codex · Sự kiện `accounts:changed` | Nghe tại `src/App.tsx:3946` | | | | ⬜ |
| 411 | codex · Sự kiện `accounts:current-changed` | Nghe tại `src/App.tsx:3958` | | | | ⬜ |
| 412 | codex · Sự kiện `codex-device-auth-error` | Nghe tại `src/pages/useCodexAccountsOAuthController.ts:1446` | | | | ⬜ |
| 413 | codex · Sự kiện `codex-j2team-cookie-import-progress` | Nghe tại `src/services/codexCookieImportService.ts:111` | | | | ⬜ |
| 414 | codex-api-service · Sự kiện `codex-local-access-chat-test-stream` | Nghe tại `src/components/CodexLocalAccessModal.tsx:1945` | | | | ⬜ |
| 415 | codex-api-service · Sự kiện `codex-local-access-model-pricing-reprice` | Nghe tại `src/pages/CodexApiServicePage.tsx:1272` | | | | ⬜ |
| 416 | codex-api-service · Sự kiện `codex-local-access-recovery-result` | Nghe tại `src/components/CodexAccountPoolHealthModal.tsx:277` | | | | ⬜ |
| 417 | codex, codex-api-service · Sự kiện `codex-local-access-state-updated` | Nghe tại `src/components/codex/ChatGptPlanAccounts.tsx:107` | | | | ⬜ |
| 418 | codex · Sự kiện `codex-local-access-usage-committed` | Nghe tại `src/hooks/useCodexAccountWindowStats.ts:48` | | | | ⬜ |
| 419 | codex-instances · Sự kiện `codex-model-config-apply-error` | Nghe tại `src/components/codex/CodexModelConfigTransferModal.tsx:55` | | | | ⬜ |
| 420 | codex · Sự kiện `codex-oauth-login-completed` | Nghe tại `src/pages/useCodexAccountsOAuthController.ts:1385` | | | | ⬜ |
| 421 | codex · Sự kiện `codex-oauth-login-timeout` | Nghe tại `src/pages/useCodexAccountsOAuthController.ts:1417` | | | | ⬜ |
| 422 | codex · Sự kiện `codex-session-usage-projects-updated` | Nghe tại `src/components/codex/CodexSessionUsagePanel.tsx:507` | | | | ⬜ |
| 423 | codex · Sự kiện `codex-team-email-check-progress` | Nghe tại `src/services/codexTeamService.ts:211` | | | | ⬜ |
| 424 | codex · Sự kiện `codex://model-provider-test-progress` | Nghe tại `src/components/codex/CodexModelProviderManager.tsx:1088` | | | | ⬜ |
| 425 | codex · Sự kiện `codex://pelican-progress` | Nghe tại `src/components/codex/pelican/CodexPelicanHost.tsx:44` | | | | ⬜ |
| 426 | codex · Sự kiện `codex://wakeup-history-changed` | Nghe tại `src/hooks/useCodexAccountWakeupResults.ts:36` | | | | ⬜ |
| 427 | codex · Sự kiện `codex://wakeup-progress` | Nghe tại `src/components/codex/CodexWakeupContent.tsx:1534` | | | | ⬜ |
| 428 | codex · Sự kiện `codex://wakeup-quota-refreshed` | Nghe tại `src/components/codex/CodexWakeupContent.tsx:1527` | | | | ⬜ |
| 429 | codex · Sự kiện `codex://wakeup-task-finished` | Nghe tại `src/components/codex/CodexWakeupContent.tsx:1520` | | | | ⬜ |
| 430 | codex · Sự kiện `codex:batch-import-completed` | Nghe tại `src/pages/useCodexAccountsAccessController.tsx:1693` | | | | ⬜ |
| 431 | codex · Sự kiện `codex:batch-import-preview` | Nghe tại `src/pages/useCodexAccountsAccessController.tsx:1729` | | | | ⬜ |
| 432 | codex · Sự kiện `codex:batch-import-progress` | Nghe tại `src/pages/useCodexAccountsAccessController.tsx:1682` | | | | ⬜ |
| 433 | codex · Sự kiện `codex:cli-daemon-restart-required` | Nghe tại `src/components/CodexCliDaemonNotice.tsx:52` | | | | ⬜ |
| 434 | codex, proxy-management · Sự kiện `codex:country-check` | Nghe tại `src/components/codex/CodexProxyCountryGuard.tsx:55` | | | | ⬜ |
| 435 | codex · Sự kiện `codex:device-restrictions-changed` | Nghe tại `src/components/codex/CodexDeviceRestrictions.tsx:57` | | | | ⬜ |
| 436 | codex-instances · Sự kiện `codex:instance-launch-progress` | Nghe tại `src/components/CodexInstanceLaunchProgressModal.tsx:319` | | | | ⬜ |
| 437 | codex · Sự kiện `codex:proxy-direct-hosts-changed` | Nghe tại `src/components/codex/CodexProxyDirectHosts.tsx:20` | | | | ⬜ |
| 438 | codex · Sự kiện `codex:quota-history-cleaned` | Nghe tại `src/components/codex/CodexQuotaHistoryPage.tsx:105` | | | | ⬜ |
| 439 | codex · Sự kiện `codex:quota-history-recorded` | Nghe tại `src/components/codex/CodexQuotaHistoryPage.tsx:99` | | | | ⬜ |
| 440 | codex · Sự kiện `codex:quota-history-settings-changed` | Nghe tại `src/components/codex/CodexQuotaHistoryPage.tsx:75` | | | | ⬜ |
| 441 | codex · Sự kiện `codex:quota-recovery-settings-changed` | Nghe tại `src/components/codex/CodexQuotaRecoverySettings.tsx:40` | | | | ⬜ |
| 442 | codex · Sự kiện `codex:quota-updated` | Nghe tại `src/hooks/useCodexAccountWindowStats.ts:41` | | | | ⬜ |
| 443 | codex-instances · Sự kiện `codex:relay-balance-changed` | Nghe tại `src/hooks/useCodexRelayBalanceDisabled.ts:10` | | | | ⬜ |
| 444 | codex · Sự kiện `codex:reset-automation-updated` | Nghe tại `src/hooks/useCodexResetHistory.ts:59` | | | | ⬜ |
| 445 | codex · Sự kiện `codex:session-transfer-progress` | Nghe tại `src/components/codex/CodexSessionManager.tsx:744` | | | | ⬜ |
| 446 | codex-instances · Sự kiện `codex:session_visibility_repair_progress` | Nghe tại `src/components/codex/CodexSessionVisibilityRepairModal.tsx:463` | | | | ⬜ |
| 447 | codex · Sự kiện `codex:ssh-sync-result` | Nghe tại `src/components/codex/CodexSshServersPanel.tsx:133` | | | | ⬜ |
| 448 | codex · Sự kiện `codex:subscription-updated` | Nghe tại `src/hooks/useCodexQuotaSync.ts:16` | | | | ⬜ |
| 449 | codex, codex-instances · Sự kiện `codex:switch-progress` | Nghe tại `src/components/CodexInstanceLaunchProgressModal.tsx:325` | | | | ⬜ |
| 450 | codex · Sự kiện `codex:temp-login-progress` | Nghe tại `src/services/codexTempLoginService.ts:80` | | | | ⬜ |
| 451 | codex · Sự kiện `codex:wakeup-confirmation` | Nghe tại `src/components/CodexWakeupConfirmation.tsx:54` | | | | ⬜ |
| 452 | codex · Sự kiện `codex:wakeup-confirmation-ended` | Nghe tại `src/components/CodexWakeupConfirmation.tsx:56` | | | | ⬜ |
| 453 | proxy-management · Sự kiện `proxy-scanner:batch` | Nghe tại `src/components/codex/ProxyScannerSection.tsx:193` | | | | ⬜ |
| 454 | proxy-management · Sự kiện `proxy-scanner:done` | Nghe tại `src/components/codex/ProxyScannerSection.tsx:200` | | | | ⬜ |
| 455 | proxy-management · Sự kiện `proxy-scanner:progress` | Nghe tại `src/components/codex/ProxyScannerSection.tsx:186` | | | | ⬜ |
