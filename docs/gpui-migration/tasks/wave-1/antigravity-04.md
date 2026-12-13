# Phiếu wave-1 / antigravity-04 — Tách bootstrap dịch vụ nền ra khỏi `.setup` của Tauri

**Người làm:** Antigravity (code chính)  **Người nghiệm thu:** Claude  **Kiểm tra chéo:** Codex
**Skill:** `amd-gpui-migration`.  **CẦN KẾ HOẠCH TRƯỚC** → ghi `antigravity-04.plan.md`, dừng chờ Claude duyệt.

## Mục tiêu (KHÔNG đổi hành vi)
App GPUI sau này phải chạy **đúng cùng bộ dịch vụ nền** như app Tauri. Hiện mọi dịch vụ nền được khởi động trong closure `.setup` của `src-tauri/src/lib.rs` (khoảng dòng 395–780: migrations, quota history maintenance, auto refresh, usage attribution, subscription refresh, wakeup scheduler, handoff watchdog, WebSocket/MCP server, tray, v.v.; có ~24 chỗ `tauri::async_runtime::spawn`/`std::thread`, ~38 chỗ dùng `app.handle()`).

Tách thành 2 phần:
1. `amdpit_tools_lib::boot::start_background_services(host: &HostCtx, opts: BootOptions)` — **những dịch vụ không cần cửa sổ/WebView/tray Tauri**; chỉ dùng `HostCtx` (và các module hiện có). Phần nào hiện cần `AppHandle` chỉ để `emit`/`data_dir`/`notify` → chuyển sang `HostCtx` (giữ nguyên tên sự kiện + payload).
2. Phần còn lại ở `.setup` — tray, cửa sổ, plugin Tauri, những dịch vụ thật sự cần `AppHandle` Tauri (ghi rõ lý do từng mục trong kế hoạch; đây là danh sách việc cho Đợt 2 khi viết bản GPUI).

`.setup` gọi `boot::start_background_services(host::ctx(), ..)` đúng **cùng vị trí / thứ tự** như trước để không đổi thứ tự khởi động.

## Kế hoạch phải có
- Bảng từng dịch vụ trong `.setup`: tên, `tệp:dòng`, cần gì (AppHandle? Window? tray? chỉ emit?), chuyển vào `boot` hay giữ ở `.setup`, rủi ro.
- Thứ tự khởi động trước/sau (phải giống hệt).
- Các module cần đổi chữ ký từ `AppHandle` sang `HostCtx` (giữ wrapper tương thích cho nơi gọi cũ nếu cần), cách giữ đúng tên sự kiện.
- Cách kiểm tra: build + chạy app thật, so log khởi động trước/sau (cùng các dòng `[Startup]`, `[Tray]`, `[WS]`, watchdog, quota…).

## Được phép sửa (sau khi duyệt)
`src-tauri/src/lib.rs`, tạo `src-tauri/src/boot.rs` (hoặc `modules/boot.rs`), các module dịch vụ nền được liệt kê trong kế hoạch đã duyệt (chỉ đổi kiểu tham số `AppHandle` → `HostCtx` khi chỉ dùng emit/data_dir/notify), báo cáo `antigravity-04.report.md`.

## Kiểm tra bắt buộc
`cargo check -p amdpit-tools`, `cargo test -p amdpit-host`, `cargo clippy -p amdpit-host -- -D warnings`. Không build exe (Claude build và chạy thật).

## Cấm
commit/push/reset/clean, đổi tên/payload sự kiện, đổi thứ tự khởi động, đổi đường dẫn dữ liệu, thêm crate.
