# Kế hoạch thực hiện phiếu wave-1 / antigravity-06

**Trạng thái:** CẦN DUYỆT KẾ HOẠCH (chưa sửa bất kỳ mã nguồn nào)  
**Phiếu:** `docs/gpui-migration/tasks/wave-1/antigravity-06.md`  
**Nguồn đo:** `docs/perf/2026-12-13-idle-cpu-investigation.md` (mục 5–6; triển khai các mục 1–7, bỏ qua mục 8 `build.rs`)

---

## 1. Tóm tắt kiến trúc & luồng hiện tại (AGENT.md Bước 2)

7 nguồn tốn CPU khi nhàn rỗi (`11,20%` 1-core) và khi ở khay (`9,85%` 1-core) nằm hoàn toàn ở các luồng nền / đường đọc trong `src-tauri/src/`:

1. **Discord User Gateway (`src-tauri/src/modules/discord_user_presence.rs` + `startup_warmup.rs` + `commands/antigravity_ui_upgrade.rs`):**
   - `startup_warmup.rs:51-118` tự kết nối khi plugin `"discord-rich-presence"` bật + `autoConnect == true` + có `userToken`.
   - `discord_user_presence::connect` mở WebSocket `wss://gateway.discord.gg/?v=10&encoding=json`, gửi `op: 2 Identify` với `"capabilities": 16381, "compress": false`, nhận `op: 10 Hello` → `op: 0 READY` → đẩy `op: 3 Presence Update` và duy trì `op: 1 Heartbeat`.
   - **Sự kiện gateway mà mã hiện tại thực sự dùng (đã đọc toàn bộ 608 dòng):**
     - Trước vòng lặp (`:393-406`): `op == 10` (`Hello`) → đọc `d.heartbeat_interval`.
     - Trong vòng lặp (`:464-518`):
       1. Trường `s: Option<u64>` (sequence number cho gói `op: 1` Heartbeat).
       2. `op == 1` (Heartbeat request từ server → trả `op: 1` với `seq`).
       3. `op == 9` (Invalid Session → báo lỗi và thoát).
       4. `op == 0` với `t == "READY"` (chỉ 1 lần lúc bắt tay → đọc `d.user.{id, username, global_name}`, gửi `op: 3` Presence Update, trả kết quả `ready_tx`).
     - Mọi frame `op == 0` khác (`MESSAGE_CREATE`, `TYPING_START`, `PRESENCE_UPDATE`, `PASSIVE_UPDATE_V1`, `READY_SUPPLEMENTAL`, `GUILD_MEMBER_UPDATE`, …) và `op == 11` (Heartbeat ACK) đều không dùng trường `d`, nhưng hiện vẫn đi qua `serde_json::from_str::<GatewayEnvelope>(&txt)` quét toàn bộ JSON nhiều KB/MB.
   - Ngoài ra, khi `connect()` gọi `disconnect().await` rồi tạo tác vụ mới, tác vụ cũ thoát muộn ở `:545-549` vẫn ghi đè `GATEWAY_STATE.shutdown_tx = None` và `status.connected = false` (nguy cơ biến kết nối mới thành tác vụ không ngắt được); và nếu người dùng tắt plugin `"discord-rich-presence"` trực tiếp trong Antigravity (sửa `settings.json` ngoài UI AMD+), `spawn_settings_sync_watcher` chưa ngắt Gateway.
2. **Kiểm tra SHA-256 CLI & tổng quan MCP Bridge (`src-tauri/src/commands/desktop_cli.rs` + `src-tauri/src/modules/mcp_bridge_installer.rs` + `commands/handoff_mesh.rs`):**
   - `handoff_get_dashboard_state` (`handoff_mesh.rs:69`) gọi `mcp_bridge_installer::get_overview()` (`:541`) → `desktop_cli::ensure_installed_cli_path(false)` (`:382`) → `CliPaths::matches_expected()` (`:470-488`) → `file_sha256_hex(&self.installed)` (`:814-821`) và `same_binary()` (`:824-837`).
   - Mỗi lần gọi đều mở file `amdpit-cli.exe` trên đĩa và băm SHA-256 lại toàn bộ binary, cộng thêm đọc/parse 8 tệp cấu hình JSON/TOML trong `get_overview()`, không có bất kỳ cache nào.
