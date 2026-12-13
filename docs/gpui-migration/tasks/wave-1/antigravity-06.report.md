## Báo cáo phiếu wave-1 / antigravity-06
Trạng thái: XONG

Tệp đã sửa/tạo:
- `src-tauri/src/modules/discord_user_presence.rs`
- `src-tauri/src/commands/desktop_cli.rs`
- `src-tauri/src/modules/mcp_bridge_installer.rs`
- `src-tauri/src/modules/antigravity_token_usage/mod.rs`
- `src-tauri/src/modules/handoff_watchdog.rs`
- `src-tauri/src/modules/amd_live_telemetry.rs`
- `src-tauri/src/modules/antigravity_ui_upgrade.rs`
- `src-tauri/src/modules/account.rs`
- `src-tauri/src/modules/process_path_resolution.rs`
- Tạo mới: `docs/gpui-migration/tasks/wave-1/antigravity-06.plan.md`, `docs/gpui-migration/tasks/wave-1/antigravity-06.report.md`

Tóm tắt thay đổi:
- **Mục 1 (`discord_user_presence.rs`, `antigravity_ui_upgrade.rs`):** Giữ nguyên `"capabilities": 16381` và gói `Identify` / `op: 3` để Rich Presence hiển thị y nguyên 100%. Bổ sung lọc frame sớm `inspect_gateway_frame_fast` sau khi nhận `READY` để bỏ qua `serde_json::from_str::<GatewayEnvelope>` trên các frame `op: 11` (Heartbeat ACK) và mọi `op: 0` khác `READY` (chỉ trích `s` từ phần đầu ≤ 256 byte, fallback đầy đủ nếu gặp `op: 1`/`op: 9`/`READY`/khóa đảo thứ tự). Gắn thế hệ `active_id` (`AtomicU64`) trong `ActiveGateway` để tác vụ cũ thoát muộn không ghi đè `shutdown_tx` của kết nối mới, thêm `disconnect_sync()` non-blocking và gọi khi `spawn_settings_sync_watcher` phát hiện `settings.json` tắt plugin `"discord-rich-presence"`.
- **Mục 2 (`desktop_cli.rs`, `mcp_bridge_installer.rs`):** Thêm `FILE_SHA256_CACHE` khóa theo `(path, len, mtime)` (tối đa 16 mục) cho `file_sha256_hex` và dùng lại trong `same_binary`; thêm `MCP_OVERVIEW_CACHE` trong `get_overview()` khóa đủ trường `(home, cli_path, cli_sig, server_status_sig, target_sigs)` kèm TTL 30s. Gọi `invalidate_file_sha256_cache` + `invalidate_overview_cache` tại các đường cài/gỡ CLI (`install_with_progress`, `desktop_cli_uninstall`) và `connect_target`/`disconnect_target`.
- **Mục 3 & Mục 5 (`antigravity_token_usage/mod.rs`, `handoff_watchdog.rs`, `amd_live_telemetry.rs`):** Thêm cache dùng chung `CONVERSATION_DETAIL_CACHE` (tối đa 32 mục, loại mục ít dùng nhất) lưu `Arc<ConversationDetailResponse>` với khóa đủ trường `(scan_generation, effective_root, .db, .db-wal, usage.jsonl, transcript.jsonl)` và xóa sạch khi `clear_in_memory_cache`, `set_custom_data_dir`, hoặc `rebuild == true`. Cung cấp `get_conversation_detail_arc` không clone `turns` cho cả `handoff_watchdog::scan_antigravity_sessions` và `amd_live_telemetry::collect_snapshot` (giữ nguyên chữ ký công khai `get_conversation_detail`). Trong `handoff_watchdog::start_watchdog`, giãn chu kỳ khi cửa sổ ẩn kể cả lúc `watchdog_enabled == true` qua `compute_watchdog_interval_secs` (`>= 45s` bình thường, `>= 60s` khi bật tiết kiệm tài nguyên).
- **Mục 4 (`antigravity_ui_upgrade.rs`):** Memoize `archive_revision_tag` cho 2 zip `const` (`BETTERGRAVITY_PATCHER_ZIP`, `BETTERGRAVITY_COMMUNITY_ZIP`) bằng `OnceLock<String>`. Trong `spawn_settings_sync_watcher`, khi cửa sổ ẩn chỉ `invalidate_state_cache()` + đặt cờ `pending_ui_state_emit` chờ hiện lại thay vì dựng `get_state(None)` + `emit`; bỏ `emit` sự kiện thuần UI `antigravity:token-usage-live-updated` khi ẩn. Thêm `quota_content_unchanged` destructure đủ 100% trường của `QuotaData`/`ModelQuota`/`CreditInfo`/`QuotaSummaryGroup`/`QuotaSummaryWindow` (bỏ qua 2 timestamp `last_updated`, `quota_summary_updated_at`) để không gọi `account::save_account` (`File::sync_all` + xóa `LIST_ACCOUNTS_CACHE`) khi hạn mức bridge không đổi.
- **Mục 6 (`account.rs`):** Nâng `LIST_ACCOUNTS_CACHE_TTL_MS` từ `800` → `5_000` ms, thêm `data_dir: PathBuf` vào `ListAccountsCacheEntry`, và gọi thêm `invalidate_list_accounts_cache()` ngay sau `write_quota_cache`.
- **Mục 7 (`process_path_resolution.rs`):** Đổi `is_pid_running` trên Windows sang Win32 `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` + `GetExitCodeProcess == STILL_ACTIVE` (trả `true` khi `ERROR_ACCESS_DENIED`) — kiểm tra O(1) trực tiếp ở kernel, bỏ quét toàn hệ thống `sysinfo::System::new()` mà vẫn giữ trạng thái live tức thời cho `process_close_lifecycle.rs`. Trên Linux chuyển `ProcessesToUpdate::All` sang `ProcessesToUpdate::Some(&[target_pid])`.
- Không sửa `Cargo.toml`, `src-tauri/build.rs` (bỏ qua mục 8 theo phiếu), `src-tauri/src/lib.rs`, hay frontend `src/`.

