## Báo cáo phiếu wave-3/codex-05

Trạng thái: XONG

Tệp đã sửa/tạo:

- `crates/amdpit-ui/Cargo.toml`
- `crates/amdpit-ui/src/lib.rs`
- `crates/amdpit-ui/src/input/mod.rs`
- `crates/amdpit-ui/src/input/ime.rs`
- `crates/amdpit-ui/src/input/layout.rs`
- `crates/amdpit-ui/src/input/fields.rs`
- `crates/amdpit-ui/examples/gallery.rs`
- `crates/amdpit-ui/tests/input.rs`
- `Cargo.lock` (đúng một dòng Cargo tự sinh theo ngoại lệ người dùng đã duyệt)
- `docs/gpui-migration/tasks/wave-3/codex-05.report.md`

Tóm tắt thay đổi:

- Thêm `TextInput` dùng `Focusable`, `EntityInputHandler` và `TextInputEvent`. Hỗ trợ chọn bằng chuột hoặc Shift, Home/End, Ctrl+A/C/X/V, Backspace/Delete, giới hạn độ dài, placeholder, trạng thái khóa và báo lỗi theo theme.
- Đổi vị trí UTF-16 của IME sang byte UTF-8 và xử lý vùng chọn tương đối trong phần đang soạn. Gạch chân phần đó và thay cả vùng khi xác nhận để tránh lặp chữ. Chỉ phát `Changed` khi nội dung đã xác nhận thay đổi.
- Dùng lại `unicode-segmentation = "=1.13.2"` đã có trong lockfile qua GPUI để di chuyển, xóa và giới hạn theo grapheme. Cargo chỉ thêm dòng `"unicode-segmentation",` trong danh sách phụ thuộc của `amdpit-ui`. Không thêm phiên bản hay cài package.
- Ô mật khẩu vẽ một dấu • cho mỗi grapheme, giữ giá trị gốc và chặn sao chép/cắt. Ánh xạ vị trí con trỏ theo chuỗi hiển thị.
- `TextArea` tự ngắt dòng và cuộn dọc. Enter xuống dòng, Ctrl+Enter phát `Submitted`.
- `NumberInput` kiểm tra dấu âm, phần thập phân và khoảng giá trị. Nút ± giới hạn kết quả theo min/max. Giá trị đang nhập dở không phát `Changed` và được khôi phục về giá trị hợp lệ gần nhất khi mất focus.
- `SearchBox` dùng icon tìm kiếm, nút xóa và timer nền 250 ms. Thay task cũ khi có giá trị mới, đối chiếu với từ khóa đã xác nhận để tránh mất sự kiện khi hủy phần đang soạn.
- Thêm khu nhập liệu vào gallery và 12 test GPUI. Test dùng đồng hồ giả lập, bao gồm mốc 249/250 ms, IME sau emoji, tiếng Việt dạng tổ hợp, clipboard, chọn bằng chuột, cuộn và mất focus.

Lệnh đã chạy và kết quả thật:

| Lệnh | Kết quả |
| --- | --- |
| `cargo fmt -p amdpit-ui -- --check` | Đạt sau khi chạy `cargo fmt -p amdpit-ui` để căn lại phần dựng cửa sổ test |
| `cargo check -p amdpit-ui --locked` | Đạt, mã thoát 0 |
| `$env:ITERATIONS='20'; cargo test --locked -p amdpit-ui --test input` | `12 passed; 0 failed` |
| `cargo test -p amdpit-ui` | 9 test component và 12 test nhập liệu đạt, 0 lỗi |
| `cargo clippy -p amdpit-ui --all-targets -- -D warnings` | Đạt, mã thoát 0 |
| `cargo build -p amdpit-ui --example gallery` | Đạt, mã thoát 0 |
| `cargo run --locked -p amdpit-ui --example gallery` | Chạy thử trên Windows, đóng gallery với mã thoát 0 |
| `git diff --check`, `git diff -- Cargo.lock` | Không lỗi khoảng trắng. Lockfile chỉ thêm một dòng đã duyệt |

Lần đầu chạy bộ nhập liệu có 5/10 test lỗi do khung đo tọa độ chiếm cả cửa sổ và cửa sổ giả lập chưa được kích hoạt. Đã sửa khung test, kích hoạt cửa sổ, chạy lại đạt 10/10 và bổ sung hai test về số nhập dở và hủy IME. Cargo vẫn cảnh báo thiếu `[lints]` ở manifest của `amdpit-core`, `amdpit-tools` và `amdpit-cli` ngoài phạm vi phiếu.

Trong gallery thật, gõ từng phím Telex bằng UniKey cho kết quả “Tiếng Việt có dấu”, “Xin chào” và “Việt Nam” trên hai dòng. Ô mật khẩu hiển thị ba dấu • cho “mật”. Nút + cho kết quả 0.5. Đổi từ giao diện tối sang sáng giữ nguyên nội dung. Ô tìm kiếm cập nhật “tiếng việt” sau khoảng chờ, bấm X trả về “Chưa có từ khóa”. Sau lần chạy giao diện này, đã bổ sung xử lý dấu thập phân cuối chuỗi và hủy phần đang soạn trong tìm kiếm, chạy lại test và build gallery.

Rủi ro / điểm cần Claude kiểm tra:

- Đã thử trực tiếp UniKey Telex trên Windows. Chưa thử VNI trên máy thật. Hai test IME kiểm tra thay thế vùng đang soạn và vị trí UTF-16 qua API GPUI.
- Mặc định ô số chỉ nhận số nguyên không âm. Khi bật số thập phân, dấu phân cách là dấu chấm. Gallery minh họa khoảng −10 đến 10 với bước 0.5.

Câu hỏi: Không còn câu hỏi mở. Không commit, không cài package.