3. **Watchdog Handoff & Telemetry Pets dùng chung `get_conversation_detail` (`handoff_watchdog.rs` + `amd_live_telemetry.rs` + `antigravity_token_usage/mod.rs` + `scanner.rs` + `audit.rs`):**
   - `handoff_watchdog::start_watchdog` (`:1026-1052`) lặp theo `poll_interval_secs.clamp(5, 300)` (mặc định `20s`); nhánh giãn chu kỳ ở `:1037` chỉ áp dụng khi `!is_main_window_visible() && !watchdog_on`, nên khi `watchdog_enabled == true` và ở khay vẫn quét nguyên tốc độ.
   - `scan_codex_sessions` và `scan_claude_sessions` đã có cache tăng dần theo `(mtime_ms, file_len)`, nhưng `scan_antigravity_sessions` (`:178-255`, tối đa 12 phiên) và `amd_live_telemetry::collect_snapshot` (`:210-250`, tối đa 5 phiên, chu kỳ 15s/45s) đều gọi `antigravity_token_usage::get_conversation_detail(&id)` không có cache.
   - `build_conversation_detail` (`scanner.rs:1903-2016`) mỗi lần đều mở lại SQLite (`{id}.db` + `{id}.db-wal`), đọc `usage.jsonl` / `transcript.jsonl`, phân giải model từng turn và chạy `build_conversation_context_audit` (`audit.rs:326-452`).
4. **Watcher đồng bộ giao diện Antigravity (`src-tauri/src/modules/antigravity_ui_upgrade.rs`):**
   - `archive_revision_tag()` (`:245-251`) tính lại SHA-256 của 2 mảng byte `const` (`BETTERGRAVITY_PATCHER_ZIP`, `BETTERGRAVITY_COMMUNITY_ZIP`) mỗi lần `ensure_extracted_patcher` (`:554`) hoặc `ensure_builtin_catalog_extracted` (`:1140`) được gọi.
   - `spawn_settings_sync_watcher` (`:1400-1478`) khi `!is_main_window_visible()` vẫn gọi `get_state(None)` + `app_handle.emit("antigravity-ui-state-changed", &fresh)` (`:1435-1436`), và mỗi lần `ag-live-quota-bridge.json` đổi timestamp `updatedAtMs` vẫn gọi `account::save_account(&active_acc)` (`:1470`, gây mã hóa + `File::sync_all()` + xóa `LIST_ACCOUNTS_CACHE`) dù nội dung hạn mức không đổi.
5. **Bộ đệm danh sách tài khoản (`src-tauri/src/modules/account.rs`):**
   - `LIST_ACCOUNTS_CACHE_TTL_MS = 800` ms (`:65`), thấp hơn ngưỡng 1s và không gắn `data_dir` vào mục cache; kết hợp với việc `save_account` từ bridge quota liên tục xóa cache dẫn tới `list_accounts()` đọc và giải mã lại toàn bộ tài khoản 14 lần / 65s `idle`.
6. **Kiểm tra tiến trình theo PID (`src-tauri/src/modules/process_path_resolution.rs:2970-3012`):**
   - `is_pid_running(pid)` trên nhánh `#[cfg(not(target_os = "macos"))]` tạo mới `sysinfo::System::new()` và quét toàn bộ tiến trình hệ điều hành (`ProcessesToUpdate::All`) cho mỗi 1 PID.
   - Lưu ý quan trọng: `is_pid_running` còn được gọi trực tiếp trên đường **đóng/xác minh tắt tiến trình** (`process_close_lifecycle.rs:645,731,766,803,819,833,849,871,1020,2838`), vốn bắt buộc thấy trạng thái OS trực tiếp theo thời gian thực (không được dùng cache TTL 3–5s của `process_snapshot::processes()`).

---

## 2. Danh sách lỗi, rủi ro & điểm chưa tối ưu (AGENT.md Bước 3)

