# Báo cáo hoàn thành Đợt 0–3 — Chuyển AMD+ sang Rust + GPUI

**Thời gian:** 2026-12-13 19:50 → 2026-12-14 05:10  **Phạm vi:** Đợt 0–3 (người dùng chốt; Đợt 4–11 xem `KE_HOACH_CON_LAI_DOT_4_11.md`)
**Cách làm:** Claude điều phối và nghiệm thu; Antigravity viết code chính; Codex (ChatGPT) làm UI component đầu Đợt 3, sau đó chỉ rà soát/kiểm thử, dừng lúc ~01:35 vì sắp hết hạn mức.
**Lịch sử:** 51 commit trên nhánh `main` (git cục bộ, chưa push), từ `77adfa5` (baseline) đến `fafac62`. Tag mốc: `gpui-wave-0-start`, `gpui-wave-1-start`.

---

## 1. Kết quả chính

| Hạng mục | Trước | Sau | Ghi chú |
|---|---|---|---|
| CPU lõi Rust khi app ở khay | 25,8% một nhân | **4,25%** | Giảm ~6 lần (`docs/perf/2026-12-14-gpui-wave1-cpu-fix.md`) |
| CPU lõi Rust khi mở cửa sổ | 10–17% | ~11,5% | Chưa giảm — xem mục 5 |
| RAM app cũ (Tauri + WebView2) | ~420–457 MB | ~421 MB | Không đổi (giao diện vẫn React) |
| RAM app GPUI mới `amdpit-desktop` | — | **~130 MB** riêng / 202 MB WS | Nhẹ hơn ~3,3 lần so với app cũ |
| CPU app GPUI nhàn rỗi | — | ~10% (UI ~1,7%, dịch vụ nền ~7–8%) | Phần lớn là dịch vụ nền dùng chung |
| Lỗi bấm X không hiện hộp "Đóng cửa sổ" | Có | **Đã sửa** | Đã thử trên app thật |

## 2. Việc đã làm theo đợt

### Đợt 0 — Chuẩn bị
- `git init` cục bộ, commit baseline; script `scripts/gpui-migration/backup-wave.ps1`, `restore-wave.ps1`, `diff-data.ps1`.
- Kiểm kê tự động `scripts/gpui-migration/inventory.cjs` → `docs/gpui-migration/inventory/` (1.383 lệnh Tauri, 1.169 tên lệnh gọi từ frontend, 110 sự kiện phát / 102 nghe, 48 trang, 208 khóa localStorage, 217 icon, 9.165 khóa i18n).
- Danh sách đối chiếu chức năng `docs/gpui-migration/parity/wave-4…9*.md`; Đợt 4 đã chi tiết 560 mục (62 mục ⚠️ khó).
- Vendor GPUI 0.3.0 vào `vendor/gpui` (không sửa mã GPUI), ghim Rust 1.100.1 (`rust-toolchain.toml`).
- Đo baseline hiệu năng app cũ; điều tra CPU nền bằng bản có symbol (`docs/perf/2026-12-13-idle-cpu-investigation.md`).
- Skill cho agent: `.agents/skills/amd-gpui-migration`, `gpui-test`, `gpui-bench`.

### Đợt 1 — Tách backend khỏi Tauri
- Crate `crates/amdpit-host`: `Host`/`HostCtx`, `BackendEvent`, `RuntimeBridge` (tokio dùng chung, hủy khi drop), `InstanceLock` (khóa dữ liệu, đọc giới hạn 4 KiB, test 2 tiến trình thật), `EventCoalescer`.
- `src-tauri/src/host.rs`: `TauriHost`; khóa dữ liệu lấy ngay đầu `run()` trước mọi ghi; nếu app GPUI đang giữ khóa → hộp thoại Win32 rồi thoát; mở AMD+ lần 2 vẫn kích hoạt cửa sổ cũ như trước.
- `src-tauri/src/boot.rs`: dịch vụ nền khởi động theo 3 pha, chống gọi lặp; các scheduler chuyển sang `HostCtx`, giữ nguyên tên/payload sự kiện. Log khởi động trước/sau trùng khớp.
- Giảm CPU nền: lọc frame Discord sớm, cache SHA-256 CLI, cache chi tiết hội thoại, giãn watchdog Handoff khi ở khay, cache danh sách tài khoản 5 giây, `is_pid_running` O(1).
- Mirror 7 khóa cài đặt UI từ localStorage sang store bền vững (21 khóa có thể chứa bí mật cố ý không mirror).
- Sửa lỗi nút X (`uiPerfMode.ts`, `CloseConfirmDialog.css`, `App.tsx`).

