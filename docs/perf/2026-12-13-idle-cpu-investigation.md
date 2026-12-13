# Điều tra nguồn tốn CPU khi AMD+ nhàn rỗi và khi thu nhỏ vào khay (2026-12-13)

**Phiếu:** `wave-1 / antigravity-03` (`03b`, `03c`)  
**Loại:** Điều tra hiệu năng (CHỈ ĐO, KHÔNG sửa mã nguồn)  
**Ngân sách mục tiêu (AGENT.md §5.2):** CPU nhàn rỗi `< 5%` một nhân; khi thu nhỏ vào khay `< 1%` một nhân.

---

## 1. Cấu hình & điều kiện đo thực tế

- **Bản build đo:** `cargo build --profile ci -p amdpit-tools --features tauri/custom-protocol` với `CARGO_TARGET_DIR=..\amd+_perf\target-ci-sym`, `CARGO_PROFILE_CI_DEBUG=line-tables-only`, `CARGO_PROFILE_CI_STRIP=none` (không sửa `Cargo.toml` hay `src-tauri/build.rs`).
  - **Lưu ý kỹ thuật khi xuất PDB:** `src-tauri/build.rs:51,57` kiểm `PROFILE == "release"` và truyền `/DEBUG:NONE` vào MSVC `link.exe`; vì Cargo đặt `PROFILE=release` cho mọi profile kế thừa `release` (kể cả `ci` và `profiling`), lần build đầu không xuất `.pdb`. Đã relink riêng binary `amdpit-tools` qua wrapper ngoài repo (`..\amd+_perf\pdb_linker.exe`, đổi `/DEBUG:NONE` → `/DEBUG:FULL`, không sửa mã repo) để tạo `..\amd+_perf\target-ci-sym\ci\amdpit_tools.pdb` (`1,47 GB`, đầy đủ tên hàm và bảng số dòng).
- **Công cụ đo:** `samply` Windows (`..\samply-main\samply\src\windows\profiler.rs:54-58`) yêu cầu `xperf.exe` (chưa cài) + UAC Admin (`ADMIN=False`), và `wpr.exe` cũng yêu cầu quyền Admin. Do đó đã dùng sampler user-mode ngoài repo (`..\amd+_perf\win_sampler.exe`: `GetProcessTimes` + `GetThreadTimes` + `QueryThreadCycleTime` + `StackWalk64` mỗi 5 ms trên các luồng có CPU tăng + phân giải symbol `dbghelp.dll` `SymFromAddrW`/`SymGetLineFromAddrW64` với `amdpit_tools.pdb`).
- **Dữ liệu & mạng:** Chạy trên dữ liệu **thật** (`~/.amdpit`, không đặt `AMDPIT_TOOLS_DATA_DIR`, có mạng hoạt động — đúng theo `antigravity-03b.md` để không xoay vòng refresh token trên bản sao test).
- **Kịch bản đo (cùng 1 phiên tiến trình PID `16084`, làm ấm 15 giây sau khi mở để qua đợt migration `t+6s`):**
  - **(a) `idle` (65,00 giây):** cửa sổ chính mở bình thường, không thao tác.
  - **(b) `minimized` (65,03 giây):** đóng vào khay bằng hộp thoại của app (bấm X → `"Thu nhỏ vào khay"`), đợi 8 giây ổn định rồi đo.
  - Sau khi đo xong: khôi phục cửa sổ qua `single-instance`, thoát êm bằng bấm X → `"Thoát ứng dụng"` (`PROFILING_APP_EXITED_CLEANLY=True`, không kill), và mở lại `AMD+.exe` chính thức cho người dùng (PID `6704`).
- **Tệp dữ liệu thô (lưu ngoài repo):**
  - `..\amd+_perf\profile-idle-sym.clean.txt`, `..\amd+_perf\profile-idle-sym.folded`, `..\amd+_perf\log-idle.txt`
  - `..\amd+_perf\profile-minimized-sym.clean.txt`, `..\amd+_perf\profile-minimized-sym.folded`, `..\amd+_perf\log-minimized.txt`
  - `..\amd+_perf\analysis-summary.txt`
