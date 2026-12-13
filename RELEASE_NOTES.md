### Nổi bật trong AMD+ V2.0.0

- **Tương thích Antigravity IDE 2.40.0 (44.9.1)**:
  - Cập nhật toàn bộ chuỗi nhận diện và vá tương thích cho Antigravity mới nhất cùng plugin tùy chọn `gemini-app`.
  - Khắc phục lỗi mất bảng thông tin trạng thái ở ô chat, sửa hiển thị lặp mục **Mức sử dụng** trong Cài đặt/Mô hình (loại bỏ icon thừa trước chữ Mô hình), và xóa trọn dòng nhập API Key khi bấm xóa.
- **Quản lý thành viên Codex Team (Team Members Manager)**:
  - Bổ sung popup quản lý thành viên Team đầy đủ: xem danh sách & hạn mức chỗ ngồi, lọc theo vai trò/trạng thái, mời thành viên (đơn/hàng loạt), đổi vai trò, hủy lời mời, xóa thành viên và kiểm tra hàng loạt email.
  - Giao diện đồng bộ chuẩn Light & Dark Mode của AMD+ với `SingleSelectDropdown`, hộp thoại xác nhận trong ứng dụng và thông báo toast tự ẩn.
- **Nhập tài khoản bằng J2TEAM Cookies (Codex, Cursor, Claude)**:
  - Hỗ trợ nhập đơn hoặc hàng loạt tệp `.json` xuất từ extension **J2TEAM Cookies** (không đặt mật khẩu) với giới hạn tốc độ an toàn (`<= 1 req/s`), báo tiến độ trực tiếp và cho phép dừng giữa chừng.
  - Hỗ trợ tùy chọn lưu tạm cookies mã hóa bằng **Windows DPAPI** theo tài khoản người dùng để bấm làm mới phiên nhanh chóng mà không lưu dữ liệu trần hay ghi log.
- **Đóng gói phát hành đơn tệp tối ưu**:
  - Biên dịch ở chế độ Release (`-O3 + LTO + strip + /GUARD:CF`), làm rối frontend và kiểm định thực thi WebView2 độc lập trước khi phát hành.
