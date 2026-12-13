# Phiếu wave-1 / codex-01 — Sửa lỗi bấm X không hiện hộp "Đóng cửa sổ"

**Người làm:** Codex  **Người nghiệm thu:** Claude  **Đợt:** 1  **Loại:** sửa lỗi có sẵn của app React hiện tại (người dùng đang gặp)
**Skill dùng:** `amd-gpui-migration` — đọc trước.

## Hiện tượng (người dùng báo, Claude đã tái hiện trên app thật)
Cài đặt `close_behavior = "ask"` (`~/.amdpit/config.json`). Bấm nút X trên thanh tiêu đề Windows → không thấy gì. Log ghi `[Window] Đang chờ người dùng chọn hành vi đóng cửa sổ`. Cây accessibility vẫn có đủ các nút của `CloseConfirmDialog` (Thu nhỏ vào khay / Khởi động lại / Thoát ứng dụng) nhưng **không nhìn thấy**. Bấm vào vùng nội dung cửa sổ (WebView nhận `focus`) thì hộp thoại hiện ra ngay.

## Nguyên nhân gốc (đã xác minh)
- `src/utils/uiPerfMode.ts`: khi cửa sổ mất focus > 15 giây (`BLUR_IDLE_DELAY_MS`) hoặc bị ẩn, đặt `html[data-window-idle="true"]`; chỉ gỡ khi WebView nhận sự kiện `focus` (`handleFocus`) hoặc visibility thay đổi.
- `src/styles/perf-mode.css` dòng ~43–54: `html[data-window-idle="true"] * { animation-play-state: paused !important; }` — dừng **mọi** animation, kể cả animation vào một lần.
- `src/components/CloseConfirmDialog.css`: `.close-dialog-overlay { animation: fadeIn }`, `.close-dialog { animation: slideUp }`, cả hai bắt đầu từ `opacity: 0` → bị dừng ở khung đầu ⇒ tàng hình.
- Bấm X ở thanh tiêu đề native không phát `focus` vào WebView nên `data-window-idle` vẫn còn.

## Yêu cầu sửa (tối thiểu, không đổi hành vi khác)
1. Khi nhận sự kiện `window:close_requested` (`src/App.tsx` khoảng dòng 3801–3808), cửa sổ chắc chắn đang hiển thị và người dùng đang thao tác → phải gỡ trạng thái idle. Thêm vào `src/utils/uiPerfMode.ts` một hàm export nhỏ (ví dụ `markWindowInteractive()`), gỡ `data-window-idle` và hủy `blurTimer` đang chờ. Hàm này chỉ làm việc đó, không đổi logic khác. Gọi nó trong handler trước `setCloseDialogTrayVisible(payload)`.
2. Phòng thủ thêm: hộp thoại đóng cửa sổ không bao giờ được phụ thuộc animation để hiện ra. Trong `src/components/CloseConfirmDialog.css`, thêm quy tắc cho `.close-dialog-overlay` và `.close-dialog` khi `html[data-window-idle="true"]`: tắt animation (`animation: none`) để phần tử hiện ở trạng thái cuối (opacity 1). Selector phải đủ độ ưu tiên để thắng quy tắc `!important` trong `perf-mode.css`.
3. Không đổi `perf-mode.css` cho các animation khác, không đổi ngưỡng 15 giây, không đổi backend Rust.

## Được phép sửa
- `src/utils/uiPerfMode.ts`, `src/App.tsx` (chỉ handler `window:close_requested` + import), `src/components/CloseConfirmDialog.css`
- Tạo báo cáo `docs/gpui-migration/tasks/wave-1/codex-01.report.md`
- Mọi tệp khác: không.

## Tệp tham chiếu phải đọc
`AGENT.md`, `src/utils/uiPerfMode.ts`, `src/styles/perf-mode.css`, `src/components/CloseConfirmDialog.tsx`, `src/components/CloseConfirmDialog.css`, `src/App.tsx` (đoạn 3795–3810 và 4105–4111), `src/utils/mainWindowContentVisibility.ts`.

## Kiểm tra bắt buộc
- `npm run typecheck` → đạt.
- `git diff` chỉ chạm 3 tệp trên.
- Mô tả trong báo cáo cách tái hiện và vì sao bản sửa xử lý được cả 2 đường (gỡ idle + không phụ thuộc animation).
- Không cần build exe (Claude sẽ build bằng `build_test.bat` và thử trên app thật).

## Cấm
`git commit`/`push`/`reset`/`clean`, sửa tệp ngoài danh sách, cài package.