Lệnh đã chạy và kết quả thật:
- `cargo check -p amdpit-tools` → đạt (`Finished 'dev' profile [unoptimized + debuginfo] target(s) in 2m 37s`; 0 lỗi, 0 cảnh báo mới ở 9 tệp sửa).
- `cargo test -p amdpit-core -- --test-threads=1` → đạt (`test result: ok. 78 passed; 0 failed; 0 ignored`).
- `cargo test -p amdpit-tools --lib -- --test-threads=1 discord_user_presence::tests file_sha256_cache_hits mcp_bridge_installer::tests detail_cache_tests handoff_watchdog::tests ui_upgrade_perf_tests list_accounts_cache_tests is_pid_running_tests` → biên dịch đạt (`Finished 'test' profile [unoptimized + debuginfo] target(s)`), binary test ban đầu thoát `0xc0000139 (STATUS_ENTRYPOINT_NOT_FOUND)` do `tauri-plugin-dialog` cần manifest SxS `Microsoft.Windows.Common-Controls` v6 (Cargo chỉ nhúng manifest vào app bin, không nhúng vào lib test harness). Chạy trực tiếp chính binary vừa biên dịch với tệp `.exe.manifest` tạm (UTF-8 không BOM, đã xóa ngay sau khi chạy) trong `target/debug/build/.../out/` → đạt **18/18 test**:
  - `test result: ok. 18 passed; 0 failed; 0 ignored; 0 measured; 370 filtered out; finished in 0.77s`
  - Gồm đủ unit test cho từng cache/hàm mới: `file_sha256_cache_hits_on_unchanged_and_misses_on_change_or_invalidate`, `overview_cache_respects_file_stamp_ttl_and_invalidate`, `detail_cache_hits_unchanged_and_misses_on_db_wal_transcript_gen_or_clear`, `detail_cache_evicts_oldest_when_exceeding_capacity`, `watchdog_interval_stretches_when_hidden_even_with_watchdog_enabled`, `memoized_archive_revision_tags_match_fresh_computation`, `quota_content_unchanged_ignores_timestamps_and_detects_semantic_changes`, `list_accounts_cache_hits_expires_invalidates_and_isolates_data_dir`, `fast_gateway_filter_handles_ready_non_ready_ack_and_control_ops`, `disconnect_sync_invalidates_active_generation_and_signals_shutdown`, `reports_zero_false_current_true_and_exited_child_false`.
- `git status --short` & `git diff --stat` → chỉ 9 tệp nguồn trong `src-tauri/src/` + 2 tệp báo cáo/kế hoạch; không build `.exe`, không commit.

Rủi ro / điểm cần Claude kiểm tra:
- **Mục 1 (Discord Gateway):** Giữ nguyên `"capabilities": 16381` bảo toàn 100% hành vi Rich Presence và cắt toàn bộ chi phí `serde_json` trên luồng dispatch sau `READY`; tuy nhiên lượng khung WebSocket/TLS và `BytesMut::resize` từ phía server Discord vẫn phụ thuộc số server tài khoản tham gia. Khi Claude chạy bản build thật và đo bằng `scripts/perf-baseline.ps1`, cần kiểm tra đồng thời (a) Rich Presence hiển thị đúng trên Discord và (b) mức giảm CPU thực tế ở kịch bản `idle` và `minimized`.
- **Chạy `cargo test -p amdpit-tools --lib` trên Windows:** Binary lib test thiếu manifest `Common-Controls v6` nên `cargo test` trực tiếp gặp `0xc0000139`; cần manifest SxS tạm cạnh binary test trong `target/` khi chạy test đơn vị của `amdpit-tools` (đã xác nhận 18/18 đạt).

Câu hỏi:
- Không có.
