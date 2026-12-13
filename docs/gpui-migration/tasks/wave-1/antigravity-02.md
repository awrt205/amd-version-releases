# Phiếu wave-1 / antigravity-02 — Nối `amdpit-host` vào app Tauri (TauriHost + runtime dùng chung + InstanceLock)

**Người làm:** Antigravity  **Người nghiệm thu:** Claude  **Đợt:** 1
**Skill dùng:** `amd-gpui-migration`.  **CẦN KẾ HOẠCH TRƯỚC:** bước đầu chỉ trả lời kế hoạch (tệp/dòng sẽ sửa, rủi ro, cách test) và ghi vào `docs/gpui-migration/tasks/wave-1/antigravity-02.plan.md`, rồi **dừng chờ Claude duyệt**. Claude duyệt bằng tin nhắn "Duyệt kế hoạch antigravity-02".

## Mục tiêu (KHÔNG đổi hành vi app)
1. Cài `TauriHost` (impl `amdpit_host::Host`) bọc `tauri::AppHandle`:
   - `emit` → `AppHandle::emit` / `emit_to(label, ...)` với **đúng tên + payload JSON cũ**.
   - `data_dir` → đúng thư mục dữ liệu hiện tại (`modules::config::get_data_dir()` hoặc hàm tương đương đang dùng; không đổi đường dẫn).
   - `open_url` → plugin opener hiện có; `write_clipboard_text` → plugin clipboard hiện có; `show_notification` → cơ chế thông báo hiện có của app; `request_exit` / `request_restart` → cách thoát / khởi động lại app đang dùng.
   - `ui_kind()` → `UiKind::Tauri`.
2. Trong `.setup` của `src-tauri/src/lib.rs`: tạo `HostCtx` và lưu vào một `OnceLock<HostCtx>` toàn cục có hàm truy cập `host::ctx() -> Option<&'static HostCtx>` (đặt ở module mới `src-tauri/src/host.rs` hoặc `modules/host_bridge.rs`).
3. **Runtime dùng chung:** trước khi `tauri::Builder` chạy, gọi `tauri::async_runtime::set(RuntimeBridge::global().handle())` để Tauri và `RuntimeBridge` dùng **cùng một** runtime tokio. Phải kiểm tra trong mã Tauri 2 đang dùng rằng `set` gọi trước khi Tauri tự tạo runtime là hợp lệ và mọi `tauri::async_runtime::spawn` hiện có vẫn chạy (ghi bằng chứng trong kế hoạch).
4. **InstanceLock:** lấy khóa `InstanceLock::acquire(data_dir, UiKind::Tauri)` **trong `.setup`** (sau khi plugin single-instance đã xử lý trường hợp mở lần 2 của chính app Tauri, để giữ nguyên hành vi "mở lần 2 thì kích hoạt cửa sổ cũ"). Nếu `AlreadyHeld` với `info.ui == Gpui`: ghi log, hiện hộp thoại thông báo ngắn (tiếng Việt có dấu: "AMD+ Native đang chạy trên cùng dữ liệu. Hãy đóng nó trước.") và thoát êm. Nếu `AlreadyHeld` với `ui == Tauri` hoặc không đọc được info: ghi cảnh báo và **vẫn chạy tiếp** (không được chặn người dùng vì tệp khóa cũ). Giữ `InstanceLock` sống suốt vòng đời app (lưu trong `OnceLock`/state), không drop sớm.
5. Không chuyển module nào sang `HostCtx` trong phiếu này (phiếu sau làm theo lô).

## Được phép sửa / tạo
- `src-tauri/Cargo.toml` (thêm `amdpit-host = { path = "../crates/amdpit-host" }`), `Cargo.lock`
- `src-tauri/src/lib.rs` (chỉ các điểm nêu trên), tệp mới `src-tauri/src/host.rs` hoặc `src-tauri/src/modules/host_bridge.rs` (+ dòng `mod`/`pub mod` tương ứng)
- `docs/gpui-migration/tasks/wave-1/antigravity-02.plan.md`, `antigravity-02.report.md`
- Mọi tệp khác: không.

## Tệp tham chiếu phải đọc
`AGENT.md`, `crates/amdpit-host/src/**`, `src-tauri/src/lib.rs` (toàn bộ hàm `run()`, đặc biệt `.setup` ~385–770 và `app.run` ~2337), `src-tauri/src/modules/config.rs` (`get_data_dir`), `src-tauri/src/modules/app_lifecycle.rs`, `src-tauri/src/modules/floating_card_window.rs` (`request_app_exit`), cách app đang hiện thông báo hệ thống (tìm `tauri_plugin_notification` / `notify_rust`).

## Kiểm tra bắt buộc
- `cargo check -p amdpit-tools`, `cargo test -p amdpit-host`, `cargo clippy -p amdpit-host -- -D warnings`
- `cargo test -p amdpit-tools --lib -- host` (thêm test đơn vị nhỏ cho phần không cần AppHandle nếu có, ví dụ quyết định hành vi khi `AlreadyHeld`)
- `git status --short` chỉ có tệp được phép. Không build exe (Claude build và chạy thử).

## Cấm
`git commit`/`push`/`reset`/`clean`, `cargo clean`, đổi tên sự kiện/payload, đổi đường dẫn dữ liệu, chạy app trên `~/.amdpit` thật, thêm crate ngoài `amdpit-host`.
