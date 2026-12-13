# AMD+Pit (AMD+)

> **Tác giả & Chủ sở hữu dự án:** **AMD+**
> Ứng dụng quản lý đa tài khoản AI Desktop, giám sát hạn mức theo thời gian thực, tự động nén & bàn giao ngữ cảnh liên ứng dụng (**Cross-App Handoff**) và điều phối đa-AI qua **MCP Mesh**.

---

## Tính năng nổi bật

1. **Quản lý đa tài khoản AI tập trung (Antigravity, Codex, Claude, Cursor, Windsurf, Kiro, Copilot, Gemini CLI, Zed, Trae, Qoder...)**
   - Chuyển đổi tài khoản nhanh, hỗ trợ nhiều phiên làm việc độc lập (multi-instance) và kiểm tra **chính xác tài khoản đang đăng nhập thực tế trên App** (không gắn nhầm nhãn *"Hiện tại"* nếu tài khoản đang dùng không nằm trong danh sách).
   - Theo dõi hạn mức (quota) theo cửa sổ 5 giờ / tuần, lịch sử tiêu thụ token chi tiết từng phiên và từng bước gọi mô hình.

2. **Tự động nén & bàn giao ngữ cảnh liên ứng dụng (Cross-App Context Handoff — kiểu Herdr cho App Desktop)**
   - **Watchdog nền** tự động theo dõi `% Context Window` và `% Quota còn lại` của Antigravity, Codex, Claude.
   - Khi chạm ngưỡng cấu hình (mặc định `≥ 80%` context hoặc `≤ 10%` quota), bộ nén **Hybrid** tự động trích xuất transcript + trạng thái Git (0 token bằng Rust, tùy chọn tinh gọn qua LLM) thành **Handoff Capsule** siêu gọn (~1.5–4 KB).
   - App đích (Claude, Codex, Antigravity, Cursor...) tự động nhận lại phần đang làm dở qua MCP hoặc nút **Tiếp tục trên App X**.

3. **Kết nối MCP liên-app & phân công việc đa-AI (MCP Mesh)**
   - Tích hợp sẵn Rust MCP Server (`amdpit-cli mcp`) kết nối với ứng dụng desktop AMD+ qua WebSocket cục bộ có xác thực.
   - Cho phép một AI (ví dụ **Codex**) đọc & phân tích mã nguồn, đẩy **Shared Artifact** lên kho chung rồi giao việc (**Delegated Task**) cho **Antigravity** hoặc **Claude** làm song song, kèm **Khóa tệp (File Locks)** chống ghi đè.
   - **Kết nối 1-Click MCP Bridge** tự động sao lưu cấu hình gốc (`.amd-backup`), gắn `amdpit-mesh` và cài Skill điều phối cho 7 ứng dụng Desktop/CLI.

---

## Cấu trúc dự án

- `src/` — Giao diện React + TypeScript + Vite.
- `src-tauri/` — Lõi ứng dụng Desktop Rust/Tauri (`amdpit-tools` / `amdpit_tools_lib`).
- `crates/amdpit-core/` — Thư viện lõi chia sẻ giữa ứng dụng Desktop và CLI (lưu trữ dữ liệu `.amdpit`, giao thức tự động hóa `amdpit_protocol`).
- `crates/amdpit-cli/` — Công cụ dòng lệnh `amdpit-cli` & máy chủ MCP (`amdpit-cli mcp`).
- `skills/` — Bộ kỹ năng tích hợp sẵn cho các AI Agent (`amdpit-local`, `amd-handoff-mesh`).

---

## Lệnh phát triển & đóng gói

```powershell
# Cài phụ thuộc Frontend
npm install

# Kiểm tra kiểu TypeScript & build giao diện sản xuất (dist/)
npm run build

# Chạy kiểm thử Rust lõi & tích hợp MCP
cargo test -p amdpit-core
cargo check -p amdpit-cli  # chưa có bộ test tích hợp MCP

# Build nhanh AMD+.exe có nhúng sẵn giao diện (profile ci)
$env:CARGO_TARGET_DIR = "target-amd-build"
cargo build --profile ci --package amdpit-tools --features tauri/custom-protocol

# Build bản Release tối ưu cho cả CLI và ứng dụng Desktop
cargo build --release --package amdpit-cli --package amdpit-tools --features tauri/custom-protocol
```

---

## Dữ liệu & biến môi trường

- Thư mục lưu dữ liệu mặc định: `~/.amdpit` (tự động nhận & liên kết dữ liệu cũ từ `~/.amd+` nếu có để không mất tài khoản đã lưu).
- Biến môi trường hỗ trợ:
  - `AMDPIT_TOOLS_PROFILE=dev` — chạy tách biệt trên thư mục `~/.amdpit_dev`.
  - `AMDPIT_TOOLS_DATA_DIR=<đường_dẫn>` — chỉ định thư mục lưu trữ tùy chỉnh.

---

© **AMD+** — Dự án được tạo lập và phát triển bởi **AMD+**.
