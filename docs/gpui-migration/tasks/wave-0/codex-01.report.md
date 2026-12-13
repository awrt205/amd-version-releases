## Báo cáo phiếu wave-0 / codex-01
Trạng thái: XONG

Tệp đã sửa/tạo:
- `scripts/gpui-migration/inventory.cjs`
- `scripts/gpui-migration/diff-data.ps1`
- `docs/gpui-migration/inventory/commands.json`
- `docs/gpui-migration/inventory/events.json`
- `docs/gpui-migration/inventory/pages.json`
- `docs/gpui-migration/inventory/storage-keys.json`
- `docs/gpui-migration/inventory/i18n-keys.json`
- `docs/gpui-migration/inventory/icons.json`
- `docs/gpui-migration/inventory/SUMMARY.md`
- `docs/gpui-migration/parity/wave-4-core.md`
- `docs/gpui-migration/parity/wave-5-antigravity.md`
- `docs/gpui-migration/parity/wave-6-codex.md`
- `docs/gpui-migration/parity/wave-7-platforms.md`
- `docs/gpui-migration/parity/wave-8-tools.md`
- `docs/gpui-migration/parity/wave-9-system.md`
- `docs/gpui-migration/tasks/wave-0/codex-01.report.md`

Tóm tắt thay đổi:
- Script Node chỉ dùng `fs` và `path`. Đọc đăng ký lệnh trong `src-tauri/src/lib.rs`, khai báo Rust, nơi gọi IPC và nơi nghe sự kiện của React để đối chiếu hai phía.
- Gán trang theo `Page`, JSX, đường dẫn, tên tệp và quan hệ nhập module. Tách `callers` trực tiếp khỏi `inferredCallers` qua hàm bọc hoặc dịch vụ instance dùng tiền tố.
- Kiểm kê 208 khóa hoặc mẫu khóa, 85 khóa khớp quy tắc mirror cùng tên. Đếm 217 icon và 9.165 khóa lá của vi.json. Bốn phần locale nạp theo nhu cầu cộng lại cũng có 9.165 khóa lá.
- Sinh bảng parity cho các đợt 4–9 với 293, 155, 455, 554, 199 và 112 dòng tương ứng. Mỗi mục dùng chung có thể xuất hiện ở nhiều đợt. Đưa 77 lệnh và 29 sự kiện chưa xác định trang vào mục “Chưa phân loại” đợt 9.
- PowerShell so đường dẫn tương đối, so JSON đệ quy không phụ thuộc thứ tự trường và giữ thứ tự mảng. Bỏ khóa trong `-IgnoreKeys`, khóa chứa `time` không phân biệt hoa thường hoặc `At` đúng hoa thường để vẫn so `state`, `data` và `path`. SQLite dùng bảng và số dòng khi có sqlite3, còn lại so kích thước kèm cảnh báo. Định dạng khác chỉ so sự hiện diện.
- Chỉ tạo 16 tệp liệt kê trên. Không sửa app, cài package, commit, chạy app hoặc ghi vào thư mục dữ liệu.

Lệnh đã chạy và kết quả thật:
- `node --check scripts/gpui-migration/inventory.cjs` → đạt, `node --check exit=0` sau khi sửa lỗi cú pháp ở lần viết đầu.
- `node scripts/gpui-migration/inventory.cjs` → đạt, lần kiểm tra cuối `exit=0 elapsedMs=814`. In đủ 13 đường dẫn inventory và parity nêu trên. Đối chiếu bằng `Get-FileHash` giữa hai lần chạy cho `SHA256 files=13 changed=0`.
- `powershell -NoProfile -Command "[ScriptBlock]::Create((Get-Content scripts\gpui-migration\diff-data.ps1 -Raw)) | Out-Null; 'ok'"` → `ok`, `parse exit=0`. Đã xác nhận BOM UTF-8 `EF BB BF`.
- `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\gpui-migration\diff-data.ps1 -Left ..\amd+_testdata\wave-0 -Right ..\amd+_testdata\wave-0` → đạt, `same exit=0`. ExecutionPolicy mặc định là Restricted, tùy chọn chỉ áp dụng cho tiến trình kiểm tra.

```text
WARNING: Không có sqlite3 trong PATH, chỉ so kích thước tệp SQLite.
Đã đối chiếu 992 đường dẫn, 51 tệp JSON, 21 tệp SQLite. Khác biệt: 0.
```

