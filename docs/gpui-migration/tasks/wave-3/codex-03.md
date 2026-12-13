# Phiếu wave-3 / codex-03 — Khởi tạo crate `amdpit-ui`: theme + component lá đầu tiên + gallery

**Người làm:** Codex  **Người nghiệm thu:** Claude  **Đợt:** 3 (làm sớm song song với Đợt 1 vì không phụ thuộc backend)
**Skill dùng:** `amd-gpui-migration`, `gpui-test` (`.agents/skills/`). Đọc trước.

## Mục tiêu
Tạo crate thư viện `crates/amdpit-ui` (GPUI) — nền móng bộ component cho app native. Phiếu này: theme + 6 component lá + ví dụ gallery + test. Chưa có trang nghiệp vụ nào.

## Được phép sửa / tạo
- Tạo mới: `crates/amdpit-ui/**` (Cargo.toml, src/, examples/gallery.rs, tests/)
- Sửa `Cargo.toml` gốc: **chỉ** thêm `"crates/amdpit-ui"` vào `[workspace].members`. `Cargo.lock` (cargo tự cập nhật).
- Báo cáo `docs/gpui-migration/tasks/wave-3/codex-03.report.md`
- Mọi tệp khác: không.

## Phụ thuộc
- `gpui = { path = "../../vendor/gpui/crates/gpui" }`, `gpui_platform = { path = "../../vendor/gpui/crates/gpui_platform" }` (chỉ cho example/dev), dev-dependency `gpui` với `features = ["test-support"]` (xem skill `gpui-test`: test-support chỉ ở dev-dependencies).
- Không thêm crate nào khác. Không phụ thuộc `tauri`, `amdpit-tools`.

## Nội dung bắt buộc
1. **`src/theme.rs`** — `Theme` (struct, `Global`) với 2 bảng màu `dark`/`light` lấy **đúng giá trị** từ biến CSS hiện tại của app: `src/styles/base.css` (khoảng 158 biến `--...`), `src/styles/layout.css`, `src/styles/plan-badge-tokens.css`, `src/styles/icon-colors.css`. Ánh xạ tối thiểu: nền (`--bg-primary/secondary/card/hover`), chữ (`--text-primary/secondary/muted`), viền (`--border`), màu nhấn/primary, success/warning/danger/info, bán kính, khoảng cách, cỡ chữ, font (`--font-sans`, `--font-mono`). Thêm `PerfMode { Optimized, Full }` và cờ `reduced_motion`. Ghi bảng ánh xạ biến CSS → trường Rust vào doc-comment đầu file. `Theme::init(cx, mode)` đặt global.
2. **Component lá (`RenderOnce` + `#[derive(IntoElement)]`), mỗi cái 1 tệp trong `src/components/`:**
   - `Button` (biến thể Primary/Secondary/Ghost/Danger, cỡ Sm/Md, trạng thái disabled/loading, `on_click`, icon trái tùy chọn) — cần `id` (newtype `ElementId`/`SharedString` truyền vào).
   - `IconButton`, `Badge` (màu theo kiểu: Pro/Free/Success/Warning/Danger/Neutral — dùng `plan-badge-tokens.css`), `Card` (container có tiêu đề tùy chọn), `Tooltip` (dùng cơ chế tooltip của GPUI), `Divider`.
   - Icon: tạm dùng `svg().path(..)` với `AssetSource` tối giản trong crate (`src/assets.rs`) nạp SVG từ thư mục `crates/amdpit-ui/assets/icons/` — chép **5 icon** lucide mẫu (x, check, refresh-cw, settings, copy) từ `node_modules/lucide-static` **nếu có**, nếu không có thì vẽ tạm bằng SVG tự viết đơn giản và ghi rõ trong báo cáo (không cài package).
3. **`examples/gallery.rs`** — mở 1 cửa sổ hiển thị mọi component ở cả dark/light (nút chuyển theme), chạy bằng `cargo run -p amdpit-ui --example gallery`.
4. **Test (`#[gpui::test]`)** — mỗi component render được trong `VisualTestContext`; Button: `simulate_click` gọi handler đúng 1 lần, disabled thì không gọi; đổi theme global làm view re-render với màu mới (kiểm tra qua state, không so pixel). Không `sleep`.
5. Tuân thủ quy tắc GPUI trong skill: match đủ enum GPUI, `PartialEq` viết tay destructure đủ trường, không `unwrap` trên dữ liệu runtime, không `std::thread`.

## Tệp tham chiếu phải đọc
`AGENT.md`, `.agents/skills/amd-gpui-migration/SKILL.md`, `.agents/skills/gpui-test/SKILL.md`, `vendor/gpui/docs/src/concepts/*.md`, `vendor/gpui/crates/gpui/examples/{hello_world,data_table,input,popover,testing}.rs`, `crates/amdpit-native/src/view.rs` (cách code GPUI hiện có trong repo), `src/styles/base.css`, `src/styles/plan-badge-tokens.css`, `src/components/` (Button/Badge React hiện có để giữ giao diện tương đương).

## Kiểm tra bắt buộc (ghi output thật)
- `cargo test -p amdpit-ui`
- `cargo clippy -p amdpit-ui --all-targets -- -D warnings`
- `cargo build -p amdpit-ui --example gallery` (chỉ build; nếu chạy thử được thì mô tả, không bắt buộc)
- `cargo check -p amdpit-tools` (workspace không vỡ; ghi nếu Cargo.lock thay đổi phiên bản crate dùng chung nào)
- `git status --short` chỉ có tệp được phép.

## Cấm
`git commit`/`push`/`reset`/`clean`, `cargo clean`, cài package npm/crate ngoài danh sách, sửa `src/**` hay `src-tauri/**`.
