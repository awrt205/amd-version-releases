# Kế hoạch Giai đoạn D — Crate `crates/amdpit-desktop` (Vỏ app GPUI — Đợt 2 phần 1)

## 1. Kiến trúc và luồng chạy (AGENT.md Bước 2)

### Mục tiêu
Xây dựng crate thành viên workspace `crates/amdpit-desktop` (vỏ ứng dụng GPUI 1 tiến trình gọi trực tiếp `amdpit_tools_lib::boot` qua `amdpit-host`), giữ nguyên 100% định dạng dữ liệu bền vững (`main_window_state.json`, `ui_preferences.json`, `config.json`, `InstanceLock` 2 chiều với app Tauri).

### Cấu trúc đề xuất
- **Thành viên workspace**: thêm `"crates/amdpit-desktop"` vào `Cargo.toml` gốc.
- **Tên binary (`[[bin]]`)**: chọn phương án khuyến nghị `name = "amdpit-desktop"` (khớp sẵn `GPUI_PROCESS_NAMES` trong `src-tauri/src/host.rs`: `"amdpit-desktop.exe"` / `"amdpit-desktop"`, chạy thẳng qua `cargo run -p amdpit-desktop` và không phải sửa `GPUI_PROCESS_NAMES`). Tiêu đề cửa sổ hiển thị **`AMD+ Native`**.
- **Phụ thuộc `crates/amdpit-desktop/Cargo.toml`** (tất cả đều đã có trong workspace / `Cargo.lock`, không thêm crate lạ):
  - `gpui` (`vendor/gpui/crates/gpui`), `gpui_platform` (`vendor/gpui/crates/gpui_platform`)
  - `amdpit-ui`, `amdpit-host`, `amdpit-tools` (lib `amdpit_tools_lib`)
  - `async-channel = "2.5"` (đã có `2.5.0` trong `Cargo.lock`)
  - `notify-rust = "4.11"` (đã có `4.15.0`, trùng phiên bản `src-tauri/Cargo.toml`)
  - `serde`, `serde_json` (`workspace = true`)
  - `[target.'cfg(windows)'.dependencies]`: `windows` (`workspace = true`, kèm `Win32_UI_WindowsAndMessaging` cho hộp thoại báo xung đột `InstanceLock` khi Tauri đang chạy)
  - `[dev-dependencies]`: `gpui` với `features = ["test-support"]`, `tempfile = "3"`.
- **Cầu nối mảnh trong `src-tauri/src/boot.rs` + `src-tauri/src/host.rs`** (phương án khuyến nghị để không nhân đôi schema JSON hay mở `pub mod modules`):
  - `host::init_custom(host: HostCtx) -> &'static HostCtx`: đăng ký `GpuiHost` vào `HOST_CTX` toàn cục.
  - `boot::resolve_data_dir() -> PathBuf`, `boot::load_main_window_state() -> Option<MainWindowState>`, `boot::save_main_window_state(&MainWindowState) -> Result<(), String>`, `boot::load_ui_preferences() -> BTreeMap<String, String>`, `boot::user_window_preferences() -> UserWindowPreferences`, `boot::set_close_behavior(CloseWindowBehavior) -> Result<(), String>`, `boot::log_info(&str)`, `boot::log_warn(&str)`.
