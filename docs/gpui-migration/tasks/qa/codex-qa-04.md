# Phiếu codex-qa-04 — Soạn kế hoạch chi tiết các đợt CHƯA LÀM (Đợt 4–11)

**Người làm:** Codex (phân tích, viết tài liệu)  **Nghiệm thu:** Claude

## Bối cảnh
Người dùng chốt phạm vi hiện tại chỉ làm Đợt 0–3. Các Đợt 4–11 phải được ghi lại **đủ chi tiết để người/agent sau làm tiếp mà không cần đọc lại toàn bộ lịch sử**.

## Nguồn phải đọc
`docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md` (mục 3 Đợt 4–11, mục 5 rủi ro), `docs/gpui-migration/inventory/*` (SUMMARY, pages.json, commands.json, events.json, storage-keys-classification.md), `docs/gpui-migration/parity/*.md` (đặc biệt `wave-4-core.md` đã chi tiết), `docs/perf/2026-12-13-*.md`, các báo cáo QA `docs/gpui-migration/tasks/qa/*.report.md`, `docs/gpui-migration/waves/*.md`, `crates/amdpit-ui/src/**` (component đã có), `crates/amdpit-host/src/**`.

## Đầu ra: `docs/gpui-migration/KE_HOACH_CON_LAI_DOT_4_11.md` (tiếng Việt có dấu)
Cho **mỗi đợt 4–11**:
1. Mục tiêu, danh sách trang (theo `pages.json`: tên trang, tệp React chính, số dòng, số lệnh IPC, store/hook).
2. Danh sách lệnh/sự kiện cần tách `*_impl` (trích từ `commands.json`/`events.json`, nhóm theo module), ước lượng độ khó.
3. Component `amdpit-ui` cần dùng; component còn thiếu phải làm thêm.
4. Các mục ⚠️ khó (từ parity) và hướng xử lý đề xuất.
5. Phiếu việc đề xuất (chia nhỏ, mỗi phiếu ≤ 1 ngày công agent), thứ tự, phụ thuộc.
6. Tiêu chí nghiệm thu + test + số đo hiệu năng mục tiêu.
7. Ước lượng thời gian (giờ công agent) có cơ sở (số dòng, số lệnh).
Thêm các mục chung: tổng ước lượng, rủi ro hàng đầu (gồm lỗi #390 xuất dữ liệu nhạy cảm từ codex-qa-02, lỗi lệnh không tồn tại `handoff_detect_runtimes`/`wakeup_cancel_scope`/`wakeup_release_scope`, 21 lệnh chưa đăng ký cần xác minh), điều kiện tiên quyết (Đợt 0–3 phải xong những gì), cách khởi động lại công việc (lệnh backup, skill, phiếu mẫu).

## Được phép
Chỉ tạo `docs/gpui-migration/KE_HOACH_CON_LAI_DOT_4_11.md` và báo cáo `docs/gpui-migration/tasks/qa/codex-qa-04.report.md`. Không sửa mã, không commit.
