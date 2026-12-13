# Phân loại localStorage cho GPUI · wave-1 / codex-02

Nguồn là [storage-keys.json](storage-keys.json) của đợt 0. Trong 208 khóa và mẫu khóa, 85 khóa đã được nhận diện là mirror. Các bảng dưới đây liệt kê đúng 123 mục còn lại. Số thứ tự theo danh sách đã lọc `mirrored === false`.

| Nhóm | Số mục | Xử lý |
|---|---:|---|
| (a) Ưu tiên cần bổ sung | 7 | Đăng ký theo tên gốc, kiểm tra giá trị rồi gửi cùng đợt khởi tạo. |
| (b) Cache, phiên hoặc bản chuyển tiếp cũ | 95 | Giữ đường đọc hiện tại. Cài đặt đã có kho riêng dùng kho đó. |
| (c) Nhạy cảm hoặc có nguy cơ chứa bí mật | 21 | Loại khỏi đợt mirror. Không sao chép giá trị vào báo cáo. |

`mirrored` trong kiểm kê chỉ kiểm tra tên trùng với quy tắc của `durableUiSettings.ts`. Một số bản cũ ở nhóm (b) đã được chuyển sang trường khác hoặc kho riêng. Cột căn cứ ghi rõ nơi xử lý để GPUI tránh dùng bản cũ thay cho dữ liệu mới hơn.

## (a) Ưu tiên cần bổ sung

Các mục này dùng `portable: false`. `migrate_missing` chỉ điền giá trị chưa có trong `ui_preferences.json`. Chuỗi hợp lệ đi nguyên vẹn, kể cả khoảng trắng JSON. Giữ nguyên localStorage nếu khóa thiếu, giá trị sai, backend đã có dữ liệu hoặc không đọc được WebView. Đây là bước xuất một lần theo kế hoạch đợt 1.

| # | Khóa hoặc mẫu khóa | Nhóm | Căn cứ | Tệp nguồn |
|---:|---|:---:|---|---|
| 8 | `agtools.active_page` | (a) | Trang cần khôi phục khi tùy chọn khởi động là `last`. Chấp nhận 46 trang React có thể hiển thị. | `src/App.tsx`, `src/utils/longTaskMonitor.ts` |
| 10 | `agtools.antigravity.token_usage.range.v1` | (a) | Khoảng thống kê do người dùng chọn. Nhận `today`, `7d`, `30d`, `month`, `all`. | `src/services/antigravityTokenUsageService.ts` |
| 33 | `agtools.codex.launch_preview.last_instance.v1` | (a) | Ánh xạ từ thẻ tài khoản Codex hoặc `__api_service__` tới UUID phiên hoặc `__default__`. | `src/utils/codexLaunchPreviewInstancePreference.ts` |
| 42 | `agtools.gemini_desktop.launch_on_switch` | (a) | Có mở Gemini sau khi đổi tài khoản hay không. Giữ nguyên chuỗi `true` hoặc `false`. | `src/stores/useGeminiAccountStore.ts` |
| 43 | `agtools.gemini_desktop.overview.v1` | (a) | Kiểu hiển thị, sắp xếp, nhóm, bộ lọc gói và thẻ. Hỗ trợ cả trường đơn `plan`/`tag` cũ. | `src/pages/gemini/geminiAccountOverviewModel.ts` |
| 94 | `agtools.workbuddy.probe_models.v1` | (a) | Danh sách ID model được chọn để kiểm tra. Chấp nhận mảng chuỗi, kể cả `[]` khi bỏ chọn hết. | `src/components/workbuddy/WorkbuddyModelProbeModal.tsx` |
| 105 | `amd_codex_team_warning_ack_v1` | (a) | Đã xác nhận cảnh báo lần đầu của Codex Team. Chỉ chấp nhận chuỗi `1`. | `src/components/codex/team/CodexTeamMembersPanel.tsx` |

## (c) Mục nhạy cảm cần Claude rà soát

Phân loại theo dữ liệu mà khóa có thể chứa, kể cả từ phiên bản cũ. Không đọc hồ sơ thật. Không thêm quy tắc theo tiền tố tài khoản hoặc profile.