- **Các module trong `crates/amdpit-desktop/src/`**:
  1. `lib.rs` — xuất các module công khai (`gpui_host`, `i18n`, `router`, `shell`, `window_state`) để test tích hợp GPUI dùng chung với `main.rs`.
  2. `gpui_host.rs` — `GpuiHost` cài đặt `amdpit_host::Host` (`emit` → `async_channel::Sender<BackendEvent>`, `data_dir`, `open_url` / `write_clipboard_text` qua kênh lệnh foreground GPUI, `show_notification` qua `notify-rust` chạy ngoài main thread, `request_exit` / `request_restart` qua kênh foreground, `ui_kind() == UiKind::Gpui`).
  3. `window_state.rs` — nạp/lưu `MainWindowState` qua `amdpit_tools_lib::boot::{load_main_window_state, save_main_window_state}` (giữ nguyên định dạng `main_window_state.json`, mặc định `1280×800`, kẹp tối thiểu `900×600`, kiểm tra giao nhau màn hình `has_visible_overlap`, debounce 250 ms khi kéo/resize).
  4. `i18n.rs` — nhúng `src/locales/vi.json` và 4 chunk `src/locales/chunks/vi-{core,codex,settings,platforms}.json` bằng `include_str!`, hợp nhất sâu theo chuẩn i18next, hàm `t(key, args)` nội suy `{{var}}` (kèm hỗ trợ đếm khóa so khớp với JSON nguồn).
  5. `router.rs` — enum `Page` đủ **48 trang** khớp 1-1 với `src/types/navigation.ts`; nhóm điều hướng (`Tổng quan`, `Nền tảng AI`, `Tiện ích`, `Hệ thống`), đọc thứ tự và ẩn/hiện nền tảng từ `agtools.platform_layout.v1` / `agtools.side_nav.classic_platform_sections.v1` trong `ui_preferences.json`.
  6. `shell.rs` — `DesktopShell` (`Render`): thanh tiêu đề tùy biến (`TitlebarOptions { appears_transparent: true }`, vùng kéo `WindowControlArea::Drag`, nút thu nhỏ `minimize_window`, phóng to/khôi phục `zoom_window`, đóng `remove_window`), thanh bên `SideNav` cuộn dọc (`uniform_list` hoặc `ScrollHandle` + `Scrollbar`) lọc theo `durableUiSettings`, nội dung trang placeholder *"Trang này chưa có ở bản Native — mở bằng AMD+"* kèm nút mở bản AMD+ cũ (tự tìm `AMD+.exe` cạnh binary hoặc báo hướng dẫn), gắn `ModalHost`/`ToastHost`/`ProgressHost`/`PerfOverlay` từ `amdpit-ui`.
  7. `main.rs` — `InstanceLock::acquire(&data_dir, UiKind::Gpui)`: nếu bị giữ bởi Tauri → hiện thông báo *"AMD+ đang chạy, hãy đóng nó trước"* (hộp thoại native trên Windows + `eprintln!`) rồi thoát; ngược lại khởi tạo `GpuiHost` → `boot::init_host` → `boot::start_background_services(&host, BootOptions::for_gpui())` → `application().with_assets(Assets).run(...)`, mở cửa sổ 1280×800 khôi phục từ `window_state`, gắn vòng nhận sự kiện `async_channel` trên foreground.
- **Tài liệu hướng dẫn chạy**: `docs/gpui-migration/RUN_GPUI.md` hướng dẫn `cargo run -p amdpit-desktop` với `AMDPIT_TOOLS_DATA_DIR` trỏ tới bản sao dữ liệu test.

## 2. Rủi ro và giảm thiểu (AGENT.md Bước 3)
1. **Xung đột khóa dữ liệu 2 chiều Tauri ↔ GPUI** (`Critical`): dùng chung `amdpit_host::InstanceLock::acquire(data_dir, UiKind::Gpui)`, giữ guard sống suốt vòng đời `main()`, thoát sạch ngay khi `AlreadyHeld` do Tauri giữ (không khởi động bất kỳ dịch vụ nền nào trước khi lấy được khóa).
2. **Đóng băng UI khi lưu trạng thái cửa sổ hoặc gửi thông báo** (`High`): `notify-rust` chạy trong `RuntimeBridge::global().spawn_blocking(...)`; lưu `main_window_state.json` debounce 250 ms và ghi ngoài main thread.
3. **Lệch khóa dịch i18n giữa `vi.json` và 4 chunk** (`Medium`): nạp `vi.json` làm nền rồi hợp nhất sâu 4 chunk `vi-{core,codex,settings,platforms}.json` đúng thứ tự `src/i18n/index.ts`, viết unit test đối chiếu 100% số khóa lá với bản hợp nhất tham chiếu.
4. **Rò rỉ entity khi chuyển trang liên tục qua 48 trang** (`Medium`): các trang placeholder dùng `RenderOnce`, không giữ `Entity` thừa khi đổi trang; viết test `#[gpui::test]` chuyển qua đủ 48 trang và kiểm tra `WeakEntity::upgrade().is_none()` sau khi thả shell.

## 3. Kế hoạch kiểm tra
- `cargo test -p amdpit-desktop` (GPUI test: router đủ 48 trang & chuyển trang, đọc thứ tự/ẩn hiện SideNav từ durable settings, `i18n::t` + đếm khóa khớp 100%, `window_state` round-trip, leak check khi đổi trang).
- `cargo clippy -p amdpit-desktop --all-targets -- -D warnings`.
- `cargo check -p amdpit-desktop` và `cargo check -p amdpit-tools` (xác nhận không ảnh hưởng app Tauri cũ).

**Phương án chọn:** Phương án khuyến nghị như trên — triển khai ngay theo chỉ đạo làm liền mạch D → E → F.