| # | Mức | Vị trí (`file:dòng`) | Loại vấn đề | Nguyên nhân & tác động |
|---:|---|---|---|---|
| 1 | Critical | `src-tauri/src/modules/discord_user_presence.rs:426-549`, `modules/antigravity_ui_upgrade.rs:1431-1438` | Chưa tối ưu hiệu năng + lỗi race vòng đời | Mọi frame dispatch không phải `READY` và `op: 11` đều chạy qua `serde_json::from_str::<GatewayEnvelope>` quét toàn bộ payload lớn; tác vụ cũ thoát muộn ở `:545-549` có thể ghi đè `shutdown_tx` của kết nối mới; tắt plugin từ `settings.json` ngoài app không ngắt Gateway. |
| 2 | Critical | `src-tauri/src/commands/desktop_cli.rs:470-488,814-837`, `modules/mcp_bridge_installer.rs:541-585` | Chưa tối ưu hiệu năng / I/O lặp | `handoff_get_dashboard_state` → `get_overview` đọc & băm SHA-256 lại toàn bộ `amdpit-cli.exe` + parse lại 8 tệp cấu hình MCP mỗi lần gọi (**25,9%** CPU chủ động lúc `idle`). |
| 3 | Critical | `src-tauri/src/modules/handoff_watchdog.rs:178-255,1036-1046` | Chưa tối ưu hiệu năng / vi phạm §5.4 | Khi `watchdog_enabled == true` và ẩn xuống khay, `interval_secs` không giãn; mỗi chu kỳ mở lại tối đa 12 SQLite DB + parse `transcript.jsonl` dù tệp chưa đổi (**13,6%** idle / **19,5%** minimized). |
| 4 | High | `src-tauri/src/modules/antigravity_ui_upgrade.rs:245-251,554,1140,1431-1474` | Chưa tối ưu hiệu năng / I/O + `sync_all` thừa | Băm lại SHA-256 cho 2 zip `const` mỗi lần `get_state`; dựng lại state + emit sự kiện UI khi cửa sổ đang ẩn; ghi `save_account` (`File::sync_all`) + xóa `LIST_ACCOUNTS_CACHE` mỗi khi `ag-live-quota-bridge.json` đổi `updatedAtMs` dù dữ liệu hạn mức giống hệt (**16,9%** minimized). |
| 5 | High | `src-tauri/src/modules/amd_live_telemetry.rs:210-250`, `modules/antigravity_token_usage/mod.rs:101-123,448-465` | Chưa tối ưu hiệu năng / lặp quét SQLite | `amd_live_telemetry` lặp lại `get_conversation_detail` cho 5 phiên mỗi 15s (hiện) / 45s (ẩn), trùng công việc với `handoff_watchdog` và không chia sẻ cache (**7,55%** idle). |
| 6 | Medium | `src-tauri/src/modules/account.rs:65-107,1213-1215` | Chưa tối ưu hiệu năng / TTL < 1s | `LIST_ACCOUNTS_CACHE_TTL_MS = 800` ms khiến `list_accounts()` đọc/giải mã lại toàn bộ tài khoản 14 lần / 65s `idle`; khóa cache chưa kèm `data_dir`. |
| 7 | Medium | `src-tauri/src/modules/process_path_resolution.rs:2996-3012` | Chưa tối ưu hiệu năng / vi phạm §5.4 | `is_pid_running` khởi tạo `sysinfo::System::new()` và quét toàn hệ thống (`ProcessesToUpdate::All`) cho mỗi 1 PID; không thể thay bằng `process_snapshot::processes()` (TTL 3–5s) vì `process_close_lifecycle.rs` cần trạng thái live sau khi kill. |

---

## 3. Phân tích riêng mục 1 — Bit `capabilities` của Discord Gateway & quyết định an toàn

Theo yêu cầu riêng của phiếu `antigravity-06.md`:
- **Bitmask hiện tại:** `"capabilities": 16381` = `0x3FFD` = `0b0011_1111_1111_1101` (bật các bit `0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13`; tắt bit `1`).
- **Ý nghĩa thực tế trong giao thức User Gateway Discord:** `capabilities` **không phải** `intents` đăng ký/chặn sự kiện như Bot Gateway, mà là bộ cờ định dạng & tối ưu payload nội bộ của client, gồm các bit tối ưu quan trọng:
  - `1 << 0` (`LAZY_USER_NOTES`): không đẩy sẵn `notes` trong `READY`.
  - `1 << 2` (`VERSIONED_READ_STATES`): read states có phiên bản.
  - `1 << 4` (`DEDUPE_USER_OBJECTS`): gộp `merged_presences`/`merged_members` tránh nhân bản object người dùng.
  - `1 << 5` (`PRIORITIZED_READY_PAYLOAD`): tách `READY` nhẹ khỏi `READY_SUPPLEMENTAL`.
  - `1 << 10` (`CLIENT_STATE_V2`): tối ưu cấu trúc `client_state`.
  - `1 << 11` (`PASSIVE_GUILD_UPDATE`): gộp sự kiện guild thụ động thành `PASSIVE_UPDATE_V1` thay vì đẩy lẻ từng `CHANNEL_UNREAD_UPDATE` / `VOICE_STATE_UPDATE`.
  - `1 << 13` (`DEBOUNCE_MESSAGE_REACTIONS`): gom phản ứng tin nhắn.
