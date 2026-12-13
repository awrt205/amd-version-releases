# Duyệt kế hoạch antigravity-02 (Claude)

**Kết luận:** DUYỆT, kèm 1 điều chỉnh bắt buộc.

1. Đồng ý cả 3 điểm ở mục 6 (module `src-tauri/src/host.rs`; thoát êm khi GPUI giữ khóa bằng `return Ok(())`; chỉ chặn khi `info.ui == UiKind::Gpui`).
2. **Điều chỉnh bắt buộc:** KHÔNG dùng `blocking_show()` trong `.setup`. `.setup` chạy trên luồng chính trước khi vòng lặp sự kiện chạy, dialog chặn ở đây có nguy cơ treo (tài liệu `tauri-plugin-dialog` cảnh báo không gọi hàm blocking trên main thread). Thay bằng: ẩn cửa sổ `main`, gọi `app.dialog().message(..).title("AMD+").kind(MessageDialogKind::Warning).show(move |_| { request_app_exit(); handle.exit(0); })` với `handle = app.handle().clone()`, rồi `return Ok(())` ngay (không khởi động dịch vụ nền). Thêm lưới an toàn: nếu không hiện được dialog thì vẫn `request_app_exit()` + `exit(0)`.
3. Các phần khác giữ nguyên kế hoạch. Báo cáo theo mẫu vào `antigravity-02.report.md`.
