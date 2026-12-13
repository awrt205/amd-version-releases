# Phiếu wave-1 / antigravity-06 — Sửa các nguồn tốn CPU khi nhàn rỗi / ở khay

**Người làm:** Antigravity (code chính)  **Nghiệm thu:** Claude  **Kiểm tra chéo + đo lại:** Codex
**Skill:** `amd-gpui-migration`. **CẦN KẾ HOẠCH TRƯỚC** → `antigravity-06.plan.md`, dừng chờ duyệt.
Nguồn: `docs/perf/2026-12-13-idle-cpu-investigation.md` mục 5–6 (8 đề xuất, có `tệp:dòng`).

## Phạm vi (giữ nguyên 100% chức năng — AGENT.md §5.1)
Làm các mục 1–7 của báo cáo (Critical, High, Medium). Mục 8 (build.rs) bỏ qua.
Yêu cầu riêng cho mục 1 (Discord Presence): **Rich Presence phải vẫn hiển thị đúng như cũ**. Kế hoạch phải nêu chính xác bit `capabilities` nào cần giữ và cách kiểm chứng (đọc mã hiện tại xem dùng những sự kiện gateway nào). Nếu không chắc chắn được, chỉ làm phần (b) lọc frame sớm + (c) ngắt khi không cần, không đổi `capabilities`.
Mọi cache mới phải có khóa đủ trường (`(path, len, mtime)`…) và bị xóa khi dữ liệu nguồn đổi (ghi/xóa/chuyển tài khoản, cài/gỡ CLI).

## Kiểm tra bắt buộc
`cargo check -p amdpit-tools`, `cargo test -p amdpit-core -- --test-threads=1`, test đơn vị cho từng cache (hết hạn/invalidate). Không build exe — Claude build, chạy thật và đo lại bằng `scripts/perf-baseline.ps1` (idle + minimized), so với `docs/perf/2026-12-13-gpui-wave0-baseline.md`.

## Thứ tự
Sau `antigravity-05` (sửa khóa dữ liệu), trước `antigravity-04` (tách bootstrap).

## Cấm
commit/push/reset/clean, đổi hành vi/schema dữ liệu, tắt chức năng nền.