- **Hệ quả nếu hạ `capabilities` về `0`:** tắt các cờ trên có nguy cơ làm `READY` phình to hơn, nhận nhiều sự kiện lẻ hơn và làm thay đổi hành vi bắt tay không được Discord tài liệu hóa công khai.
- **Quyết định theo đúng chỉ dẫn phiếu:** **KHÔNG ĐỔI `"capabilities": 16381`**, giữ nguyên 100% gói `Identify` và `op: 3 Presence Update` để Rich Presence hiển thị y nguyên như cũ. Chỉ thực hiện:
  - **(b) Lọc frame sớm trước `serde_json`:** viết hàm thuần `inspect_gateway_frame_fast(txt: &str, ready_received: bool) -> FastGatewayAction`. Sau khi `ready_received == true`, chỉ quét phần header nhỏ (≤ 256 byte trước `"\"d\":"`):
    - `op == 11` (Heartbeat ACK) → `Ignore` (0 cấp phát, không gọi `serde_json`).
    - `op == 0` với `t != "READY"` → `SeqOnly(s)` (chỉ trích số nguyên `"s"` để cập nhật `seq`, bỏ qua hoàn toàn phần `"d":{...}` hàng chục KB/MB).
    - Mọi trường hợp khác (`!ready_received`, `op == 1`, `op == 9`, `"t":"READY"`, hoặc thứ tự khóa JSON khác chuẩn) → `ParseFull` (rơi về `serde_json::from_str::<GatewayEnvelope>(&txt)` y như cũ — 0% rủi ro mất `READY`/`Heartbeat`/`Invalid Session`).
  - **(c) Chặt vòng đời kết nối:** gắn `conn_id: u64` (`AtomicU64`) vào `ActiveGateway.active_id` để tác vụ cũ thoát muộn không bao giờ xóa `shutdown_tx`/`status` của kết nối mới; thêm `pub fn disconnect_sync()` non-blocking và gọi từ `antigravity_ui_upgrade::spawn_settings_sync_watcher` khi `settings.json` đổi trên đĩa làm plugin `"discord-rich-presence"` bị tắt.
- **Cách kiểm chứng:**
  - Tự động (unit tests): kiểm đủ mọi nhánh `inspect_gateway_frame_fast` (trước `READY`, `READY`, `MESSAGE_CREATE`/`PASSIVE_UPDATE_V1` payload lớn > 1 MB, `op: 11`, `op: 1`, `op: 9`, thứ tự khóa JSON đảo ngược `"d"` trước `"op"`/`"s"`) + test `active_id` không bị tác vụ cũ ghi đè.
  - Thực tế (bước nghiệm thu của Claude): chạy app thật có cấu hình Discord Presence → xác nhận trạng thái Rich Presence vẫn hiện đúng tên app/details/state/icon trên hồ sơ Discord; tắt plugin → Gateway ngắt sạch.

---

## 4. Kế hoạch sửa tối thiểu chi tiết theo tệp (AGENT.md Bước 4)

**Phạm vi cứng:** Không thêm crate mới (`Cargo.toml` giữ nguyên 100%), không đổi schema/khóa/đường dẫn dữ liệu, không đổi tên sự kiện/payload Tauri, không đụng mục 8 (`src-tauri/build.rs`), không chạm `src-tauri/src/lib.rs` (tránh xung đột với phiếu `antigravity-04`).

### 4.1 `src-tauri/src/modules/discord_user_presence.rs` (Mục 1b + 1c)
1. Thêm `static NEXT_CONN_ID: AtomicU64 = AtomicU64::new(1);` và trường `active_id: u64` vào `ActiveGateway`.
   - Khi `connect()` đăng ký kết nối mới: gán `active_id = conn_id`.
   - Trong `notify_err`, lúc cập nhật `READY`, và khối dọn dẹp cuối task (`:545-549`): chỉ sửa `GATEWAY_STATE` nếu `g.active_id == conn_id`.
