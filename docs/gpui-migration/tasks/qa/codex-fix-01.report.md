## Báo cáo phiếu qa/codex-fix-01

Trạng thái: XONG

### Tệp đã sửa/tạo:
- `README.md:47`
- `docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md:80`
- `docs/gpui-migration/tasks/qa/codex-fix-01.report.md` (tạo mới)

### Tóm tắt thay đổi:
- **Low · Lỗi tài liệu.** Hai dòng trên hướng dẫn chạy target `local_mcp` chưa tồn tại khiến Cargo dừng trước khi chạy test. Đã thay bằng `cargo check -p amdpit-cli` và chú thích “chưa có bộ test tích hợp MCP” trong khối PowerShell của README và bảng mục 2.2 của kế hoạch.
- Chỉ sửa tài liệu. Không đổi mã nguồn, thêm test hay commit.

### Lệnh đã chạy và kết quả thật:
- `git diff` và `git diff --numstat` xác nhận mỗi tệp có đúng một dòng thay thế (`1 1`), các lệnh khác giữ nguyên.
- `node -e` dùng `TextDecoder` với `fatal: true` kiểm tra UTF-8 và so sánh byte với `git show HEAD:<tệp>` sau khi áp dụng đúng phép thay thế dự kiến. Cả hai tệp đều hợp lệ, không BOM, mọi byte ngoài phần thay thế trùng khớp.
- `git ls-files --eol` trả về `i/lf w/lf` cho README và `i/crlf w/crlf` cho kế hoạch. `git diff --check` mặc định báo `trailing whitespace` ở dòng 80 do ký tự CR của CRLF gốc. `git -c core.whitespace=cr-at-eol diff --check` đạt, không có output. Không thay đổi cấu hình Git.

### Rủi ro / điểm cần Claude kiểm tra:
- `cargo check` chỉ kiểm tra biên dịch CLI. Phiếu này không chạy Cargo và chưa kiểm thử giao thức MCP. Chú thích nhóm tại `README.md:45` vẫn nhắc đến kiểm thử tích hợp MCP vì phiếu chỉ cho phép thay dòng 47.

### Đề xuất phiếu sau — Kiểm thử MCP cục bộ
- Tạo `crates/amdpit-cli/tests/local_mcp.rs`. Chạy binary `amdpit-cli mcp` qua stdin/stdout với `AMDPIT_TOOLS_DATA_DIR` trỏ vào thư mục tạm riêng của tiến trình con. Không cần mở ứng dụng thật.
- Gửi `initialize`, kiểm tra ID phản hồi, tên máy chủ `amdpit-tools` và khả năng hỗ trợ tools. Gửi `notifications/initialized` rồi `tools/list`, kiểm tra có `check_connection` và schema đầu vào.
- Gọi `tools/call` với tên công cụ không tồn tại, kiểm tra phản hồi lỗi đúng ID và gọi lại `tools/list` để xác nhận phiên còn hoạt động. Đặt thời hạn chờ, đóng stdin và kiểm tra tiến trình thoát, không để sót tiến trình khi test lỗi.
- Nghiệm thu bằng `cargo test -p amdpit-cli --test local_mcp`. Khi bộ test đạt, cập nhật lại hai tài liệu để đưa lệnh này vào quy trình.

### Câu hỏi:
Không có.
