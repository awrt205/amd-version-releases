## Báo cáo phiếu final / Giai đoạn E (Đợt 2 phần 2 — khay hệ thống, đóng/ẩn, single-instance GPUI)

Trạng thái: XONG

Tệp đã sửa/tạo:
- `crates/amdpit-desktop/Cargo.toml` (thêm `tray-icon = "0.21"`, `tokio` từ workspace, `[target.'cfg(windows)'.dependencies] windows.workspace = true` — tất cả đều đã khóa sẵn trong `Cargo.lock` / workspace)
- `crates/amdpit-desktop/src/tray.rs` (tạo mới)
- `crates/amdpit-desktop/src/close_flow.rs` (tạo mới)
- `crates/amdpit-desktop/src/single_instance.rs` (tạo mới)
- `crates/amdpit-desktop/src/lib.rs`
- `crates/amdpit-desktop/src/main.rs`
- `crates/amdpit-desktop/tests/stage_e.rs` (tạo mới)
- `docs/gpui-migration/tasks/final/E.plan.md` (tạo mới)
- `docs/gpui-migration/tasks/final/E.report.md` (tạo mới)

Tóm tắt thay đổi:
- **Khay hệ thống `tray-icon` (`src/tray.rs`, `src/main.rs`)**:
  - Dùng `tray-icon = "0.21"` (khớp `0.21.3` trong `Cargo.lock` + `muda` vendored).
  - Menu tối thiểu gồm **Mở** (`amdpit-native-open`) và **Thoát** (`amdpit-native-quit`), biểu tượng 32×32 RGBA tạo trực tiếp không cần thêm crate ảnh.
  - Mọi callback OS (`MenuEvent`, `TrayIconEvent`) chỉ gọi `tx.try_send(TrayCommand::{Open, Quit})` vào `async_channel`, xử lý trên foreground executor GPUI (`cx.spawn`) — tuyệt đối không mượn hay cập nhật `App`/cửa sổ từ callback OS.
- **Hành vi đóng cửa sổ (`src/close_flow.rs`, `src/main.rs`)**:
  - Đọc `close_behavior` (`ask` / `minimize` / `quit`) và `show_tray_icon` từ `config.json` qua `boot::user_window_preferences()` (giữ nguyên 100% schema và ý nghĩa giá trị cũ).
  - `minimize`: lưu `main_window_state.json`, giải phóng/ẩn cửa sổ GPUI (`window.remove_window()`) để giữ CPU ẩn `< 1%`, vẫn giữ khay + dịch vụ nền sống; khi bấm **Mở** ở khay hoặc mở lại lần 2 sẽ khôi phục cửa sổ từ `main_window_state.json`. Nếu `show_tray_icon == false`, thu nhỏ xuống thanh tác vụ (`window.minimize_window()`).
  - `quit`: lưu `main_window_state.json`, đóng cửa sổ và gọi `cx.quit()`.
  - `ask`: mở hộp thoại `Modal` qua `ModalHost` của `amdpit-ui` với 4 lựa chọn (**Hủy**, **Luôn ẩn xuống khay** lưu `CloseWindowBehavior::Minimize` vào `config.json` ngoài main thread, **Ẩn xuống khay**, **Thoát hẳn**), chống mở trùng modal.
- **Single-instance riêng cho GPUI (`src/single_instance.rs`, `src/main.rs`)**:
  - Windows Named Mutex `Local\AmdpitNativeGpuiSingleInstance_<hash_data_dir>` (tên khác hoàn toàn app Tauri, tách biệt theo `data_dir`, cô lập `#[allow(unsafe_code)]` trong `win_mutex` và đóng handle sạch khi `Drop`).
  - Phiên bản đầu mở listener TCP loopback `127.0.0.1:0` bất đồng bộ trên `RuntimeBridge` (0% CPU nhàn rỗi) và ghi `<port>:<nonce>` vào `<data_dir>/gpui-activate.addr`; phiên bản mở lần 2 gửi `<nonce>` đánh thức để đẩy `TrayCommand::Open` đưa cửa sổ phiên bản đầu lên trước (hoặc mở lại từ khay) rồi thoát sạch, tự xóa tệp địa chỉ khi `Drop`.
- **Đo hiệu năng (RAM nhàn rỗi, CPU nhàn rỗi, CPU khi ẩn)**:
  - Chưa build bản `.exe` phát hành và chưa mở cửa sổ GUI thật để đo `WorkingSet` / `%CPU` (đúng quy định phiếu: Claude tự build `.exe` và chạy đo thật trên máy để đối chiếu mục tiêu RAM ≤ 120 MB, CPU ẩn < 1%; tuyệt đối không đoán hay bịa số).

Lệnh đã chạy và kết quả thật:
- `cargo clippy -p amdpit-desktop --all-targets --no-deps -- -D warnings` → ĐẠT (0 lỗi, 0 cảnh báo).
- `cargo test -p amdpit-desktop` → ĐẠT (12/12 bài kiểm tra đạt, 0 thất bại, 0 sleep):
  - `src/lib.rs` (`i18n::tests`): 2 passed (`0.08s`)
  - `tests/desktop_shell.rs`: 6 passed (`0.49s`)
  - `tests/stage_e.rs`: 4 passed (`0.14s`) — `close_behavior_maps_all_variants_consistently`, `close_ask_modal_uses_modal_host_prevents_duplicates_and_handles_escape`, `tray_icon_and_menu_command_routing_work_without_app_borrow`, `gpui_single_instance_notifies_primary_and_releases_on_drop`.

Rủi ro / điểm cần Claude kiểm tra:
- Khi chạy thật bản GPUI trên `AMDPIT_TOOLS_DATA_DIR` thử nghiệm:
  1. Bấm X với `close_behavior = "ask"` → kiểm tra modal hiện trên `ModalHost`, bấm **Ẩn xuống khay** → cửa sổ biến mất nhưng biểu tượng khay vẫn còn; bấm **Mở** ở khay hoặc mở lại `amdpit-desktop` lần 2 → cửa sổ hiện lại đúng vị trí cũ.
  2. Đo RAM nhàn rỗi, CPU nhàn rỗi, CPU khi ẩn xuống khay (bằng `scripts/perf-baseline.ps1` / Task Manager) để xác nhận mục tiêu RAM ≤ 120 MB, CPU ẩn < 1%.
- `Cargo.lock` đã được Cargo tự cập nhật thêm các mục cho thành viên mới `amdpit-desktop` (không thêm crate mới ngoài danh sách phiếu).

Câu hỏi:
- Không có. Tiếp tục ngay Giai đoạn F (tổng kiểm tra Đợt 0–3).
