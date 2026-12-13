## Báo cáo phiếu wave-1 / antigravity-03
Trạng thái: CHƯA XONG

Tệp đã sửa/tạo:
- Tạo mới: `docs/gpui-migration/tasks/wave-1/antigravity-03.report.md`
- Không sửa bất kỳ tệp mã nguồn nào. Chưa tạo `docs/perf/2026-12-13-idle-cpu-investigation.md` vì chưa thể chạy đo profiler thật (không ghi số đoán).

Tóm tắt thay đổi:
- Đã đọc `docs/gpui-migration/tasks/wave-1/antigravity-03.md`, `docs/perf/2026-12-13-gpui-wave0-baseline.md`, skill `gpui-bench`, và kiểm tra điều kiện môi trường đo trước khi build/chạy.
- **Lý do dừng theo quy định phiếu:** phát hiện tiến trình `AMD+.exe` của người dùng đang chạy (PID `10740`, đường dẫn `C:\Users\Admin\Downloads\Plugin Antigravity\amd+\AMD+.exe`). Vì `tauri-plugin-single-instance` trên Windows tạo mutex toàn cục theo `identifier` (`{id}-sim`, không phân biệt `AMDPIT_TOOLS_DATA_DIR`), việc chạy bản `profiling` song song sẽ bị `single-instance` chặn và chuyển tín hiệu sang cửa sổ của PID `10740`. Phiếu quy định rõ không chạy song song nếu `single-instance` chặn (dừng và báo Claude) và nghiêm cấm kill tiến trình `AMD+` của người dùng.
- Đã kiểm tra sẵn hạ tầng đo và rà tĩnh bước đầu các vòng lặp/timer ngắn trong `src-tauri/src/modules/**` để sẵn sàng đối chiếu ngay khi có mẫu profile thật:
  - Công cụ & dữ liệu sẵn sàng: `..\samply-main\Cargo.toml` có sẵn (chưa có `samply` trong `PATH`), `C:\WINDOWS\system32\wpr.exe` có sẵn, thư mục dữ liệu test `..\amd+_testdata\wave-1` có sẵn.
  - Danh sách điểm nghi vấn đã định vị từ mã nguồn (chỉ ghi nhận tĩnh, chưa có tỷ trọng % CPU thật):
    - `src-tauri/src/modules/codex_app_injection_live.rs:136` — `tokio::time::interval(Duration::from_millis(75))` (75 ms, vi phạm ngưỡng ≥ 1s của AGENT.md §5.4 nếu chạy khi nhàn rỗi).
    - `src-tauri/src/modules/codex_app_enhancements/browser_preload.rs:662` — `tokio::time::interval(Duration::from_millis(200))` (200 ms).
    - `src-tauri/src/modules/proxy_scanner.rs:1023` — `tokio::time::interval(Duration::from_millis(220))` (220 ms).
    - `src-tauri/src/modules/account.rs:91, 710` — `list_accounts()` ghi log `"Bắt đầu liệt kê tài khoản..."` mỗi lần hết `LIST_ACCOUNTS_CACHE_TTL_MS` (cần mẫu profiler xác định caller chính gây 42 lần / 6 phút khi ở khay).
    - `src-tauri/src/modules/handoff_watchdog.rs:1026-1052` — khi `watchdog_enabled == true`, chu kỳ `poll_interval_secs.clamp(5, 300)` không giãn lên 60s/180s kể cả lúc cửa sổ chính bị ẩn (`!is_main_window_visible() && !watchdog_on`), tiếp tục chạy `spawn_blocking(evaluate_watchdog_cycle)`.

Lệnh đã chạy và kết quả thật:
- `Get-Process | Where-Object { $_.ProcessName -match 'amd|amdpit' }` (kiểm tra 2 lần, trước và sau khi xong `antigravity-02`) → `AMD+` PID `10740` (`C:\Users\Admin\Downloads\Plugin Antigravity\amd+\AMD+.exe`) đang chạy; kèm 2 tiến trình `amdpit-cli` PID `7200` và `19304`.
- Kiểm tra công cụ & dữ liệu test:
  - `Get-Command samply` → chưa có trong `PATH`
  - `Test-Path '..\samply-main\Cargo.toml'` → `True`
  - `Get-Command wpr.exe` → `C:\WINDOWS\system32\wpr.exe`
  - `Test-Path '..\amd+_testdata\wave-1'` → `True`
- `git status --short` → phiếu `antigravity-03` không sửa bất kỳ tệp mã nguồn nào, chỉ tạo tệp báo cáo này.

Rủi ro / điểm cần Claude kiểm tra:
- **Bị chặn đo trực tiếp**: không thể khởi chạy bản `profiling` song song khi `AMD+.exe` (PID `10740`) của người dùng đang chạy do `tauri-plugin-single-instance`.
- **Ghi chú đường dẫn `CARGO_TARGET_DIR` khi đo lại**: `.gitignore` gốc chỉ bỏ qua `target/`, không bỏ qua `target-profiling/`. Khi chạy đo sau khi đóng `AMD+.exe`, khuyến nghị đặt `CARGO_TARGET_DIR=..\amd+_perf\target-profiling` (ngoài repo, cùng thư mục lưu profile thô `..\amd+_perf\`) để `git status --short` không phát sinh thư mục build chưa theo dõi.

Câu hỏi:
- Khi người dùng đã đóng tiến trình `AMD+.exe` (PID `10740`), Claude có muốn Antigravity chạy tiếp ngay bước build `profiling` (`CARGO_TARGET_DIR=..\amd+_perf\target-profiling`) + build `samply` (`..\samply-main`) và đo đủ 2 kịch bản ≥ 60s (`idle`, `minimized`) trên `AMDPIT_TOOLS_DATA_DIR=..\amd+_testdata\wave-1` để xuất `docs/perf/2026-12-13-idle-cpu-investigation.md` không?
