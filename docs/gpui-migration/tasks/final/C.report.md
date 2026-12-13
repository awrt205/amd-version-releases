## Báo cáo phiếu final / Giai đoạn C (Đợt 3 — các component còn lại của `amdpit-ui`)

Trạng thái: XONG

Tệp đã sửa/tạo:
- `crates/amdpit-ui/src/keymap.rs` (tạo mới)
- `crates/amdpit-ui/src/components/states.rs` (tạo mới)
- `crates/amdpit-ui/src/components/scrollbar.rs` (tạo mới)
- `crates/amdpit-ui/src/components/splitter.rs` (tạo mới)
- `crates/amdpit-ui/src/table.rs` (tạo mới)
- `crates/amdpit-ui/src/sortable.rs` (tạo mới)
- `crates/amdpit-ui/src/chart.rs` (tạo mới)
- `crates/amdpit-ui/src/perf_overlay.rs` (tạo mới)
- `crates/amdpit-ui/src/components/mod.rs`
- `crates/amdpit-ui/src/lib.rs`
- `crates/amdpit-ui/examples/gallery.rs`
- `crates/amdpit-ui/tests/stage_c.rs` (tạo mới)
- `docs/gpui-migration/tasks/final/C.report.md` (tạo mới)

Tóm tắt thay đổi:
- **Keymap mặc định (`keymap.rs` + `amdpit_ui::init`)**:
  - Định nghĩa `actions!` và đăng ký `KeyBinding` mặc định cho `VirtualTable` (`AmdpitVirtualTable`: `↑/↓`, `Shift+↑/↓`, `Home/End`, `Shift+Home/End`, `PageUp/PageDown`, `Shift+PageUp/PageDown`, `Ctrl+A`/`Cmd+A`, `Enter`), `SortableList` (`AmdpitSortableList`: `↑/↓`, `Alt+↑/↓`, `Home/End`), `Splitter` (`AmdpitSplitter`: `←/→/↑/↓`), `PerfOverlay` (`Ctrl+Alt+P`), đồng thời gọi `Tabs::init(cx)` để app chỉ cần 1 lời gọi `amdpit_ui::init(cx)` (vẫn giữ nguyên `Tabs::init` tương thích cũ).
- **`VirtualTable` (`table.rs`)**:
  - Ảo hóa bằng `uniform_list` + `UniformListScrollHandle` (giữ nguyên vị trí cuộn qua lần cập nhật/render và tự cuộn dòng con trỏ vào khung nhìn).
  - Hỗ trợ cột cấu hình (`TableColumn`, `TableColumnWidth::{Fixed, Flex}`, `TableAlign`, `sortable`, `comparator` không cấp phát chuỗi cho bảng lớn), sắp xếp tăng/giảm bằng mảng chỉ số `order: Vec<usize>` (không clone/di chuyển `rows`), chọn nhiều (`Click`, `Ctrl/Cmd+Click`, `Shift+Click`, `Ctrl+A` giữ chọn theo chỉ số gốc kể cả sau khi đổi thứ tự sắp xếp), điều hướng đầy đủ `↑/↓/Home/End/PageUp/PageDown/Enter`, kèm thanh cuộn `Scrollbar::vertical_uniform`.
- **`Scrollbar` & `Splitter` (`components/scrollbar.rs`, `components/splitter.rs`)**:
  - `Scrollbar`: lớp thanh cuộn dọc/ngang (`RenderOnce`) đồng bộ với cả `ScrollHandle` lẫn `UniformListScrollHandle`, tự ẩn khi nội dung vừa khung nhìn, hỗ trợ bấm rãnh để nhảy vị trí và kéo con trượt bằng `on_drag`/`on_drag_move`.
  - `Splitter` + `SplitterState`: chia 2 vùng ngang/dọc (`SplitterAxis::{Horizontal, Vertical}`), giới hạn tỉ lệ `[min_ratio, max_ratio]`, kéo đổi kích thước mượt cả trong/ngoài vùng chứa (`on_mouse_move` + `on_drag_move`), nhấp đúp thanh chia để đặt lại tỷ lệ mặc định, và phím mũi tên để điều chỉnh từng bước 5%.
- **`SortableList` (`sortable.rs`)**:
  - Danh sách kéo-thả sắp xếp lại thay thế `@dnd-kit`, dùng cơ chế gốc `on_drag` / `drag_over` / `on_drop` của GPUI (có `list_id` tách biệt giữa nhiều danh sách, bóng kéo theo con trỏ và viền báo vị trí thả), ảo hóa bằng `uniform_list` + `Scrollbar`, hỗ trợ thêm sắp xếp bằng bàn phím `Alt+↑`/`Alt+↓`.
- **`Chart` (`chart.rs`)**:
  - Biểu đồ `Line`, `Bar`, `Area` vẽ bằng `canvas` + `PathBuilder` (`stroke`/`fill`) và `paint_quad`, hỗ trợ nhiều chuỗi dữ liệu, trục Y/X, lưới ngang, chú giải và tooltip khi di chuột (chỉ gọi `cx.notify()` khi chỉ số điểm hover thực sự đổi).
  - Giảm mẫu `downsample_minmax` theo bucket (bảo toàn cực trị đỉnh/đáy và điểm đầu/cuối), cache theo `(version, buckets)` giúp tập dữ liệu ≥ 10.000 điểm giữ số đỉnh vẽ giới hạn (≤ ~642 điểm/chuỗi) và mượt.
