## Báo cáo phiếu qa/codex-qa-04

Trạng thái: XONG

### Tệp đã sửa/tạo:
- Tạo [KE_HOACH_CON_LAI_DOT_4_11.md](../../../../KE_HOACH_CON_LAI_DOT_4_11.md).
- Tạo `docs/gpui-migration/tasks/qa/codex-qa-04.report.md`.

### Tóm tắt thay đổi:
- Soạn kế hoạch bàn giao tám đợt chưa thực hiện. Phạm vi hiện hành vẫn là **Đợt 0–3**. Tài liệu không mở cổng triển khai Đợt 4.
- Ghi điều kiện nền, thứ tự phụ thuộc, ví dụ backup và khôi phục, phiếu mẫu X4-01, cổng build, kiểm thử, đối chiếu dữ liệu, đo hiệu năng và đường lùi. Tách 6a/6b/6c và 7a/7b/7c để từng lô có mốc và kết quả độc lập.
- Liệt kê 48 ID Page trên 43 tệp chính, 58.773 dòng sau khi loại trùng tệp, số lệnh gán/trực tiếp, store và hook từng trang. Đợt 9 là tích hợp và đối soát phần chưa phân trang. Đợt 10–11 kiểm lại phạm vi đã chuyển.
- Nhóm 1.383 lệnh và 116 sự kiện theo tệp nguồn. 1.768 lượt tham chiếu trong sáu bảng gồm 1.639 lượt lệnh và 129 lượt sự kiện. Mã phiếu dùng lại dẫn về lô đã tính công. Thêm 267 dòng chi tiết giao diện Đợt 4 cho tổng cộng 2.035 mục đối chiếu.
- Xử lý trong kế hoạch cả 62 mục ⚠️ Đợt 4, phân biệt với rủi ro đề xuất ở các đợt sau. Ghi điểm cần quyết định cho #390, ba tên gọi chưa tìm thấy khai báo, 21 lệnh có `registered=false` và bảy khóa cần đồng bộ lần cuối.
- Dự toán **5.786 giờ công agent** với 1.204 phiếu đề xuất, mỗi phiếu tối đa 6 giờ. Trong đó 1.342 giờ tách hoặc xác minh lệnh, 191 giờ sự kiện, 888 giờ UI trang chính, 954 giờ việc bổ sung, 2.075 giờ đối chiếu và 336 giờ nghiệm thu. Đây là mô hình dự toán, không phải thời gian đã đo.

### Lệnh đã chạy và kết quả thật:
- `Get-Content -Encoding UTF8`, `git ls-files`, `rg -n` và `node -e` để đọc kế hoạch, kiểm kê, sáu bảng parity, hai báo cáo hiệu năng 13/12, báo cáo QA, biên bản, mã nguồn hai crate và các script liên quan. Kết quả đối chiếu tĩnh cho thấy 21 tên gắn cờ chưa xuất hiện theo mẫu đăng ký trực tiếp trong `src-tauri/src/lib.rs`. Chưa kiểm tra đăng ký lúc chạy.
- `git diff --stat da34cac HEAD` tại `ffe7580` chỉ có phiếu tổng `antigravity-final-0-3.md` mới. Đã cập nhật điều kiện theo A–F, tên bootstrap, mục tiêu RAM giai đoạn E và việc chuyển QR sang Đợt 8. `git diff --name-only da34cac -- docs/gpui-migration/inventory docs/gpui-migration/parity docs/perf crates/amdpit-ui/src crates/amdpit-host/src` không có đầu ra.
- Dùng `node -e` đọc lại UTF-8 nghiêm ngặt và đối chiếu trong bộ nhớ. Lần đầu phát hiện lệch số mục ở bảng 9 vì ba sự kiện đứng trước phần chưa phân loại. Đã sửa và chạy lại. Kết quả `pages=48, tables=34, links=83, rows=1768, unique=1499, commands=1383, events=116, warningCount=62, marked=21, errors=[]`.
- Kiểm tra độc lập mô-đun, phiếu và tổng công. Kết quả `seen=1499, errs=[], xs=159, us=148, loc=58773`, 426 phiếu D/E, 415 phiếu Q, 56 phiếu G. Tổng 1.204 phiếu và 5.786 giờ khớp bảng dự toán.
- `git status --short -uall` và `git diff --no-index --check` với tệp mới để rà phạm vi và khoảng trắng. Không chạy lại trình sinh inventory, không chạy backup, build, test ứng dụng hay đo hiệu năng trong phiếu tài liệu. Không sửa mã và không commit.

### Rủi ro / điểm cần Claude kiểm tra:
- **High · Dữ liệu và kiểm kê.** Cần quyết định xử lý an toàn khi xuất JSON lỗi ở `src/pages/AccountsPage.tsx:443` và `src/pages/AccountsOverviewView.tsx:997`. Chạy lại `scripts/gpui-migration/inventory.cjs:329` và dòng 370 trên bản sao riêng để tránh ghi đè parity đã biên soạn.
- **High · Điều kiện mở lại.** Xác minh kết quả 05b, bootstrap, CPU nền, khóa hai chiều và biên bản tổng kết F. Phiếu giao việc chưa chứng minh các điều kiện đã đạt. Các thay đổi Rust xuất hiện song song ở `src-tauri/src/commands/` và `src-tauri/src/modules/` được giữ nguyên.
- **Medium · Sai số dự toán.** Số dòng chỉ phản ánh tệp chính, nhiều trang ủy quyền cho view và controller khác. Mức 5.786 giờ tính kiểm tra toàn bộ sáu bảng một lần ở Đợt 10 và trên ba hệ ở Đợt 11. Chưa tính thời gian chờ beta, ký và phê duyệt. Cần hiệu chỉnh định mức bằng các phiếu đầu khi mở lại.

### Câu hỏi:
Không có câu hỏi chặn việc bàn giao tài liệu.
