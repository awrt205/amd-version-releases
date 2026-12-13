# Phiếu tổng antigravity-final-0-3 — Hoàn tất toàn bộ Đợt 0–3

**Người làm:** Antigravity (làm một mình từ giờ; Codex đã dừng)  **Nghiệm thu từng giai đoạn:** Claude
**Skill:** `amd-gpui-migration`, `gpui-test`, `gpui-bench`. Luật dự án: `AGENT.md` (6 bước).

## Cách làm
- Làm **lần lượt** các giai đoạn A → F. **Hết mỗi giai đoạn: dừng, ghi báo cáo `docs/gpui-migration/tasks/final/<giai-đoạn>.report.md` theo mẫu skill, chờ Claude nhắn "Duyệt giai đoạn X" mới làm tiếp.** Giai đoạn có ghi "KẾ HOẠCH TRƯỚC" thì đầu giai đoạn chỉ viết `docs/gpui-migration/tasks/final/<giai-đoạn>.plan.md` rồi dừng chờ duyệt.
- Cấm: `git commit/push/reset/checkout/clean/stash`, `cargo clean`, sửa dữ liệu thật `~/.amdpit`, kill tiến trình người dùng, thêm crate ngoài danh sách được duyệt, đổi tên/payload sự kiện, đổi schema/đường dẫn dữ liệu. Claude tự build exe và chạy thử thật.
- Nếu hạn mức tuần của bạn xuống dưới 30%: ghi trạng thái dở dang vào báo cáo giai đoạn và dừng.

## Giai đoạn A — hoàn tất `antigravity-06` (đang làm) và `antigravity-05b`
Như 2 phiếu `docs/gpui-migration/tasks/wave-1/antigravity-06.md` và `antigravity-05b.md`. Báo cáo theo tên phiếu cũ (`wave-1/antigravity-06.report.md`, `wave-1/antigravity-05b.report.md`). **Dừng chờ duyệt sau mỗi phiếu.**

## Giai đoạn B — `antigravity-04` tách bootstrap dịch vụ nền (KẾ HOẠCH TRƯỚC)
Như phiếu `docs/gpui-migration/tasks/wave-1/antigravity-04.md` (kế hoạch ghi vào `wave-1/antigravity-04.plan.md` như phiếu gốc).

## Giai đoạn C — Đợt 3 phần còn lại: component `amdpit-ui`
Trong `crates/amdpit-ui/**` (theo chuẩn đã có: theme, `RenderOnce`, test `#[gpui::test]` không sleep, leak check):
1. `VirtualTable` (`uniform_list`): cột cấu hình, sắp xếp, chọn nhiều (Ctrl/Shift), phím ↑/↓/Home/End/PageUp/PageDown, giữ vị trí cuộn qua `UniformListScrollHandle`. Test 100.000 dòng.
2. `Scrollbar` (nếu GPUI chưa có sẵn đủ), `Splitter` (kéo đổi kích thước 2 vùng).
3. `SortableList` kéo-thả (cơ chế `on_drag`/`on_drop` của GPUI, xem `vendor/gpui/crates/gpui/examples/drag_drop.rs`) thay `@dnd-kit`.
4. `Chart` line/bar/area bằng `canvas` + `PathBuilder`, trục, tooltip khi hover, dữ liệu lớn (≥ 10.000 điểm) vẫn mượt.
5. `Skeleton`, `EmptyState`, `ErrorState`.
6. Keymap mặc định (`actions!` + `KeyBinding`) cho các component; overlay hiệu năng bật bằng `AMDPIT_PERF_OVERLAY=1` hiển thị thời gian khung hình, ghi cảnh báo khi khung > 16,67 ms.
7. Cập nhật `examples/gallery.rs`.
(QR: chưa làm ở Đợt 0–3 vì cần crate mới — ghi vào phần còn lại.)
Kiểm tra: `cargo test -p amdpit-ui`, `cargo clippy -p amdpit-ui --all-targets -- -D warnings`, build gallery. **Dừng chờ duyệt.**

