# Nhật ký thay đổi — AMD+Pit (AMD+)

> **Tác giả & Chủ sở hữu dự án:** **AMD+**

## [1.0.0] — Bản phát hành hợp nhất AMD+Pit

### Nâng cấp mới
- **Hệ thống Bàn giao ngữ cảnh liên ứng dụng (Cross-App Context Handoff):**
  - Bổ sung **Watchdog nền** giám sát `% Context Window` và `% Quota còn lại` của Antigravity, Codex, Claude.
  - Bộ nén **Hybrid** (trích xuất offline 0-token bằng Rust từ transcript + trạng thái Git, kèm tùy chọn tinh gọn bằng LLM).
  - Tự động đồng bộ `.amd-handoff/LATEST.md` (kèm `.git/info/exclude` cục bộ) và hỗ trợ mở nhanh phiên tiếp nối trên Codex CLI / Claude CLI / Clipboard.
- **Mạng kết nối MCP đa-AI (Cross-App MCP Mesh):**
  - Mở rộng `amdpit-cli mcp` thêm 15 công cụ MCP cho Handoff, Shared Artifacts, Delegated Tasks, Exclusive File Locks và Ghi chú phối hợp.
  - Bổ sung trình **Kết nối 1-Click MCP Bridge & Skill** cho 7 ứng dụng: Antigravity, Codex, Claude Code, Claude Desktop, Cursor, Windsurf, Gemini CLI.
  - Thêm trang giao diện **Handoff & Mesh** (4 tab trực quan) trên thanh điều hướng chính.
- **Sửa lỗi nhận diện tài khoản "Hiện tại":**
  - Kiểm tra nghiêm ngặt phiên đăng nhập thực tế trên App (Antigravity Desktop/IDE và Codex); nếu tài khoản đang dùng trên App không nằm trong danh sách đã lưu, không gắn nhãn "Hiện tại" cho bất kỳ thẻ nào.
- **Đồng bộ thương hiệu toàn hệ thống sang AMD+Pit (`amdpit`):**
  - Chuẩn hóa toàn bộ crate (`amdpit-core`, `amdpit-cli`, `amdpit-tools`), lệnh CLI (`amdpit-cli`), biến môi trường (`AMDPIT_TOOLS_*`), thư mục dữ liệu (`~/.amdpit` có tự động liên kết từ `~/.amd+`), tài liệu Markdown tiếng Việt có dấu và thông tin chủ dự án **AMD+**.
