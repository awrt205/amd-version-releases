# Phiếu QA codex-qa-03 — Rà soát chéo bản sửa khóa dữ liệu (antigravity-05)

**Người làm:** Codex (rà soát)  **Nghiệm thu:** Claude  **Skill:** `amd-gpui-migration`, `review-agent`.

Rà soát commit `7b6c561` (`git show 7b6c561`) — sửa các phát hiện P1/P2 của chính bạn trong `codex-qa-01.report.md`.
1. Với từng phát hiện cũ (P1 #1, #2, #3, P2 #1, #2): đã được xử lý đúng chưa? Ghi `ĐÃ SỬA` / `SỬA MỘT PHẦN` / `CHƯA SỬA` + lý do + `tệp:dòng`.
2. Lỗi mới do bản sửa gây ra (đặc biệt: hành vi mở lần 2 của app Tauri, MessageBoxW trên luồng chính, `std::process::exit` bỏ qua dọn dẹp cần thiết, đọc lại info có `sleep` ở luồng khởi động, test 2 tiến trình có thể treo/flaky).
3. Chạy: `cargo test -p amdpit-host` (3 lần liên tiếp để phát hiện flaky), `cargo clippy -p amdpit-host --all-targets -- -D warnings`, `cargo check -p amdpit-tools`.
Claude đã chạy thật: mở lần 1 giữ khóa; mở lần 2 log `Khóa dữ liệu đang được giữ bởi ui=tauri ... tiếp tục để single-instance xử lý` rồi tiến trình 2 tự thoát.

Chỉ tạo `docs/gpui-migration/tasks/qa/codex-qa-03.report.md`. Không sửa mã, không commit, không chạy `build_test.bat`.