### Đợt 2 — Vỏ app GPUI (`crates/amdpit-desktop`, binary `amdpit-desktop.exe`, tiêu đề "AMD+ Native")
- Khởi động: `InstanceLock` (UiKind::Gpui) → `GpuiHost` → `boot::start_background_services` → cửa sổ.
- Cửa sổ 1280×800 titlebar tùy biến, lưu/khôi phục vị trí, theme từ `amdpit-ui`, i18n đọc đúng `src/locales/vi.json`, thanh điều hướng + router đủ 48 trang (trang chưa chuyển hiển thị "Mở bằng AMD+").
- Khay hệ thống (`tray-icon` 0.21), nút đóng theo `close_behavior` (ask/minimize/quit), single-instance bằng Named Mutex. Cách chạy: `docs/gpui-migration/RUN_GPUI.md`.

### Đợt 3 — Bộ component `crates/amdpit-ui` (40 test)
Theme ánh xạ đúng biến CSS cũ; 217 icon lucide thật; Button/IconButton/Badge/Card/Tooltip/Divider; Checkbox/Switch/Radio/Tabs; TextInput/TextArea/NumberInput/SearchBox (gõ Telex UniKey thật đã đúng); Popover/Select/MultiSelect/ModalHost/ToastHost/ProgressHost; VirtualTable (100.000 dòng), Scrollbar, Splitter, SortableList, Chart, Skeleton/Empty/Error, keymap, overlay hiệu năng (`AMDPIT_PERF_OVERLAY=1`); gallery `cargo run -p amdpit-ui --example gallery`.

## 3. Kiểm tra cuối (Claude tự chạy, 2026-12-14 04:30–05:10)
| Kiểm tra | Kết quả |
|---|---|
| `cargo test -p amdpit-host -p amdpit-ui -p amdpit-desktop` | 66/66 đạt |
| `cargo test -p amdpit-core` (Antigravity chạy ở F) | 78/78 đạt |
| clippy `-D warnings` (host, ui; desktop `--no-deps`), `cargo check -p amdpit-tools`, `cargo check -p amdpit-cli`, `npm run typecheck` | đạt |
| `build_test.bat` app cũ | build đạt, chạy bình thường (khay, WS, watchdog, auto-checkin) |
| App GPUI `amdpit-desktop` (profile ci) | mở được, giao diện đúng, ~130 MB RAM |
| Khóa dữ liệu GPUI ← Tauri đang chạy | GPUI tự thoát ✅ |
| Khóa dữ liệu Tauri ← GPUI đang chạy | Tauri thoát mã 0, không ghi tệp ✅; **hộp cảnh báo chưa xác nhận hiển thị** (tiến trình do Claude chạy bị giới hạn giao diện) |
| Mở AMD+ lần 2 | kích hoạt cửa sổ cũ, 1 tiến trình ✅ |

## 4. Dọn dẹp đã làm
Đã xóa `..\amd+_backups` (1,1 GB, có chứa bản sao dữ liệu đăng nhập), `..\amd+_testdata` (184 MB), `..\amd+_perf` (28,5 GB bản build đo CPU) và log build tạm. Mã nguồn từng mốc vẫn còn trong git. `target-amd-build/` (bộ đệm build) được giữ để build sau nhanh hơn.

## 5. Việc còn tồn đọng (đã chuyển vào kế hoạch Đợt 4–11)
1. **CPU khi mở cửa sổ ~11%**: do giao diện React gọi lệnh làm mới liên tục và luồng Discord vẫn nhận nguyên dữ liệu; app GPUI rảnh cũng ~7–8% ở dịch vụ nền. Cần phiếu riêng: giảm tần suất poll, xem lại kết nối Discord Gateway khi không cần.
2. **Hộp cảnh báo khi mở AMD+ cũ lúc AMD+ Native đang chạy**: cần người dùng tự thử (mở `amdpit-desktop.exe` rồi mở `AMD+.exe` bằng tay).
3. **Component QR** chưa làm (cần crate mới `qrcode`).
4. Lỗi có sẵn phát hiện được (chưa sửa): #390 xuất dữ liệu nhạy cảm khi JSON hỏng; frontend gọi `handoff_detect_runtimes` / `wakeup_cancel_scope` / `wakeup_release_scope` không tồn tại; 21 lệnh khai báo nhưng chưa đăng ký cần xác minh; README từng ghi lệnh test `local_mcp` không tồn tại (đã sửa tài liệu).
5. 7 khóa cài đặt UI chỉ được chép một lần — **Đợt 10 phải đồng bộ lại lần cuối** trước khi bỏ app cũ.
6. Tên binary hiện là `amdpit-desktop.exe` (tiêu đề cửa sổ "AMD+ Native"); đổi tên khi đóng gói ở Đợt 10.

## 6. Tiếp tục Đợt 4–11
Đọc `KE_HOACH_CON_LAI_DOT_4_11.md` (gốc repo). `AGENT.md` mục 0 đã bắt buộc Rust + GPUI cho mọi giao diện mới. Trước mỗi đợt: `scripts/gpui-migration/backup-wave.ps1 -Wave <N>`.
