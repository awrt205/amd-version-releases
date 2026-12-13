# Chính sách bảo mật — AMD+Pit

> **Chủ sở hữu dự án:** **AMD+**

## Báo cáo lỗ hổng bảo mật

Nếu bạn phát hiện lỗi bảo mật liên quan đến lưu trữ thông tin đăng nhập, giao tiếp WebSocket cục bộ, hoặc cầu nối MCP của **AMD+Pit**, vui lòng không công khai chi tiết khai thác trước khi có bản vá. Hãy gửi báo cáo trực tiếp cho đội ngũ **AMD+** kèm:

1. Mô tả ngắn gọn nguyên nhân và mức độ ảnh hưởng.
2. Các bước tái hiện chi tiết.
3. Phiên bản **AMD+Pit** và hệ điều hành đang sử dụng.

## Cam kết bảo mật cục bộ

- Toàn bộ dữ liệu tài khoản, phiên bản nén Handoff và MCP Mesh đều được lưu **100% cục bộ** trên máy người dùng tại `~/.amdpit`.
- Giao tiếp giữa `amdpit-cli` và ứng dụng desktop **AMD+** chỉ lắng nghe trên `127.0.0.1` và yêu cầu mã xác thực ngẫu nhiên (`auth_token`) cho từng phiên khởi chạy.
