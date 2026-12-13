---
name: amd-gpui-migration
description: Dùng khi thực hiện phiếu việc chuyển AMD+ sang Rust + GPUI (docs/gpui-migration/tasks/**), hoặc khi người dùng nhắc "phiếu", "đợt", "GPUI migration", amdpit-host, amdpit-ui, amdpit-desktop. Chứa kiến trúc đích, luật vùng tệp, quy tắc hiệu năng GPUI và mẫu báo cáo bắt buộc.
---

# AMD+ → Rust + GPUI: quy tắc thực hiện phiếu việc

Kế hoạch gốc: `docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md`. Luật dự án: `AGENT.md` (quy trình 6 bước, bắt buộc). Bạn là người **viết code**; Claude là người điều phối và nghiệm thu. Claude sẽ tự rà `git diff` và chạy lại test, nên báo cáo phải trung thực.

## 1. Trước khi làm
1. Đọc **toàn bộ** phiếu được giao (`docs/gpui-migration/tasks/wave-<N>/<agent>-<id>.md`).
2. Đọc hết các tệp trong mục "Tệp tham chiếu" của phiếu trước khi sửa bất cứ thứ gì (AGENT.md Bước 1).
3. Nếu phiếu ghi "Cần kế hoạch trước": chỉ trả lời kế hoạch (tệp sẽ sửa, rủi ro, cách test) rồi **dừng chờ duyệt**.
4. Có điểm mơ hồ → ghi vào báo cáo mục "Câu hỏi", không tự đoán hành vi nghiệp vụ.

## 2. Luật cứng
- **Chỉ sửa tệp/thư mục nằm trong mục "Được phép sửa" của phiếu.** Cần sửa tệp khác → dừng và hỏi.
- **Cấm:** `git commit`, `git push`, `git reset`, `git checkout -- .`, `git clean`, xóa thư mục, `cargo clean`, sửa `~/.amdpit` thật, chạy app trên dữ liệu thật (dùng `AMDPIT_TOOLS_DATA_DIR` trỏ tới bản sao test nếu phiếu yêu cầu chạy).
- Không đổi schema/tên khóa/đường dẫn dữ liệu đã lưu, không đổi tên sự kiện/payload Tauri cũ.
- Không thêm crate/package mới ngoài danh sách phiếu cho phép.
- App Tauri/React cũ phải tiếp tục build và chạy y nguyên.

## 3. Kiến trúc đích (tóm tắt)
- 1 tiến trình: UI GPUI (`crates/amdpit-desktop`, `crates/amdpit-ui`) gọi thẳng backend Rust (`src-tauri/src/modules/**`) qua `crates/amdpit-host` (trait `Host`, `HostCtx`, `BackendEvent`, `RuntimeBridge` tokio dùng chung, `InstanceLock`).
- Lệnh Tauri tách đôi: `pub async fn foo_impl(host: &HostCtx, args) -> Result<T>` + wrapper `#[tauri::command]` một dòng gọi `foo_impl`. Logic giữ nguyên 100%.
- GPUI vendored tại `vendor/gpui` (sau Đợt 0); toolchain Rust ≥ 1.100.

## 4. Quy tắc GPUI / hiệu năng (bắt buộc)
- Không chặn foreground: I/O, parse lớn → `cx.background_spawn` hoặc `RuntimeBridge`; không `std::thread::sleep`, không `std::thread::spawn` trong crate UI.
- Không cập nhật `App`/cửa sổ đồng bộ từ callback OS (tray, WinProc) → gửi vào channel, xử lý trên foreground executor.
- `cx.notify()` chỉ khi state hiển thị đổi; `PartialEq`/`Hash`/khóa cache viết tay phải destructure đủ trường.
- Danh sách > 100 dòng / lưới > 50 thẻ: `uniform_list` (hoặc `list`). Lá hiển thị: `RenderOnce`. Đồng hồ 1 giây: entity lá riêng.
- `Task` lưu vào field hoặc `.detach_and_log_err(cx)`; callback giữ `WeakEntity`.
- Match đủ mọi biến thể enum của GPUI (không dùng `_`).
- Không `.unwrap()`/`.expect()` trên dữ liệu runtime.
- Test: `#[gpui::test]`, `run_until_parked`, timer của executor; **không sleep** trong test. Xem skill `gpui-test`; đo hiệu năng xem skill `gpui-bench`.

## 5. Kiểm tra trước khi báo xong
Chạy đúng các lệnh trong mục "Kiểm tra" của phiếu (thường gồm `cargo check`, `cargo test -p <crate>`, `cargo clippy -p <crate> -- -D warnings`, `node --check` cho tệp JS đã sửa, `npm run typecheck` nếu chạm `src/`). Lệnh nào lỗi thì sửa rồi chạy lại; không bỏ qua.

## 6. Mẫu báo cáo bắt buộc (tiếng Việt có dấu)
```
## Báo cáo phiếu <mã phiếu>
Trạng thái: XONG | CHƯA XONG | CẦN DUYỆT KẾ HOẠCH
Tệp đã sửa/tạo: (danh sách đường dẫn)
Tóm tắt thay đổi: (gạch đầu dòng, mỗi dòng 1 thay đổi + lý do)
Lệnh đã chạy và kết quả thật: (lệnh → đạt/lỗi, trích dòng output quan trọng)
Rủi ro / điểm cần Claude kiểm tra:
Câu hỏi:
```
Ghi báo cáo này đồng thời vào tệp `docs/gpui-migration/tasks/wave-<N>/<agent>-<id>.report.md`.
