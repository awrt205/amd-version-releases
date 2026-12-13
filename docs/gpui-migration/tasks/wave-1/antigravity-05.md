# Phiếu wave-1 / antigravity-05 — Sửa các phát hiện QA của codex-qa-01 (khóa dữ liệu + RuntimeBridge)

**Người làm:** Antigravity (code chính)  **Nghiệm thu:** Claude  **Kiểm tra chéo:** Codex
**Skill:** `amd-gpui-migration`. **CẦN KẾ HOẠCH TRƯỚC** → `antigravity-05.plan.md`, dừng chờ duyệt.
Đọc kỹ `docs/gpui-migration/tasks/qa/codex-qa-01.report.md` (5 phát hiện, có `tệp:dòng`).

## Hướng sửa Claude đề xuất (kế hoạch có thể đề xuất cách tốt hơn, phải giải thích)
1. **P1 #2 + #3 (phiên bị từ chối vẫn ghi dữ liệu / nhận IPC / chạy dọn dẹp khi thoát):** chuyển việc lấy `InstanceLock` lên **đầu `run()`** (trước `activity_log::record`, `get_user_config`, trước `tauri::Builder`). Quyết định:
   - `Acquired` → giữ khóa, chạy như cũ.
   - `AlreadyHeld` với `ui == Tauri` (hoặc không đọc được info, xem mục 2) → **tiếp tục** như cũ để plugin single-instance chuyển tiếp tham số sang instance cũ và tự thoát (giữ hành vi "mở lần 2 thì kích hoạt cửa sổ cũ").
   - `AlreadyHeld` với `ui == Gpui` → hiện hộp thoại **Win32 thuần** (`MessageBoxW`, crate `windows` đã có trong `src-tauri/Cargo.toml`; trên macOS/Linux: ghi log + `eprintln!`) rồi `std::process::exit(0)` **trước khi** có bất kỳ ghi dữ liệu, Tauri runtime, cửa sổ hay IPC nào. Bỏ nhánh từ chối trong `.setup` hiện tại (không còn cần `StartupConflictExitGuard`).
2. **P1 #1 (race đọc chủ khóa):** khi `AlreadyHeld` mà info rỗng/không parse được, thử đọc lại tối đa vài lần trong ≤ 300 ms tổng (dùng `std::thread::sleep` ngắn chỉ ở nhánh khởi động này, trước khi có UI). Nếu vẫn không rõ: kiểm tra có tiến trình GPUI (`AMD+ Native.exe`, hoặc PID trong bản sao info) đang sống bằng snapshot tiến trình sẵn có (`modules::process_snapshot` hoặc `sysinfo` đã có) → coi như `Gpui`. Trong `amdpit-host`: ghi info vào bản sao `.info` bằng ghi tạm + rename nguyên tử; lỗi ghi info không được im lặng (log warn và trả về trong `InstanceLock` một cờ `info_published: bool`).
3. **P2 RuntimeBridge::run:** future trả về giữ `AbortHandle` của tác vụ chính; khi future bị drop trước khi xong → `abort()`. Bỏ tác vụ chờ thứ hai nếu có thể (dùng một tác vụ bọc gửi qua oneshot). Thêm `run_detached` nếu cần chạy độc lập. Test bằng channel/barrier (không sleep): future chờ vô hạn, drop future → tác vụ bị hủy (xác nhận qua guard Drop gửi tín hiệu).
4. **P2 đọc metadata:** giới hạn đọc ≤ 4 KiB (`Read::take`), quá ngưỡng → coi như không đọc được. Test với tệp lớn.
5. **P3:** chỉ ghi nhận, không xử lý.

## Được phép sửa (sau khi duyệt)
`crates/amdpit-host/**`, `src-tauri/src/host.rs`, `src-tauri/src/lib.rs` (chỉ phần khóa/khởi động liên quan), báo cáo `antigravity-05.report.md`.

## Kiểm tra bắt buộc
`cargo test -p amdpit-host`, `cargo clippy -p amdpit-host --all-targets -- -D warnings`, `cargo check -p amdpit-tools`. Test 2 tiến trình thật cho khóa: viết test tích hợp trong `crates/amdpit-host/tests/` sinh tiến trình con (chính binary test với biến môi trường đặc biệt) giữ khóa trong thư mục tạm, tiến trình cha kiểm tra `AlreadyHeld` + info đúng. Không dùng dữ liệu thật.

## Thứ tự
Làm sau `antigravity-03c` (đo CPU) và trước `antigravity-04` (tách bootstrap).

## Cấm
commit/push/reset/clean, crate mới, đổi hành vi mở lần 2 của app Tauri.