- **Giới hạn đo (ghi nhận trung thực theo `antigravity-03c.md`):**
  1. Đo trên bản `ci` **không tối ưu (`opt-level = 0`)**, nên tỷ lệ % CPU tuyệt đối của mã Rust (`sha2`, `serde_json`, `toml_edit`, `tokio` scheduler) cao hơn bản `release` (`opt-level = 3`), và tỷ trọng tương đối giữa mã Rust với DLL Windows tối ưu (`ntdll`, `VCRUNTIME140`, `sqlite3`) có thể lệch so với bản release. Tuy nhiên, phân bổ điểm nóng theo module, vòng lặp/timer và I/O thừa là chính xác.
  2. Mạng bật và có kết nối Discord User Presence đang mở trong cấu hình thật của người dùng; nếu người dùng tắt Discord Presence hoặc không cài plugin Pets/Handoff watchdog, tỷ trọng các nguồn sẽ thay đổi tương ứng.
  3. Trong kịch bản `minimized`, cửa sổ chính bị thu nhỏ/ẩn xuống khay (số tiến trình `msedgewebview2.exe` giảm `12 → 6`, Working Set WebView2 giảm `651,3 MB → 88,8 MB`, lõi Rust Working Set giảm `211,6 MB → 85,9 MB`).

---

## 2. Tổng quan số đo CPU & RAM (so với baseline Đợt 0)

| Kịch bản | Thời lượng | CPU lõi Rust (`amdpit-tools.exe`) | User / Kernel CPU | Mẫu stack chủ động | RAM lõi Rust (Priv / WS) | WebView2 (số proc / WS) | Log phát sinh (`app.log`) |
|---|---:|---:|---:|---:|---:|---:|---|
| **(a) `idle`** | 65,00 s | **11,20%** (7.281,2 ms) | 5.968,8 ms / 1.312,5 ms | 5.833 mẫu | 95,0 / 211,6 MB | 12 proc / 651,3 MB | 2.110 B (`14` lần `Bắt đầu liệt kê tài khoản...`, `1` lần Handoff auto-compress, `2` lần rebuild tray) |
| **(b) `minimized`** | 65,03 s | **9,85%** (6.406,2 ms) | 5.406,2 ms / 1.000,0 ms | 8.873 mẫu | 94,9 / 85,9 MB | 6 proc / 88,8 MB | 434 B (`3` lần `Bắt đầu liệt kê tài khoản...`, `1` lần rebuild tray) |
| *Đối chiếu baseline Đợt 0 (`idle`)* | 30,3 s | 10,26% – 16,92% | — | — | 92,3–94,6 / 207,6–211,4 MB | 6 proc / ~560 MB | — |
| *Đối chiếu baseline Đợt 0 (`minimized`)* | 30,3 s | 25,82% | — | — | 96,0 / 86,0 MB | 0 proc | ~42 lần liệt kê TK / 6 phút |

### Phân bổ theo luồng (OS `GetThreadTimes`)

| Nhóm luồng | Kịch bản (a) `idle` (65s) | Kịch bản (b) `minimized` (65s) | Ghi chú |
|---|---:|---:|---|
| `amdpit-rt` (nhóm worker Tokio + blocking pool) | **5.093,8 ms (7,84% 1-core)** | **5.578,2 ms (8,58% 1-core)** | Chiếm **70%–87%** tổng CPU của tiến trình |
| `main` (vòng lặp thông điệp Win32/tao) | 656,2 ms (1,01% 1-core) | 156,2 ms (0,24% 1-core) | Giảm mạnh khi ẩn cửa sổ |
| `amd-agui-sync-watcher` | 46,9 ms (0,07% 1-core) | **281,2 ms (0,43% 1-core)** | Tăng khi `settings/storage/bridge` thay đổi; hash lại zip `const` |
| `amd-live-telemetry` | **203,1 ms (0,31% 1-core)** | 15,6 ms (0,02% 1-core) | Chu kỳ 15s (hiện) / 45s (ẩn) |
| Các luồng khác (`EBWorkerThread`, `MojoThread`, `rayon`, `uiautomation`, shutdown listener) | ~312 ms (~0,48%) | ~375 ms (~0,58%) | Phần còn lại |

