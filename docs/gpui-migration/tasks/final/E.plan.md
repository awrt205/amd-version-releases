# Kế hoạch Giai đoạn E — Khay hệ thống, hành vi đóng/ẩn và single-instance GPUI (Đợt 2 phần 2)

## 1. Kiến trúc và luồng chạy (AGENT.md Bước 2)

### Mục tiêu
Hoàn thiện vòng đời cửa sổ desktop cho `crates/amdpit-desktop`:
1. Biểu tượng khay hệ thống bằng `tray-icon` (`0.21`, đúng phiên bản `0.21.3` đang khóa trong `Cargo.lock` qua Tauri + `muda` vendored), menu tối thiểu gồm **Mở** và **Thoát**, mọi callback OS chỉ đẩy thông điệp vào `async_channel` và xử lý trên foreground executor GPUI.
2. Hành vi đóng cửa sổ tôn trọng 100% `close_behavior` trong `config.json` (`ask` / `minimize` / `quit`):
   - `minimize`: lưu `main_window_state.json`, hủy/ẩn cửa sổ GPUI (`window.remove_window()`) giải phóng bề mặt GPU để giữ CPU ẩn `< 1%`, vẫn giữ khay + dịch vụ nền hoạt động; bấm **Mở** ở khay hoặc mở lại lần 2 sẽ khôi phục cửa sổ chính từ `main_window_state.json`.
   - `quit`: lưu `main_window_state.json`, đóng cửa sổ và gọi `cx.quit()`.
   - `ask`: mở hộp thoại `Modal` qua `ModalHost` của `amdpit-ui` với lựa chọn **Thu nhỏ xuống khay** (có thể ghi nhớ về sau), **Thoát**, và **Hủy**.
3. Single-instance riêng cho `amdpit-desktop` (mutex có tên khác hoàn toàn app Tauri, phân vùng theo mã băm `data_dir` để không đụng giữa các thư mục dữ liệu test):
   - Trên Windows: tạo Named Mutex `Local\AmdpitNativeGpuiSingleInstance_<hash>` qua `windows::Win32::System::Threading::CreateMutexW` (cô lập `#[allow(unsafe_code)]` duy nhất trong 1 helper ngắn của `single_instance.rs`, giải phóng `CloseHandle` khi `Drop`).
   - Kênh đánh thức (bring-to-front): phiên bản đầu lắng nghe TCP loopback `127.0.0.1:0` trên `RuntimeBridge` (tác vụ async hoàn toàn hướng sự kiện, 0% CPU nhàn rỗi), ghi `<port>:<nonce>` vào `<data_dir>/gpui-activate.addr`; phiên bản mở lần 2 khi thấy mutex đã tồn tại đọc tệp này, gửi `<nonce>` để đưa cửa sổ phiên bản đầu lên trước (hoặc mở lại nếu đang ẩn ở khay) rồi thoát sạch với mã 0.
4. Đo hiệu năng (RAM nhàn rỗi, CPU nhàn rỗi, CPU khi ẩn xuống khay — mục tiêu RAM ≤ 120 MB, CPU ẩn < 1%) hoặc ghi nhận trung thực điều kiện đo nếu chạy headless không mở được màn hình tương tác.

### Tệp sửa / tạo
- `crates/amdpit-desktop/Cargo.toml`: thêm `tray-icon = "0.21"` (khớp `0.21.3` trong `Cargo.lock`) và `[target.'cfg(windows)'.dependencies] windows = { workspace = true }` (đã có trong workspace với `Win32_Foundation` + `Win32_System_Threading`).
- `crates/amdpit-desktop/src/tray.rs` (tạo mới): dựng biểu tượng khay 32×32 RGBA + menu `Mở` / `Thoát`, đẩy `TrayCommand::{Open, Quit}` qua `async_channel`.
- `crates/amdpit-desktop/src/close_flow.rs` (tạo mới): điều phối thuần `CloseWindowBehavior::{Ask, Minimize, Quit}`, xây `Modal` hỏi người dùng dùng `amdpit_ui::confirm` + `ModalHost`, hỗ trợ lưu lựa chọn ghi nhớ vào `config.json`.
- `crates/amdpit-desktop/src/single_instance.rs` (tạo mới): Windows Named Mutex (khác tên app Tauri) + loopback activation listener/sender + dọn tệp địa chỉ khi Drop.
- `crates/amdpit-desktop/src/lib.rs`, `src/shell.rs`, `src/main.rs`: gắn `TrayController`, `close_flow`, `GpuiSingleInstance`, và vòng lặp foreground xử lý `Open`/`Quit`/close modal.
- `crates/amdpit-desktop/tests/stage_e.rs` (tạo mới): test GPUI `#[gpui::test]` cho `close_behavior` (`ask` mở `ModalHost`, chọn Minimize/Quit/Cancel, `minimize` không gọi quit, `quit` gọi quit), test `TrayCommand` channel, và test `single_instance` (mutex + loopback activation token).

## 2. Rủi ro và giảm thiểu (AGENT.md Bước 3)
1. **Re-entrancy / double-borrow `App` từ callback OS của `tray-icon`** (`Critical`): `MenuEvent::set_event_handler` và `TrayIconEvent::set_event_handler` tuyệt đối không chạm tới `App`/`Window`; chỉ gọi `tx.try_send(...)` vào `async_channel`, xử lý trên foreground GPUI (`cx.spawn`).
2. **Mất cửa sổ chính khi ẩn xuống khay (`Minimize`) nhưng `show_tray_icon == false`** (`High`): nếu người dùng đã tắt khay hệ thống (`show_tray_icon == false`), hành động `Minimize` sẽ chỉ thu nhỏ xuống thanh tác vụ (`window.minimize_window()`) thay vì hủy cửa sổ để tránh app "mất hút".
3. **Rò rỉ handle mutex / tệp `gpui-activate.addr` sau khi thoát** (`Medium`): `GpuiSingleInstance` cài `Drop` đóng handle mutex + hủy task listener + xóa tệp `gpui-activate.addr`; nếu tiến trình trước crash, phiên bản mới tạo được mutex và ghi đè sạch tệp địa chỉ cũ.
4. **Hàng đợi đóng cửa sổ mở lặp `Modal`** (`Medium`): chặn mở thêm modal hỏi đóng nếu `ModalHost::top().is_some()` đang hiển thị hộp thoại đóng.

## 3. Kế hoạch kiểm tra
- `cargo clippy -p amdpit-desktop --all-targets --no-deps -- -D warnings`
- `cargo test -p amdpit-desktop` (toàn bộ test Giai đoạn D + test mới `tests/stage_e.rs`)
- Đo thực tế (hoặc chạy thử bản debug/test trên thư mục tạm `AMDPIT_TOOLS_DATA_DIR` với `scripts/perf-baseline.ps1` / PowerShell `Get-Process` nếu môi trường cho phép mở tiến trình và đo WorkingSet/CPU, đảm bảo dọn sạch tiến trình thử nghiệm sau khi đo và không đụng `~/.amdpit`).

**Phương án chọn:** Phương án khuyến nghị như trên — triển khai ngay theo chỉ đạo làm liền mạch D → E → F.
