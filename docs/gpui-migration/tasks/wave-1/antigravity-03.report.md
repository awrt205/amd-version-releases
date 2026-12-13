## Báo cáo phiếu wave-1 / antigravity-03 (03b + 03c)
Trạng thái: XONG

Tệp đã sửa/tạo:
- Tạo mới: `docs/perf/2026-12-13-idle-cpu-investigation.md`
- Cập nhật: `docs/gpui-migration/tasks/wave-1/antigravity-03.report.md`
- Không sửa bất kỳ tệp mã nguồn hay `Cargo.toml` nào.
- Tệp build & profile thô lưu ngoài repo tại `..\amd+_perf\`:
  - `..\amd+_perf\target-ci-sym\ci\amdpit-tools.exe` + `amdpit_tools.pdb` (`1,47 GB`)
  - `..\amd+_perf\win_sampler.exe`, `..\amd+_perf\pdb_linker.exe`, `..\amd+_perf\drive_close_dialog.ps1`, `..\amd+_perf\run_full_profile.ps1`, `..\amd+_perf\analyze_folded.ps1`
  - `..\amd+_perf\profile-idle-sym.clean.txt`, `profile-idle-sym.folded`, `log-idle.txt`
  - `..\amd+_perf\profile-minimized-sym.clean.txt`, `profile-minimized-sym.folded`, `log-minimized.txt`
  - `..\amd+_perf\analysis-summary.txt`

Tóm tắt thay đổi:
- Dừng bản build `--profile profiling` quá lâu theo `antigravity-03c.md` và chuyển sang build `ci` + symbol qua biến môi trường (`CARGO_TARGET_DIR=..\amd+_perf\target-ci-sym`, `CARGO_PROFILE_CI_DEBUG=line-tables-only`, `CARGO_PROFILE_CI_STRIP=none`).
- Phát hiện `src-tauri/build.rs:51,57` kiểm `PROFILE == "release"` (Cargo đặt `PROFILE=release` cho mọi profile kế thừa `release`, gồm cả `ci` và `profiling`) nên chèn `/DEBUG:NONE` làm mất `.pdb`. Đã relink riêng binary `amdpit-tools` bằng wrapper ngoài repo (`..\amd+_perf\pdb_linker.exe`, đổi `/DEBUG:NONE` → `/DEBUG:FULL`) mà không sửa mã repo để xuất đầy đủ `amdpit_tools.pdb` (`1,47 GB`).
- Vì `samply` trên Windows đòi `xperf.exe` (chưa cài) + UAC Admin (`ADMIN=False`) và `wpr.exe` cũng đòi quyền Admin, đã dùng sampler user-mode ngoài repo (`..\amd+_perf\win_sampler.exe`: `GetProcessTimes`/`GetThreadTimes`/`QueryThreadCycleTime` + `StackWalk64` + `dbghelp.dll` PDB) đo 2 kịch bản ≥ 60 giây trên dữ liệu thật `~/.amdpit`:
  - **(a) `idle` (65,00s):** lõi Rust `11,20%` một nhân (`7.281,2 ms`, `5.833` mẫu stack chủ động).
  - **(b) `minimized` (65,03s, bấm X → "Thu nhỏ vào khay"):** lõi Rust `9,85%` một nhân (`6.406,2 ms`, `8.873` mẫu stack chủ động).
- Sau khi đo xong: khôi phục cửa sổ qua `single-instance`, thoát app đo bằng bấm X → `"Thoát ứng dụng"` (`PROFILING_APP_EXITED_CLEANLY=True`, không kill), và mở lại `AMD+.exe` chính thức cho người dùng (PID `6704`).
- Tổng hợp kết quả, bảng top hàm Self/Inclusive, ánh xạ `tệp:dòng`, đối chiếu 5 điểm nghi vấn tĩnh và đề xuất sửa tối thiểu theo 4 mức Critical/High/Medium/Low vào `docs/perf/2026-12-13-idle-cpu-investigation.md`.

Lệnh đã chạy và kết quả thật:
- `cargo build --profile ci -p amdpit-tools --features tauri/custom-protocol` (với `CARGO_TARGET_DIR=..\amd+_perf\target-ci-sym`, `CARGO_PROFILE_CI_DEBUG=line-tables-only`, `CARGO_PROFILE_CI_STRIP=none`) → đạt (`Finished 'ci' profile [unoptimized + debuginfo] target(s) in 14m 57s`).
- `cargo rustc --profile ci -p amdpit-tools --bin amdpit-tools --features tauri/custom-protocol -- -C linker=...\pdb_linker.exe` → đạt (`PDB_RELINK_EXIT=0`, xuất `amdpit_tools.pdb` `1.469.968.384` bytes).
- `powershell -ExecutionPolicy Bypass -File ..\amd+_perf\run_full_profile.ps1` → đạt (exit `0`, thời lượng `3m0s`):
  - `idle`: `DONE pid=16084 elapsed=65.00s cpu=7281.2ms (11.20%) samples=5833` (`log_bytes=2110`, `14` lần `Bắt đầu liệt kê tài khoản...`).
  - Chuyển khay: `CLICKING_BUTTON=Thu nhỏ vào khay ... INVOKED_OK=True` (`wv_count: 12 -> 6`, `wv_ws_mb: 651.3 -> 88.8`).
  - `minimized`: `DONE pid=16084 elapsed=65.03s cpu=6406.2ms (9.85%) samples=8873` (`log_bytes=434`, `3` lần `Bắt đầu liệt kê tài khoản...`).
  - Thoát êm: `CLICKING_BUTTON=Thoát ứng dụng ... INVOKED_OK=True`, `PROFILING_APP_EXITED_CLEANLY=True`.
  - Mở lại app chính thức: `AMD+` PID `6704` (`C:\Users\Admin\Downloads\Plugin Antigravity\amd+\AMD+.exe`).
- Top nguồn tốn CPU chủ động (non-wait) đo được:
  1. `modules::discord_user_presence::connect` (`discord_user_presence.rs:426-466`): **35,90%** active `idle` / **50,43%** active `minimized` (`BytesMut::resize` / `memmove` + kéo `ZwRemoveIoCompletionEx` 47%–60% tổng CPU).
  2. `commands::desktop_cli::file_sha256_hex` (`desktop_cli.rs:480,819`) gọi từ `handoff_get_dashboard_state` → `mcp_bridge_installer::get_overview`: **25,87%** active `idle`.
  3. `modules::handoff_watchdog::evaluate_watchdog_cycle` (`handoff_watchdog.rs:203,922,977,1036-1046`) + `antigravity_token_usage` + `handoff_compressor`: **13,63%** active `idle` / **19,46%** active `minimized`.
  4. `modules::antigravity_ui_upgrade::spawn_settings_sync_watcher` → `archive_revision_tag` (`antigravity_ui_upgrade.rs:249,1435,1470`): **16,94%** active `minimized` (hash lại zip `const` mỗi lần `get_state` + `save_account`/`sync_all`).
  5. `modules::amd_live_telemetry::collect_snapshot` (`amd_live_telemetry.rs:215,307`): **7,55%** active `idle`.
  6. `modules::account::list_accounts` (`account.rs:65` TTL `800 ms`, `14` lần/65s idle) + `tray_menu_rebuild` (`3,62%` active minimized) + `process::is_pid_running` (`process_path_resolution.rs:2999`, bỏ qua `process_snapshot`).

Rủi ro / điểm cần Claude kiểm tra:
- **Bản đo `opt-level = 0` (`ci`)**: tỷ lệ % CPU giữa mã Rust chưa tối ưu (`sha2`, `serde_json`, `BytesMut`) với DLL Windows (`ntdll`, `VCRUNTIME140`) có thể lệch so với bản `release`, như đã ghi rõ trong `docs/perf/2026-12-13-idle-cpu-investigation.md`.
- **Phát hiện hạ tầng `src-tauri/build.rs:51,57`**: nhánh `if profile == "release"` chèn `/DEBUG:NONE` ảnh hưởng cả `--profile profiling` và `--profile ci` (đều kế thừa `release`). Ghi nhận ở mức Low để Claude cân nhắc mở phiếu nhỏ nếu muốn `--profile profiling` tự xuất `.pdb` mặc định.
- **Trạng thái repo:** chỉ tạo/cập nhật 2 tệp docs được phép (ngoài 2 tệp `src-tauri/resources/bettergravity-*` vốn đã có sẵn trong `git status` trước phiếu này).

Câu hỏi:
- Không có.
