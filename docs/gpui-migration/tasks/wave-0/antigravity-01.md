# Phiếu wave-0 / antigravity-01 — Vendor GPUI vào repo và ghim toolchain

**Người làm:** Antigravity  **Người nghiệm thu:** Claude  **Đợt:** 0 (chuẩn bị, KHÔNG đổi hành vi app)
**Skill dùng:** `amd-gpui-migration` (`.agents/skills/amd-gpui-migration/SKILL.md`) — đọc trước.

## Mục tiêu
1. Đưa mã nguồn GPUI đang nằm ngoài repo (`../gpui-main`) vào trong repo tại `vendor/gpui`, để mọi crate GPUI của AMD+ dùng đường dẫn trong repo, không phụ thuộc thư mục bên ngoài.
2. Ghim toolchain Rust cho repo bằng `rust-toolchain.toml` sau khi xác nhận app cũ vẫn biên dịch.

## Được phép sửa / tạo
- Tạo mới: `vendor/gpui/**` (chép từ `../gpui-main`), `vendor/gpui/AMDPIT-PATCH.md`, `rust-toolchain.toml` (gốc repo).
- Sửa: `crates/amdpit-native/Cargo.toml` (chỉ 2 dòng đường dẫn `gpui`, `gpui_platform`), `crates/amdpit-native/Cargo.lock` (nếu cargo tự cập nhật), `Cargo.toml` gốc (**chỉ** thêm `"vendor/gpui"` vào mảng `exclude` của `[workspace]`).
- Tạo báo cáo: `docs/gpui-migration/tasks/wave-0/antigravity-01.report.md`.
- **Mọi tệp khác: không được sửa.**

## Tệp tham chiếu phải đọc trước
- `AGENT.md`, `Cargo.toml` (gốc), `crates/amdpit-native/Cargo.toml`, `crates/amdpit-native/src/main.rs`
- `../gpui-main/Cargo.toml`, `../gpui-main/rust-toolchain.toml`, `../gpui-main/README.md` (mục Optional Dependency Patches), `../gpui-main/LICENSE-APACHE`
- `vendor/tao/AMDPIT-PATCH.md` (mẫu định dạng ghi chú vendor đang dùng trong repo)

## Các bước
1. Chép **toàn bộ** cây `../gpui-main` vào `vendor/gpui`, **trừ**: `.git`, `target`, `website`, `.github`, `.claude`, `.agents`, `script/` không cần cũng được giữ lại. Giữ nguyên `Cargo.toml`, `Cargo.lock`, `crates/**`, `assets/**`, `LICENSE-APACHE`, `rust-toolchain.toml` của GPUI (vì các crate GPUI dùng `version.workspace = true`, phải giữ workspace gốc của GPUI).
2. Thêm `"vendor/gpui"` vào `exclude` trong `[workspace]` của `Cargo.toml` gốc (để cargo không coi đó là workspace lồng).
3. Viết `vendor/gpui/AMDPIT-PATCH.md` (tiếng Việt có dấu): nguồn (zed-industries/gpui), phiên bản 0.3.0, ngày chép, danh sách thư mục đã loại bỏ, khẳng định "không sửa mã GPUI", cách cập nhật lần sau.
4. Sửa `crates/amdpit-native/Cargo.toml`: `path = "../../../gpui-main/crates/gpui"` → `path = "../../vendor/gpui/crates/gpui"`, tương tự `gpui_platform`.
5. Kiểm tra toolchain: chạy `rustc -V` (máy đang có 1.100.1). Chạy `cargo check -p amdpit-tools` ở gốc repo. Nếu đạt, tạo `rust-toolchain.toml` ở gốc repo:
   ```toml
   [toolchain]
   channel = "1.100.1"
   profile = "minimal"
   components = ["rustfmt", "clippy"]
   ```
   Nếu `cargo check -p amdpit-tools` lỗi: **không** tạo tệp này, ghi nguyên văn lỗi vào báo cáo.

## Kiểm tra bắt buộc (ghi output thật vào báo cáo)
- `cargo metadata --no-deps --format-version 1 > NUL` ở gốc repo → không lỗi workspace.
- `cargo check -p amdpit-tools` ở gốc repo → đạt.
- `cargo check --manifest-path crates/amdpit-native/Cargo.toml` → đạt (lần đầu có thể lâu).
- `cargo test --manifest-path crates/amdpit-native/Cargo.toml` → 2 test protocol đạt.
- `git status --short` → chỉ có các tệp trong mục "Được phép sửa / tạo".

## Cấm
`git commit`/`push`/`reset`/`clean`, `cargo clean`, xóa `../gpui-main`, sửa `~/.amdpit`, sửa bất kỳ tệp nào ngoài danh sách. Không thêm crate mới.

## Tiêu chí xong
Tất cả lệnh kiểm tra đạt; báo cáo theo mẫu trong skill đã ghi vào `antigravity-01.report.md`.