2. Thêm `pub fn disconnect_sync()` (lấy và gửi `shutdown_tx` non-blocking, đặt lại trạng thái mặc định và tăng `active_id` nếu đang có kết nối; no-op nếu chưa kết nối) để luồng watcher đồng bộ gọi an toàn mà không cần tokio runtime.
3. Thêm enum `FastGatewayAction { Ignore, SeqOnly(Option<u64>), ParseFull }` và hàm thuần `inspect_gateway_frame_fast(txt: &str, ready_received: bool) -> FastGatewayAction`.
   - Dùng trong vòng `loop` (`:464-518`) với biến `let mut ready_received = false;` (đặt `true` khi nhận `READY`).
   - Giữ nguyên hoàn toàn `"capabilities": 16381`, `"compress": false`, `build_presence_payload`, `op: 3` và `op: 1`.
4. Bổ sung unit tests cho `inspect_gateway_frame_fast` và bảo vệ `active_id`.

### 4.2 `src-tauri/src/commands/desktop_cli.rs` & `src-tauri/src/modules/mcp_bridge_installer.rs` (Mục 2)
1. **`desktop_cli.rs`:**
   - Thêm cấu trúc khóa/mục cache có đủ trường:
     - `struct FileSha256CacheEntry { len: u64, mtime: SystemTime, sha256: String }` (destructure đủ trường khi đối chiếu theo AGENT.md §5.11).
     - `static FILE_SHA256_CACHE: LazyLock<Mutex<HashMap<PathBuf, FileSha256CacheEntry>>>` (giới hạn tối đa 16 mục).
   - Cập nhật `file_sha256_hex(path: &Path)`: đọc `fs::metadata(path)` lấy `(len, modified().ok())`; nếu khớp `(path, len, mtime)` trả ngay bản cached; nếu khác hoặc không có `mtime` thì băm mới và lưu cache (chỉ cache khi `mtime.is_some()`).
   - Cập nhật `same_binary(first, second)` dùng `file_sha256_hex` sau bước so sánh `len` để cả đường non-embedded cũng hưởng cache.
   - Thêm `pub(crate) fn invalidate_file_sha256_cache(path: Option<&Path>)` và gọi tại:
     - Cuối `CliPaths::install_with_progress` (sau khi ghi xong hoặc trước khi trả về, đồng thời gọi `mcp_bridge_installer::invalidate_overview_cache()`).
     - Trong `desktop_cli_uninstall` (ngay sau `fs::remove_file(&installed)`, đồng thời gọi `mcp_bridge_installer::invalidate_overview_cache()`).
   - Bổ sung unit test cho `file_sha256_hex`: cache hit khi `(path, len, mtime)` không đổi, cache miss khi nội dung/size/mtime đổi, và `invalidate_file_sha256_cache` xóa đúng mục cache.
2. **`mcp_bridge_installer.rs`:**
   - Thêm cache `MCP_OVERVIEW_CACHE` trong `get_overview()` với khóa đầy đủ:
     - `McpOverviewCacheKey { home: PathBuf, cli_path: Option<PathBuf>, cli_sig: FileStamp, server_status_sig: FileStamp, target_sigs: Vec<TargetStamp> }` (mỗi `TargetStamp` gồm `(detect_root_exists, config_sig: FileStamp, skill_is_file)` — destructure đủ trường khi so sánh).
     - TTL tối đa `30s` + đối chiếu chữ ký metadata tệp (nếu bất kỳ tệp cấu hình AI, `server_status.json`, skill hay `amdpit-cli.exe` thay đổi trên đĩa → miss ngay tức thì, không bao giờ trả dữ liệu cũ!).
   - Thêm `pub(crate) fn invalidate_overview_cache()` và gọi trong `connect_target`, `disconnect_target`, cũng như từ `desktop_cli` khi cài/gỡ CLI.
   - Bổ sung unit test: hit khi chữ ký không đổi, miss khi tệp cấu hình đổi, miss khi hết TTL hoặc gọi `invalidate_overview_cache()`.

