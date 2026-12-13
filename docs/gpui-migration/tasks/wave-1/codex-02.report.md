## Báo cáo phiếu wave-1 / codex-02
Trạng thái: XONG

Tệp đã sửa/tạo:
- `src/utils/durableUiSettings.ts`
- `docs/gpui-migration/inventory/storage-keys-classification.md`
- `docs/gpui-migration/tasks/wave-1/codex-02.report.md`

Tóm tắt thay đổi:
- Đối chiếu 123 khóa và mẫu khóa có `mirrored: false` trong [kiểm kê đợt 0](../../inventory/storage-keys.json). [Bảng phân loại](../../inventory/storage-keys-classification.md) ghi từng khóa, lý do và nơi sử dụng. Có 7 ưu tiên cần bổ sung, 95 mục cache, trạng thái phiên hoặc bản chuyển tiếp và 21 mục nhạy cảm hoặc có nguy cơ chứa bí mật.
- Đăng ký 7 khóa cố định trong `settings`. Giữ nguyên chuỗi localStorage đã qua kiểm tra. Đặt `portable: false` để không mở rộng dữ liệu nhập/xuất giữa máy. Không thay đổi hằng khóa, tiền tố, ứng dụng Rust hoặc nơi ghi localStorage.

| Khóa | Giá trị nhận |
|---|---|
| `agtools.active_page` | Trang có thể khôi phục theo danh sách hiển thị của App |
| `agtools.antigravity.token_usage.range.v1` | `today`, `7d`, `30d`, `month` hoặc `all` |
| `agtools.codex.launch_preview.last_instance.v1` | Ánh xạ ID tài khoản hoặc thẻ API Service sang UUID phiên hoặc phiên mặc định |
| `agtools.gemini_desktop.launch_on_switch` | `true` hoặc `false` dạng chuỗi |
| `agtools.gemini_desktop.overview.v1` | Các trường hiển thị, sắp xếp, nhóm và bộ lọc Gemini hiện tại hoặc mẫu cũ dùng `plan`, `tag` |
| `agtools.workbuddy.probe_models.v1` | Mảng ID model, bao gồm mảng rỗng |
| `amd_codex_team_warning_ack_v1` | Chuỗi `1` |

- Giữ nguyên `hydrateDurableUiSettings`. Khi khởi tạo, các lệnh gọi đồng thời dùng chung một lần `migrate_ui_preference_values`. Rust chạy `spawn_blocking`, đọc hai bản đồ `values` và `revisions` trong `ui_preferences.json`, chỉ thêm khóa thiếu và ghi nguyên tử nếu có thay đổi. Cùng một khóa ở hai nơi thì backend thắng. Không thêm IPC khi render, timer hoặc listener.
- Các khóa `${STORAGE_PROFILE_SUFFIX}` là cache tài khoản Codex và `{id}` là cache thời hạn. Không đăng ký tiền tố mới. Kho MFA, API key, dữ liệu phiên, cấu hình mạng có token và URL có thể chứa xác thực đều nằm ngoài 7 mục mới. Các bản cũ của sidebar, bộ lọc, bố cục nền tảng, thứ tự tài khoản, lịch wakeup và điểm danh giữ đường di chuyển chuyên biệt.

Lệnh đã chạy và kết quả thật:
- `npm run typecheck` → đạt. `amdpit@2.0.0 typecheck`, `tsc --noEmit`, mã thoát 0. Không sửa JS nên không có tệp cần chạy `node --check`.
- `node scripts/gpui-migration/inventory.cjs` → mã thoát 0. Script mặc định ghi 13 tệp ngoài phạm vi. Đã dùng `NODE_OPTIONS` riêng cho tiến trình, bật quyền chỉ đọc và nạp hàm thu đầu ra trong bộ nhớ. Chạy nguyên script với mã nguồn đã sửa, đối chiếu tên và cờ của 208 khóa với JSON cũ. `Get-FileHash` xác nhận cả 13 tệp gốc giữ nguyên.

```text
memory only: 13 outputs, 208 keys, 85 -> 92 mirrored
inventory exit=0
SHA256 files=13 changed=0
```

- `node` qua stdin, dùng TypeScript có sẵn để nạp module thật với localStorage và IPC mô phỏng. Kiểm tra đọc trước và sau khởi tạo, giá trị đã có, loại dữ liệu sai, lưu nối tiếp, xử lý xung đột, không sửa localStorage, không xuất 7 khóa mới và tương thích với các đường di chuyển cũ.

```text
PASS: blocked storage, old layout/group/sidebar aliases, independent platform layout
PASS: 123 baseline keys, 7 new mirrors, 1 batch, no overwrite, no local writes, no export, revisions 3/4 + conflict reload, invalid values rejected, legacy formats preserved
PASS: 123 unique keys, a/b/c 7/95/21 all source paths and 46 page IDs verified
```

- `git diff -- src/utils/durableUiSettings.ts` và `git diff --check -- src/utils/durableUiSettings.ts` → đã rà bản vá, mã thoát 0. Chỉ một tệp nguồn được sửa trong phiếu.
- `git status --short` → phạm vi công việc khớp ba đường dẫn nêu trên. Toàn bộ workspace có thêm `src-tauri/resources/bettergravity-catalog.json` và `src-tauri/resources/bettergravity-patcher.zip` đã thay đổi trước khi bắt đầu. `docs/gpui-migration/tasks/wave-1/antigravity-02.plan.md` và `docs/gpui-migration/tasks/wave-1/antigravity-02.plan-review.md` xuất hiện trong khi thực hiện. Đã giữ nguyên những tệp ngoài phiếu.

Rủi ro / điểm cần Claude kiểm tra:
- **High · logic lưu cài đặt** — `src/utils/durableUiSettings.ts:510–523` và `src-tauri/src/modules/ui_preferences.rs:70–76`. Đây là bước sao chép một lần theo mục 3, đợt 1 của kế hoạch. Những thay đổi chỉ ghi vào localStorage sau lần sao chép đầu sẽ không cập nhật khóa đã có ở backend. Ví dụ `src/App.tsx:1037` và `src/stores/useGeminiAccountStore.ts:95`. Cần đối chiếu khi chuyển giao GPUI. Tự ghi đè bản backend sẽ vi phạm quy tắc ưu tiên của phiếu.
- **High · nguy cơ lộ dữ liệu** — `src-tauri/src/modules/ui_preferences.rs:44–48` lưu JSON rõ. `src-tauri/src/commands/system_config_types.rs:56–60` có `report_token` và URL proxy. Đã loại dữ liệu này và các mục nhóm (c), không ghi giá trị người dùng vào báo cáo. Các kho riêng vẫn cần được đọc đúng khi chuyển sang GPUI.
- **Medium · giới hạn kiểm tra đầu vào** — `src/utils/durableUiSettings.ts:55–95`. Rust không áp hạn mức riêng cho từng chuỗi. Để hạn chế phân tích JSON lớn trên luồng giao diện, ba khóa JSON mới dùng ngưỡng 260.000 đơn vị UTF-16 theo `src/stores/useAppPreloadStore.ts:12`. Chuỗi lớn hơn, ID Codex khác mẫu đã xác nhận hoặc cấu trúc lạ được bỏ qua toàn bộ và giữ nguyên ở localStorage.
- Kiểm thử sử dụng dữ liệu mô phỏng, chưa chạy ứng dụng với bản sao WebView2 và backend thật. Không thao tác dữ liệu thật, cài package hoặc commit.

Câu hỏi:
- Không có câu hỏi chặn phiếu.
