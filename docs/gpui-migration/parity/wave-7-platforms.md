# Đối chiếu đợt 7 · platforms

## Lệnh và sự kiện

| # | Trang/Lệnh/Sự kiện | Hành vi cũ (React) | Bản GPUI | Test tự động | Test tay | Trạng thái |
|---|---|---|---|---|---|---|
| 1 | codebuddy · Lệnh `add_codebuddy_account_with_token` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 2 | codebuddy-cn · Lệnh `add_codebuddy_cn_account_with_token` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 3 | cursor · Lệnh `add_cursor_account_with_token` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 4 | github-copilot · Lệnh `add_github_copilot_account_with_token` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 5 | grok · Lệnh `add_grok_account_with_api_key` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 6 | kiro · Lệnh `add_kiro_account_with_token` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 7 | minimaxcode · Lệnh `add_minimax_code_account_with_token` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 8 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `add_trae_account_with_token` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 9 | windsurf · Lệnh `add_windsurf_account_with_devin_code` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 10 | windsurf · Lệnh `add_windsurf_account_with_password` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 11 | windsurf · Lệnh `add_windsurf_account_with_token` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 12 | windsurf · Lệnh `add_windsurf_accounts_with_password` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 13 | workbuddy · Lệnh `add_workbuddy_account_with_token` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 14 | workbuddy_ai · Lệnh `add_workbuddy_ai_account_with_token` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 15 | t3code · Lệnh `bind_t3code_provider_instance_account` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 16 | minimaxcode · Lệnh `checkin_minimax_code` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 17 | codebuddy-cn, workbuddy · Lệnh `checkin_workbuddy` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 18 | qoder-cn · Lệnh `claim_qoder_cn_checkin` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 19 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `claim_trae_checkin` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 20 | claude, claude-cli · Lệnh `claude_apply_cli_account_to_user_config` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 21 | claude, claude-cli · Lệnh `claude_cli_login_open` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 22 | claude, claude-cli · Lệnh `claude_cli_login_status` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 23 | claude, claude-cli · Lệnh `claude_close_all_instances` | Qua `src/services/claudeInstanceService.ts` | | | | ⬜ |
| 24 | claude, claude-cli · Lệnh `claude_create_instance` | Qua `src/services/claudeInstanceService.ts` | | | | ⬜ |
| 25 | claude, claude-cli · Lệnh `claude_delete_instance` | Qua `src/services/claudeInstanceService.ts` | | | | ⬜ |
| 26 | claude, claude-cli · Lệnh `claude_desktop_gateway_list_models` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 27 | claude, claude-cli · Lệnh `claude_desktop_login_cancel` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 28 | claude, claude-cli · Lệnh `claude_desktop_login_complete` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 29 | claude, claude-cli · Lệnh `claude_desktop_login_start` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 30 | claude, claude-cli · Lệnh `claude_execute_cli_launch_command` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 31 | claude, claude-cli · Lệnh `claude_execute_instance_launch_command` | Gọi từ `src/services/claudeInstanceService.ts` | | | | ⬜ |
| 32 | claude, claude-cli · Lệnh `claude_get_cli_launch_command` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 33 | claude, claude-cli · Lệnh `claude_get_desktop_login_component_storage` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 34 | claude, claude-cli · Lệnh `claude_get_instance_defaults` | Qua `src/services/claudeInstanceService.ts` | | | | ⬜ |
| 35 | claude, claude-cli · Lệnh `claude_get_instance_launch_command` | Gọi từ `src/services/claudeInstanceService.ts` | | | | ⬜ |
| 36 | claude, claude-cli · Lệnh `claude_launch_cli` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 37 | claude, claude-cli · Lệnh `claude_list_instances` | Qua `src/services/claudeInstanceService.ts` | | | | ⬜ |
| 38 | claude, claude-cli · Lệnh `claude_open_instance_window` | Qua `src/services/claudeInstanceService.ts` | | | | ⬜ |
| 39 | claude, claude-cli · Lệnh `claude_open_verification_window` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 40 | claude, claude-cli · Lệnh `claude_start_instance` | Qua `src/services/claudeInstanceService.ts` | | | | ⬜ |
| 41 | claude, claude-cli · Lệnh `claude_stop_instance` | Qua `src/services/claudeInstanceService.ts` | | | | ⬜ |
| 42 | claude, claude-cli · Lệnh `claude_uninstall_desktop_login_component` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 43 | claude, claude-cli · Lệnh `claude_update_instance` | Qua `src/services/claudeInstanceService.ts` | | | | ⬜ |
| 44 | minimaxcode · Lệnh `clear_minimax_code_auto_checkin_logs` | Gọi từ `src/services/minimaxCodeAutoCheckinService.ts` | | | | ⬜ |
| 45 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `clear_trae_auto_checkin_logs` | Gọi từ `src/services/traeAutoCheckinService.ts` | | | | ⬜ |
| 46 | workbuddy · Lệnh `clear_workbuddy_auto_checkin_logs` | Gọi từ `src/services/workbuddyAutoCheckinService.ts` | | | | ⬜ |
| 47 | workbuddy · Lệnh `close_workbuddy_webview` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 48 | codebuddy · Lệnh `codebuddy_cli_launch` | Gọi từ `src/services/codebuddyCliService.ts` | | | | ⬜ |
| 49 | codebuddy · Lệnh `codebuddy_cli_launch_command` | Gọi từ `src/services/codebuddyCliService.ts` | | | | ⬜ |
| 50 | codebuddy · Lệnh `codebuddy_cli_terminal_follow_install` | Gọi từ `src/services/codebuddyCliService.ts` | | | | ⬜ |
| 51 | codebuddy · Lệnh `codebuddy_cli_terminal_follow_status` | Gọi từ `src/services/codebuddyCliService.ts` | | | | ⬜ |
| 52 | codebuddy · Lệnh `codebuddy_cli_terminal_follow_uninstall` | Gọi từ `src/services/codebuddyCliService.ts` | | | | ⬜ |
| 53 | codebuddy · Lệnh `codebuddy_cli_working_dir` | Gọi từ `src/services/codebuddyCliService.ts` | | | | ⬜ |
| 54 | codebuddy · Lệnh `codebuddy_close_all_instances` | Qua `src/services/codebuddyInstanceService.ts` | | | | ⬜ |
| 55 | codebuddy-cn · Lệnh `codebuddy_cn_close_all_instances` | Qua `src/services/codebuddyCnInstanceService.ts` | | | | ⬜ |
| 56 | codebuddy-cn · Lệnh `codebuddy_cn_create_instance` | Qua `src/services/codebuddyCnInstanceService.ts` | | | | ⬜ |
| 57 | codebuddy-cn · Lệnh `codebuddy_cn_delete_instance` | Qua `src/services/codebuddyCnInstanceService.ts` | | | | ⬜ |
| 58 | codebuddy-cn · Lệnh `codebuddy_cn_get_instance_defaults` | Qua `src/services/codebuddyCnInstanceService.ts` | | | | ⬜ |
| 59 | codebuddy-cn · Lệnh `codebuddy_cn_list_instances` | Qua `src/services/codebuddyCnInstanceService.ts` | | | | ⬜ |
| 60 | codebuddy-cn · Lệnh `codebuddy_cn_oauth_login_cancel` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 61 | codebuddy-cn · Lệnh `codebuddy_cn_oauth_login_complete` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 62 | codebuddy-cn · Lệnh `codebuddy_cn_oauth_login_start` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 63 | codebuddy-cn · Lệnh `codebuddy_cn_open_instance_window` | Qua `src/services/codebuddyCnInstanceService.ts` | | | | ⬜ |
| 64 | codebuddy-cn · Lệnh `codebuddy_cn_start_instance` | Qua `src/services/codebuddyCnInstanceService.ts` | | | | ⬜ |
| 65 | codebuddy-cn · Lệnh `codebuddy_cn_stop_instance` | Qua `src/services/codebuddyCnInstanceService.ts` | | | | ⬜ |
| 66 | codebuddy-cn · Lệnh `codebuddy_cn_update_instance` | Qua `src/services/codebuddyCnInstanceService.ts` | | | | ⬜ |
| 67 | codebuddy-cn · Lệnh `codebuddy_cn_wxide_login_cancel` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 68 | codebuddy-cn · Lệnh `codebuddy_cn_wxide_login_complete` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 69 | codebuddy-cn · Lệnh `codebuddy_cn_wxide_login_start` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 70 | codebuddy · Lệnh `codebuddy_create_instance` | Qua `src/services/codebuddyInstanceService.ts` | | | | ⬜ |
| 71 | codebuddy · Lệnh `codebuddy_delete_instance` | Qua `src/services/codebuddyInstanceService.ts` | | | | ⬜ |
| 72 | codebuddy · Lệnh `codebuddy_get_instance_defaults` | Qua `src/services/codebuddyInstanceService.ts` | | | | ⬜ |
| 73 | codebuddy · Lệnh `codebuddy_list_instances` | Qua `src/services/codebuddyInstanceService.ts` | | | | ⬜ |
| 74 | codebuddy · Lệnh `codebuddy_list_session_overview` | Gọi từ `src/services/codebuddySessionService.ts` | | | | ⬜ |
| 75 | codebuddy · Lệnh `codebuddy_oauth_login_cancel` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 76 | codebuddy · Lệnh `codebuddy_oauth_login_complete` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 77 | codebuddy · Lệnh `codebuddy_oauth_login_start` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 78 | codebuddy · Lệnh `codebuddy_open_instance_window` | Qua `src/services/codebuddyInstanceService.ts` | | | | ⬜ |
| 79 | codebuddy · Lệnh `codebuddy_start_instance` | Qua `src/services/codebuddyInstanceService.ts` | | | | ⬜ |
| 80 | codebuddy · Lệnh `codebuddy_stop_instance` | Qua `src/services/codebuddyInstanceService.ts` | | | | ⬜ |
| 81 | codebuddy · Lệnh `codebuddy_update_instance` | Qua `src/services/codebuddyInstanceService.ts` | | | | ⬜ |
| 82 | claude, claude-cli · Lệnh `codex_list_model_provider_models` | Gọi từ `src/services/modelProviderUsageService.ts` | | | | ⬜ |
| 83 | claude, claude-cli · Lệnh `codex_query_model_provider_usage` | Gọi từ `src/services/modelProviderUsageService.ts` | | | | ⬜ |
| 84 | cursor · Lệnh `cursor_close_all_instances` | Qua `src/services/cursorInstanceService.ts` | | | | ⬜ |
| 85 | cursor · Lệnh `cursor_create_instance` | Qua `src/services/cursorInstanceService.ts` | | | | ⬜ |
| 86 | cursor · Lệnh `cursor_delete_instance` | Qua `src/services/cursorInstanceService.ts` | | | | ⬜ |
| 87 | cursor · Lệnh `cursor_get_instance_defaults` | Qua `src/services/cursorInstanceService.ts` | | | | ⬜ |
| 88 | cursor · Lệnh `cursor_list_instances` | Qua `src/services/cursorInstanceService.ts` | | | | ⬜ |
| 89 | cursor · Lệnh `cursor_oauth_login_cancel` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 90 | cursor · Lệnh `cursor_oauth_login_complete` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 91 | cursor · Lệnh `cursor_oauth_login_start` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 92 | cursor · Lệnh `cursor_open_instance_window` | Qua `src/services/cursorInstanceService.ts` | | | | ⬜ |
| 93 | cursor · Lệnh `cursor_start_instance` | Qua `src/services/cursorInstanceService.ts` | | | | ⬜ |
| 94 | cursor · Lệnh `cursor_stop_instance` | Qua `src/services/cursorInstanceService.ts` | | | | ⬜ |
| 95 | cursor · Lệnh `cursor_update_instance` | Qua `src/services/cursorInstanceService.ts` | | | | ⬜ |
| 96 | claude, claude-cli · Lệnh `delete_claude_account` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 97 | claude, claude-cli · Lệnh `delete_claude_accounts` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 98 | codebuddy · Lệnh `delete_codebuddy_account` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 99 | codebuddy · Lệnh `delete_codebuddy_accounts` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 100 | codebuddy-cn · Lệnh `delete_codebuddy_cn_account` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 101 | codebuddy-cn · Lệnh `delete_codebuddy_cn_accounts` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 102 | cursor · Lệnh `delete_cursor_account` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 103 | cursor · Lệnh `delete_cursor_accounts` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 104 | github-copilot · Lệnh `delete_github_copilot_account` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 105 | github-copilot · Lệnh `delete_github_copilot_accounts` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 106 | grok · Lệnh `delete_grok_account` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 107 | grok · Lệnh `delete_grok_accounts` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 108 | kiro · Lệnh `delete_kiro_account` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 109 | kiro · Lệnh `delete_kiro_accounts` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 110 | minimaxcode · Lệnh `delete_minimax_code_account` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 111 | minimaxcode · Lệnh `delete_minimax_code_accounts` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 112 | qoder, qoder-cn · Lệnh `delete_qoder_account` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 113 | qoder, qoder-cn · Lệnh `delete_qoder_accounts` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 114 | qoder-cn · Lệnh `delete_qoder_cn_account` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 115 | qoder-cn · Lệnh `delete_qoder_cn_accounts` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 116 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `delete_ssh_server` | Gọi từ `src/services/sshServerService.ts` | | | | ⬜ |
| 117 | t3code · Lệnh `delete_t3code_account` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 118 | t3code · Lệnh `delete_t3code_accounts` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 119 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `delete_trae_account` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 120 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `delete_trae_accounts` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 121 | windsurf · Lệnh `delete_windsurf_account` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 122 | windsurf · Lệnh `delete_windsurf_accounts` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 123 | workbuddy · Lệnh `delete_workbuddy_account` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 124 | workbuddy · Lệnh `delete_workbuddy_accounts` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 125 | workbuddy_ai · Lệnh `delete_workbuddy_ai_accounts` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 126 | zcode · Lệnh `delete_zcode_account` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 127 | zcode · Lệnh `delete_zcode_accounts` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 128 | zed · Lệnh `delete_zed_account` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 129 | zed · Lệnh `delete_zed_accounts` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 130 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `detect_app_path` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 131 | claude, claude-cli · Lệnh `export_claude_accounts` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 132 | codebuddy · Lệnh `export_codebuddy_accounts` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 133 | codebuddy-cn · Lệnh `export_codebuddy_cn_accounts` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 134 | cursor · Lệnh `export_cursor_accounts` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 135 | github-copilot · Lệnh `export_github_copilot_accounts` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 136 | grok · Lệnh `export_grok_accounts` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 137 | kiro · Lệnh `export_kiro_accounts` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 138 | minimaxcode · Lệnh `export_minimax_code_accounts` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 139 | qoder, qoder-cn · Lệnh `export_qoder_accounts` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 140 | qoder-cn · Lệnh `export_qoder_cn_accounts` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 141 | t3code · Lệnh `export_t3code_accounts` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 142 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `export_trae_accounts` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 143 | windsurf · Lệnh `export_windsurf_accounts` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 144 | workbuddy · Lệnh `export_workbuddy_accounts` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 145 | workbuddy_ai · Lệnh `export_workbuddy_ai_accounts` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 146 | zcode · Lệnh `export_zcode_accounts` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 147 | zed · Lệnh `export_zed_accounts` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 148 | codebuddy, codebuddy-cn, cursor, github-copilot, grok, kiro, minimaxcode, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, workbuddy, workbuddy_ai, zcode, zed · Lệnh `external_import_fetch_import_url` | Gọi từ `src/hooks/useProviderAccountsPage.ts` | | | | ⬜ |
| 149 | workbuddy · Lệnh `fetch_codebuddy_cn_cloud_models` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 150 | workbuddy · Lệnh `fetch_workbuddy_cloud_models` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 151 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `get_antigravity_ssh_sync_config` | Gọi từ `src/services/antigravitySshService.ts` | | | | ⬜ |
| 152 | claude, claude-cli, grok · Lệnh `get_available_terminals` | Gọi từ `src/hooks/useLaunchTerminalOptions.ts` | | | | ⬜ |
| 153 | minimaxcode · Lệnh `get_checkin_status_minimax_code` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 154 | codebuddy-cn, workbuddy · Lệnh `get_checkin_status_workbuddy` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 155 | claude, claude-cli · Lệnh `get_claude_accounts_index_path` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 156 | codebuddy · Lệnh `get_codebuddy_accounts_index_path` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 157 | codebuddy-cn · Lệnh `get_codebuddy_cn_accounts_index_path` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 158 | cursor · Lệnh `get_cursor_accounts_index_path` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 159 | claude, claude-cli, qoder · Lệnh `get_downloads_dir` | Gọi từ `src/hooks/useExportJsonModal.ts` | | | | ⬜ |
| 160 | claude, claude-cli, codebuddy, cursor, github-copilot, grok, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `get_general_config` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 161 | github-copilot · Lệnh `get_github_copilot_accounts_index_path` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 162 | grok · Lệnh `get_grok_accounts_index_path` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 163 | grok · Lệnh `get_grok_current_account_id` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 164 | kiro · Lệnh `get_kiro_accounts_index_path` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 165 | qoder · Lệnh `get_local_timezone` | Gọi từ `src/utils/localTimeZone.ts` | | | | ⬜ |
| 166 | minimaxcode · Lệnh `get_minimax_code_accounts_index_path` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 167 | minimaxcode · Lệnh `get_minimax_code_auto_checkin_config` | Gọi từ `src/services/minimaxCodeAutoCheckinService.ts` | | | | ⬜ |
| 168 | minimaxcode · Lệnh `get_minimax_code_auto_checkin_logs` | Gọi từ `src/services/minimaxCodeAutoCheckinService.ts` | | | | ⬜ |
| 169 | claude, claude-cli, codebuddy, codebuddy-cn, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `get_platform_launch_path` | Gọi từ `src/utils/platformLaunchPath.ts` | | | | ⬜ |
| 170 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `get_platform_proxy_config` | Gọi từ `src/components/PlatformProxySettings.tsx` | | | | ⬜ |
| 171 | cursor · Lệnh `get_platform_quota_history` | Gọi từ `src/components/PlatformQuotaHistoryButton.tsx` | | | | ⬜ |
| 172 | claude, claude-cli · Lệnh `get_provider_current_account_id` | Gọi từ `src/services/providerCurrentAccountService.ts` | | | | ⬜ |
| 173 | qoder, qoder-cn · Lệnh `get_qoder_accounts_index_path` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 174 | qoder-cn · Lệnh `get_qoder_cn_accounts_index_path` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 175 | qoder-cn · Lệnh `get_qoder_cn_checkin_status` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 176 | t3code · Lệnh `get_t3code_accounts_index_path` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 177 | t3code · Lệnh `get_t3code_api_service_quota` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 178 | t3code · Lệnh `get_t3code_current_account_id` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 179 | t3code · Lệnh `get_t3code_native_settings` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 180 | t3code · Lệnh `get_t3code_privacy_settings` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 181 | t3code · Lệnh `get_t3code_provider_runtime_status` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 182 | t3code · Lệnh `get_t3code_provider_workspace` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 183 | t3code · Lệnh `get_t3code_usage_summary` | Gọi từ `src/services/t3codeUsageService.ts` | | | | ⬜ |
| 184 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `get_trae_accounts_index_path` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 185 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `get_trae_auto_checkin_config` | Gọi từ `src/services/traeAutoCheckinService.ts` | | | | ⬜ |
| 186 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `get_trae_auto_checkin_logs` | Gọi từ `src/services/traeAutoCheckinService.ts` | | | | ⬜ |
| 187 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `get_trae_checkin_status` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 188 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `get_trae_current_accounts` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 189 | windsurf · Lệnh `get_windsurf_accounts_index_path` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 190 | workbuddy · Lệnh `get_workbuddy_accounts_index_path` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 191 | workbuddy · Lệnh `get_workbuddy_auto_checkin_config` | Gọi từ `src/services/workbuddyAutoCheckinService.ts` | | | | ⬜ |
| 192 | workbuddy · Lệnh `get_workbuddy_auto_checkin_logs` | Gọi từ `src/services/workbuddyAutoCheckinService.ts` | | | | ⬜ |
| 193 | workbuddy · Lệnh `get_workbuddy_credit_packages` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 194 | workbuddy · Lệnh `get_workbuddy_recent_credit_usage` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 195 | zcode · Lệnh `get_zcode_accounts_index_path` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 196 | zcode · Lệnh `get_zcode_current_account_id` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 197 | github-copilot · Lệnh `github_copilot_close_all_instances` | Qua `src/services/githubCopilotInstanceService.ts` | | | | ⬜ |
| 198 | github-copilot · Lệnh `github_copilot_create_instance` | Qua `src/services/githubCopilotInstanceService.ts` | | | | ⬜ |
| 199 | github-copilot · Lệnh `github_copilot_delete_instance` | Qua `src/services/githubCopilotInstanceService.ts` | | | | ⬜ |
| 200 | github-copilot · Lệnh `github_copilot_get_instance_defaults` | Qua `src/services/githubCopilotInstanceService.ts` | | | | ⬜ |
| 201 | github-copilot · Lệnh `github_copilot_list_instances` | Qua `src/services/githubCopilotInstanceService.ts` | | | | ⬜ |
| 202 | github-copilot · Lệnh `github_copilot_oauth_login_cancel` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 203 | github-copilot · Lệnh `github_copilot_oauth_login_complete` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 204 | github-copilot · Lệnh `github_copilot_oauth_login_start` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 205 | github-copilot · Lệnh `github_copilot_open_instance_window` | Qua `src/services/githubCopilotInstanceService.ts` | | | | ⬜ |
| 206 | github-copilot · Lệnh `github_copilot_start_instance` | Qua `src/services/githubCopilotInstanceService.ts` | | | | ⬜ |
| 207 | github-copilot · Lệnh `github_copilot_stop_instance` | Qua `src/services/githubCopilotInstanceService.ts` | | | | ⬜ |
| 208 | github-copilot · Lệnh `github_copilot_update_instance` | Qua `src/services/githubCopilotInstanceService.ts` | | | | ⬜ |
| 209 | grok · Lệnh `grok_close_all_instances` | Qua `src/services/grokInstanceService.ts` | | | | ⬜ |
| 210 | grok · Lệnh `grok_create_instance` | Qua `src/services/grokInstanceService.ts` | | | | ⬜ |
| 211 | grok · Lệnh `grok_delete_instance` | Qua `src/services/grokInstanceService.ts` | | | | ⬜ |
| 212 | grok · Lệnh `grok_execute_cli_install_command` | Gọi từ `src/services/grokInstanceService.ts` | | | | ⬜ |
| 213 | grok · Lệnh `grok_execute_instance_launch_command` | Gọi từ `src/services/grokInstanceService.ts` | | | | ⬜ |
| 214 | claude, claude-cli, grok · Lệnh `grok_get_cli_status` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 215 | grok · Lệnh `grok_get_instance_defaults` | Qua `src/services/grokInstanceService.ts` | | | | ⬜ |
| 216 | grok · Lệnh `grok_get_instance_launch_command` | Gọi từ `src/services/grokInstanceService.ts` | | | | ⬜ |
| 217 | grok · Lệnh `grok_list_instances` | Qua `src/services/grokInstanceService.ts` | | | | ⬜ |
| 218 | grok · Lệnh `grok_oauth_login_cancel` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 219 | grok · Lệnh `grok_oauth_login_complete` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 220 | grok · Lệnh `grok_oauth_login_start` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 221 | grok · Lệnh `grok_open_instance_window` | Qua `src/services/grokInstanceService.ts` | | | | ⬜ |
| 222 | grok · Lệnh `grok_start_instance` | Qua `src/services/grokInstanceService.ts` | | | | ⬜ |
| 223 | grok · Lệnh `grok_stop_instance` | Qua `src/services/grokInstanceService.ts` | | | | ⬜ |
| 224 | claude, claude-cli, grok · Lệnh `grok_update_cli_runtime_config` | Gọi từ `src/pages/SettingsPage.tsx` | | | | ⬜ |
| 225 | grok · Lệnh `grok_update_instance` | Qua `src/services/grokInstanceService.ts` | | | | ⬜ |
| 226 | claude, claude-cli · Lệnh `import_claude_api_key` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 227 | claude, claude-cli · Lệnh `import_claude_cli_from_local` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 228 | claude, claude-cli · Lệnh `import_claude_desktop_gateway` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 229 | claude, claude-cli · Lệnh `import_claude_from_json` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 230 | codebuddy-cn · Lệnh `import_codebuddy_cn_from_json` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 231 | codebuddy-cn · Lệnh `import_codebuddy_cn_from_local` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 232 | codebuddy · Lệnh `import_codebuddy_from_json` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 233 | codebuddy · Lệnh `import_codebuddy_from_local` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 234 | cursor · Lệnh `import_cursor_from_json` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 235 | cursor · Lệnh `import_cursor_from_local` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 236 | github-copilot · Lệnh `import_github_copilot_from_json` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 237 | github-copilot · Lệnh `import_github_copilot_from_local` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 238 | grok · Lệnh `import_grok_from_json` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 239 | grok · Lệnh `import_grok_from_local` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 240 | kiro · Lệnh `import_kiro_from_json` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 241 | kiro · Lệnh `import_kiro_from_local` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 242 | minimaxcode · Lệnh `import_minimax_code_from_json` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 243 | minimaxcode · Lệnh `import_minimax_code_from_local` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 244 | qoder-cn · Lệnh `import_qoder_cn_from_json` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 245 | qoder-cn · Lệnh `import_qoder_cn_from_local` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 246 | qoder-cn · Lệnh `import_qoder_cn_native` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 247 | qoder, qoder-cn · Lệnh `import_qoder_from_json` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 248 | qoder, qoder-cn · Lệnh `import_qoder_from_local` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 249 | qoder, qoder-cn · Lệnh `import_qoder_native` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 250 | t3code · Lệnh `import_t3code_from_file` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 251 | t3code · Lệnh `import_t3code_from_json` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 252 | t3code · Lệnh `import_t3code_from_local` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 253 | t3code · Lệnh `import_t3code_token` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 254 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `import_trae_from_json` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 255 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `import_trae_from_local` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 256 | windsurf · Lệnh `import_windsurf_from_json` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 257 | windsurf · Lệnh `import_windsurf_from_local` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 258 | workbuddy_ai · Lệnh `import_workbuddy_ai_from_json` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 259 | workbuddy_ai · Lệnh `import_workbuddy_ai_from_local` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 260 | workbuddy · Lệnh `import_workbuddy_from_json` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 261 | workbuddy · Lệnh `import_workbuddy_from_local` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 262 | zcode · Lệnh `import_zcode_api_key` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 263 | zcode · Lệnh `import_zcode_from_file` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 264 | zcode · Lệnh `import_zcode_from_json` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 265 | zcode · Lệnh `import_zcode_from_local` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 266 | zed · Lệnh `import_zed_from_json` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 267 | zed · Lệnh `import_zed_from_local` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 268 | codebuddy-cn · Lệnh `inject_codebuddy_cn_to_cli` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 269 | codebuddy-cn · Lệnh `inject_codebuddy_cn_to_jetbrains` | Gọi từ `src/services/jetbrainsService.ts` | | | | ⬜ |
| 270 | codebuddy-cn · Lệnh `inject_codebuddy_cn_to_vscode` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 271 | codebuddy-cn · Lệnh `inject_codebuddy_cn_to_vscode_ext` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 272 | codebuddy · Lệnh `inject_codebuddy_to_vscode` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 273 | cursor · Lệnh `inject_cursor_account` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 274 | github-copilot · Lệnh `inject_github_copilot_to_vscode` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 275 | kiro · Lệnh `inject_kiro_to_vscode` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 276 | minimaxcode · Lệnh `inject_minimax_code_to_client` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 277 | qoder, qoder-cn · Lệnh `inject_qoder_account` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 278 | qoder-cn · Lệnh `inject_qoder_cn_account` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 279 | qoder-cn · Lệnh `inject_qoder_cn_native` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 280 | qoder, qoder-cn · Lệnh `inject_qoder_native` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 281 | t3code · Lệnh `inject_t3code_account` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 282 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `inject_trae_account` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 283 | windsurf · Lệnh `inject_windsurf_to_vscode` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 284 | workbuddy · Lệnh `inject_workbuddy_to_vscode` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 285 | zcode · Lệnh `inject_zcode_account` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 286 | zed · Lệnh `inject_zed_account` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 287 | claude, claude-cli, grok · Lệnh `inspect_cli_launch_path` | Gọi từ `src/utils/cliLaunchPath.ts` | | | | ⬜ |
| 288 | workbuddy · Lệnh `is_workbuddy_webview_supported` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 289 | codebuddy-cn · Lệnh `issue_inject_confirm_token` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 290 | codebuddy-cn · Lệnh `jetbrains_list_targets` | Gọi từ `src/services/jetbrainsService.ts` | | | | ⬜ |
| 291 | kiro · Lệnh `kiro_close_all_instances` | Qua `src/services/kiroInstanceService.ts` | | | | ⬜ |
| 292 | kiro · Lệnh `kiro_create_instance` | Qua `src/services/kiroInstanceService.ts` | | | | ⬜ |
| 293 | kiro · Lệnh `kiro_delete_instance` | Qua `src/services/kiroInstanceService.ts` | | | | ⬜ |
| 294 | kiro · Lệnh `kiro_get_instance_defaults` | Qua `src/services/kiroInstanceService.ts` | | | | ⬜ |
| 295 | kiro · Lệnh `kiro_list_instances` | Qua `src/services/kiroInstanceService.ts` | | | | ⬜ |
| 296 | kiro · Lệnh `kiro_oauth_login_cancel` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 297 | kiro · Lệnh `kiro_oauth_login_complete` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 298 | kiro · Lệnh `kiro_oauth_login_start` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 299 | kiro · Lệnh `kiro_oauth_submit_callback_url` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 300 | kiro · Lệnh `kiro_open_instance_window` | Qua `src/services/kiroInstanceService.ts` | | | | ⬜ |
| 301 | kiro · Lệnh `kiro_open_official_login` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 302 | kiro · Lệnh `kiro_start_instance` | Qua `src/services/kiroInstanceService.ts` | | | | ⬜ |
| 303 | kiro · Lệnh `kiro_stop_instance` | Qua `src/services/kiroInstanceService.ts` | | | | ⬜ |
| 304 | kiro · Lệnh `kiro_update_instance` | Qua `src/services/kiroInstanceService.ts` | | | | ⬜ |
| 305 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `list_antigravity_ssh_targets` | Gọi từ `src/services/antigravitySshService.ts` | | | | ⬜ |
| 306 | claude, claude-cli · Lệnh `list_claude_accounts` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 307 | codebuddy · Lệnh `list_codebuddy_accounts` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 308 | codebuddy-cn · Lệnh `list_codebuddy_cn_accounts` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 309 | cursor · Lệnh `list_cursor_accounts` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 310 | github-copilot · Lệnh `list_github_copilot_accounts` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 311 | grok · Lệnh `list_grok_accounts` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 312 | kiro · Lệnh `list_kiro_accounts` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 313 | minimaxcode · Lệnh `list_minimax_code_accounts` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 314 | qoder, qoder-cn · Lệnh `list_qoder_accounts` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 315 | qoder-cn · Lệnh `list_qoder_cn_accounts` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 316 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `list_ssh_servers` | Gọi từ `src/services/sshServerService.ts` | | | | ⬜ |
| 317 | t3code · Lệnh `list_t3code_accounts` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 318 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `list_trae_accounts` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 319 | windsurf · Lệnh `list_windsurf_accounts` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 320 | workbuddy · Lệnh `list_workbuddy_accounts` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 321 | workbuddy_ai · Lệnh `list_workbuddy_ai_accounts` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 322 | workbuddy · Lệnh `list_workbuddy_webview_sessions` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 323 | zcode · Lệnh `list_zcode_accounts` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 324 | zed · Lệnh `list_zed_accounts` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 325 | claude, claude-cli · Lệnh `load_ui_preferences` | Gọi từ `src/utils/durableUiSettings.ts` | | | | ⬜ |
| 326 | claude, claude-cli · Lệnh `migrate_ui_preference_values` | Gọi từ `src/utils/durableUiSettings.ts` | | | | ⬜ |
| 327 | minimaxcode · Lệnh `minimax_code_close_all_instances` | Qua `src/services/minimaxCodeInstanceService.ts` | | | | ⬜ |
| 328 | minimaxcode · Lệnh `minimax_code_create_instance` | Qua `src/services/minimaxCodeInstanceService.ts` | | | | ⬜ |
| 329 | minimaxcode · Lệnh `minimax_code_delete_instance` | Qua `src/services/minimaxCodeInstanceService.ts` | | | | ⬜ |
| 330 | minimaxcode · Lệnh `minimax_code_get_instance_defaults` | Qua `src/services/minimaxCodeInstanceService.ts` | | | | ⬜ |
| 331 | minimaxcode · Lệnh `minimax_code_list_instances` | Qua `src/services/minimaxCodeInstanceService.ts` | | | | ⬜ |
| 332 | minimaxcode · Lệnh `minimax_code_oauth_login_cancel` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 333 | minimaxcode · Lệnh `minimax_code_oauth_login_complete` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 334 | minimaxcode · Lệnh `minimax_code_oauth_login_peek` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 335 | minimaxcode · Lệnh `minimax_code_oauth_login_start` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 336 | minimaxcode · Lệnh `minimax_code_open_instance_window` | Qua `src/services/minimaxCodeInstanceService.ts` | | | | ⬜ |
| 337 | minimaxcode · Lệnh `minimax_code_start_instance` | Qua `src/services/minimaxCodeInstanceService.ts` | | | | ⬜ |
| 338 | minimaxcode · Lệnh `minimax_code_stop_instance` | Qua `src/services/minimaxCodeInstanceService.ts` | | | | ⬜ |
| 339 | minimaxcode · Lệnh `minimax_code_update_instance` | Qua `src/services/minimaxCodeInstanceService.ts` | | | | ⬜ |
| 340 | qoder · Lệnh `open_folder` | Gọi từ `src/components/FileCorruptedModal.tsx` | | | | ⬜ |
| 341 | workbuddy · Lệnh `open_workbuddy_webview` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 342 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `patch_general_config` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 343 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `platform_account_proxy_bind` | Gọi từ `src/services/platformAccountProxyApi.ts` | | | | ⬜ |
| 344 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `platform_account_proxy_clear` | Gọi từ `src/services/platformAccountProxyApi.ts` | | | | ⬜ |
| 345 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `platform_account_proxy_get` | Gọi từ `src/services/platformAccountProxyApi.ts` | | | | ⬜ |
| 346 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `platform_account_proxy_list` | Gọi từ `src/services/platformAccountProxyApi.ts` | | | | ⬜ |
| 347 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `platform_cancel_j2team_cookie_import` | Gọi từ `src/services/platformCookieImportService.ts` | | | | ⬜ |
| 348 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `platform_cookie_support` | Gọi từ `src/services/platformCookieImportService.ts` | | | | ⬜ |
| 349 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `platform_delete_saved_j2team_cookies` | Gọi từ `src/services/platformCookieImportService.ts` | | | | ⬜ |
| 350 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `platform_import_j2team_cookies` | Gọi từ `src/services/platformCookieImportService.ts` | | | | ⬜ |
| 351 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `platform_list_saved_j2team_cookie_accounts` | Gọi từ `src/services/platformCookieImportService.ts` | | | | ⬜ |
| 352 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `platform_refresh_from_saved_j2team_cookies` | Gọi từ `src/services/platformCookieImportService.ts` | | | | ⬜ |
| 353 | workbuddy · Lệnh `probe_codebuddy_cn_model` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 354 | workbuddy · Lệnh `probe_workbuddy_model` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 355 | t3code · Lệnh `promote_t3code_provider_account` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 356 | qoder, qoder-cn · Lệnh `qoder_close_all_instances` | Qua `src/services/qoderInstanceService.ts` | | | | ⬜ |
| 357 | qoder-cn · Lệnh `qoder_cn_oauth_login_cancel` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 358 | qoder-cn · Lệnh `qoder_cn_oauth_login_complete` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 359 | qoder-cn · Lệnh `qoder_cn_oauth_login_peek` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 360 | qoder-cn · Lệnh `qoder_cn_oauth_login_start` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 361 | qoder, qoder-cn · Lệnh `qoder_create_instance` | Qua `src/services/qoderInstanceService.ts` | | | | ⬜ |
| 362 | qoder, qoder-cn · Lệnh `qoder_delete_instance` | Qua `src/services/qoderInstanceService.ts` | | | | ⬜ |
| 363 | qoder, qoder-cn · Lệnh `qoder_get_instance_defaults` | Qua `src/services/qoderInstanceService.ts` | | | | ⬜ |
| 364 | qoder, qoder-cn · Lệnh `qoder_list_instances` | Qua `src/services/qoderInstanceService.ts` | | | | ⬜ |
| 365 | qoder, qoder-cn · Lệnh `qoder_oauth_login_cancel` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 366 | qoder, qoder-cn · Lệnh `qoder_oauth_login_complete` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 367 | qoder, qoder-cn · Lệnh `qoder_oauth_login_peek` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 368 | qoder, qoder-cn · Lệnh `qoder_oauth_login_start` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 369 | qoder, qoder-cn · Lệnh `qoder_open_client` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 370 | qoder, qoder-cn · Lệnh `qoder_open_instance_window` | Qua `src/services/qoderInstanceService.ts` | | | | ⬜ |
| 371 | qoder, qoder-cn · Lệnh `qoder_start_instance` | Qua `src/services/qoderInstanceService.ts` | | | | ⬜ |
| 372 | qoder, qoder-cn · Lệnh `qoder_stop_instance` | Qua `src/services/qoderInstanceService.ts` | | | | ⬜ |
| 373 | qoder, qoder-cn · Lệnh `qoder_update_instance` | Qua `src/services/qoderInstanceService.ts` | | | | ⬜ |
| 374 | claude, claude-cli · Lệnh `refresh_all_claude_quotas` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 375 | codebuddy-cn · Lệnh `refresh_all_codebuddy_cn_tokens` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 376 | codebuddy · Lệnh `refresh_all_codebuddy_tokens` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 377 | cursor · Lệnh `refresh_all_cursor_tokens` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 378 | github-copilot · Lệnh `refresh_all_github_copilot_tokens` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 379 | grok · Lệnh `refresh_all_grok_accounts` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 380 | kiro · Lệnh `refresh_all_kiro_tokens` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 381 | minimaxcode · Lệnh `refresh_all_minimax_code_tokens` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 382 | qoder-cn · Lệnh `refresh_all_qoder_cn_tokens` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 383 | qoder, qoder-cn · Lệnh `refresh_all_qoder_tokens` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 384 | t3code · Lệnh `refresh_all_t3code_accounts` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 385 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `refresh_all_trae_tokens` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 386 | windsurf · Lệnh `refresh_all_windsurf_tokens` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 387 | workbuddy_ai · Lệnh `refresh_all_workbuddy_ai_tokens` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 388 | workbuddy · Lệnh `refresh_all_workbuddy_tokens` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 389 | zcode · Lệnh `refresh_all_zcode_accounts` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 390 | zed · Lệnh `refresh_all_zed_tokens` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 391 | claude, claude-cli · Lệnh `refresh_claude_quota` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 392 | codebuddy-cn · Lệnh `refresh_codebuddy_cn_token` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 393 | codebuddy · Lệnh `refresh_codebuddy_token` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 394 | cursor · Lệnh `refresh_cursor_token` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 395 | github-copilot · Lệnh `refresh_github_copilot_token` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 396 | grok · Lệnh `refresh_grok_account` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 397 | kiro · Lệnh `refresh_kiro_token` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 398 | minimaxcode · Lệnh `refresh_minimax_code_token` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 399 | qoder-cn · Lệnh `refresh_qoder_cn_token` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 400 | qoder, qoder-cn · Lệnh `refresh_qoder_token` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 401 | t3code · Lệnh `refresh_t3code_account` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 402 | t3code · Lệnh `refresh_t3code_provider_account_quota` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 403 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `refresh_trae_token` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 404 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `refresh_trae_tokens_for_platform` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 405 | windsurf · Lệnh `refresh_windsurf_token` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 406 | workbuddy_ai · Lệnh `refresh_workbuddy_ai_token` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 407 | workbuddy · Lệnh `refresh_workbuddy_token` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 408 | zcode · Lệnh `refresh_zcode_account` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 409 | zed · Lệnh `refresh_zed_token` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 410 | claude, claude-cli · Lệnh `remote_config_force_refresh` | Gọi từ `src/services/remoteConfigService.ts` | | | | ⬜ |
| 411 | claude, claude-cli · Lệnh `remote_config_get_state` | Gọi từ `src/services/remoteConfigService.ts` | | | | ⬜ |
| 412 | t3code · Lệnh `remove_t3code_provider_instance` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 413 | cursor · Lệnh `retry_cursor_failed_quotas` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 414 | minimaxcode · Lệnh `run_minimax_code_auto_checkin_now` | Gọi từ `src/services/minimaxCodeAutoCheckinService.ts` | | | | ⬜ |
| 415 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `run_trae_auto_checkin_now` | Gọi từ `src/services/traeAutoCheckinService.ts` | | | | ⬜ |
| 416 | workbuddy · Lệnh `run_workbuddy_auto_checkin_now` | Gọi từ `src/services/workbuddyAutoCheckinService.ts` | | | | ⬜ |
| 417 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `save_antigravity_ssh_sync_config` | Gọi từ `src/services/antigravitySshService.ts` | | | | ⬜ |
| 418 | claude, claude-cli, grok · Lệnh `save_cli_launch_path` | Gọi từ `src/utils/cliLaunchPath.ts` | | | | ⬜ |
| 419 | minimaxcode · Lệnh `save_minimax_code_auto_checkin_config` | Gọi từ `src/services/minimaxCodeAutoCheckinService.ts` | | | | ⬜ |
| 420 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `save_platform_proxy_config` | Gọi từ `src/components/PlatformProxySettings.tsx` | | | | ⬜ |
| 421 | claude, claude-cli, qoder · Lệnh `save_text_file` | Gọi từ `src/components/codex/ProxyScannerSection.tsx` | | | | ⬜ |
| 422 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `save_trae_auto_checkin_config` | Gọi từ `src/services/traeAutoCheckinService.ts` | | | | ⬜ |
| 423 | claude, claude-cli · Lệnh `save_tray_platform_layout` | Gọi từ `src/stores/usePlatformLayoutStore.ts` | | | | ⬜ |
| 424 | workbuddy · Lệnh `save_workbuddy_auto_checkin_config` | Gọi từ `src/services/workbuddyAutoCheckinService.ts` | | | | ⬜ |
| 425 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `scan_app_launch_targets` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 426 | claude, claude-cli, codebuddy, codebuddy-cn, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `scan_platform_launch_paths` | Gọi từ `src/utils/platformLaunchPath.ts` | | | | ⬜ |
| 427 | workbuddy · Lệnh `scan_workbuddy_log_limits` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 428 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `select_ssh_servers` | Gọi từ `src/services/sshServerService.ts` | | | | ⬜ |
| 429 | claude, claude-cli, codebuddy, codebuddy-cn, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `set_app_path` | Gọi từ `src/App.tsx` | | | | ⬜ |
| 430 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `set_ssh_server_selected` | Gọi từ `src/services/sshServerService.ts` | | | | ⬜ |
| 431 | workbuddy · Lệnh `stage_workbuddy_auto_checkin_legacy_logs` | Gọi từ `src/services/workbuddyAutoCheckinService.ts` | | | | ⬜ |
| 432 | claude, claude-cli · Lệnh `switch_claude_account` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 433 | grok · Lệnh `switch_grok_account` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 434 | t3code · Lệnh `switch_t3code_provider_instance_account` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 435 | workbuddy_ai · Lệnh `switch_workbuddy_ai_account` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 436 | codebuddy-cn · Lệnh `sync_codebuddy_cn_to_workbuddy` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 437 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `sync_current_codex_account_to_ssh_server` | Gọi từ `src/services/sshServerService.ts` | | | | ⬜ |
| 438 | codebuddy-cn · Lệnh `sync_workbuddy_to_codebuddy_cn` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 439 | t3code · Lệnh `t3code_close_all_instances` | Qua `src/services/t3codeInstanceService.ts` | | | | ⬜ |
| 440 | t3code · Lệnh `t3code_create_instance` | Qua `src/services/t3codeInstanceService.ts` | | | | ⬜ |
| 441 | t3code · Lệnh `t3code_delete_instance` | Qua `src/services/t3codeInstanceService.ts` | | | | ⬜ |
| 442 | t3code · Lệnh `t3code_get_instance_defaults` | Qua `src/services/t3codeInstanceService.ts` | | | | ⬜ |
| 443 | t3code · Lệnh `t3code_install_antigravity_runtime` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 444 | t3code · Lệnh `t3code_launch_current` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 445 | t3code · Lệnh `t3code_list_instances` | Qua `src/services/t3codeInstanceService.ts` | | | | ⬜ |
| 446 | t3code · Lệnh `t3code_open_instance_window` | Qua `src/services/t3codeInstanceService.ts` | | | | ⬜ |
| 447 | t3code · Lệnh `t3code_start_instance` | Qua `src/services/t3codeInstanceService.ts` | | | | ⬜ |
| 448 | t3code · Lệnh `t3code_stop_instance` | Qua `src/services/t3codeInstanceService.ts` | | | | ⬜ |
| 449 | t3code · Lệnh `t3code_sync_provider_launch_paths` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 450 | t3code · Lệnh `t3code_update_instance` | Qua `src/services/t3codeInstanceService.ts` | | | | ⬜ |
| 451 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `test_ssh_server_connection` | Gọi từ `src/services/sshServerService.ts` | | | | ⬜ |
| 452 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_close_all_instances` | Gọi từ `src/services/traeInstanceService.ts` | | | | ⬜ |
| 453 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_create_instance` | Gọi từ `src/services/traeInstanceService.ts` | | | | ⬜ |
| 454 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_delete_instance` | Gọi từ `src/services/traeInstanceService.ts` | | | | ⬜ |
| 455 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_get_instance_defaults` | Gọi từ `src/services/traeInstanceService.ts` | | | | ⬜ |
| 456 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_list_instances` | Gọi từ `src/services/traeInstanceService.ts` | | | | ⬜ |
| 457 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_oauth_login_cancel` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 458 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_oauth_login_complete` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 459 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_oauth_login_start` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 460 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_oauth_submit_callback_url` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 461 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_open_instance_window` | Gọi từ `src/services/traeInstanceService.ts` | | | | ⬜ |
| 462 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_start_instance` | Gọi từ `src/services/traeInstanceService.ts` | | | | ⬜ |
| 463 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_stop_instance` | Gọi từ `src/services/traeInstanceService.ts` | | | | ⬜ |
| 464 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `trae_update_instance` | Gọi từ `src/services/traeInstanceService.ts` | | | | ⬜ |
| 465 | claude, claude-cli · Lệnh `update_claude_account_note` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 466 | claude, claude-cli · Lệnh `update_claude_account_plan` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 467 | claude, claude-cli · Lệnh `update_claude_account_tags` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 468 | claude, claude-cli · Lệnh `update_claude_desktop_gateway` | Gọi từ `src/services/claudeService.ts` | | | | ⬜ |
| 469 | codebuddy · Lệnh `update_codebuddy_account_tags` | Gọi từ `src/services/codebuddyService.ts` | | | | ⬜ |
| 470 | codebuddy-cn · Lệnh `update_codebuddy_cn_account_tags` | Gọi từ `src/services/codebuddyCnService.ts` | | | | ⬜ |
| 471 | cursor · Lệnh `update_cursor_account_tags` | Gọi từ `src/services/cursorService.ts` | | | | ⬜ |
| 472 | github-copilot · Lệnh `update_github_copilot_account_tags` | Gọi từ `src/services/githubCopilotService.ts` | | | | ⬜ |
| 473 | grok · Lệnh `update_grok_account_tags` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 474 | grok · Lệnh `update_grok_account_working_dir` | Gọi từ `src/services/grokService.ts` | | | | ⬜ |
| 475 | kiro · Lệnh `update_kiro_account_tags` | Gọi từ `src/services/kiroService.ts` | | | | ⬜ |
| 476 | minimaxcode · Lệnh `update_minimax_code_account_tags` | Gọi từ `src/services/minimaxCodeService.ts` | | | | ⬜ |
| 477 | qoder, qoder-cn · Lệnh `update_qoder_account_tags` | Gọi từ `src/services/qoderService.ts` | | | | ⬜ |
| 478 | qoder-cn · Lệnh `update_qoder_cn_account_tags` | Gọi từ `src/services/qoderCnService.ts` | | | | ⬜ |
| 479 | t3code · Lệnh `update_t3code_account_tags` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 480 | t3code · Lệnh `update_t3code_native_settings` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 481 | t3code · Lệnh `update_t3code_privacy_settings` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 482 | trae, trae-cn, trae-solo, trae-solo-cn · Lệnh `update_trae_account_tags` | Gọi từ `src/services/traeService.ts` | | | | ⬜ |
| 483 | claude, claude-cli · Lệnh `update_ui_preference` | Gọi từ `src/utils/durableUiSettings.ts` | | | | ⬜ |
| 484 | windsurf · Lệnh `update_windsurf_account_tags` | Gọi từ `src/services/windsurfService.ts` | | | | ⬜ |
| 485 | workbuddy · Lệnh `update_workbuddy_account_tags` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 486 | workbuddy_ai · Lệnh `update_workbuddy_ai_account_tags` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 487 | zcode · Lệnh `update_zcode_account_tags` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 488 | zed · Lệnh `update_zed_account_tags` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 489 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Lệnh `upsert_ssh_server` | Gọi từ `src/services/sshServerService.ts` | | | | ⬜ |
| 490 | t3code · Lệnh `upsert_t3code_provider_instance` | Gọi từ `src/services/t3codeService.ts` | | | | ⬜ |
| 491 | windsurf · Lệnh `windsurf_close_all_instances` | Qua `src/services/windsurfInstanceService.ts` | | | | ⬜ |
| 492 | windsurf · Lệnh `windsurf_create_instance` | Qua `src/services/windsurfInstanceService.ts` | | | | ⬜ |
| 493 | windsurf · Lệnh `windsurf_delete_instance` | Qua `src/services/windsurfInstanceService.ts` | | | | ⬜ |
| 494 | windsurf · Lệnh `windsurf_get_instance_defaults` | Qua `src/services/windsurfInstanceService.ts` | | | | ⬜ |
| 495 | windsurf · Lệnh `windsurf_list_instances` | Qua `src/services/windsurfInstanceService.ts` | | | | ⬜ |
| 496 | windsurf · Lệnh `windsurf_open_instance_window` | Qua `src/services/windsurfInstanceService.ts` | | | | ⬜ |
| 497 | windsurf · Lệnh `windsurf_start_instance` | Qua `src/services/windsurfInstanceService.ts` | | | | ⬜ |
| 498 | windsurf · Lệnh `windsurf_stop_instance` | Qua `src/services/windsurfInstanceService.ts` | | | | ⬜ |
| 499 | windsurf · Lệnh `windsurf_update_instance` | Qua `src/services/windsurfInstanceService.ts` | | | | ⬜ |
| 500 | workbuddy_ai · Lệnh `workbuddy_ai_oauth_login_cancel` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 501 | workbuddy_ai · Lệnh `workbuddy_ai_oauth_login_complete` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 502 | workbuddy_ai · Lệnh `workbuddy_ai_oauth_login_start` | Gọi từ `src/services/workbuddyAiService.ts` | | | | ⬜ |
| 503 | workbuddy · Lệnh `workbuddy_close_all_instances` | Qua `src/services/workbuddyInstanceService.ts` | | | | ⬜ |
| 504 | workbuddy · Lệnh `workbuddy_create_instance` | Qua `src/services/workbuddyInstanceService.ts` | | | | ⬜ |
| 505 | workbuddy · Lệnh `workbuddy_delete_instance` | Qua `src/services/workbuddyInstanceService.ts` | | | | ⬜ |
| 506 | workbuddy · Lệnh `workbuddy_get_instance_defaults` | Qua `src/services/workbuddyInstanceService.ts` | | | | ⬜ |
| 507 | workbuddy · Lệnh `workbuddy_list_instances` | Qua `src/services/workbuddyInstanceService.ts` | | | | ⬜ |
| 508 | workbuddy · Lệnh `workbuddy_oauth_login_cancel` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 509 | workbuddy · Lệnh `workbuddy_oauth_login_complete` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 510 | workbuddy · Lệnh `workbuddy_oauth_login_start` | Gọi từ `src/services/workbuddyService.ts` | | | | ⬜ |
| 511 | workbuddy · Lệnh `workbuddy_open_instance_window` | Qua `src/services/workbuddyInstanceService.ts` | | | | ⬜ |
| 512 | codebuddy · Lệnh `workbuddy_rebind_workspace` | Gọi từ `src/services/codebuddySessionService.ts` | | | | ⬜ |
| 513 | workbuddy · Lệnh `workbuddy_start_instance` | Qua `src/services/workbuddyInstanceService.ts` | | | | ⬜ |
| 514 | workbuddy · Lệnh `workbuddy_stop_instance` | Qua `src/services/workbuddyInstanceService.ts` | | | | ⬜ |
| 515 | workbuddy · Lệnh `workbuddy_update_instance` | Qua `src/services/workbuddyInstanceService.ts` | | | | ⬜ |
| 516 | zcode · Lệnh `zcode_close_all_instances` | Qua `src/services/zcodeInstanceService.ts` | | | | ⬜ |
| 517 | zcode · Lệnh `zcode_create_instance` | Qua `src/services/zcodeInstanceService.ts` | | | | ⬜ |
| 518 | zcode · Lệnh `zcode_delete_instance` | Qua `src/services/zcodeInstanceService.ts` | | | | ⬜ |
| 519 | zcode · Lệnh `zcode_get_instance_defaults` | Qua `src/services/zcodeInstanceService.ts` | | | | ⬜ |
| 520 | zcode · Lệnh `zcode_list_instances` | Qua `src/services/zcodeInstanceService.ts` | | | | ⬜ |
| 521 | zcode · Lệnh `zcode_oauth_login_cancel` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 522 | zcode · Lệnh `zcode_oauth_login_complete` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 523 | zcode · Lệnh `zcode_oauth_login_start` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 524 | zcode · Lệnh `zcode_oauth_open_window` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 525 | zcode · Lệnh `zcode_oauth_submit_callback_url` | Gọi từ `src/services/zcodeService.ts` | | | | ⬜ |
| 526 | zcode · Lệnh `zcode_open_instance_window` | Qua `src/services/zcodeInstanceService.ts` | | | | ⬜ |
| 527 | zcode · Lệnh `zcode_start_instance` | Qua `src/services/zcodeInstanceService.ts` | | | | ⬜ |
| 528 | zcode · Lệnh `zcode_stop_instance` | Qua `src/services/zcodeInstanceService.ts` | | | | ⬜ |
| 529 | zcode · Lệnh `zcode_update_instance` | Qua `src/services/zcodeInstanceService.ts` | | | | ⬜ |
| 530 | zed · Lệnh `zed_focus_default_session` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 531 | zed · Lệnh `zed_get_runtime_status` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 532 | zed · Lệnh `zed_logout_current_account` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 533 | zed · Lệnh `zed_oauth_login_cancel` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 534 | zed · Lệnh `zed_oauth_login_complete` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 535 | zed · Lệnh `zed_oauth_login_peek` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 536 | zed · Lệnh `zed_oauth_login_start` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 537 | zed · Lệnh `zed_oauth_submit_callback_url` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 538 | zed · Lệnh `zed_restart_default_session` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 539 | zed · Lệnh `zed_start_default_session` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 540 | zed · Lệnh `zed_stop_default_session` | Gọi từ `src/services/zedService.ts` | | | | ⬜ |
| 541 | cursor, workbuddy_ai · Sự kiện `accounts:changed` | Nghe tại `src/App.tsx:3946` | | | | ⬜ |
| 542 | trae, trae-cn, trae-solo, trae-solo-cn · Sự kiện `accounts:current-changed` | Nghe tại `src/App.tsx:3958` | | | | ⬜ |
| 543 | workbuddy · Sự kiện `automation:codebuddy-rate-limits` | Nghe tại `src/utils/workbuddyLogLimits.ts:312` | | | | ⬜ |
| 544 | claude, claude-cli · Sự kiện `claude:desktop-login-progress` | Nghe tại `src/pages/ClaudeAccountsPage.tsx:1476` | | | | ⬜ |
| 545 | codebuddy, codebuddy-cn, qoder · Sự kiện `client-initialization-progress` | Nghe tại `src/components/ClientInitializationStatus.tsx:18` | | | | ⬜ |
| 546 | codebuddy · Sự kiện `minimax-code-auto-checkin-config-changed` | Nghe tại `src/components/codebuddy-suite/CodebuddySuiteCheckinModal.tsx:168` | | | | ⬜ |
| 547 | minimaxcode · Sự kiện `minimax-code-auto-checkin-logs-changed` | Nghe tại `src/components/codebuddy-suite/MinimaxCodeAutoCheckinConfigModal.tsx:50` | | | | ⬜ |
| 548 | claude, claude-cli, codebuddy, cursor, github-copilot, kiro, qoder, trae, trae-cn, trae-solo, trae-solo-cn, windsurf, zed · Sự kiện `platform-j2team-cookie-import-progress` | Nghe tại `src/services/platformCookieImportService.ts:184` | | | | ⬜ |
| 549 | t3code · Sự kiện `t3code-provider-binding-changed` | Nghe tại `src/components/t3code/T3codeDashboardCard.tsx:54` | | | | ⬜ |
| 550 | trae, trae-cn, trae-solo, trae-solo-cn · Sự kiện `trae-auto-checkin-accounts-changed` | Nghe tại `src/pages/TraeAccountsPage.tsx:437` | | | | ⬜ |
| 551 | trae, trae-cn, trae-solo, trae-solo-cn · Sự kiện `trae-auto-checkin-config-changed` | Nghe tại `src/components/codebuddy-suite/TraeCheckinModal.tsx:101` | | | | ⬜ |
| 552 | trae, trae-cn, trae-solo, trae-solo-cn · Sự kiện `trae-auto-checkin-logs-changed` | Nghe tại `src/components/codebuddy-suite/TraeAutoCheckinConfigModal.tsx:50` | | | | ⬜ |
| 553 | codebuddy · Sự kiện `workbuddy-auto-checkin-config-changed` | Nghe tại `src/components/codebuddy-suite/CodebuddySuiteCheckinModal.tsx:168` | | | | ⬜ |
| 554 | workbuddy · Sự kiện `workbuddy-auto-checkin-logs-changed` | Nghe tại `src/components/codebuddy-suite/WorkbuddyAutoCheckinConfigModal.tsx:51` | | | | ⬜ |
