# Phiếu wave-3 / codex-04 — Bộ icon lucide thật + Checkbox/Switch/Radio + Tabs

**Người làm:** Codex  **Người nghiệm thu:** Claude  **Đợt:** 3
**Skill:** `amd-gpui-migration`, `gpui-test`.

## Mục tiêu
1. **Icon thật thay icon tạm:** viết `scripts/gpui-migration/export-lucide-icons.cjs` (Node, chỉ dùng `fs`/`path`, không cài package) đọc danh sách 217 icon trong `docs/gpui-migration/inventory/icons.json` (trường `name` dạng PascalCase, ví dụ `AlarmClock`), tìm tệp tương ứng `node_modules/lucide-react/dist/esm/icons/<kebab-case>.js`, trích mảng `__iconNode` (các phần tử `["path"|"circle"|"rect"|"line"|"polyline"|"polygon"|"ellipse", {thuộc tính}]`, bỏ `key`), ghi ra SVG chuẩn lucide (`viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`) vào `crates/amdpit-ui/assets/icons/<kebab-case>.svg`. Icon không tìm thấy → liệt kê trong output, không dừng. Giữ license: tạo `crates/amdpit-ui/assets/icons/LICENSE-lucide.txt` (ISC, nội dung lấy từ `node_modules/lucide-react/LICENSE` nếu có).
   - Thay 5 SVG tự vẽ bằng bản lucide thật. Sinh enum `IconName` trong `crates/amdpit-ui/src/icons.rs` (biến thể PascalCase, `fn path(&self) -> &'static str`), match đầy đủ, **không** dùng `_`. Có thể sinh tệp này bằng chính script (ghi chú "tệp sinh tự động").
   - `AssetSource` phục vụ toàn bộ icon từ `include_bytes!` (không đọc đĩa lúc render). Component `Icon` (`RenderOnce`): `IconName`, cỡ, màu theo theme.
2. **Component mới (`RenderOnce` cho phần trình bày, trạng thái do view sở hữu truyền vào):** `Checkbox` (checked/indeterminate/disabled, `on_toggle`), `Switch`, `RadioGroup` (danh sách lựa chọn, `on_change(index)`), `Tabs` (thanh tab, tab đang chọn, `on_select`, hỗ trợ phím ←/→ qua `actions!` khi có focus). Giao diện theo React hiện tại (`src/components/` và `src/styles/components.css`).
3. Thêm các component mới vào `examples/gallery.rs`.

## Được phép sửa / tạo
`scripts/gpui-migration/export-lucide-icons.cjs`, `crates/amdpit-ui/**`, báo cáo `docs/gpui-migration/tasks/wave-3/codex-04.report.md`. Không sửa tệp khác.

## Test bắt buộc
- `node --check scripts/gpui-migration/export-lucide-icons.cjs` và chạy script (in số icon xuất được / thiếu).
- `#[gpui::test]`: mọi `IconName` có asset tồn tại (lặp qua tất cả biến thể, nạp qua `AssetSource`); Checkbox/Switch toggle gọi handler 1 lần, disabled không gọi; RadioGroup đổi lựa chọn; Tabs bấm và phím mũi tên đổi tab.
- `cargo test -p amdpit-ui`, `cargo clippy -p amdpit-ui --all-targets -- -D warnings`, `cargo build -p amdpit-ui --example gallery`.

## Cấm
commit/push/reset/clean, cài package, sửa `src/**`/`src-tauri/**`.