### 4.3 `src-tauri/src/modules/antigravity_token_usage/mod.rs` (Mục 3a + Mục 5 — Cache dùng chung)
1. Thêm bộ đếm thế hệ snapshot `static SNAPSHOT_GENERATION: AtomicU64 = AtomicU64::new(1);` và trường `generation: u64` vào `SnapshotEntry` (tăng mỗi khi ghi mới `SNAPSHOT_STORE` ở `run_coordinated_scan` và `set_custom_data_dir`).
2. Thêm cache chia sẻ `CONVERSATION_DETAIL_CACHE`:
   - `FileStamp { exists: bool, len: u64, mtime_ns: u128 }` (từ `fs::metadata`).
   - `ConversationDetailCacheKey { scan_generation: u64, effective_root: PathBuf, db: FileStamp, wal: FileStamp, rpc: FileStamp, transcript: FileStamp }` (đủ cả 4 tệp mà `build_conversation_detail` và `build_conversation_context_audit` thực sự đọc, đặc biệt gồm **`.db-wal`** của SQLite WAL; `PartialEq` viết/derive kiểm tra đủ mọi trường).
   - Lưu `HashMap<String, ConversationDetailCacheEntry>` với `ConversationDetailCacheEntry { key: ConversationDetailCacheKey, last_accessed: Instant, response: Arc<ConversationDetailResponse> }`, giới hạn tối đa `32` mục (loại mục ít dùng nhất theo `last_accessed` khi đầy để giữ RAM thấp).
3. Tách hàm `pub fn get_conversation_detail_arc(conversation_id: &str) -> Result<Arc<ConversationDetailResponse>, String>`:
   - Dùng chung cache trên, trả `Arc::clone` O(1) không clone `Vec<TurnUsageRecord>`.
   - `get_conversation_detail(id)` giữ nguyên chữ ký công khai, chỉ gọi `get_conversation_detail_arc(id).map(|arc| (*arc).clone())`.
4. Xóa sạch `CONVERSATION_DETAIL_CACHE` trong `clear_in_memory_cache()`, `set_custom_data_dir()`, và khi `SNAPSHOT_STORE` được làm mới bằng `rebuild == true` (ngoài ra `scan_generation` đã tự vô hiệu hóa mọi mục thuộc snapshot cũ).
5. Bổ sung unit tests cho `CONVERSATION_DETAIL_CACHE`: hit trả cùng `Arc::ptr_eq`, miss khi `.db` / `.db-wal` / `usage.jsonl` / `transcript.jsonl` đổi, miss khi `scan_generation` tăng, xóa sạch khi `clear_in_memory_cache()`, và cắt giới hạn 32 mục không rò rỉ bộ nhớ.

### 4.4 `src-tauri/src/modules/handoff_watchdog.rs` & `src-tauri/src/modules/amd_live_telemetry.rs` (Mục 3 + Mục 5)
1. **`handoff_watchdog.rs`:**
   - Trong `scan_antigravity_sessions` (`:203`): chuyển từ `get_conversation_detail` sang `get_conversation_detail_arc` (tự động hưởng cache theo `(scan_generation, effective_root, db, db-wal, rpc, transcript)` mà không clone `turns`).
   - Tách hàm thuần `compute_watchdog_interval_secs(base_secs: u64, visible: bool, watchdog_on: bool, resource_saver: bool) -> u64` dùng tại `:1036-1045`:
     - `visible == true` → `base_secs` (giữ nguyên 100%).
     - `visible == false && watchdog_on == true` → nếu `resource_saver` thì `base_secs.max(60)`, ngược lại `base_secs.max(45)`.
     - `visible == false && watchdog_on == false` → nếu `resource_saver` thì `base_secs.max(180)`, ngược lại `base_secs.max(60)` (giữ nguyên).
   - Bổ sung unit test cho `compute_watchdog_interval_secs` phủ đủ 6 tổ hợp trạng thái.
2. **`amd_live_telemetry.rs`:**
   - Trong `collect_snapshot` (`:215`): chuyển từ `get_conversation_detail` sang `get_conversation_detail_arc` để dùng chung hoàn toàn cache hội thoại với `handoff_watchdog` và tránh clone `turns`.

### 4.5 `src-tauri/src/modules/antigravity_ui_upgrade.rs` (Mục 4a + 4b + 4c)
1. **(4a) Memoize `archive_revision_tag` cho 2 zip `const`:**
   - Thêm `PATCHER_ARCHIVE_REVISION_TAG: OnceLock<String>` và `COMMUNITY_ARCHIVE_REVISION_TAG: OnceLock<String>` kèm 2 helper `patcher_archive_revision_tag() -> &'static str`, `community_archive_revision_tag() -> &'static str`, gọi tại `:554` và `:1140`.
