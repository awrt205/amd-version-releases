# Phiếu wave-1 / antigravity-05b — Sửa phát hiện của codex-qa-03 (khóa dữ liệu, vòng 2)

**Người làm:** Antigravity  **Nghiệm thu:** Claude  **Kiểm tra chéo:** Codex
Đọc `docs/gpui-migration/tasks/qa/codex-qa-03.report.md` (1 P1 mới, 3 P2 mới, 2 mục "SỬA MỘT PHẦN").

## Hướng sửa Claude đề xuất (sửa tối thiểu; có cách tốt hơn thì giải thích trong báo cáo)
1. **P1 — hai lần mở Tauri sát nhau, bản chạy chính không giữ khóa:** trong `.setup` (lúc này plugin single-instance đã quyết định tiến trình nào là bản chính), nếu tiến trình **chưa** giữ `InstanceLock` thì thử `acquire` lại (vài lần trong ≤ 2 giây trên `RuntimeBridge`/thread nền, không chặn luồng chính). Lấy được → lưu vào `INSTANCE_LOCK`. Không lấy được và chủ khóa là GPUI → hành xử như nhánh chặn GPUI hiện có (nhưng an toàn vì đã ở trong Tauri: ẩn cửa sổ, thông báo, thoát qua đường thoát bình thường **không** chạy dọn dẹp nghiệp vụ — dùng cờ `startup_rejected` để `ExitRequested/Exit` bỏ qua dọn dẹp).
2. **P2 — test 2 tiến trình treo khi `RUST_TEST_THREADS=1`:** tiến trình con chạy với `--nocapture --test-threads=1 --quiet` hoặc gửi tín hiệu qua kênh riêng (file tạm/ống riêng) thay vì phân tích dòng stdout dùng chung với libtest; cha tìm `LOCKED <pid>` ở bất kỳ vị trí nào trong dòng. Có timeout cứng (ví dụ 20 giây) để test thất bại thay vì treo.
3. **P2 — vòng thử lại chậm:** chỉ gọi `processes_fresh()` tối đa 1 lần cho cả vòng; tổng thời gian chờ ≤ 300 ms tính cả quét tiến trình.
4. **P2 — metadata GPUI cũ chặn nhầm:** trước khi chặn vì `ui == Gpui`, xác minh PID GPUI còn sống; PID chết → coi như không rõ (thử lại / tiếp tục).
5. Hai mục "SỬA MỘT PHẦN" còn lại: xử lý theo khuyến nghị trong báo cáo nếu nằm trong phạm vi tệp dưới đây; nếu không thì ghi rõ lý do để lại.

## Được phép sửa
`crates/amdpit-host/**`, `src-tauri/src/host.rs`, `src-tauri/src/lib.rs` (chỉ phần khóa/khởi động/thoát), báo cáo `antigravity-05b.report.md`.

## Kiểm tra
`cargo test -p amdpit-host` (chạy cả với `$env:RUST_TEST_THREADS='1'`), clippy `-D warnings`, `cargo check -p amdpit-tools`. Không build exe. Không commit.

## Thứ tự
Sau `antigravity-06`.
