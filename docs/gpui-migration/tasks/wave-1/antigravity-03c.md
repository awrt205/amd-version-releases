# Phiếu wave-1 / antigravity-03c — Đổi cách build để đo CPU nhanh hơn

Thay thế bước build trong `antigravity-03b.md` (Claude quyết định, người dùng muốn nhanh):

1. **Dừng** bản build `--profile profiling` đang chạy (bấm dừng tác vụ cargo đó trong terminal của bạn; chỉ dừng tiến trình cargo/rustc do chính bạn khởi chạy cho phiếu này).
2. Build lại bằng profile `ci` (giống `build_test.bat`, nhanh ~12–15 phút) nhưng bật symbol qua biến môi trường, KHÔNG sửa `Cargo.toml`:
   ```powershell
   $env:CARGO_TARGET_DIR = "..\amd+_perf\target-ci-sym"
   $env:CARGO_PROFILE_CI_DEBUG = "line-tables-only"
   $env:CARGO_PROFILE_CI_STRIP = "none"
   cargo build --profile ci -p amdpit-tools --features tauri/custom-protocol
   ```
   (Nếu build bị lỗi thiếu frontend `dist/`, dùng `dist/` sẵn có trong repo; không chạy `npm run build`.)
3. Phần đo giữ nguyên như `antigravity-03b.md` (dữ liệu thật, 2 kịch bản ≥ 60 giây, thoát bằng hộp "Thoát ứng dụng", đo xong mở lại `AMD+.exe` cho người dùng). Ghi rõ trong báo cáo: đo trên bản không tối ưu (opt-level 0) nên tỷ lệ % CPU từng hàm có thể lệch so với bản release; mục tiêu là tìm vòng lặp/timer chạy dày.
4. Báo cáo: `docs/perf/2026-12-13-idle-cpu-investigation.md` + cập nhật `antigravity-03.report.md`. Không sửa mã nguồn, không commit.
