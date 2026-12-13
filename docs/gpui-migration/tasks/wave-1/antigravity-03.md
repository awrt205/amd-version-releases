# Phiếu wave-1 / antigravity-03 — Đo và xác định nguồn tốn CPU khi app nhàn rỗi / ở khay

**Người làm:** Antigravity  **Người nghiệm thu:** Claude  **Đợt:** 1  **Loại:** điều tra hiệu năng (CHỈ ĐO, CHƯA SỬA MÃ)
**Skill dùng:** `amd-gpui-migration`, `gpui-bench` (phần đo).

## Bối cảnh (số đo thật, `docs/perf/2026-12-13-gpui-wave0-baseline.md`)
- App cũ nhàn rỗi: lõi Rust `AMD+.exe` 16,9% một nhân; khi thu nhỏ vào khay (WebView2 đã bị hủy): **25,8%**. Ngân sách AGENT.md: < 5% (nhàn rỗi), < 1% (ở khay).
- Theo luồng: ~10 giây đo có luồng tốn ~610 ms, 250 ms, 125 ms, 62 ms (exe profile `ci` không có symbol).
- Log lúc ở khay (~6 phút): `Bắt đầu liệt kê tài khoản...` 42 lần; có HandoffWatchdog tự nén phiên, làm mới quota Antigravity/Codex, Trae resolve.

## Mục tiêu
Chỉ ra **chính xác hàm/vòng lặp nào** gây tốn CPU khi nhàn rỗi và khi ở khay, có số liệu, để phiếu sau sửa đúng chỗ. Không sửa mã nguồn app trong phiếu này.

## Cách làm gợi ý
1. Build bản có symbol: `cargo build --profile profiling -p amdpit-tools --features tauri/custom-protocol` (profile `profiling` đã có trong `Cargo.toml`: release + debug). Đặt `CARGO_TARGET_DIR=target-profiling` để không đè thư mục build khác.
2. Profiler: dùng `samply` (mã nguồn ở `..\samply-main`; build bằng `cargo build --release --manifest-path ..\samply-main\Cargo.toml` nếu chưa có `samply` trong PATH — đây là công cụ đo, không phải dependency của app) hoặc ETW/WPR có sẵn của Windows.
3. **Dữ liệu:** chỉ chạy bản profiling với `AMDPIT_TOOLS_DATA_DIR=..\amd+_testdata\wave-1` **và tắt mạng cho tiến trình nếu có thể**; nếu không tắt được mạng thì chấp nhận nhưng ghi rõ. KHÔNG chạy trên `~/.amdpit` thật. Không chạy song song với AMD+ đang mở của người dùng nếu single-instance chặn — khi đó dừng và báo Claude.
4. Đo 2 kịch bản, mỗi kịch bản ≥ 60 giây: (a) cửa sổ mở, không thao tác; (b) đóng vào khay.
5. Phân tích: top hàm theo CPU tự thân và tích lũy; vòng lặp/timer nào chạy dưới 1 giây (vi phạm AGENT.md §5.4); ánh xạ về `tệp:dòng` trong `src-tauri/src/**`.

## Được phép tạo
- `docs/perf/2026-12-13-idle-cpu-investigation.md` (báo cáo chính: bảng top hàm, tệp:dòng, chu kỳ, đề xuất sửa tối thiểu theo mức độ Critical/High/Medium/Low theo AGENT.md Bước 3)
- Tệp profile thô lưu ngoài repo (ví dụ `..\amd+_perf\`), chỉ ghi đường dẫn trong báo cáo.
- Báo cáo phiếu `docs/gpui-migration/tasks/wave-1/antigravity-03.report.md`
- **Không sửa tệp mã nguồn nào.**

## Kiểm tra
- `git status --short` chỉ có 2 tệp docs trên.
- Báo cáo có số đo thật (không đoán), ghi rõ giới hạn (thiếu mạng, dữ liệu test ít tài khoản hơn thật…).

## Cấm
`git commit`/`push`/`reset`/`clean`, `cargo clean`, sửa mã, chạy app trên dữ liệu thật, kill tiến trình AMD+ của người dùng.
