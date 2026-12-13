## Báo cáo phiếu wave-1 / codex-01
Trạng thái: XONG

Tệp đã sửa/tạo:
- `src/utils/uiPerfMode.ts`
- `src/App.tsx`
- `src/components/CloseConfirmDialog.css`
- `docs/gpui-migration/tasks/wave-1/codex-01.report.md` (báo cáo)

Tóm tắt thay đổi:
- `src/utils/uiPerfMode.ts:28,65–76` đưa timer và hàm hủy hiện có ra phạm vi module để dùng chung với runtime. Hàm mới `markWindowInteractive()` chỉ hủy timer chờ và gỡ `data-window-idle`. Giữ ngưỡng 15 giây và các nhánh focus, blur, visibility, cleanup.
- `src/App.tsx:57,3805–3807` gọi hàm này ngay khi nhận `window:close_requested`, trước khi React cập nhật `closeDialogTrayVisible`. Giữ nguyên cả hai giá trị boolean của payload.
- `src/components/CloseConfirmDialog.css:31–34` đặt `animation: none !important` riêng cho lớp phủ và hộp thoại khi idle. Selector có thêm class nên ưu tiên hơn `html[data-window-idle="true"] *`. Nếu idle vẫn còn hoặc quay lại trong lúc tải component, cả hai phần tử dùng trạng thái tĩnh với opacity mặc định là 1. Khi hoạt động bình thường, hiệu ứng fadeIn và slideUp vẫn giữ nguyên.

Lệnh đã chạy và kết quả thật:
- `npm run typecheck` → đạt, `amdpit@2.0.0 typecheck`, `tsc --noEmit`, mã thoát 0.
- `node` với mã kiểm tra qua stdin, dùng TypeScript sẵn có để chạy module và handler thật với DOM, sự kiện Tauri và timer mô phỏng. Trước khi sửa, tại lúc cập nhật React, bộ ba [tray, idle, số timer] là `[ true, true, 0 ]`. Sau khi sửa, trường hợp đã idle cho `[ true, false, 0 ]`, trường hợp timer đang chờ cho `[ false, false, 0 ]`. Kiểm tra tĩnh hai selector CSS và hiệu ứng gốc. Kết quả `PASS: idle, pending blur, repeat, focus, visibility, cleanup, idle CSS and original animations`, mã thoát 0.
- `git diff -- src` → đã rà từng thay đổi, chỉ ba tệp nguồn trong phiếu. `git diff --check -- src/App.tsx src/components/CloseConfirmDialog.css src/utils/uiPerfMode.ts` → mã thoát 0.
- `git status --short` trước khi sửa đã có ` M .amd-handoff/LATEST.md`. Trong khi chạy kiểm tra, còn xuất hiện thay đổi ở `Cargo.toml` và `crates/amdpit-host/`. Đây là các thay đổi ngoài phiếu, đã giữ nguyên. Không sửa Rust, perf-mode.css, cấu hình hoặc dữ liệu, không cài package và không commit.

Rủi ro / điểm cần Claude kiểm tra:
- **High · lỗi hiển thị trước bản vá** — `src-tauri/src/lib.rs:867–870` chặn đóng và phát sự kiện ở chế độ Ask. Bấm X trên thanh tiêu đề Windows có thể không tạo focus trong WebView. `src/styles/perf-mode.css:43–53` tạm dừng hiệu ứng khi idle, khiến cả hai hiệu ứng vào ở `src/components/CloseConfirmDialog.css:12,28` có thể dừng ở opacity 0 dù React đã dựng hộp thoại.
- **Medium · rủi ro thời điểm trước bản vá** — `src/utils/uiPerfMode.ts:134–142` hẹn giờ sau blur. Nếu bấm X sát mốc 15 giây, timer cũ có thể đặt lại idle giữa lúc mở hộp thoại. Việc hủy timer trước cập nhật React loại bỏ trường hợp này.
- **Tái hiện và nghiệm thu trên Windows** — Dùng bản sao dữ liệu thử có `close_behavior = "ask"`. Chuyển focus sang ứng dụng khác hơn 15 giây, giữ cửa sổ AMD+ hiển thị. Bấm trực tiếp X trên thanh tiêu đề mà không bấm vùng nội dung. Trước bản vá, hộp thoại có thể chỉ hiện sau khi bấm vào WebView. Sau bản vá, cần thấy ngay hộp “Đóng cửa sổ” với các lựa chọn thu nhỏ, khởi động lại và thoát. Đóng hộp bằng Esc rồi lặp lại ngay trước mốc 15 giây. Xác nhận hộp vẫn hiện sau mốc này. Thử thêm khi cửa sổ đang có focus.
- Chưa build EXE hoặc thử giao diện Windows thật. Theo phiếu, Claude thực hiện bước này bằng `build_test.bat`.

Câu hỏi:
- Không có.
