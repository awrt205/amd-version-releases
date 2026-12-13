# Biên bản Đợt 1 — Tách backend khỏi Tauri (đang thực hiện)

**Backup:** `..\amd+_backups\wave-1-20261213-2052\`, tag `gpui-wave-1-start`, dữ liệu test `..\amd+_testdata\wave-1`.

| Phiếu | Agent | Trạng thái | Commit |
|---|---|---|---|
| codex-01 — sửa lỗi bấm X không hiện hộp Đóng cửa sổ | Codex | Đạt — **đã thử trên app thật 21:23**: bấm X trên thanh tiêu đề khi cửa sổ mất focus > 15 giây → hộp hiện ngay | ad6cda0 |
| antigravity-01 — crate `amdpit-host` | Antigravity | Đạt (7 test, clippy sạch) | fe5d251 |
| codex-02 — mirror 7 khóa cài đặt UI | Codex | Đạt (typecheck). Lưu ý: chép một lần; **Đợt 10 phải đồng bộ lại lần cuối** trước cutover | 5fc65ad |
| antigravity-02 — nối `amdpit-host` vào Tauri | Antigravity | Kế hoạch đã duyệt (kèm điều chỉnh không dùng `blocking_show`), đang triển khai | — |
| antigravity-03 — điều tra CPU nhàn rỗi | Antigravity | Đã giao, chạy sau 02 | — |

Bản build thử: `build_test.bat` 21:08–21:12 đạt, AMD+.exe SHA-256 5947A6DD…498449D.

## Nhật ký hạn mức agent (quy tắc: < 30% ở bất kỳ cửa sổ nào → dừng app đó, giao hết cho app còn lại)
| Thời điểm | Codex (5 giờ / tuần còn) | Antigravity (5 giờ / tuần còn) | Hành động |
|---|---|---|---|
| 2026-12-13 22:37 | 47% / 92% | 83% / 53% | Cả hai tiếp tục |
| 2026-12-13 22:48 | 38% / 90% | 83% / 53% | Cả hai tiếp tục; Codex giảm nhanh → kiểm tra 4 phút/lần |
| 2026-12-13 22:53 | 35% / 90% | 82% / 53% | Cả hai làm tiếp phiếu hiện tại (theo người dùng); Codex sát ngưỡng |
| 2026-12-13 22:58 | 100% (đã reset) / 90% | 82% / 53% | Codex tiếp tục codex-06 sau khi lỡ dừng |
| 2026-12-13 23:43 | 71% / 85% | 81% / 53% | Cả hai tiếp tục |
| 2026-12-14 03:18 | (Codex đã dừng) | 65% / 39% | Antigravity làm giai đoạn C |
