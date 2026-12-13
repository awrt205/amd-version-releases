# Phiếu wave-3 / codex-06 — Lớp phủ: Popover, Select/Dropdown, Modal host, Toast host, Progress host

**Người làm:** Codex  **Người nghiệm thu:** Claude  **Đợt:** 3
**Skill:** `amd-gpui-migration`, `gpui-test`.

## Yêu cầu
1. `Popover` (entity hoặc `window.use_state`): mở/đóng, vị trí bằng `anchored()` + `deferred()`, tự lật khi sát mép (`AnchoredFitMode`), đóng khi bấm ra ngoài / Esc.
2. `Select<T>` (dropdown 1 lựa chọn, có tìm kiếm tùy chọn khi > 10 mục; danh sách > 100 mục dùng `uniform_list`), `MultiSelect` (dạng chip). Điều khiển bàn phím ↑/↓/Enter/Esc. Giao diện theo `.single-select-menu` trong `src/styles/components.css`.
3. `ModalHost` (Global/entity cấp cửa sổ) thay `GlobalModal` + `AppDialogHost` của React (`src/components/GlobalModal.tsx`, `src/components/AppDialogHost.tsx`): xếp chồng nhiều modal, chỉ modal trên cùng nhận Esc (tương đương `useEscCloseTopmost`), bẫy focus (tương đương `useModalFocusTrap`), nền mờ **không dùng blur** (AGENT.md §5.5), không phụ thuộc animation để hiển thị (bài học lỗi nút X: trạng thái cuối luôn hiển thị được). API: `ModalHost::open(cx, builder) -> ModalId`, `close(id)`. Hộp `confirm(title, body, actions)` dựng sẵn.
4. `ToastHost` thay `src/components/ToastHost.tsx`: kiểu success/error/info/warning, tự ẩn sau N giây (timer executor, task lưu trong field, dừng khi hover), tối đa 5 toast, xếp góc theo React.
5. `ProgressHost` thay `src/components/ProgressHost.tsx`: thanh tiến trình toàn cục có tiêu đề, phần trăm/không xác định, hủy được.
6. Hiệu ứng: chỉ fade/slide ngắn, tôn trọng `theme.reduced_motion` và `PerfMode::Optimized` (khi đó tắt animation). Không animation vô hạn.
7. Thêm khu demo vào `examples/gallery.rs`.

## Được phép sửa / tạo
`crates/amdpit-ui/**`, báo cáo `docs/gpui-migration/tasks/wave-3/codex-06.report.md`.

## Test bắt buộc (không sleep, dùng `advance_clock`)
Popover đóng khi bấm ngoài/Esc; Select chọn bằng chuột và bàn phím; 2 modal chồng nhau: Esc chỉ đóng modal trên; focus không thoát khỏi modal bằng Tab; Toast tự ẩn sau thời gian, hover thì giữ; tối đa 5 toast; reduced_motion → không có animation; leak check (`assert_no_new_leaks`) khi mở/đóng modal và toast. `cargo test -p amdpit-ui`, clippy `-D warnings`, build gallery.

## Cấm
commit/push/reset/clean, crate mới, sửa ngoài `crates/amdpit-ui`.
