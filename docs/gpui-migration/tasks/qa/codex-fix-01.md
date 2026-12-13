# Phiếu sửa lặt vặt codex-fix-01 — Lệnh test `local_mcp` không tồn tại trong tài liệu

**Người làm:** Codex (sửa lặt vặt)  **Nghiệm thu:** Claude

Phát hiện trong `codex-qa-01`: `cargo test -p amdpit-cli --test local_mcp` lỗi `no test target named local_mcp` (có sẵn từ trước, crate `amdpit-cli` không có test tích hợp).

## Việc
1. Sửa tài liệu cho đúng thực tế (không thêm test mới trong phiếu này):
   - `README.md` mục "Lệnh phát triển & đóng gói": thay dòng `cargo test -p amdpit-cli --test local_mcp` bằng `cargo check -p amdpit-cli` (kèm chú thích ngắn tiếng Việt có dấu: "chưa có bộ test tích hợp MCP").
   - `docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md` mục 2.2: tương tự.
   - Lưu ý: `README.md` hiện bị hiển thị lỗi mã hóa ký tự khi đọc bằng PowerShell 5.1 — giữ nguyên mã hóa gốc của tệp (UTF-8), chỉ sửa đúng dòng đó.
2. Đề xuất (chỉ viết vào báo cáo, không làm) một phiếu sau để bổ sung test tích hợp MCP cục bộ: cần kiểm tra gì, đặt ở đâu.

## Được phép sửa
`README.md` (1 dòng), `docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md` (1 dòng), báo cáo `docs/gpui-migration/tasks/qa/codex-fix-01.report.md`.

## Kiểm tra
`git diff` chỉ 2 dòng đổi; tệp vẫn UTF-8 hợp lệ. Không commit.