- Chạy cùng script với `-Left docs\gpui-migration\inventory -Right docs\gpui-migration\parity -IgnoreKeys updatedAt,lastSeen` → `Khác biệt: 13.`, `different exit=1` đúng kỳ vọng.
- Kiểm tra hàm PowerShell trong bộ nhớ → `JSON passed: 14`, `Mock SQLite passed`. Bao gồm khóa lồng nhau, null, kiểu dữ liệu, thứ tự, danh sách bảng và tên bảng chứa dấu nháy. Chưa chạy truy vấn với sqlite3 thật.
- Kiểm tra Node trong bộ nhớ đối với sáu JSON, vị trí tệp:dòng, tập trang, số cột, trạng thái ⬜, độ phủ và trùng lặp theo đợt → `OK: 1499 unique items, 48 pages, 208 keys, 217 icons, 5 locale files, BOM EF BB BF`.
- `git diff --check` → `diff --check exit=0`. Đã xem `git diff`. Các tệp mới chưa được Git theo dõi nên đã kiểm tra riêng nội dung và danh sách đường dẫn.
- `git status --short` → đạt về phạm vi tệp do Codex tạo. Điều kiện chỉ có tệp của phiếu trên toàn thư mục làm việc chưa đạt vì có thay đổi song song. Trước khi làm, lệnh không in dòng nào. Các đường dẫn ngoài phiếu dưới đây xuất hiện trong lúc thực hiện và được giữ nguyên.

```text
 M Cargo.toml
 M crates/amdpit-native/Cargo.toml
?? docs/gpui-migration/tasks/wave-0/antigravity-01.report.md
?? rust-toolchain.toml
?? vendor/gpui/
```

Rủi ro / điểm cần Claude kiểm tra:
- **Medium · logic IPC** — `src-tauri/src/lib.rs:892–2327` có 1.362 tên đăng ký trong 1.383 khai báo. Trong 21 tên chưa thấy đăng ký, 18 có nơi gọi trực tiếp, gồm 15 lệnh ChatGPT Plan và 3 lệnh Gemini Desktop. Ví dụ `src/services/chatgptPlanService.ts:126` và `src/services/geminiDesktopService.ts:52`. Nếu đi vào các nhánh này, lệnh có thể không được xử lý. Chưa xác minh lúc chạy.
- **Medium · logic IPC** — `src/App.tsx:3941` gọi `handoff_detect_runtimes`. `src/pages/WakeupTasksPage.tsx:958,1437` gọi `wakeup_cancel_scope` và `wakeup_release_scope`. Không thấy khai báo trùng tên trong src-tauri/src. Có thể ảnh hưởng cập nhật danh sách runtime và hủy hoặc giải phóng phiên kiểm tra wakeup. Các tên này được ghi ở SUMMARY thay vì tạo khai báo Rust giả.
- **Medium · giới hạn phân tích tĩnh** — `scripts/gpui-migration/inventory.cjs:85–133,143–218`. Mẫu `\binvoke(?:<[^>\n]+>)?\(['"](\w+)['"]` tái hiện 1.149 tên. Khi nhận cả generic lồng nhau, nhiều dòng và khoảng trắng, có 1.169 tên trực tiếp. Mẫu `\.emit\("([\w:-]+)"` tái hiện 51 tên nhưng bỏ URL chứa dấu gạch chéo và nhận cả phương thức nội bộ một tham số ở `src-tauri/src/modules/client_initialization.rs:39,75,80`. Sau khi xét đối số có 55 tên viết cùng dòng, 69 tên khi thêm chuỗi nhiều dòng, `emit_to` và `Emitter::emit`, 110 tên khi giải thêm hằng và hàm chuyển tiếp. Có 102 tên được nghe, hợp hai phía là 116. Đây là số liệu mã nguồn, chưa chứng minh sự kiện thực sự phát khi chạy.
- **Low · phân loại trang** — `src/types/navigation.ts:38,40` và `src/App.tsx:4389–4391`. `accounts` được tính chung với `overview`. `codex-instances` dùng component con qua `src/pages/CodexAccountsView.tsx:18`. Tệp dùng chung có thể gán thừa hoặc thiếu trang. Cần rà lại khi nhận từng đợt. Chạy lại inventory sẽ sinh mới các bảng với trạng thái ⬜.
- **Medium · giới hạn đối chiếu SQLite** — `scripts/gpui-migration/diff-data.ps1:77–89,114–129`. Không có sqlite3 thì hai tệp cùng kích thước vẫn có thể khác dữ liệu. Khi có sqlite3, chế độ bất biến tránh ghi tệp phụ, chỉ so bản chính và cảnh báo nếu có WAL chưa gộp. Kết quả không khẳng định giá trị từng hàng giống nhau.

Câu hỏi:
- Không có câu hỏi chặn việc thực hiện phiếu.
