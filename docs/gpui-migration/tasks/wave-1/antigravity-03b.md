# Phiếu wave-1 / antigravity-03b — Tiếp tục đo CPU (đã gỡ vướng)

Tiếp nối `antigravity-03.md`. Claude đã **thoát AMD+.exe** của người dùng (bằng hộp "Thoát ứng dụng") nên không còn tiến trình chặn single-instance.

## Thay đổi so với phiếu gốc (Claude quyết định)
- **Chạy bản profiling trên dữ liệu THẬT** (`~/.amdpit`, KHÔNG đặt `AMDPIT_TOOLS_DATA_DIR`). Lý do: bản sao test chứa token thật; chạy app trên bản sao có thể làm xoay vòng refresh token và vô hiệu token trong dữ liệu thật. Bản profiling cùng mã nguồn với bản người dùng đang dùng (chỉ thêm symbol), nên chạy trên dữ liệu thật tương đương người dùng mở app bình thường.
- `CARGO_TARGET_DIR=..\amd+_perf\target-profiling` (ngoài repo). Build `samply` từ `..\samply-main` cũng đặt target ngoài repo.
- Đo 2 kịch bản ≥ 60 giây: (a) cửa sổ mở không thao tác; (b) đóng vào khay. Để vào khay: dùng chính app (bấm X → "Thu nhỏ vào khay").
- Đo xong: thoát app profiling bằng cách bấm X → "Thoát ứng dụng" (không kill), rồi mở lại app chính thức cho người dùng: `Start-Process "C:\Users\Admin\Downloads\Plugin Antigravity\amd+\AMD+.exe"`.
- Báo cáo như phiếu gốc: `docs/perf/2026-12-13-idle-cpu-investigation.md` (bảng top hàm, `tệp:dòng`, chu kỳ, đề xuất sửa tối thiểu theo mức độ) và cập nhật `antigravity-03.report.md`. Đối chiếu với 5 điểm nghi vấn tĩnh bạn đã liệt kê.

## Cấm
commit/push/reset/clean, sửa mã nguồn, kill tiến trình.
