# Hướng dẫn đóng góp cho AMD+Pit

> **Chủ sở hữu & phát triển dự án:** **AMD+**

Cảm ơn bạn đã quan tâm đóng góp cho **AMD+Pit** (`AMD+`)!

## Quy trình phát triển

1. Fork kho mã nguồn và tạo nhánh mới từ nhánh chính.
2. Đảm bảo tuân thủ quy ước đặt tên thống nhất `amdpit` / **AMD+Pit** và viết chú thích mã nguồn bằng **Tiếng Việt có dấu** rõ ràng.
3. Chạy đầy đủ kiểm tra trước khi gửi Pull Request:
   - `npm run typecheck`
   - `npm run build`
   - `cargo test -p amdpit-core`
   - `cargo test -p amdpit-cli --test local_mcp`

## Nguyên tắc bảo mật & an toàn dữ liệu

- Không bao giờ ghi đè hoặc mở khóa ghi trực tiếp vào cơ sở dữ liệu nội bộ đang chạy của các ứng dụng AI khác (luôn đọc ở chế độ `SQLITE_OPEN_READ_ONLY`).
- Mọi thao tác ghi tệp cấu hình phải dùng ghi nguyên tử (`atomic_write`) và tạo bản sao lưu `.amd-backup` trước khi chỉnh sửa cấu hình ứng dụng ngoài.
- Không đưa khóa bí mật, token OAuth hoặc dữ liệu người dùng vào nhật ký (log) hay mã nguồn.