---

## 3. Bảng Top hàm theo CPU tự thân (Self) và tích lũy (Inclusive)

### 3.1 Top hàm theo CPU tự thân (Self — toàn tiến trình, gồm OS/CRT)

| # | Hàm (Self) | `idle` (% tổng / ms) | `minimized` (% tổng / ms) | Nguyên nhân thực tế |
|---:|---|---:|---:|---|
| 1 | `ntdll!ZwRemoveIoCompletionEx` ← `mio::CompletionPort::get_many` | **47,21%** (3.437,3 ms) | **59,74%** (3.827,2 ms) | Vòng lặp IOCP của Tokio thức dậy liên tục do lưu lượng WebSocket Discord Gateway không nén |
| 2 | `VCRUNTIME140!memmove` ← `bytes::BytesMut::resize` ← `tungstenite::FrameCodec::read_in` | **10,21%** (743,6 ms) | **12,23%** (783,6 ms) | 100% đến từ `discord_user_presence::connect` (`discord_user_presence.rs:451`) đọc frame WebSocket liên tục |
| 3 | `ntdll!ZwWaitForAlertByThreadId` ← `parking_lot` / `Condvar::wait` | **12,49%** (909,1 ms) | **7,19%** (460,6 ms) | Park/unpark worker Tokio & `rayon` do tác vụ nền đánh thức liên tục |
| 4 | `win32u!NtUserGetMessage` + `NtUserMessageCall` | **7,35%** (535,5 ms) | **2,75%** (175,9 ms) | Luồng `main` xử lý thông điệp cửa sổ / khay hệ thống |
| 5 | `sha2::sha256::x86::*` + `core_arch::x86::sha/_mm_*` (tổng nhóm SHA-256) | **~5,6%** (~410 ms) | **~2,4%** (~155 ms) | **Idle:** `desktop_cli::file_sha256_hex` (`desktop_cli.rs:819`) hash lại `amdpit-cli.exe`! **Minimized:** `antigravity_ui_upgrade::archive_revision_tag` (`antigravity_ui_upgrade.rs:249`) hash lại zip `const`! |
| 6 | `ntdll!NtCreateFile` / `NtReadFile` / `NtFlushBuffersFile` / `sqlite3` (`winOpen`/`winRead`) | **~3,5%** (~255 ms) | **~3,0%** (~195 ms) | Mở lại SQLite WAL + đọc JSONL trong `handoff_watchdog`, `antigravity_token_usage`, `atomic_write::File::sync_all` |

### 3.2 Top module & hàm trong `src-tauri` (chỉ tính mẫu CPU/I/O chủ động, đã loại các hàm park/wait)

*Lưu ý: trong 65s đo, mẫu chủ động (non-wait) chiếm `32,3%` ở `idle` và `27,4%` ở `minimized` (phần còn lại là chi phí park/unpark `ZwRemoveIoCompletionEx`/`WaitOnAddress` bị kéo theo trực tiếp bởi các nguồn bên dưới).*

