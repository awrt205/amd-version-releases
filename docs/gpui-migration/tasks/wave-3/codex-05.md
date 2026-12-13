# Phiếu wave-3 / codex-05 — Ô nhập liệu: TextInput, TextArea, NumberInput, SearchBox

**Người làm:** Codex  **Người nghiệm thu:** Claude  **Đợt:** 3
**Skill:** `amd-gpui-migration`, `gpui-test`.

## Mục tiêu
Bộ ô nhập liệu dùng cho toàn app (form tài khoản, tìm kiếm, cài đặt). Người dùng gõ **tiếng Việt qua IME (UniKey Telex/VNI)** — bắt buộc đúng.

## Yêu cầu
1. `TextInput` (entity, `Focusable`, `EntityInputHandler`) dựa trên `vendor/gpui/crates/gpui/examples/input.rs`: con trỏ, chọn bằng chuột/Shift+phím, Ctrl+A/C/X/V (clipboard GPUI), Home/End, Backspace/Delete theo grapheme, **IME composition (marked text) hiển thị gạch chân và thay thế đúng**, placeholder, disabled, `masked` (mật khẩu, hiển thị •), giới hạn độ dài tùy chọn. Phát sự kiện `TextInputEvent::{Changed(SharedString), Submitted, Blurred}` qua `EventEmitter`.
2. `TextArea` — nhiều dòng (Enter xuống dòng, Ctrl+Enter submit), cuộn dọc, wrap.
3. `NumberInput` — chỉ nhận số (cho phép âm/thập phân theo cấu hình), min/max, nút ±, giá trị không hợp lệ không phát `Changed`.
4. `SearchBox` — TextInput + icon `search` + nút xóa; **debounce** phát `Changed` sau 250 ms bằng `cx.background_executor().timer(..)` (task lưu trong field, giá trị mới hủy task cũ). Không chặn foreground.
5. Style theo theme hiện tại (viền, focus ring, màu lỗi) khớp `src/styles/components.css` (`input`, `.form-input`…).
6. Thêm vào `examples/gallery.rs` một khu nhập liệu (gồm ô mật khẩu, textarea, number, search hiển thị giá trị debounce).

## Được phép sửa / tạo
`crates/amdpit-ui/**`, báo cáo `docs/gpui-migration/tasks/wave-3/codex-05.report.md`.

## Test bắt buộc (`#[gpui::test]`, không sleep — dùng `advance_clock`)
- `simulate_input("Tiếng Việt có dấu")` → giá trị đúng; chọn tất cả + xóa; dán clipboard.
- Mô phỏng IME: dùng API `EntityInputHandler` (`replace_and_mark_text_in_range` rồi `replace_text_in_range`) như UniKey: "Tieng" → marked "Tiếng" → commit, kết quả `Tiếng` không lặp ký tự.
- Backspace xóa đúng 1 grapheme với ký tự tổ hợp (ví dụ `ệ` dạng NFD).
- Mật khẩu: nội dung render là `•`, giá trị thật giữ nguyên; Ctrl+C trong ô mật khẩu **không** sao chép.
- NumberInput chặn chữ, tôn trọng min/max.
- SearchBox: gõ 3 lần liên tiếp trong 250 ms → chỉ 1 sự kiện sau khi `advance_clock(250ms)`.
- `cargo test -p amdpit-ui`, `cargo clippy -p amdpit-ui --all-targets -- -D warnings`, build gallery.

## Cấm
commit/push/reset/clean, cài crate mới (nếu cần `unicode-segmentation` hãy kiểm tra nó đã có trong `Cargo.lock` qua gpui; nếu có thì dùng cùng phiên bản, ghi rõ trong báo cáo), sửa ngoài `crates/amdpit-ui`.