- **`Skeleton`, `EmptyState`, `ErrorState` (`components/states.rs`)**:
  - Thành phần lá `RenderOnce` theo đúng token `Theme`, không dùng timer nền hay hiệu ứng `infinite` (giữ CPU nhàn rỗi = 0% và tôn trọng `PerfMode::Optimized` / `reduced_motion`). `ErrorState` có nút `on_retry` tiện dụng.
- **`PerfOverlay` (`perf_overlay.rs`)**:
  - Tự bật khi biến môi trường `AMDPIT_PERF_OVERLAY=1` (`true`/`yes`) hoặc bật/tắt bằng phím `Ctrl+Alt+P` / `toggle()`.
  - Đo thụ động thời gian dựng khung hình (không dùng vòng lặp thức dậy lúc nhàn rỗi), phát sự kiện `PerfWarning` và ghi cảnh báo (kèm đếm số khung chậm) khi khung hình vượt `16,67 ms` (`FRAME_BUDGET_MS`).
- **Cập nhật `examples/gallery.rs`**:
  - Chuyển sang `amdpit_ui::init(cx)`, bổ sung khu vực trình diễn trực tiếp `VirtualTable` (10.000 dòng), `Splitter`, `SortableList`, `Chart` (chuyển đổi Đường/Cột/Vùng + nút thử 12.000 điểm), `Skeleton`, `EmptyState`, `ErrorState`, `Scrollbar` cho trang chính và `PerfOverlay` (kèm nút bật/tắt FPS ở thanh đầu).
- **Phần còn lại (chưa làm ở Đợt 0–3 theo phiếu tổng)**:
  - Component hiển thị mã QR: để lại sau Đợt 0–3 vì cần thêm crate tạo QR mới (không thêm crate trong phiếu này).

Lệnh đã chạy và kết quả thật:
- `cargo test -p amdpit-ui` → ĐẠT (40/40 bài kiểm tra đạt, 0 thất bại, 0 sleep):
  - `tests/components.rs`: 9 passed
  - `tests/input.rs`: 12 passed
  - `tests/overlay.rs`: 11 passed
  - `tests/stage_c.rs`: 8 passed (`virtual_table_handles_100k_rows_sort_multiselect_keyboard_and_scroll`, `scrollbar_metrics_and_track_click_update_offset`, `splitter_resizes_via_drag_keyboard_and_double_click_reset`, `sortable_list_reorders_by_drag_drop_and_keyboard`, `chart_downsamples_12k_points_renders_all_kinds_and_shows_hover_tooltip`, `skeleton_empty_and_error_states_layout_and_retry`, `perf_overlay_detects_slow_frames_and_toggles_cleanly`, `stage_c_entities_release_without_leaks`) — chạy xong trong `0.35s`.
- `ITERATIONS=10 cargo test -p amdpit-ui --test stage_c` → ĐẠT (80 lượt chạy xuyên 10 seed đều xanh, `3.39s`, không flaky).
- `cargo clippy -p amdpit-ui --all-targets -- -D warnings` → ĐẠT (0 warning, 0 error trên lib, tests và example gallery).
- `cargo build -p amdpit-ui --example gallery` → ĐẠT (`Finished dev profile [unoptimized + debuginfo] target(s) in 1.62s`).
- Chưa chạy mở cửa sổ GUI `gallery` thật trên màn hình (Claude chạy kiểm thử thị giác nếu cần; không chạm `Cargo.toml`, không thêm crate, không đụng `~/.amdpit`).

Rủi ro / điểm cần Claude kiểm tra:
- `PerfOverlay` đo thời gian dựng khung hình một cách thụ động (prepaint → paint trên các khung hình đang vẽ) để không phá quy tắc CPU nhàn rỗi `< 1%` và không làm treo `run_until_parked()` trong test; ở app GPUI thực tế (Giai đoạn D), có thể kết hợp thêm đo tổng chu kỳ khung từ platform nếu cần theo dõi cả phần trình điều khiển GPU.
- `ChartKind::Bar` khi truyền thẳng 12.000 điểm vẫn giảm mẫu qua `downsample_minmax` (tối đa ~642 cột); với màn hình hẹp < 640 px có thể gọi `.max_buckets(60)` từ phía trang gọi để cột rộng dễ đọc hơn.
- `Scrollbar` của `div().overflow_y_scroll()` đọc `max_offset()` sau lượt layout đầu tiên, nên khi mới mở cửa sổ nếu chưa có lần vẽ thứ 2 thanh cuộn sẽ hiện ngay ở thao tác cuộn/vẽ kế tiếp (hành vi chuẩn của `ScrollHandle` trong GPUI).

Câu hỏi:
- Không có. Đã dừng sau Giai đoạn C chờ duyệt trước khi viết kế hoạch Giai đoạn D (`docs/gpui-migration/tasks/final/D.plan.md`).
