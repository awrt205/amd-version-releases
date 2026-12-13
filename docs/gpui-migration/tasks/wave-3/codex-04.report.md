## Báo cáo phiếu wave-3/codex-04

Trạng thái: XONG

Tệp đã sửa/tạo:

- `scripts/gpui-migration/export-lucide-icons.cjs`
- `crates/amdpit-ui/assets/icons/*.svg` (217 tệp theo inventory, gồm 212 tệp mới và 5 tệp thay thế)
- `crates/amdpit-ui/assets/icons/LICENSE-lucide.txt`
- `crates/amdpit-ui/src/icons.rs` (sinh tự động)
- `crates/amdpit-ui/src/assets.rs`, `crates/amdpit-ui/src/lib.rs`
- `crates/amdpit-ui/src/components/mod.rs`, `crates/amdpit-ui/src/components/icon.rs`
- `crates/amdpit-ui/src/components/button.rs`, `crates/amdpit-ui/src/components/icon_button.rs`
- `crates/amdpit-ui/src/components/toggle.rs`, `crates/amdpit-ui/src/components/selection.rs`, `crates/amdpit-ui/src/components/tabs.rs`
- `crates/amdpit-ui/examples/gallery.rs`, `crates/amdpit-ui/tests/components.rs`
- `docs/gpui-migration/tasks/wave-3/codex-04.report.md`

Tóm tắt thay đổi:

- Xuất SVG từ `lucide-react` 0.562.0 đã có trong repo. Script chỉ dùng `fs` và `path`, đọc dữ liệu `__iconNode` bằng JSON, bỏ `key`, theo các tệp chuyển tiếp và giữ tên trong inventory. Chép nguyên giấy phép ISC và phần MIT của Feather.
- Sinh `IconName`, `ALL`, `path()` và ánh xạ `include_bytes!` từ cùng danh sách được sắp theo đường dẫn. `Assets` tìm nhị phân, không đọc đĩa lúc render.
- Thêm `Icon` có cỡ và màu theo theme. Chuyển `Button` và `IconButton` sang nhận `IconName`. Giữ màu trắng trên nút Primary/Danger và điều kiện xoay khi đang tải.
- Thêm `Checkbox` và `Switch` dùng chung vùng nhấp của nhãn và dấu chọn. Khi disabled, component không đăng ký callback. `RadioGroup` và `Tabs` chỉ phát sự kiện khi đổi lựa chọn.
- Giới hạn hai action mũi tên trong ngữ cảnh `AmdpitTabs`. Gallery giữ trạng thái, hiển thị ba nhóm icon theo tab và minh họa chọn tất cả kênh thông báo, từng kênh, trạng thái khóa và tần suất.
- Bổ sung test GPUI cho mọi asset, bật/tắt, trạng thái chọn một phần, disabled, chọn radio, nhấp tab, hai hướng phím và chuyển focus. Không dùng sleep.

Lệnh đã chạy và kết quả thật:

| Lệnh | Kết quả |
| --- | --- |
| `node --check scripts/gpui-migration/export-lucide-icons.cjs` | Đạt, mã thoát 0 |
| `node scripts/gpui-migration/export-lucide-icons.cjs` | `Exported 217/217 icons. Missing: 0` |
| `cargo fmt -p amdpit-ui -- --check` | Đạt, mã thoát 0 |
| `cargo test -p amdpit-ui all_lucide_icons_load_and_render` | Sau khi sửa tọa độ, `1 passed; 0 failed` |
| `cargo test -p amdpit-ui` | `test result: ok. 9 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.71s` |
| `$env:ITERATIONS='10'; cargo test -p amdpit-ui --test components` | `test result: ok. 9 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 6.39s` |
| `cargo clippy -p amdpit-ui --all-targets -- -D warnings` | Đạt, `target(s) in 10.74s` |
| `cargo build -p amdpit-ui --example gallery` | Đạt, `target(s) in 5.95s` |
| `cargo check -p amdpit-ui` | Đạt, `target(s) in 5.12s` |
| `git diff --check -- crates/amdpit-ui scripts/gpui-migration/export-lucide-icons.cjs` | Đạt sau khi chuẩn hóa xuống dòng |
| `git status --short` | Ngoài phạm vi phiếu có 2 tệp tài nguyên đã thay đổi trước khi bắt đầu, liệt kê bên dưới |

Kiểm tra bổ sung bằng Node và PowerShell:

- So sánh từng phần tử và thuộc tính với module gốc theo bảng export của Lucide. Lần đầu thấy 15 SVG có thuộc tính tọa độ bị đổi sai do dùng chung hàm đổi tên tệp. Test hồi quy tái hiện `AlertCircle missing x1=`. Đã sửa để giữ nguyên tên thuộc tính, sinh lại và chạy lại test. Đối chiếu cuối cùng cho kết quả `{ inventory: 217, variants: 217, aliases: 24, invalid: [] }`.
- Phân tích XML và kiểm tra thuộc tính gốc cho kết quả `XML files 217, invalid 0`. SHA-256 của bản giấy phép và tệp nguồn giống nhau.
- Mô phỏng xuất lại trong bộ nhớ cho kết quả `Compared 218 generated files to disk. Changed: 0` (217 SVG và `icons.rs`). Chèn tên thiếu giữa hai tên hợp lệ trong bộ nhớ cho kết quả `Exported 2/3 icons. Missing: 1`, in đúng `CodexMissingIconForTest` và vẫn xử lý tên tiếp theo.

Rủi ro / điểm cần Claude kiểm tra:

- Đã build gallery, chưa mở cửa sổ thật. Có thể chạy `cargo run -p amdpit-ui --example gallery` để xem icon và các điều khiển trên nền sáng/tối.
- Khi tích hợp, gọi `Tabs::init(cx)` một lần ở lúc khởi động để đăng ký phím. Mũi tên đi vòng qua hai đầu danh sách khi thanh tab có focus. Bấm checkbox đang chọn một phần sẽ yêu cầu chọn tất cả.
- Script phụ thuộc cấu trúc ESM của phiên bản Lucide hiện có. Nên chạy lại kiểm tra khi nâng phiên bản. Cargo vẫn báo thiếu cấu hình kế thừa lints ở manifest của `amdpit-core`, `amdpit-cli` và `amdpit-tools`.
- Hai tệp `src-tauri/resources/bettergravity-catalog.json` và `src-tauri/resources/bettergravity-patcher.zip` đã có thay đổi trước phiếu, tôi giữ nguyên. Không sửa manifest hoặc lockfile, không cài package, không commit.

Câu hỏi: Không có.
