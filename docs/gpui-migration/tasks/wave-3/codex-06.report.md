## Báo cáo phiếu wave-3/codex-06

Trạng thái: XONG

Tệp đã sửa/tạo:

- `crates/amdpit-ui/src/lib.rs`
- `crates/amdpit-ui/src/overlay/mod.rs`
- `crates/amdpit-ui/src/overlay/popover.rs`
- `crates/amdpit-ui/src/overlay/select.rs`
- `crates/amdpit-ui/src/overlay/modal.rs`
- `crates/amdpit-ui/src/overlay/status.rs`
- `crates/amdpit-ui/examples/gallery.rs`
- `crates/amdpit-ui/tests/overlay.rs`
- `docs/gpui-migration/tasks/wave-3/codex-06.report.md`

Tóm tắt thay đổi:

- Thêm `Popover` dùng `anchored().attach(...)` và `deferred()` để bám nút, tự lật khi sát mép và đóng bằng Esc hoặc bấm ngoài. GPUI tự so sánh khoảng trống hai bên khi dùng `attach`. Chế độ `SnapToWindowWithMargin` giữ lề 8 px.
- Thêm `Select<T>` và `MultiSelect<T>` dùng chung `uniform_list`, ↑/↓/Enter/Esc và sự kiện `SelectionChanged<T>`. Khi bật tìm kiếm và có trên 10 mục, menu dùng `TextInput` để lọc. Menu giới hạn chiều cao theo khoảng trống thực tế. MultiSelect hiện tối đa 4 chip kèm số mục còn lại để giữ gọn ô chọn.
- Tạo `ModalHost` theo cửa sổ. Mỗi hộp giữ ID, nội dung và focus trước khi mở. Chỉ dựng lớp trên cùng để cô lập phím Esc và chuột. Tab/Shift+Tab xoay trong hộp. Khi đóng, host trả focus về lớp trước. Hàm `confirm(title, body, actions)` và `ModalAction::keep_open()` hỗ trợ mở hộp con.
- Thêm `ToastHost` ở góc trên bên phải, phía trên modal. Có bốn loại thông báo và tối đa 5 thẻ. Hover hủy timer, lưu thời gian còn lại theo đồng hồ executor rồi chạy tiếp khi rời chuột. Đóng thẻ hoặc đẩy thẻ cũ ra cũng hủy task.
- Thêm `ProgressHost` với tiêu đề, phần trăm trong khoảng 0–100 hoặc trạng thái đang xử lý. Giữ độ trễ 250 ms như React để tránh nháy với tác vụ ngắn. Nút Hủy phát `ProgressCancelled` kèm khóa tác vụ để nơi sở hữu dừng việc.
- Chỉ dùng hiệu ứng hiện dần một lần trong 140 ms, bắt đầu ở độ đục 80%. Tắt hiệu ứng khi bật `reduced_motion` hoặc `PerfMode::Optimized`. Nền modal chỉ phủ màu tối.
- Bổ sung khu demo trong gallery với 150 dự án, chọn nhiều nhãn, hai hộp thoại lồng nhau, bốn loại toast và tác vụ mẫu có thể hủy. Thêm 11 test GPUI dùng đồng hồ giả lập, không sleep.

Lệnh đã chạy và kết quả thật:

| Lệnh | Kết quả |
| --- | --- |
| `cargo fmt -p amdpit-ui -- --check` | Đạt, mã thoát 0 |
| `cargo check --locked -p amdpit-ui` | Đạt sau khi bổ sung đối số `cx` cho hai lời gọi `Window::defer` |
| `cargo test --locked -p amdpit-ui --test overlay menu_leaves_trigger_visible_in_short_window` | Trước khi sửa, menu cao 324 px bắt đầu ở y=48, che ô chọn y=60–106. Sau khi giới hạn chiều cao, `1 passed; 0 failed` |
| `cargo test -p amdpit-ui` | Đạt 32 test, gồm 9 component, 12 nhập liệu và 11 lớp phủ. Cả ba nhóm đều có `0 failed` |
| `$env:GPUI_LEAK_DETECTION='1'; $env:ITERATIONS='20'; cargo test --locked -p amdpit-ui --test overlay` | `11 passed; 0 failed`, 1,19 giây. Đã bật kiểm tra `assert_no_new_leaks` và kiểm tra `WeakEntity` sau khi đóng modal, toast |
| `cargo clippy -p amdpit-ui --all-targets -- -D warnings` | Đạt, `Finished` sau 6,13 giây |
| `cargo build -p amdpit-ui --example gallery` | Đạt, `Finished` sau 1,85 giây |
| `cargo run --locked -p amdpit-ui --example gallery` | Chạy trên Windows với dữ liệu mẫu, đóng cửa sổ với mã thoát 0 |
| `git diff --check` và `git status --short -uall` | Không lỗi khoảng trắng, chỉ thay đổi các tệp liệt kê ở trên |

Trong gallery thật, đã lọc và chọn “Dự án 114” bằng bàn phím, chọn hai nhãn, thử popover và đổi giao diện sáng/tối. Esc đóng lớp xác nhận và giữ hộp cha. Enter xác nhận hiện toast phía trên hộp cha. Nút X đóng hộp cha. Tác vụ mẫu chạy đến khi hoàn tất và trong lần khác đã hủy ở 60%, hiện đúng thông báo. Sau lần thử này đã sửa chiều cao menu và đưa nút mở hộp con vào nhóm hành động có thể dùng Tab/Enter. Hai thay đổi cuối được kiểm tra bằng test GPUI và build lại gallery.

Rủi ro / điểm cần Claude kiểm tra:

- Quy tắc menu thực tế ở `src/components/SingleSelectDropdown.css` với selector `.single-select-dropdown-menu`. Dùng các kích thước của tệp này cùng màu theme. Mức tối đa 5 toast theo phiếu, trong khi store React hiện giới hạn 4.
- Gắn các host cạnh vùng cuộn ở gốc cửa sổ như gallery. Trong `Entity::update`, dùng `host.open(cx, builder)` để lấy `ModalId` và `host.close(id, cx)` để đóng. Phần gọi tác vụ cần đăng ký nhận `ProgressCancelled` để hủy công việc thật. Gallery minh họa bằng cách thả task mẫu.
- Cargo vẫn cảnh báo thiếu `[lints]` ở manifest của `amdpit-core`, `amdpit-tools` và `amdpit-cli` ngoài phạm vi phiếu. Không thay đổi manifest, lockfile, app React/Tauri hay dữ liệu người dùng.

Câu hỏi: Không còn câu hỏi mở. Không commit, không cài package.