2. **(4b) Không dựng state / emit UI thừa khi cửa sổ đang ẩn trong `spawn_settings_sync_watcher` (`:1417-1475`):**
   - Thêm cờ cục bộ `let mut pending_ui_state_emit = false;`.
   - Khi `settings.json` hoặc `storage.json` đổi: luôn `invalidate_state_cache()`; nếu `settings.json` đổi và `"discord-rich-presence"` bị tắt → gọi `discord_user_presence::disconnect_sync()`; chỉ gọi `get_state(None)` + `app_handle.emit("antigravity-ui-state-changed", &fresh)` khi `is_main_window_visible() == true`, nếu đang ẩn thì đặt `pending_ui_state_emit = true` để tự phát 1 lần ngay khi cửa sổ hiện lại.
   - Tương tự, sự kiện thuần UI `"antigravity:token-usage-live-updated"` chỉ `emit` khi `is_main_window_visible() == true` (khi mở lại cửa sổ, `useAppPreloadStore.ts:484` đã gọi `refreshLiveSlices()`).
3. **(4c) Chặn ghi `save_account` vô ích khi quota bridge không đổi (`:1446-1473`):**
   - Viết hàm thuần `quota_content_unchanged(prev: &QuotaData, next: &QuotaData) -> bool` destructure **đủ 100% trường** của `QuotaData`, `ModelQuota`, `CreditInfo`, `QuotaSummaryGroup`, `QuotaSummaryWindow` (chỉ bỏ qua 2 timestamp làm mới `last_updated` và `quota_summary_updated_at`), so sánh **sau** bước chuẩn hóa kế thừa `credits`/`subscription_tier`/`tier_id`/`project_id`/`is_gcp_tos` (tương đương đầu ra của `update_quota`).
   - Nếu `prev` tồn tại và `quota_content_unchanged(prev, &next_quota)` là `true`: bỏ qua `account::save_account(&active_acc)` (không mã hóa, không `File::sync_all`, không xóa `LIST_ACCOUNTS_CACHE`) và bỏ qua emit `"antigravity:live-quota-bridge-updated"`.
4. Bổ sung unit tests cho `patcher_archive_revision_tag`/`community_archive_revision_tag` và `quota_content_unchanged` (đổi mỗi timestamp → `true`; đổi bất kỳ `percentage`/`reset_time`/`credits`/`subscription_tier`/`is_forbidden`/`quota_summary_groups` → `false`).

### 4.6 `src-tauri/src/modules/account.rs` (Mục 6)
1. Đổi `const LIST_ACCOUNTS_CACHE_TTL_MS: u64 = 5_000;` (từ `800` ms).
2. Bổ sung trường `data_dir: PathBuf` vào `ListAccountsCacheEntry` và đối chiếu `entry.data_dir == current_data_dir` trong `read_list_accounts_cache` (đảm bảo an toàn tuyệt đối khi đổi `AMDPIT_TOOLS_DATA_DIR`, đặc biệt trong test).
3. Gọi thêm `invalidate_list_accounts_cache()` ngay sau `modules::quota_cache::write_quota_cache(...)` ở `:1214` (các nhánh `save_account`, `save_new_account`, `save_account_index_locked`, `set_current_account_id`, `antigravity_account_recycle_bin` đều đã invalidate đầy đủ).
4. Bổ sung unit tests cho `LIST_ACCOUNTS_CACHE`: hit trong TTL `5_000 ms`, hết hạn khi quá `5_000 ms` (không dùng `sleep`, set `Instant::now() - Duration::from_millis(5_001)`), invalidate tức thì qua `invalidate_list_accounts_cache()`, và miss khi `data_dir` khác.

### 4.7 `src-tauri/src/modules/process_path_resolution.rs` (Mục 7)
1. Tách riêng nhánh `#[cfg(target_os = "windows")]` trong `is_pid_running(pid: u32) -> bool` (`:2970-3012`):
   - Dùng Win32 `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)` + `GetExitCodeProcess(handle, &mut exit_code)` + `CloseHandle(handle)` (cả hai feature `Win32_Foundation` và `Win32_System_Threading` đã bật sẵn trong `src-tauri/Cargo.toml:125`, không thêm dependency).
   - Trả `true` khi `GetExitCodeProcess` thành công và `exit_code == STILL_ACTIVE.0 as u32`; nếu `OpenProcess` lỗi `ERROR_ACCESS_DENIED` (tiến trình đặc quyền cao hơn nhưng đang tồn tại) trả `true`; mọi lỗi khác trả `false`.
   - **Lý do chọn `OpenProcess` thay vì `process_snapshot::processes()`:** `is_pid_running` là kiểm tra O(1) trực tiếp ở kernel (nhanh hơn cả khóa Mutex snapshot), đồng thời giữ **100% trạng thái live** cho các vòng lặp đóng/kill tiến trình trong `process_close_lifecycle.rs` (vốn sẽ bị trễ 3–5 giây nếu dùng snapshot TTL).
