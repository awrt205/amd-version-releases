# GPUI vendored vào repo AMD+

- **Nguồn:** `https://github.com/zed-industries/gpui` (chép từ thư mục cục bộ `../gpui-main`)
- **Phiên bản:** `0.3.0` (`[workspace.package].version` trong `vendor/gpui/Cargo.toml`, `edition = "2024"`)
- **Giấy phép:** Apache-2.0 (giữ nguyên `vendor/gpui/LICENSE-APACHE` và giấy phép tài nguyên đi kèm trong `assets/fonts`)
- **Ngày chép:** `2026-12-13`

## Thư mục đã loại bỏ khi chép

Các thư mục không phục vụ biên dịch crate GPUI trong repo đã được loại bỏ:
- `.git`
- `target`
- `website`
- `.github`
- `.claude`
- `.agents`

Giữ nguyên `Cargo.toml`, `Cargo.lock`, `crates/**`, `assets/**`, `docs/`, `script/`, `LICENSE-APACHE`, `rust-toolchain.toml` và các tệp cấu hình workspace gốc của GPUI để bảo toàn kế thừa `version.workspace = true` và các phụ thuộc workspace.

## Tình trạng sửa đổi

**Không sửa mã GPUI.** Toàn bộ mã nguồn, manifest và tài nguyên upstream của GPUI được giữ nguyên bản; chỉ bổ sung tệp ghi chú `AMDPIT-PATCH.md` này.

Lưu ý từ `vendor/gpui/README.md` (mục *Optional Dependency Patches*): các `[patch.crates-io]` tùy chọn cho Linux (`calloop`, `khronos-egl`), `screen-capture` (`windows-capture`) hoặc Web (`wasm_thread`) chưa cần chèn vào `Cargo.toml` gốc ở Đợt 0.

## Cách cập nhật lần sau

1. Lấy phiên bản mới từ `https://github.com/zed-industries/gpui` (ghi nhận tag/commit cụ thể).
2. Kiểm tra `rust-toolchain.toml` và `Cargo.toml` của bản GPUI mới để xem yêu cầu phiên bản Rust và các phụ thuộc thay đổi.
3. Thay thế nội dung `vendor/gpui` bằng cây nguồn mới, loại bỏ lại danh sách `.git`, `target`, `website`, `.github`, `.claude`, `.agents`, và không sửa mã nguồn GPUI nếu không cần thiết.
4. Cập nhật phiên bản, commit/tag và ngày chép trong `vendor/gpui/AMDPIT-PATCH.md` này (giữ nguyên `LICENSE-APACHE`).
5. Chạy kiểm tra ở gốc repo:
   - `cargo metadata --no-deps --format-version 1 > NUL`
   - `cargo check -p amdpit-tools`
   - `cargo check --manifest-path crates/amdpit-native/Cargo.toml`
   - `cargo test --manifest-path crates/amdpit-native/Cargo.toml`
   - Kiểm tra thêm các crate GPUI mới phát sinh ở các đợt sau (nếu có).
