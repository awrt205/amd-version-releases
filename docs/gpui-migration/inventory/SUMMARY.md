# Kiểm kê Tauri và React

| Hạng mục | Số lượng |
|---|---:|
| Khai báo `#[tauri::command]` | 1383 |
| Tên trong generate_handler! (kể cả cfg) | 1362 |
| Tên invoke với kiểu đơn giản, chuỗi ngay sau dấu mở ngoặc | 1149 |
| Tên invoke trực tiếp trong TS/TSX | 1169 |
| Lệnh Rust có nơi gọi trực tiếp hoặc suy ra | 1328 |
| Lệnh chưa gán được trang | 77 |
| Mẫu hẹp `.emit("…"` không xét tham số, chỉ chữ, số, _, : và - | 51 |
| Tên phát viết cùng dòng với `.emit(` | 55 |
| Tên phát ghi trực tiếp, kể cả nhiều dòng và emit_to | 69 |
| Tên phát từ Rust, kể cả hằng và hàm chuyển tiếp | 110 |
| Tên lắng nghe trong TS/TSX | 102 |
| Tổng tên sự kiện không trùng | 116 |
| Trang trong kiểu Page | 48 |
| Khóa localStorage và tùy chọn bền vững | 208 |
| Khóa được mirror cùng tên | 85 |
| Biểu tượng lucide-react | 217 |
| src/locales/chunks/vi-codex.json (khóa lá) | 4124 |
| src/locales/chunks/vi-core.json (khóa lá) | 2013 |
| src/locales/chunks/vi-platforms.json (khóa lá) | 1628 |
| src/locales/chunks/vi-settings.json (khóa lá) | 1400 |
| src/locales/vi.json (khóa lá) | 9165 |

## Cách đọc

- `line` trỏ tới thuộc tính lệnh Rust. `params` liệt kê các kiểu tham số Tauri. `callers` chỉ tính tên viết trực tiếp trong `invoke`. `inferredCallers` bổ sung nơi dùng hàm bọc và nơi tạo dịch vụ instance theo tiền tố.
- Tên gọi trực tiếp chưa thấy khai báo Rust trong src-tauri/src: handoff_detect_runtimes, wakeup_cancel_scope, wakeup_release_scope.
- `pages` suy theo đường dẫn, tên tệp và trang nhập gần nhất. `accounts` dùng chung AccountsPage với `overview`, `codex-instances` nằm trong CodexAccountsView. `unknown` gồm cả mã toàn ứng dụng và lệnh chưa có nơi gọi rõ ràng.
- `commandCount` đếm tên lệnh Rust phân cho trang, `directCommandCount` chỉ đếm tên gọi trực tiếp trong tệp chính. Store và hook lấy từ tệp chính. Một mục dùng chung xuất hiện một lần trong mỗi đợt liên quan.
- `emit` và `listen` lưu vị trí tệp:dòng. Tên chỉ có ở một phía vẫn được giữ. Phân tích tĩnh có thể thiếu tên ghép lúc chạy hoặc gán thừa do dùng chung module.
- `mirrored` đối chiếu khóa với settings và quy tắc settingFor. Khóa cũ đổi tên khi di chuyển không tính là mirror cùng tên. `{id}` và `${STORAGE_PROFILE_SUFFIX}` là phần động. Không đọc giá trị người dùng.
- vi.json và các phần nạp theo nhu cầu được đếm riêng, không cộng trùng. Biểu tượng tính theo tên xuất trước khi đặt bí danh, mỗi tệp tính một lần.