| # | Khóa hoặc mẫu khóa | Nhóm | Căn cứ | Tệp nguồn |
|---:|---|:---:|---|---|
| 3 | `agtools.2fa.query.history.v1` | (c) | Lịch sử truy vấn OTP có thể chứa thông tin xác thực. Chỉ xử lý qua luồng MFA. | `src/utils/mfaVault.ts` |
| 5 | `agtools.accounts.cache` | (c) | Bản tài khoản đời cũ có thể còn thông tin đăng nhập trước khi `toPersistedAccountSnapshot` lọc. | `src/stores/useAccountStore.ts` |
| 6 | `agtools.accounts.current` | (c) | Bản tài khoản đời cũ có thể còn thông tin đăng nhập trước khi `toPersistedAccountSnapshot` lọc. | `src/stores/useAccountStore.ts` |
| 22 | `agtools.codex.accounts.cache` | (c) | Cache tài khoản Codex có thể còn dữ liệu xác thực từ bản cũ. `toCodexAccountDisplayCache` lọc khi ghi mới. Không quét tiền tố theo profile. | `src/stores/useCodexAccountStore.ts` |
| 23 | `agtools.codex.accounts.cache${STORAGE_PROFILE_SUFFIX}` | (c) | Cache tài khoản Codex có thể còn dữ liệu xác thực từ bản cũ. `toCodexAccountDisplayCache` lọc khi ghi mới. Không quét tiền tố theo profile. | `src/stores/useCodexAccountStore.ts` |
| 24 | `agtools.codex.accounts.current` | (c) | Cache tài khoản Codex có thể còn dữ liệu xác thực từ bản cũ. `toCodexAccountDisplayCache` lọc khi ghi mới. Không quét tiền tố theo profile. | `src/stores/useCodexAccountStore.ts` |
| 25 | `agtools.codex.accounts.current${STORAGE_PROFILE_SUFFIX}` | (c) | Cache tài khoản Codex có thể còn dữ liệu xác thực từ bản cũ. `toCodexAccountDisplayCache` lọc khi ghi mới. Không quét tiền tố theo profile. | `src/stores/useCodexAccountStore.ts` |
| 54 | `agtools.mfa.vault.v1` | (c) | Kho mã bí mật MFA/2FA cũ. Chỉ để luồng vault đọc và di chuyển. | `src/utils/mfaVault.ts` |
| 55 | `agtools.mfa.vault.v2` | (c) | Kho mã bí mật MFA/2FA cũ. Chỉ để luồng vault đọc và di chuyển. | `src/utils/mfaVault.ts` |
| 56 | `agtools.mfa.vault.v3` | (c) | Kho mã bí mật MFA/2FA cũ. Chỉ để luồng vault đọc và di chuyển. | `src/utils/mfaVault.ts` |
| 79 | `agtools.two_factor_auth.history.v2` | (c) | Lịch sử truy vấn OTP có thể chứa thông tin xác thực. Chỉ xử lý qua luồng MFA. | `src/utils/mfaVault.ts` |
| 80 | `agtools.two_factor_auth.saved.v2` | (c) | Kho mã bí mật MFA/2FA cũ. Chỉ để luồng vault đọc và di chuyển. | `src/utils/mfaVault.ts` |
| 83 | `agtools.wakeup.schedule` | (c) | Lịch và tác vụ cũ có thể chứa prompt riêng, ID tài khoản. Đã có luồng `wakeup_initialize_state` riêng. | `src/services/antigravityWakeupStateService.ts` |
| 84 | `agtools.wakeup.tasks` | (c) | Lịch và tác vụ cũ có thể chứa prompt riêng, ID tài khoản. Đã có luồng `wakeup_initialize_state` riêng. | `src/services/antigravityWakeupStateService.ts` |
| 104 | `amd.studio_wallpaper_state_v1` | (c) | Bản xem trước có đường dẫn máy và URL có thể kèm thông tin truy cập. Cài đặt đã xác nhận được lưu riêng qua `onSavePluginStorage` cho `wallpaper-studio`. | `src/components/AppBackground.tsx`, `src/components/antigravity/AntigravityLangpackAndStudioSection.tsx` |
| 106 | `amd_preload_snapshot_v1` | (c) | Bản nạp sẵn cũ gộp nhiều loại dữ liệu chưa lọc. Store đang dọn khi khởi động. | `src/stores/useAppPreloadStore.ts` |
| 107 | `amd_preload_snapshot_v2` | (c) | Bản nạp sẵn cũ gộp nhiều loại dữ liệu chưa lọc. Store đang dọn khi khởi động. | `src/stores/useAppPreloadStore.ts` |
| 108 | `amd_preload_v3:agUiUpgradeState` | (c) | Trạng thái plugin có thể chứa URL hoặc cấu hình riêng. Đọc lại từ backend plugin. | `src/stores/useAppPreloadStore.ts` |
| 116 | `amd_preload_v3:networkConfig` | (c) | `NetworkConfig` có `report_token` và `global_proxy_url` có thể kèm xác thực. Không ghi vào tệp tùy chọn UI. | `src/stores/useAppPreloadStore.ts` |
| 120 | `amdpit.codex.batchImport.sessionId` | (c) | Mã tham chiếu phiên nhập tài khoản. Chỉ dùng khi tiếp tục hoặc kết thúc phiên. | `src/pages/useCodexAccountsAccessController.tsx`, `src/pages/useCodexAccountsBaseController.tsx` |
| 122 | `apikey_fun_managed_keys` | (c) | Danh sách khóa API. Đã có kho chuyên biệt `load_apikey_fun_vault` và `write_apikey_fun_vault`. | `src/services/apiKeyFunVault.ts` |

