# Phiếu QA codex-qa-02 — Hoàn thiện danh sách đối chiếu chức năng Đợt 4 (Dashboard, Accounts Overview, Settings, Manual, Floating card)

**Người làm:** Codex (kiểm tra/rà soát)  **Nghiệm thu:** Claude

## Mục tiêu
`docs/gpui-migration/parity/wave-4-core.md` hiện chỉ có tên lệnh/sự kiện và cột "Hành vi cũ (React)" còn trống. Antigravity sẽ viết lại các trang này bằng GPUI ở Đợt 4; cần một danh sách đối chiếu **đủ chi tiết để test được** từng hành vi.

## Việc (chỉ đọc mã, không sửa mã nguồn)
Đọc các trang React và component/store/hook liên quan:
`src/pages/DashboardPage.tsx`, `src/pages/DashboardAllAccounts.tsx`, `src/pages/AccountsOverviewView.tsx`, `src/pages/AccountsPage.tsx`, `src/pages/SettingsPage.tsx`, `src/pages/SettingsPageView.tsx`, `src/pages/SettingsGeneralPanel.tsx`, `src/pages/ManualPage.tsx`, `src/pages/FloatingCardWindow.tsx`, `src/components/layout/SideNav*`, các store/hook chúng dùng.

Ghi vào `wave-4-core.md` (giữ bảng cũ, điền cột "Hành vi cũ (React)" và **bổ sung dòng** cho hành vi UI không gắn với lệnh):
- Mỗi nút/menu/ô nhập/công tắc: làm gì, gọi lệnh nào (tên `invoke`), tham số, cập nhật UI ra sao, lỗi hiển thị thế nào.
- Bộ lọc, sắp xếp, tìm kiếm, phân trang/ảo hóa, kéo-thả, phím tắt, chọn nhiều.
- Sự kiện backend nào trang lắng nghe và phản ứng (tên sự kiện → hành vi).
- Trạng thái lưu bền (khóa localStorage / durable setting nào, giá trị mặc định).
- Timer/đếm ngược/tự làm mới (chu kỳ).
- Văn bản i18n chính (khóa) cho tiêu đề/thông báo quan trọng.
Mỗi dòng ghi nguồn `tệp:dòng`. Đánh dấu ⚠️ các hành vi khó chuyển sang GPUI (ví dụ cần WebView, canvas phức tạp, drag-drop).

Cuối tệp thêm mục "Tóm tắt": tổng số hành vi, nhóm theo trang, danh sách ⚠️.

## Được phép sửa
Chỉ `docs/gpui-migration/parity/wave-4-core.md` và báo cáo `docs/gpui-migration/tasks/qa/codex-qa-02.report.md`. Không sửa mã, không commit.
