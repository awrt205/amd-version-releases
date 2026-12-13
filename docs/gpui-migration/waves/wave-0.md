# Biên bản Đợt 0 — Chuẩn bị, kiểm kê, baseline

**Ngày:** 2026-12-13  **Trạng thái cổng:** ĐÃ QUA (người dùng cho phép tự chạy tiếp không cần hỏi, 2026-12-13 20:50)

## Backup
- `..\amd+_backups\wave-0-20261213-2010\` — repo.zip 133,7 MB, data.zip 28,1 MB (loại logs, proxy-engine), bin\AMD+.exe 375 MB, SHA256SUMS.txt.
- Bản sao dữ liệu test: `..\amd+_testdata\wave-0`. Tag git: `gpui-wave-0-start` (commit 77adfa5).

## Phiếu đã nghiệm thu
| Phiếu | Agent | Kết quả | Commit |
|---|---|---|---|
| antigravity-01 — vendor GPUI 0.3.0 vào `vendor/gpui`, ghim Rust 1.100.1 | Antigravity | Đạt | 25b9661 |
| codex-01 — `inventory.cjs`, `diff-data.ps1`, inventory + parity | Codex | Đạt | dd70bbe |

## Claude tự kiểm tra lại
| Kiểm tra | Kết quả |
|---|---|
| `git diff` của antigravity-01 | Chỉ 1 dòng `exclude` trong `Cargo.toml` + 2 dòng path trong `crates/amdpit-native/Cargo.toml` |
| `diff -rq ../gpui-main vendor/gpui` (trừ thư mục đã loại) | Giống hệt, chỉ thêm `AMDPIT-PATCH.md` — không sửa mã GPUI |
| `cargo metadata --no-deps` | Đạt |
| `node --check inventory.cjs` + chạy lại | Đạt, ~1 giây, chỉ ghi vào docs/gpui-migration |
| `build_test.bat --no-pause` (app cũ, profile ci, toolchain 1.100.1) | **Đạt** — 11m37s, AMD+.exe 375,01 MB, SHA-256 4CF25645…F6BC33; amdpit-native build từ `vendor/gpui` |

Ghi chú: bản build tạo lại 2 tệp tài nguyên được theo dõi (`src-tauri/resources/bettergravity-catalog.json`, `bettergravity-patcher.zip`) — là sản phẩm build sinh tự động, không phải thay đổi của đợt.

## Số liệu kiểm kê (SUMMARY.md)
1.383 `#[tauri::command]`; 1.362 tên trong `generate_handler!`; 1.169 tên invoke trực tiếp (1.149 theo mẫu hẹp); 110 tên sự kiện phát từ Rust (51 theo mẫu hẹp), 102 tên được nghe; 48 trang; 208 khóa localStorage (85 đã mirror); 217 icon lucide; vi.json 9.165 khóa.

## Lỗi có sẵn phát hiện được (ngoài phạm vi, chỉ ghi nhận — không sửa)
- 21 lệnh khai báo nhưng không có trong `generate_handler!`, trong đó có lệnh được frontend gọi (ChatGPT Plan, Gemini Desktop) → có thể lỗi "command not found" khi chạy. Codex báo; Claude kiểm thử 1 mẫu (`chatgpt_plan_list_accounts`) thì lệnh đó **có** đăng ký → danh sách cần xác minh lại từng tên trước khi kết luận.
- Frontend gọi `handoff_detect_runtimes` (`src/App.tsx:3941`), `wakeup_cancel_scope` / `wakeup_release_scope` (`src/pages/WakeupTasksPage.tsx:958,1437`) nhưng Rust chỉ có `codex_wakeup_cancel_scope` → khả năng lỗi gọi lệnh.

## Còn lại trước khi đóng cổng
1. **Baseline hiệu năng app cũ** (`scripts/perf-baseline.ps1` idle/minimized/scroll): cần chạy khi người dùng mở AMD+ bình thường trên dữ liệu thật — không chạy app trên bản sao vì có thể làm xoay vòng (rotate) refresh token.
2. **Smoke test thủ công** AMD+.exe mới build (mở vài trang chính) — người dùng xác nhận.
3. Người dùng xác nhận cổng → sang Đợt 1.

## Kết quả bổ sung (20:46–20:53)
- Baseline idle (đã ổn định): tổng 420 MB RAM riêng, CPU 18,6% một nhân (lõi Rust 16,9%). Thu nhỏ vào khay: WebView2 được giải phóng, còn 96 MB, nhưng lõi Rust **25,8% CPU** → vượt xa ngân sách < 1%; đưa vào Đợt 1 (đo bằng samply, tìm dịch vụ nền gây tốn).
- Smoke test: người dùng báo "bấm X không hoạt động". Nguyên nhân (đã chứng minh trên app thật): `close_behavior = ask` → backend phát `window:close_requested` → React render `CloseConfirmDialog` nhưng `html[data-window-idle="true"]` (`src/styles/perf-mode.css:43-54`) dừng mọi animation → hộp thoại kẹt ở khung `opacity: 0` của `fadeIn/slideUp`. Bấm X trên thanh tiêu đề không phát `focus` vào WebView nên trạng thái idle không được xóa. Bấm vào nội dung cửa sổ là hộp thoại hiện ra. Lỗi có sẵn (log 19:51 với exe cũ). Giao sửa: phiếu `wave-1/codex-01`.