## (b) Cache, trạng thái phiên và bản chuyển tiếp

Các bản cache tài khoản và phiên có thể chứa thông tin riêng. Chúng cũng bị loại khỏi mirror. Đọc từ dịch vụ gốc khi chuyển màn hình sang GPUI.

| # | Khóa hoặc mẫu khóa | Nhóm | Căn cứ | Tệp nguồn |
|---:|---|:---:|---|---|
| 1 | `accountsSortBy` | (b) | Nguồn cũ của `agtools.antigravity.accounts_overview_filters.sort_by` và `sort_direction`. `readLegacy` đã chuyển theo từng trường. | `src/utils/durableUiSettings.ts` |
| 2 | `accountsSortDirection` | (b) | Nguồn cũ của `agtools.antigravity.accounts_overview_filters.sort_by` và `sort_direction`. `readLegacy` đã chuyển theo từng trường. | `src/utils/durableUiSettings.ts` |
| 4 | `agtools.account_groups` | (b) | Bản cũ để `seed_account_groups` bổ sung nhóm còn thiếu. Nhóm hiện do kho tài khoản quản lý. | `src/services/accountGroupService.ts` |
| 7 | `agtools.accounts.store.v1` | (b) | Snapshot hiển thị của Zustand qua `accountCacheState`. Tài khoản do backend lưu. | `src/stores/useAccountStore.ts` |
| 9 | `agtools.antigravity.accounts.custom_sort_order.v1` | (b) | Bản cũ của thứ tự tài khoản. `hydrateUserMemory` chuyển danh sách ID qua `load_user_memory` và cập nhật bằng `save_user_memory_list`. | `src/utils/userMemory.ts` |
| 11 | `agtools.antigravity_legacy.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useAntigravityLegacyInstanceStore.ts` |
| 12 | `agtools.claude.accounts.cache.v2` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useClaudeAccountStore.ts` |
| 13 | `agtools.claude.apiKeyUsage.cache.v1` | (b) | Kết quả kiểm tra hạn mức, thời điểm và lỗi theo tài khoản hoặc nhà cung cấp. Tải lại từ dịch vụ. | `src/pages/ClaudeAccountsPage.tsx` |
| 14 | `agtools.claude.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useClaudeAccountStore.ts` |
| 15 | `agtools.claude.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useClaudeInstanceStore.ts` |
| 16 | `agtools.codebuddy.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useCodebuddyAccountStore.ts` |
| 17 | `agtools.codebuddy.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useCodebuddyAccountStore.ts` |
| 18 | `agtools.codebuddy.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useCodebuddyInstanceStore.ts` |
| 19 | `agtools.codebuddycn.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useCodebuddyCnAccountStore.ts` |
| 20 | `agtools.codebuddycn.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useCodebuddyCnAccountStore.ts` |
| 21 | `agtools.codebuddycn.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useCodebuddyCnInstanceStore.ts` |
| 26 | `agtools.codex.accounts.custom_sort_order.v1` | (b) | Bản cũ của thứ tự tài khoản. `hydrateUserMemory` chuyển danh sách ID qua `load_user_memory` và cập nhật bằng `save_user_memory_list`. | `src/utils/userMemory.ts` |
| 27 | `agtools.codex.accounts.hide_relay_quota.v1` | (b) | Bản cũ được chuyển vào `codex_hide_relay_quota` của cấu hình chung qua `patch_general_config`. | `src/pages/useCodexAccountsBaseController.tsx` |
| 28 | `agtools.codex.accounts_overview_filters.active_group_id` | (b) | `readLegacy` đã dùng giá trị cũ để khởi tạo `agtools.group_tab_active.codex` nếu thiếu. | `src/utils/durableUiSettings.ts` |
| 29 | `agtools.codex.accounts_view_mode` | (b) | `readLegacy` đã khôi phục `list` hoặc `grid` vào `agtools.codex.accounts.overview_layout_mode`. | `src/utils/durableUiSettings.ts` |
| 30 | `agtools.codex.apiKeyUsage.cache.v1` | (b) | Kết quả kiểm tra hạn mức, thời điểm và lỗi theo tài khoản hoặc nhà cung cấp. Tải lại từ dịch vụ. | `src/services/codexApiKeyUsageRefreshService.ts` |
| 31 | `agtools.codex.api_service.gateway_guide.dismissed.v1` | (b) | Cờ cũ của hướng dẫn hoặc cảnh báo. `hydrateUserMemory` chuyển vào mục `dismissed` của `load_user_memory`. | `src/utils/userMemory.ts` |
| 32 | `agtools.codex.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useCodexInstanceStore.ts` |
| 34 | `agtools.codex.local_access.risk_notice.dismissed.v1` | (b) | Cờ cũ của hướng dẫn hoặc cảnh báo. `hydrateUserMemory` chuyển vào mục `dismissed` của `load_user_memory`. | `src/utils/userMemory.ts` |
| 35 | `agtools.codex.local_access.risk_notice.dismissed.v2` | (b) | Cờ cũ của hướng dẫn hoặc cảnh báo. `hydrateUserMemory` chuyển vào mục `dismissed` của `load_user_memory`. | `src/utils/userMemory.ts` |
| 36 | `agtools.codex.modelProviders.usage.cache.v1` | (b) | Kết quả kiểm tra hạn mức, thời điểm và lỗi theo tài khoản hoặc nhà cung cấp. Tải lại từ dịch vụ. | `src/components/codex/CodexModelProviderManager.tsx` |
| 37 | `agtools.cursor.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useCursorAccountStore.ts` |
| 38 | `agtools.cursor.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useCursorAccountStore.ts` |
| 39 | `agtools.cursor.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useCursorInstanceStore.ts` |
| 40 | `agtools.gemini_desktop.accounts.cache.v1` | (b) | Bản tóm tắt Gemini phục vụ hiển thị và số liệu gần nhất, do `persistCache` tạo. | `src/stores/useGeminiAccountStore.ts` |
| 41 | `agtools.gemini_desktop.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useGeminiAccountStore.ts` |
| 44 | `agtools.github_copilot.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useGitHubCopilotAccountStore.ts` |
| 45 | `agtools.github_copilot.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useGitHubCopilotAccountStore.ts` |
| 46 | `agtools.github_copilot.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useGitHubCopilotInstanceStore.ts` |
| 47 | `agtools.grok.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useGrokAccountStore.ts` |
| 48 | `agtools.grok.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useGrokAccountStore.ts` |
| 49 | `agtools.grok.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useGrokInstanceStore.ts` |
| 50 | `agtools.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useInstanceStore.ts` |
| 51 | `agtools.kiro.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useKiroAccountStore.ts` |
| 52 | `agtools.kiro.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useKiroAccountStore.ts` |
| 53 | `agtools.kiro.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useKiroInstanceStore.ts` |
| 57 | `agtools.minimaxcode.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useMinimaxCodeAccountStore.ts` |
| 58 | `agtools.minimaxcode.auto_checkin_config` | (b) | Cấu hình điểm danh cũ. `createCheckinConfigMigration` gửi một lần cho lệnh `migrate_*_auto_checkin_config` riêng của nền tảng. | `src/services/minimaxCodeAutoCheckinService.ts` |
| 59 | `agtools.minimaxcode.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useMinimaxCodeAccountStore.ts` |
| 60 | `agtools.minimaxcode.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useMinimaxCodeInstanceStore.ts` |
| 61 | `agtools.platform_layout.v1` | (b) | Bố cục đã lưu cùng tên qua `hydrateUiPreferences` và `update_ui_preference`. Tránh hai luồng ghi cạnh tranh với `_layoutUpdatedAt`. | `src/utils/uiPreferences.ts` |
| 62 | `agtools.qoder-cn.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useQoderCnAccountStore.ts` |
| 63 | `agtools.qoder-cn.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useQoderCnAccountStore.ts` |
| 64 | `agtools.qoder.accounts.cache` | (b) | Khóa cache Qoder cũ đã được thay bằng `.v2` và dọn lúc khởi tạo. | `src/stores/useQoderAccountStore.ts` |
| 65 | `agtools.qoder.accounts.cache.v2` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useQoderAccountStore.ts` |
| 66 | `agtools.qoder.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useQoderAccountStore.ts` |
| 67 | `agtools.qoder.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useQoderInstanceStore.ts` |
| 68 | `agtools.side_nav.store.v2` | (b) | Snapshot cũ. `readLegacy` tách các trường trong `SIDE_NAV_LEGACY_FIELDS` vào bốn tùy chọn hiện hành. | `src/utils/durableUiSettings.ts` |
| 69 | `agtools.t3code.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useT3codeAccountStore.ts` |
| 70 | `agtools.t3code.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useT3codeAccountStore.ts` |
| 71 | `agtools.t3code.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useT3codeInstanceStore.ts` |
| 72 | `agtools.top_right_ad_state.cache.v1` | (b) | Bản tạm của nội dung quảng bá lấy từ máy chủ. | `src/stores/useTopRightAdStore.ts` |
| 73 | `agtools.trae.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useTraeAccountStore.ts` |
| 74 | `agtools.trae.auto_checkin_config` | (b) | Cấu hình điểm danh cũ. `createCheckinConfigMigration` gửi một lần cho lệnh `migrate_*_auto_checkin_config` riêng của nền tảng. | `src/services/traeAutoCheckinService.ts` |
| 75 | `agtools.trae.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useTraeInstanceStore.ts` |
| 76 | `agtools.trae_cn.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useTraeInstanceStore.ts` |
| 77 | `agtools.trae_solo.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useTraeInstanceStore.ts` |
| 78 | `agtools.trae_solo_cn.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useTraeInstanceStore.ts` |
| 81 | `agtools.wakeup.enabled` | (b) | Cờ cũ cho `wakeup_initialize_state`. Backend quản lý trạng thái và phiên bản lịch. | `src/services/antigravityWakeupStateService.ts` |
| 82 | `agtools.wakeup.migration.force_disable_0_8_14` | (b) | Cờ điều khiển chuyển đổi một lần trong `readLegacyState`. | `src/services/antigravityWakeupStateService.ts` |
| 85 | `agtools.windsurf.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useWindsurfAccountStore.ts` |
| 86 | `agtools.windsurf.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useWindsurfAccountStore.ts` |
| 87 | `agtools.windsurf.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useWindsurfInstanceStore.ts` |
| 88 | `agtools.workbuddy.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useWorkbuddyAccountStore.ts` |
| 89 | `agtools.workbuddy.auto_checkin_config` | (b) | Cấu hình điểm danh cũ. `createCheckinConfigMigration` gửi một lần cho lệnh `migrate_*_auto_checkin_config` riêng của nền tảng. | `src/services/workbuddyAutoCheckinService.ts` |
| 90 | `agtools.workbuddy.auto_checkin_logs` | (b) | Lịch sử điểm danh cũ được chuyển qua `stage_workbuddy_auto_checkin_legacy_logs`. | `src/services/workbuddyAutoCheckinService.ts` |
| 91 | `agtools.workbuddy.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useWorkbuddyAccountStore.ts` |
| 92 | `agtools.workbuddy.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useWorkbuddyInstanceStore.ts` |
| 93 | `agtools.workbuddy.log_limit_dismissed.v1` | (b) | Ẩn cảnh báo theo danh tính, model và giờ hết hạn. `readDismissedMap` bỏ mục hết hạn khi hạn mức đặt lại. | `src/utils/workbuddyLogLimits.ts` |
| 95 | `agtools.workbuddy.probe_status.v1` | (b) | Kết quả kiểm tra và thời điểm phục hồi theo model, có thể kiểm tra lại. | `src/utils/workbuddyProbeStatus.ts` |
| 96 | `agtools.workbuddy_ai.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useWorkbuddyAiAccountStore.ts` |
| 97 | `agtools.workbuddy_ai.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useWorkbuddyAiAccountStore.ts` |
| 98 | `agtools.zcode.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useZcodeAccountStore.ts` |
| 99 | `agtools.zcode.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useZcodeAccountStore.ts` |
| 100 | `agtools.zcode.instances.cache` | (b) | Cache phiên, đường dẫn và tham số của `createInstanceStore`. | `src/stores/useZcodeInstanceStore.ts` |
| 101 | `agtools.zed.accounts.cache` | (b) | Cache hiển thị do `createProviderAccountStore` quản lý. | `src/stores/useZedAccountStore.ts` |
| 102 | `agtools.zed.current_account_id` | (b) | ID tài khoản hiện hành, thay đổi theo phiên. | `src/stores/useZedAccountStore.ts` |
| 103 | `amd.boot.theme` | (b) | Ảnh chụp màu sáng/tối của màn khởi động. `GeneralConfig.theme` lưu lựa chọn thực, kể cả `system`. | `src/utils/bootSplash.ts` |
| 109 | `amd_preload_v3:byokTokenUsage` | (b) | Số liệu sử dụng BYOK được tính lại bằng `antigravity_get_byok_token_usage`. | `src/stores/useAppPreloadStore.ts` |
| 110 | `amd_preload_v3:freeClaudeStatus` | (b) | Trạng thái dịch vụ Free Claude khi nạp trang. | `src/stores/useAppPreloadStore.ts` |
| 111 | `amd_preload_v3:generalConfig` | (b) | Bản tạm của `get_general_config`. Cấu hình chung đã có nguồn bền vững riêng. | `src/stores/useAppPreloadStore.ts` |
| 112 | `amd_preload_v3:handoffDashboard` | (b) | Trạng thái Handoff và danh sách runtime được cập nhật từ backend. | `src/stores/useAppPreloadStore.ts` |
| 113 | `amd_preload_v3:handoffRuntimes` | (b) | Trạng thái Handoff và danh sách runtime được cập nhật từ backend. | `src/stores/useAppPreloadStore.ts` |
| 114 | `amd_preload_v3:jailbreaksCatalog` | (b) | Danh mục nạp trước, có thể tải lại. | `src/stores/useAppPreloadStore.ts` |
| 115 | `amd_preload_v3:museDashboard` | (b) | Trạng thái dashboard nạp trước từ backend của công cụ. | `src/stores/useAppPreloadStore.ts` |
| 117 | `amd_preload_v3:qwenDashboard` | (b) | Trạng thái dashboard nạp trước từ backend của công cụ. | `src/stores/useAppPreloadStore.ts` |
| 118 | `amd_preload_v3:skillsByAi` | (b) | Danh mục kỹ năng nạp trước theo nền tảng. | `src/stores/useAppPreloadStore.ts` |
| 119 | `amd_preload_v3:updateSettings` | (b) | Bản tạm của tùy chọn cập nhật đã lưu ở backend. | `src/stores/useAppPreloadStore.ts` |
| 121 | `amdpit.codex.reset-expiry.v1.{id}` | (b) | Thời hạn tín dụng theo ID được nạp lại theo TTL. Không đăng ký tiền tố động. | `src/utils/codexResetCreditLoader.ts` |
| 123 | `app-language` | (b) | i18n luôn ghi `vi` lúc khởi tạo và đồng bộ. Ngôn ngữ đã có trong `GeneralConfig.language`. | `src/i18n/index.ts` |

## Giới hạn khi chuyển đổi

- Không có khóa động nhóm (a). `{id}` là cache thời hạn, còn `${STORAGE_PROFILE_SUFFIX}` thuộc các bản tài khoản Codex. Không mở rộng hai tiền tố trình duyệt sẵn có.
- Ba giá trị JSON mới được kiểm tra trước khi gửi. Từ chối toàn bộ chuỗi vượt 260.000 đơn vị UTF-16 hoặc có cấu trúc ngoài định dạng đã xác nhận, không cắt dữ liệu. Đây là ngưỡng phía giao diện theo `useAppPreloadStore.ts`, không phải giới hạn của Rust.
- Các nơi ghi trực tiếp vào localStorage chưa chuyển sang `saveDurableUiSetting`. Lần khởi tạo tiếp theo không ghi đè giá trị backend. Cần xem lại các thay đổi chỉ phát sinh trên WebView sau lần sao chép đầu trước khi chuyển hẳn sang GPUI.