| # | Module / Hàm `amdpit_tools_lib` | `file:dòng` | `idle` (% active / % tổng / ms) | `minimized` (% active / % tổng / ms) | Chu kỳ / Tác nhân kích hoạt |
|---:|---|---|---:|---:|---|
| 1 | `modules::discord_user_presence::connect` (`ws_stream.next()`) | `src-tauri/src/modules/discord_user_presence.rs:426-466` | **35,90%** / 11,61% (845,7 ms) | **50,43%** / 13,81% (884,5 ms) | Luồng WebSocket Discord chạy liên tục 24/7 (kể cả khi ở khay), đăng ký `"capabilities": 16381, "compress": false` nhận toàn bộ luồng sự kiện Discord |
| 2 | `commands::handoff_mesh::handoff_get_dashboard_state` → `mcp_bridge_installer::get_overview` → `desktop_cli::file_sha256_hex` | `src-tauri/src/commands/handoff_mesh.rs:69`, `modules/mcp_bridge_installer.rs:544`, `commands/desktop_cli.rs:382,480,819` | **25,87%** / 8,37% (609,2 ms) | 0,00% | UI trang Handoff gọi định kỳ khi cửa sổ mở; mỗi lần đọc và tính SHA-256 toàn bộ file `amdpit-cli.exe` trên đĩa |
| 3 | `modules::handoff_watchdog::evaluate_watchdog_cycle` → `scan_antigravity_sessions` → `antigravity_token_usage::get_conversation_detail` + `handoff_compressor::create_and_persist_snapshot` | `src-tauri/src/modules/handoff_watchdog.rs:203,888,922,977,1036-1046`, `antigravity_token_usage/scanner.rs:1710,1939,2001`, `audit.rs:358,419`, `handoff_compressor.rs:354,583,760,765`, `process_timeout.rs:90` | **13,63%** / 4,41% (321,1 ms) | **19,46%** / 5,33% (341,4 ms) | Chu kỳ `poll_interval_secs.clamp(5, 300)`; khi `watchdog_enabled == true`, **không giãn chu kỳ** dù cửa sổ đã ẩn vào khay; đọc SQLite full turns + parse JSON + gọi `git` qua `process_timeout` (`sleep` poll) |
| 4 | `modules::antigravity_ui_upgrade::spawn_settings_sync_watcher` → `get_state` → `archive_revision_tag` / `sha256_bytes` + `account::save_account` | `src-tauri/src/modules/antigravity_ui_upgrade.rs:61,245-251,1140,1418-1474,1786,2321`, `modules/atomic_write.rs:214` | **0,86%** / 0,28% (20,3 ms) | **16,94%** / 4,64% (297,0 ms) | Chu kỳ `2,5s` (hiện) / `10s` (ẩn); khi file đổi, gọi `get_state()` tính lại SHA-256 cho `const BETTERGRAVITY_*_ZIP` (không đổi ở runtime!) và ghi `save_account` + `File::sync_all()` |
| 5 | `modules::amd_live_telemetry::spawn_telemetry_publisher` → `collect_snapshot` → `get_conversation_detail` | `src-tauri/src/modules/amd_live_telemetry.rs:215,307,330-331`, `antigravity_token_usage/models.rs:301` | **7,55%** / 2,44% (177,9 ms) | **~0,25%** (~15,6 ms) | Chu kỳ `15s` (hiện) / `45s` (ẩn) khi cài plugin Pets; lặp lại quét SQLite hội thoại giống `handoff_watchdog` |
| 6 | `modules::account::list_accounts` / `save_account` + `secure_account_storage` + `account_file_crypto` + `tray::rebuild_tray_menu_now` | `src-tauri/src/modules/account.rs:65,454,695-710`, `crates/amdpit-core/src/modules/account_file_crypto.rs:91,155`, `modules/tray_menu_rebuild.rs:44,130` | **3,14%** / 1,02% (74,0 ms) | **6,33%** / 1,73% (111,0 ms) + Tray **3,62%** (63,5 ms) | `LIST_ACCOUNTS_CACHE_TTL_MS = 800` ms (< 1 giây!) + bị xóa cache mỗi lần `save_account` → kích hoạt `14` lần đọc lại toàn bộ tài khoản trong 65s idle và `3` lần trong 65s minimized |
| 7 | `modules::account_usage_attribution::sample` → `collect_antigravity_legacy_process_entries_from_powershell` + `process::is_pid_running` | `src-tauri/src/modules/account_usage_attribution.rs:125`, `modules/process_detection_matching.rs:878,993,1584`, `modules/process_path_resolution.rs:2998-3005` | < 0,5% | **1,10%** / 0,30% (19,2 ms) + tạo tiến trình con PowerShell ngoài PID này | Gọi `sysinfo::System::new().refresh_processes_specifics(All)` trực tiếp (bỏ qua `process_snapshot::processes()`!) và chạy `powershell` qua `process_timeout.rs:90` |