2. Trên nhánh `#[cfg(target_os = "linux")]`: thay `ProcessesToUpdate::All` bằng `ProcessesToUpdate::Some(&[Pid::from(pid as usize)])` để chỉ đọc `/proc/<pid>` của đúng 1 PID thay vì quét toàn bộ `/proc`.
3. Nhánh `#[cfg(target_os = "macos")]` giữ nguyên.
4. Bổ sung unit tests cho `is_pid_running`: `pid == 0` → `false`, `std::process::id()` → `true`, tiến trình con vừa thoát & được `wait()` → `false`.

---

## 5. Danh sách tệp dự kiến sửa & lệnh kiểm tra sau khi duyệt

**Tệp sẽ sửa (9 tệp nguồn trong `src-tauri/src/`):**
1. `src-tauri/src/modules/discord_user_presence.rs`
2. `src-tauri/src/commands/desktop_cli.rs`
3. `src-tauri/src/modules/mcp_bridge_installer.rs`
4. `src-tauri/src/modules/antigravity_token_usage/mod.rs`
5. `src-tauri/src/modules/handoff_watchdog.rs`
6. `src-tauri/src/modules/amd_live_telemetry.rs`
7. `src-tauri/src/modules/antigravity_ui_upgrade.rs`
8. `src-tauri/src/modules/account.rs`
9. `src-tauri/src/modules/process_path_resolution.rs`
*(Chính xác 9 tệp nguồn trong `src-tauri/src/`; không sửa `Cargo.toml`, không sửa `build.rs`, không sửa `lib.rs`, không sửa frontend `src/`.)*

**Lệnh kiểm tra bắt buộc sau khi được duyệt (không build `.exe`, không commit):**
1. `cargo check -p amdpit-tools`
2. `cargo test -p amdpit-core -- --test-threads=1`
3. Chạy toàn bộ unit tests mới cho từng cache & module trong `amdpit-tools --lib`:
   - `cargo test -p amdpit-tools --lib discord_user_presence`
   - `cargo test -p amdpit-tools --lib desktop_cli`
   - `cargo test -p amdpit-tools --lib mcp_bridge_installer`
   - `cargo test -p amdpit-tools --lib antigravity_token_usage`
   - `cargo test -p amdpit-tools --lib handoff_watchdog`
   - `cargo test -p amdpit-tools --lib antigravity_ui_upgrade`
   - `cargo test -p amdpit-tools --lib account::tests` (chạy nhóm test cache mới với `--test-threads=1`)
   - `cargo test -p amdpit-tools --lib is_pid_running`
4. Rà toàn bộ `git diff` và `git status --short`, ghi báo cáo vào `docs/gpui-migration/tasks/wave-1/antigravity-06.report.md`.

---

## 6. Điểm xác nhận gộp trước khi triển khai

1. **Mục 1 (Discord Presence):** giữ nguyên `"capabilities": 16381`, chỉ làm (b) lọc frame sớm trước `serde_json` + (c) sửa race `active_id` & ngắt Gateway khi `settings.json` tắt plugin — **khuyến nghị** (đảm bảo Rich Presence không đổi 100%, tránh rủi ro tăng tải khi hạ `capabilities: 0`).
2. **Mục 3b (Chu kỳ `handoff_watchdog` khi ở khay & `watchdog_enabled == true`):** giãn tối thiểu lên `45s` (bình thường) và `60s` (khi bật chế độ tiết kiệm tài nguyên) — **khuyến nghị** (nằm trong khoảng `30s–60s` của báo cáo).
3. **Mục 7 (`is_pid_running` trên Windows):** dùng Win32 `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` + `GetExitCodeProcess == STILL_ACTIVE` (O(1), luôn live cho `process_close_lifecycle.rs`) thay vì `process_snapshot::processes()` (TTL 3–5s) — **khuyến nghị**.
4. **Mục 4c (So sánh `QuotaData`):** đặt hàm `quota_content_unchanged` (destructure đủ mọi trường) nội bộ trong `antigravity_ui_upgrade.rs`, không cần thêm `PartialEq` vào `models/quota.rs` hay `crates/amdpit-core` — **khuyến nghị** để giữ phạm vi diff tối thiểu.

Chờ tín hiệu duyệt kế hoạch `antigravity-06` để bắt đầu triển khai.
