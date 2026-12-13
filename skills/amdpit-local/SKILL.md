---
name: amdpit-local
description: Kiểm tra tài khoản AMD+Pit, hạn mức (quota) còn lại và thời gian hồi phục; chuyển hoặc khởi chạy ứng dụng với tài khoản đã lưu; quản lý dịch vụ API Codex cục bộ và phối hợp MCP Mesh qua amdpit-cli.
---

# AMD+Pit Local CLI & MCP (Tác giả: AMD+)

Sử dụng máy chủ MCP `amdpit` (hoặc `amdpit-mesh`) khi đã kết nối. Nếu chưa kết nối MCP, chạy trực tiếp lệnh `amdpit-cli` kèm cờ `--json`. Dùng đường dẫn tệp cài đặt trong phần Cài đặt của **AMD+Pit** nếu `amdpit-cli` chưa nằm trong biến môi trường `PATH`.

Ứng dụng desktop **AMD+** và `amdpit-cli` phải dùng chung tài khoản hệ điều hành và cùng thư mục dữ liệu (`~/.amdpit` hoặc cùng biến `AMDPIT_TOOLS_DATA_DIR`). Dùng `check_connection` (`amdpit-cli doctor --json`) để kiểm tra tình trạng kết nối.

## Tài khoản và hạn mức (Quota)

1. Liệt kê nền tảng hỗ trợ qua `list_platforms` (`amdpit-cli account platforms --json`) và danh sách tài khoản qua `list_accounts` (`amdpit-cli account list <platform> --json`).
2. Đọc hạn mức đã lưu bằng `get_account_quota` (`amdpit-cli account quota <platform> <id> --json`). Khi cần làm mới trực tiếp, gọi `refresh_account_quota` (thêm `--refresh`).
3. Báo cáo rõ ràng trạng thái `stale`, `failed`, `unavailable` và khung thời gian hồi phục tương ứng.

## Chuyển tài khoản & Dịch vụ API cục bộ

- **Chuyển tài khoản:** gọi `switch_account` (`amdpit-cli account switch <platform> <id> --json`). Truyền `launchAfterSwitch: true` (hoặc `--launch`) nếu muốn mở/khởi động lại ứng dụng đích ngay.
- **Kiểm tra trạng thái Codex mặc định:** dùng `get_codex_default_status` (`amdpit-cli account codex-status --json`).
- **Quản lý thành viên Codex API Service:** dùng `list_api_service_members`, `add_api_service_members`, `remove_api_service_members` (hoặc `amdpit-cli api-service members|add|remove --json`).

## T3 Code

- Dùng `list_t3code_instances`, `list_t3code_providers`, `switch_t3code_provider_account` (hoặc `amdpit-cli t3code instances|providers|switch --json`).