## Giai đoạn D — Đợt 2 phần 1: crate `amdpit-desktop` (vỏ app GPUI) (KẾ HOẠCH TRƯỚC)
Theo kế hoạch gốc mục "ĐỢT 2" (`docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md`):
1. Crate `crates/amdpit-desktop` (thành viên workspace), binary tên **`AMD+ Native`** (`[[bin]] name = "amdpit-native-app"` + đổi tên file đầu ra khi đóng gói không cần trong phiếu này; tên tiến trình phải khớp danh sách nhận diện GPUI trong `src-tauri/src/host.rs`). Phụ thuộc: `gpui`, `gpui_platform` (vendor), `amdpit-ui`, `amdpit-host`, `amdpit-tools` (lib) để gọi `boot::start_background_services` từ Giai đoạn B.
2. `main`: `InstanceLock::acquire(data_dir, UiKind::Gpui)` — đang bị giữ bởi Tauri → hộp thoại báo "AMD+ đang chạy, hãy đóng nó trước" rồi thoát; tạo `GpuiHost` (impl `Host`: `emit` → `async_channel` về foreground; `data_dir`, clipboard/open_url qua GPUI; notification qua `notify-rust` đã có trong `src-tauri`); `boot::start_background_services(&host, ..)`; `application().run(..)`.
3. Cửa sổ chính 1280×800 titlebar tùy biến (kéo, thu nhỏ, phóng to, đóng), lưu/khôi phục vị trí dùng đúng logic `modules/main_window_state.rs` (không đổi định dạng tệp).
4. Theme từ `amdpit-ui`, i18n: nạp `src/locales/vi.json` (+ `chunks/`) bằng `include_str!`, hàm `t(key, args)` tương thích nội suy `{{var}}` của i18next; test số khóa khớp.
5. SideNav + router 48 trang theo `src/types/navigation.ts` (thứ tự/ẩn hiện đọc từ durable settings hiện có); mỗi trang là placeholder "Trang này chưa có ở bản Native — mở bằng AMD+" có nút mở app cũ.
6. Đăng ký trong `docs/gpui-migration/` cách chạy: `cargo run -p amdpit-desktop` với `AMDPIT_TOOLS_DATA_DIR` trỏ tới bản sao test.
Kiểm tra: build + test GPUI (router đổi trang, i18n, leak khi đổi trang), clippy. **Dừng chờ duyệt.**

## Giai đoạn E — Đợt 2 phần 2: khay hệ thống, đóng/ẩn, single-instance (KẾ HOẠCH TRƯỚC)
1. Tray bằng crate `tray-icon` (đã có trong `Cargo.lock` qua Tauri — dùng đúng phiên bản đó; nêu rõ trong kế hoạch), menu tối thiểu: Mở, Thoát. Sự kiện tray → channel → foreground (không cập nhật `App` đồng bộ từ callback OS).
2. Đóng cửa sổ → ẩn xuống khay / thoát theo `close_behavior` trong cấu hình hiện có (giữ nguyên ý nghĩa giá trị `ask/minimize/quit`; `ask` dùng `ModalHost` của `amdpit-ui`).
3. Single-instance cho chính app GPUI (mutex có tên khác app Tauri) + đưa cửa sổ lên khi mở lần 2.
4. Đo: RAM nhàn rỗi, CPU nhàn rỗi, CPU khi ẩn; mục tiêu RAM ≤ 120 MB, CPU ẩn < 1%.
**Dừng chờ duyệt.**

## Giai đoạn F — Tổng kiểm tra Đợt 0–3
Chạy: `cargo test -p amdpit-core -- --test-threads=1`, `cargo test -p amdpit-host -p amdpit-ui -p amdpit-desktop`, `cargo clippy -p amdpit-host -p amdpit-ui -p amdpit-desktop --all-targets -- -D warnings`, `cargo check -p amdpit-tools`, `cargo check -p amdpit-cli`, `npm run typecheck`. Ghi bảng kết quả vào `docs/gpui-migration/tasks/final/F.report.md`. Claude sẽ build `build_test.bat`, chạy thử cả app cũ lẫn app GPUI, đo hiệu năng.