---

## 4. Đối chiếu với 5 điểm nghi vấn tĩnh trong `antigravity-03.report.md`

| # | Điểm nghi vấn tĩnh trước đó | Kết quả đo PDB thực tế | Kết luận |
|---:|---|---|---|
| 1 | `codex_app_injection_live.rs:136` (`75 ms`) | **0% mẫu** ở cả `idle` và `minimized` | Không kích hoạt khi không gắn phiên Codex App live (vẫn nên lưu ý khi có Codex App chạy) |
| 2 | `codex_app_enhancements/browser_preload.rs:662` (`200 ms`) | **0% mẫu** ở cả `idle` và `minimized` | Không chạy lúc nhàn rỗi |
| 3 | `proxy_scanner.rs:1023` (`220 ms`) | **0% mẫu** ở cả `idle` và `minimized` | Chỉ chạy khi người dùng chủ động quét proxy |
| 4 | `account.rs:65,91,710` (`LIST_ACCOUNTS_CACHE_TTL_MS = 800 ms`, `"Bắt đầu liệt kê tài khoản..."`) | **Xác nhận có thật:** `14` lần / 65s `idle` (~4,6s/lần), `3` lần / 65s `minimized`; cộng thêm `account_file_crypto` + `tray_menu_rebuild` | TTL `800 ms` quá ngắn (vi phạm tinh thần ≥ 1s) và bị invalidate mỗi lần `ag-live-quota-bridge.json` chạm `save_account` |
| 5 | `handoff_watchdog.rs:1026-1052` | **Xác nhận có thật (Top #3):** `13,63%` active idle / `19,46%` active minimized | Đúng nguyên nhân nhánh `!is_main_window_visible() && !watchdog_on` bỏ qua việc giãn chu kỳ khi `watchdog_enabled == true` |

**3 nguyên nhân lớn nhất chỉ lộ ra nhờ đo PDB thật (rào quét tĩnh trước đó không thấy):**
1. **`discord_user_presence.rs:426-466`** (`35,9%` active idle / `50,4%` active minimized + kéo `ZwRemoveIoCompletionEx` 47%–60%).
2. **`desktop_cli::file_sha256_hex`** bị gọi lặp từ `handoff_get_dashboard_state` → `mcp_bridge_installer::get_overview` (`25,9%` active idle).
3. **`antigravity_ui_upgrade::archive_revision_tag`** hash lại zip `const` mỗi lần `spawn_settings_sync_watcher` gọi `get_state` (`16,9%` active minimized) + **`amd_live_telemetry`** (`7,55%` active idle).

---

## 5. Vòng lặp / TTL dưới 1 giây và vi phạm AGENT.md §5.4 phát hiện được

1. `src-tauri/src/modules/account.rs:65` — `const LIST_ACCOUNTS_CACHE_TTL_MS: u64 = 800;` (cache hết hạn sau 0,8 giây → đọc/giải mã lại hàng chục tệp tài khoản trên đĩa 14 lần / 65s khi nhàn rỗi).
2. `src-tauri/src/modules/process_path_resolution.rs:2998-3005` — `process::is_pid_running()` khởi tạo `sysinfo::System::new()` và quét toàn bộ tiến trình (`NtQuerySystemInformation`) thay vì dùng bộ đệm dùng chung `modules::process_snapshot::processes()` (vi phạm trực tiếp AGENT.md §5.4).
3. `src-tauri/src/modules/process_timeout.rs:90` — vòng lặp chờ tiến trình con (`git` từ `handoff_compressor`, `powershell` từ `process_detection_matching`) dùng `std::thread::sleep` ngắn lặp liên tục.
4. `src-tauri/src/modules/handoff_watchdog.rs:1036-1046` — khi `watchdog_enabled == true` và cửa sổ bị ẩn vào khay, không giãn chu kỳ thăm dò.

---

## 6. Đề xuất sửa tối thiểu theo mức độ ưu tiên (AGENT.md Bước 3 — để triển khai ở phiếu sau)

### Critical
1. **`src-tauri/src/modules/discord_user_presence.rs:426-466` — Chặn luồng sự kiện thừa từ Discord Gateway**
   - **Nguyên nhân & tác động:** Gửi `"capabilities": 16381, "compress": false` khiến Discord đẩy liên tục toàn bộ sự kiện guild/tin nhắn/presence không nén về WebSocket của AMD+ 24/7 (kể cả khi thu nhỏ vào khay), làm `BytesMut::resize` (`memmove`) chiếm **35,9%–50,4%** mẫu CPU chủ động và kéo `ZwRemoveIoCompletionEx` lên **47%–60%** tổng CPU tiến trình.
   - **Đề xuất sửa tối thiểu:** (a) Hạ `"capabilities"` xuống mức tối thiểu cho Rich Presence (`0` hoặc chỉ bit cần thiết để không nhận luồng dispatch guild); (b) kiểm tra nhanh chuỗi trước khi gọi `serde_json::from_str::<GatewayEnvelope>` (bỏ qua ngay các frame `op: 0` không phải `"READY"` nếu chỉ dùng cho presence); (c) chỉ giữ kết nối khi người dùng thực sự bật tính năng Discord Presence, tránh reconnect/đọc thừa.

2. **`src-tauri/src/commands/desktop_cli.rs:470-488,819` & `src-tauri/src/modules/mcp_bridge_installer.rs:541-548` — Cache kết quả `file_sha256_hex` theo `(path, len, mtime)`**
   - **Nguyên nhân & tác động:** Mỗi lần `handoff_get_dashboard_state` được gọi khi nhàn rỗi, `mcp_bridge_installer::get_overview` gọi `ensure_installed_cli_path(false)` → `CliPaths::matches_expected()` → `file_sha256_hex(&self.installed)`, đọc và hash lại toàn bộ `amdpit-cli.exe` trên đĩa (**25,9%** CPU chủ động lúc `idle`).
   - **Đề xuất sửa tối thiểu:** Lưu cache `(PathBuf, u64 /*len*/, SystemTime /*mtime*/) -> String /*sha256*/` trong `desktop_cli.rs` (và/hoặc cache `get_overview` TTL 30s, xóa cache khi cài/gỡ CLI). Giữ nguyên hành vi 100%, bỏ toàn bộ I/O + SHA-256 lặp lại.

3. **`src-tauri/src/modules/handoff_watchdog.rs:179,203,922,977,1036-1046` — Bỏ qua phiên chưa đổi `(mtime, size)` & giãn chu kỳ khi ở khay**
   - **Nguyên nhân & tác động:** Khi `watchdog_enabled == true`, vòng lặp không giãn chu kỳ lúc ẩn cửa sổ, liên tục mở lại SQLite (`extract_from_sqlite_db_full_turns`), parse JSON (`build_conversation_context_audit`) và gọi `git` qua `process_timeout` (**13,6%** active idle / **19,5%** active minimized).
   - **Đề xuất sửa tối thiểu:** (a) Ghi nhớ `(mtime, len)` của nguồn phiên (SQLite/JSONL) và bỏ qua `get_conversation_detail` + `create_and_persist_snapshot` nếu tệp chưa đổi; (b) giãn `interval_secs` tối thiểu `30s–60s` khi `!is_main_window_visible()` kể cả khi `watchdog_on == true`.

### High
4. **`src-tauri/src/modules/antigravity_ui_upgrade.rs:245-251,1418-1474` — Memoize `archive_revision_tag` và tránh ghi/dựng state thừa khi ẩn cửa sổ**
   - **Nguyên nhân & tác động:** `archive_revision_tag()` tính lại SHA-256 cho 2 mảng byte `const` (`BETTERGRAVITY_PATCHER_ZIP`, `BETTERGRAVITY_COMMUNITY_ZIP`) mỗi lần `get_state()` chạy; kết hợp với `spawn_settings_sync_watcher` gọi `get_state` + `save_account` (`File::sync_all`) khi ẩn cửa sổ chiếm **16,9%** CPU chủ động lúc `minimized`.
   - **Đề xuất sửa tối thiểu:** (a) Cache `archive_revision_tag` cho 2 zip `const` bằng `OnceLock<String>`; (b) khi `!is_main_window_visible()`, chỉ đánh dấu `invalidate_state_cache()` mà không gọi `get_state(None)` + `emit`; (c) chỉ gọi `account::save_account` tại dòng 1470 nếu `live_quota` thực sự thay đổi so với `active_acc.quota`.

5. **`src-tauri/src/modules/amd_live_telemetry.rs:215,307,330` & `antigravity_token_usage/mod.rs:460` — Dùng chung cache hội thoại**
   - **Nguyên nhân & tác động:** `amd-live-telemetry` (chu kỳ 15s khi mở) gọi lặp `get_conversation_detail` (quét SQLite + `format_model_display_name`), trùng việc với `handoff_watchdog` (**7,55%** CPU chủ động lúc `idle`).
   - **Đề xuất sửa tối thiểu:** Cache kết quả `get_conversation_detail(id)` theo `(db_mtime, db_len)` dùng chung giữa `handoff_watchdog` và `amd_live_telemetry`.

### Medium
6. **`src-tauri/src/modules/account.rs:65` — Nâng `LIST_ACCOUNTS_CACHE_TTL_MS` và giảm invalidate thừa**
   - **Nguyên nhân & tác động:** `LIST_ACCOUNTS_CACHE_TTL_MS = 800` ms khiến `list_accounts()` đọc đĩa + giải mã lại toàn bộ tài khoản `14` lần trong 65s `idle` và `3` lần trong 65s `minimized`.
   - **Đề xuất sửa tối thiểu:** Nâng `LIST_ACCOUNTS_CACHE_TTL_MS` lên `5_000` ms (vẫn invalidate ngay khi ghi/xóa/chuyển tài khoản), kết hợp mục #4c tránh gọi `save_account` vô ích khi quota không đổi.

7. **`src-tauri/src/modules/process_path_resolution.rs:2998-3005` — Chuyển `is_pid_running` sang `process_snapshot::processes()` (hoặc `OpenProcess` trực tiếp)**
   - **Nguyên nhân & tác động:** Mỗi lần kiểm tra 1 PID chạy hay không lại khởi tạo `sysinfo::System::new()` và quét toàn bộ tiến trình Windows (`NtQuerySystemInformation`), vi phạm AGENT.md §5.4.
   - **Đề xuất sửa tối thiểu:** Trên Windows tra trực tiếp `modules::process_snapshot::processes()` (hoặc kiểm tra `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` + `GetExitCodeProcess == STILL_ACTIVE` tốn O(1) thay vì quét toàn hệ thống).

### Low
8. **`src-tauri/build.rs:51,57` — Không gắn `/DEBUG:NONE` cho profile `profiling`**
   - **Nguyên nhân & tác động:** Hiện `build.rs` chỉ kiểm `PROFILE == "release"`, khiến `--profile profiling` (kế thừa `release`) cũng bị gắn `/DEBUG:NONE` và mất PDB.
   - **Đề xuất sửa tối thiểu (nếu cần ở phiếu hạ tầng sau):** Chỉ gắn `/DEBUG:NONE` khi không có biến môi trường/flag profiling hoặc giữ `strip = "none"` hoạt động đúng cho `profiling`.
