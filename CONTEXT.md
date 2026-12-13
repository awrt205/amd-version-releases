# Ngữ cảnh dự án AMD+Pit

> **Chủ dự án:** **AMD+**

**AMD+Pit** (`AMD+`) là ứng dụng quản lý tài khoản cục bộ, kết nối nhà cung cấp mô hình AI, bàn giao ngữ cảnh liên ứng dụng (**Cross-App Handoff**) và điều phối đa-AI qua **MCP Mesh** cho các công cụ lập trình AI Desktop.

## Quy ước thuật ngữ

- **Nhà cung cấp chính thức (Official provider preset):**
  Cấu hình nhà cung cấp tích hợp sẵn, tuân theo giao thức và năng lực được công bố chính thức.
  _Tránh dùng:_ Nhà cung cấp tùy chỉnh.

- **Nhà cung cấp tùy chỉnh (Custom provider):**
  Điểm cuối (endpoint) và giao thức do người dùng tự cấu hình, không bị ràng buộc bởi mẫu chính thức.
  _Tránh dùng:_ Nhà cung cấp chính thức.

- **Tên hệ thống & lệnh CLI:**
  Toàn bộ gói Rust, lệnh CLI, biến môi trường và cấu hình MCP đều thống nhất dùng tiền tố `amdpit` (`amdpit-core`, `amdpit-cli`, `amdpit-tools`, `AMDPIT_TOOLS_*`, thương hiệu hiển thị **AMD+Pit / AMD+**).
