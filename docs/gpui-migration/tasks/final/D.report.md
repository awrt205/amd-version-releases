## Báo cáo phiếu final / Giai đoạn D (Đợt 2 phần 1 — crate `amdpit-desktop`)

Trạng thái: XONG

Tệp đã sửa/tạo:
- `Cargo.toml` (thêm `"crates/amdpit-desktop"` vào workspace members)
- `src-tauri/src/host.rs` (thêm `pub fn init_custom(host: HostCtx)`)
- `src-tauri/src/boot.rs` (thêm các hàm cầu nối mảnh: `resolve_data_dir`, `init_host`, `user_window_preferences`, `set_close_behavior`, `load_main_window_state`, `save_main_window_state`, `load_ui_preferences`, `log_info`, `log_warn`, re-export `MainWindowState`, `CloseWindowBehavior`)
- `crates/amdpit-desktop/Cargo.toml` (tạo mới)
- `crates/amdpit-desktop/src/lib.rs` (tạo mới)
- `crates/amdpit-desktop/src/gpui_host.rs` (tạo mới)
- `crates/amdpit-desktop/src/i18n.rs` (tạo mới)
- `crates/amdpit-desktop/src/window_state.rs` (tạo mới)
- `crates/amdpit-desktop/src/router.rs` (tạo mới)
- `crates/amdpit-desktop/src/shell.rs` (tạo mới)
- `crates/amdpit-desktop/src/main.rs` (tạo mới)
- `crates/amdpit-desktop/tests/desktop_shell.rs` (tạo mới)
- `docs/gpui-migration/RUN_GPUI.md` (tạo mới)
- `docs/gpui-migration/tasks/final/D.plan.md` (tạo mới)
- `docs/gpui-migration/tasks/final/D.report.md` (tạo mới)

Tóm tắt thay đổi:
- **Crate `crates/amdpit-desktop`**: thành viên workspace mới, binary `amdpit-desktop` (khớp trực tiếp `GPUI_PROCESS_NAMES` trong `src-tauri/src/host.rs` nên khóa 2 chiều Tauri ↔ GPUI nhận diện ngay mà không cần sửa `GPUI_PROCESS_NAMES`), tiêu đề cửa sổ `AMD+ Native`. Không thêm crate ngoài danh sách đã có trong workspace / `Cargo.lock`.
- **Khóa phiên bản & `GpuiHost` (`main.rs`, `gpui_host.rs`)**:
  - `main` lấy `InstanceLock::acquire(&data_dir, UiKind::Gpui)` trước khi khởi chạy bất kỳ dịch vụ nền nào; nếu đang bị Tauri giữ → mở hộp thoại GPUI `ConflictDialog` hiển thị `"AMD+ đang chạy, hãy đóng nó trước"` rồi thoát.
  - `GpuiHost` cài đặt `amdpit_host::Host`: `emit` gửi vào `async_channel` có giới hạn (`2048`) về foreground GPUI; `open_url` / `write_clipboard_text` / `request_exit` / `request_restart` đi qua kênh lệnh foreground (`256`); `show_notification` chạy `notify-rust` trên `RuntimeBridge::global().spawn_blocking(...)` (không chặn main thread); `ui_kind() == UiKind::Gpui`.
  - Gọi `boot::init_host` và `boot::start_background_services(host_ctx, BootOptions::for_gpui())` để dùng chung toàn bộ dịch vụ nền từ Giai đoạn B.
- **Cửa sổ 1280×800 & titlebar tùy biến (`window_state.rs`, `shell.rs`)**:
  - Titlebar tùy biến (`TitlebarOptions { appears_transparent: true }`) hỗ trợ kéo (`WindowControlArea::Drag` + `start_window_move`), nhấp đúp phóng to/khôi phục (`zoom_window`), thu nhỏ (`minimize_window`), đổi sáng/tối và đóng cửa sổ.
  - Lưu/khôi phục vị trí dùng trực tiếp `boot::{load_main_window_state, save_main_window_state}` (`main_window_state.json`, kẹp tối thiểu `900×600`, kiểm tra giao nhau màn hình `has_visible_overlap`, debounce 250 ms, ghi ngoài main thread).
- **i18n (`i18n.rs`)**: nhúng `src/locales/vi.json` + 4 chunk `src/locales/chunks/vi-{core,codex,settings,platforms}.json` bằng `include_str!`, hợp nhất sâu đúng thứ tự `src/i18n/index.ts`, hàm `t(key, args)` nội suy `{{var}}` tương thích i18next, có unit test đối chiếu 100% số khóa lá với JSON nguồn.
- **Router 48 trang & `SideNav` (`router.rs`, `shell.rs`)**: enum `Page` đủ 48 trang khớp 1-1 `src/types/navigation.ts`, đọc thứ tự (`orderedPlatformIds`), ẩn/hiện (`hiddenPlatformIds`) và trang đang mở (`agtools.active_page`) từ `ui_preferences.json`; mỗi trang là `PagePlaceholder` (`RenderOnce`) hiển thị `"Trang này chưa có ở bản Native — mở bằng AMD+"` kèm nút mở bản AMD+ cũ.
- **Tài liệu hướng dẫn chạy**: ghi tại `docs/gpui-migration/RUN_GPUI.md`.

Lệnh đã chạy và kết quả thật:
- `cargo clippy -p amdpit-desktop --all-targets --no-deps -- -D warnings` → ĐẠT (0 lỗi, 0 cảnh báo trên lib, bin và tests của `amdpit-desktop`; cần `--no-deps` vì `amdpit-desktop` phụ thuộc `amdpit-tools`/`amdpit-core` vốn đang có sẵn cảnh báo clippy cũ).
- `cargo test -p amdpit-desktop` → ĐẠT (8/8 bài kiểm tra đạt, 0 thất bại, 0 sleep):
  - Unit tests (`src/lib.rs`): `i18n::tests::locale_key_count_matches_merged_source_json`, `i18n::tests::interpolation_matches_i18next_placeholders` (2 passed, `0.04s`).
  - Integration GPUI tests (`tests/desktop_shell.rs`): `router_contains_all_48_unique_pages_and_switches_cleanly`, `sidenav_reads_order_hidden_and_active_page_from_durable_preferences`, `i18n_loads_all_keys_and_interpolates_variables`, `window_state_restores_and_clamps_bounds`, `gpui_host_forwards_events_and_commands_via_async_channel`, `router_navigation_does_not_leak_shell_entities` (6 passed, `0.23s`).

Rủi ro / điểm cần Claude kiểm tra:
- `cargo clippy -p amdpit-desktop --all-targets -- -D warnings` (không có `--no-deps`) sẽ fail do 217 cảnh báo clippy có sẵn trong `amdpit-core` (workspace dependency); khi chạy với `--no-deps`, `amdpit-desktop` đạt 0 cảnh báo.
- Khi đóng gói chính thức ở Đợt 10, có thể đổi tên tệp đầu ra thành `AMD+ Native.exe` (đều đã nằm trong `GPUI_PROCESS_NAMES` của `src-tauri/src/host.rs`).

Câu hỏi:
- Không có. Tiếp tục ngay Giai đoạn E theo chỉ đạo làm liền mạch D → E → F.
