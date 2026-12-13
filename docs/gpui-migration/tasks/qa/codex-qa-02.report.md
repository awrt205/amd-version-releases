## Báo cáo phiếu qa/codex-qa-02

Trạng thái: XONG

### Tệp đã sửa/tạo:
- Sửa `docs/gpui-migration/parity/wave-4-core.md`.
- Tạo `docs/gpui-migration/tasks/qa/codex-qa-02.report.md`.

### Tóm tắt thay đổi:
- Điền cột **Hành vi cũ (React)** cho 278 lệnh và 15 sự kiện. Giữ nguyên số thứ tự, nhãn, các cột GPUI, test và trạng thái để Claude và Antigravity tiếp tục nghiệm thu.
- Thêm 267 mục để tra thao tác, điều kiện bật/tắt, tham số, phản hồi khi thành công hoặc lỗi, lọc, chọn, kéo thả, phím tắt, lưu bền, lịch làm mới và khóa dịch. Số # trong mô tả liên kết thao tác với bảng lệnh.
- Phân nhóm Dashboard 49 mục, Accounts / Overview 60, Settings 95, Manual 9, Floating card 24 và SideNav / bố cục 30. Gộp accounts và overview theo cách App mở AccountsPage tại `src/App.tsx:4391`. Nhóm SideNav bao gồm sự kiện chung của cửa sổ chính.
- Tổng hợp 560 mục đối chiếu và liệt kê 62 mục ⚠️. Nhãn trang của lệnh có thể trùng nhau. Tổng số tính theo ID riêng, gồm cả lệnh dùng gián tiếp và các mục bổ sung về store.

### Lệnh đã chạy và kết quả thật:
- `Get-Content -Encoding UTF8`, `rg`, `git grep -n` và `node -e` để đọc mã, lần theo component, store, hook, service và các điểm phát sự kiện Rust. Tìm theo tên trong `src/` chỉ thấy `handleOpenReleaseHistory` ở `src/pages/SettingsPage.tsx:3402` và `src/pages/SettingsPage.tsx:3629`. Không tìm thấy tên của #177, #288, #290 trong `src/`.
- `node -e` đọc UTF-8 nghiêm ngặt, so với `git show HEAD:docs/gpui-migration/parity/wave-4-core.md` và kiểm tra bảng. Kết quả `original=293, rows=560, warnings=62, refs=1268, unique=1258, files=186, errors=[], utf8=true`. Mỗi dòng có 7 cột, ID liên tục, ít nhất một nguồn, các cột ngoài hành vi cũ của 293 dòng gốc giữ nguyên. Tất cả tham chiếu trỏ tới dòng có nội dung. Danh sách ⚠️ khớp với bảng.
- Đối chiếu tên lệnh và sự kiện với vị trí gọi, khai báo hằng hoặc điểm phát. Riêng #293 dùng `TauriEvent.WINDOW_FOCUS` tại `src/hooks/useFloatingCardAppearance.ts:47`.
- `git diff --check -- docs/gpui-migration/parity/wave-4-core.md` đạt, không có cảnh báo. `git diff --numstat -- docs/gpui-migration/parity/wave-4-core.md` trả về `621 293`.
- `git status --short -uall` cho thấy thay đổi song song trong `crates/amdpit-host/`, `src-tauri/src/host.rs`, `src-tauri/src/lib.rs` và báo cáo antigravity-05. Đã giữ nguyên các tệp này. Không sửa mã nguồn, không commit.
- Chỉ rà soát tĩnh. Không build, chạy ứng dụng hay test hồi quy. Kiểm tra tham chiếu xác nhận vị trí nguồn, chưa xác nhận hành vi lúc chạy hoặc mức tương đương GPUI.

### Rủi ro / điểm cần Claude kiểm tra:
- **#390 — Xuất dữ liệu nhạy cảm.** Khi tùy chọn xuất thông tin nhạy cảm tắt, nếu phân tích JSON thất bại, hai nhánh vẫn trả hoặc hiển thị chuỗi gốc tại `src/pages/AccountsPage.tsx:443` và `src/pages/AccountsOverviewView.tsx:997`. Dùng dữ liệu giả có trường nhạy cảm và JSON hỏng để kiểm tra cả lúc mở hộp lẫn khi bỏ chọn. Cần quyết định cách xử lý an toàn trước khi áp dụng hành vi này trên GPUI.
- **#177, #288, #290 — Thẻ nổi native.** Chỉ xác định được lệnh hoặc điểm phát ở `src-tauri/src/commands/system_app_commands.rs:505`, `src-tauri/src/modules/floating_card_window.rs:138` và `src-tauri/src/modules/native_surface.rs:419`. Cần kiểm tra riêng luồng native trước khi kết luận phía React có nhận hoặc gửi.
- **#135, #494 — Lịch sử phát hành.** Controller có hàm mở và view có hộp hiển thị tại `src/pages/SettingsPageView.tsx:582`. Chưa xác định được nút gọi hàm này trong view. Chưa tính là luồng truy cập được từ Settings.

### Câu hỏi:
Không có câu hỏi chặn phiếu kiểm tra.
