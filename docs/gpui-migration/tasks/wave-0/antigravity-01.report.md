## Báo cáo phiếu wave-0 / antigravity-01
Trạng thái: XONG

Tệp đã sửa/tạo:
- Tạo mới: `vendor/gpui/**` (465 tệp chép từ `../gpui-main`, giữ nguyên workspace GPUI 0.3.0; loại bỏ `.git`, `target`, `website`, `.github`, `.claude`, `.agents`)
- Tạo mới: `vendor/gpui/AMDPIT-PATCH.md`
- Tạo mới: `rust-toolchain.toml`
- Sửa: `Cargo.toml` (chỉ thêm `"vendor/gpui"` vào `[workspace].exclude`)
- Sửa: `crates/amdpit-native/Cargo.toml` (chỉ sửa 2 dòng đường dẫn `gpui` và `gpui_platform` trỏ vào `../../vendor/gpui/crates/...`)
- Tạo mới: `docs/gpui-migration/tasks/wave-0/antigravity-01.report.md`
- Không đổi: `crates/amdpit-native/Cargo.lock` (Cargo không phát sinh thay đổi vì chỉ đổi đường dẫn path dependency cùng phiên bản `0.3.0`)

Tóm tắt thay đổi:
- Chép toàn bộ cây `../gpui-main` vào `vendor/gpui` (loại bỏ `.git`, `target`, `website`, `.github`, `.claude`, `.agents`; giữ nguyên `Cargo.toml`, `Cargo.lock`, `crates/**`, `assets/**`, `docs/`, `script/`, `LICENSE-APACHE`, `rust-toolchain.toml`) để mọi crate GPUI dùng nguồn nội bộ trong repo, không phụ thuộc thư mục ngoài.
- Tạo `vendor/gpui/AMDPIT-PATCH.md` ghi rõ nguồn `zed-industries/gpui`, phiên bản `0.3.0`, giấy phép Apache-2.0, ngày chép `2026-12-13`, danh sách thư mục đã loại bỏ, khẳng định không sửa mã GPUI và hướng dẫn quy trình cập nhật lần sau.
- Thêm `"vendor/gpui"` vào mảng `exclude` của `[workspace]` trong `Cargo.toml` gốc để Cargo không xung đột với workspace lồng bên trong `vendor/gpui`.
- Cập nhật `crates/amdpit-native/Cargo.toml` đổi `gpui` và `gpui_platform` từ `../../../gpui-main/crates/...` sang `../../vendor/gpui/crates/...`.
- Xác nhận `rustc 1.100.1` và `cargo check -p amdpit-tools` đạt, sau đó tạo `rust-toolchain.toml` ở gốc repo ghim `channel = "1.100.1"`, `profile = "minimal"`, `components = ["rustfmt", "clippy"]`, rồi chạy lại toàn bộ lệnh kiểm tra dưới toolchain đã ghim.

Lệnh đã chạy và kết quả thật:
- Xác nhận thư mục làm việc: `C:\Users\Admin\Downloads\Plugin Antigravity\amd+` → đạt.
- `robocopy "..\gpui-main" "vendor\gpui" /E /XD ".git" "target" "website" ".github" ".claude" ".agents" /NFL /NDL /NP` → đạt (`ROBOCOPY_EXIT=1`, `Files: Total 465 / Copied 465 / FAILED 0`, `Dirs: Skipped 4` gồm `website`, `.github`, `.claude`, `.agents`).
- `rustc -V` (trước và sau khi tạo `rust-toolchain.toml`) → đạt (`rustc 1.100.1 (20ddd0171 2026-11-25)`; khi tạo `rust-toolchain.toml`, `rustup` tự đồng bộ cài đặt toolchain `1.100.1-x86_64-pc-windows-msvc` với 5 thành phần tối thiểu gồm `rustfmt`, `clippy`).
- `cargo metadata --no-deps --format-version 1 > NUL` (chạy ở gốc repo sau khi tạo `rust-toolchain.toml`) → đạt (`METADATA_EXIT=0`, không lỗi workspace).
- `cargo check -p amdpit-tools` (chạy trước khi tạo `rust-toolchain.toml`: `Finished 'dev' profile [unoptimized + debuginfo] target(s) in 1m 05s`; chạy lại sau khi tạo `rust-toolchain.toml`: `Finished 'dev' profile [unoptimized + debuginfo] target(s) in 2.14s`, `AMDPIT_TOOLS_CHECK_EXIT=0`) → đạt (chỉ có các cảnh báo có sẵn của `amdpit-tools` / `amdpit-core` / `amdpit-cli`, không có lỗi).
- `cargo check --manifest-path crates/amdpit-native/Cargo.toml` → đạt (`Checking amdpit-native v2.0.0 (.../crates/amdpit-native)`, `Finished 'dev' profile [unoptimized + debuginfo] target(s) in 1m 25s`, `NATIVE_CHECK_EXIT=0`, biên dịch trực tiếp từ `vendor/gpui/crates/*`).
- `cargo test --manifest-path crates/amdpit-native/Cargo.toml` → đạt (`Finished 'test' profile [unoptimized + debuginfo] target(s) in 1m 43s`, `running 2 tests`: `protocol::tests::snapshot_equality_detects_opacity_and_minimal_changes ... ok`, `protocol::tests::protocol_roundtrip_snapshot_and_action ... ok`, `test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out`, `NATIVE_TEST_EXIT=0`).
- `git diff` → chỉ có đúng 2 vùng sửa trong `Cargo.toml` (dòng `exclude`) và `crates/amdpit-native/Cargo.toml` (2 dòng `gpui`, `gpui_platform`).
- `git status --short` → hiển thị:
  - Các tệp thuộc phiếu này: `M Cargo.toml`, `M crates/amdpit-native/Cargo.toml`, `?? rust-toolchain.toml`, `?? vendor/gpui/`, `?? docs/gpui-migration/tasks/wave-0/antigravity-01.report.md`.
  - Ngoài ra trong cùng cây làm việc có thêm các tệp chưa theo dõi phát sinh song song từ tác vụ/agent khác (phiếu này không tạo/sửa/xóa): `?? docs/gpui-migration/inventory/`, `?? docs/gpui-migration/parity/`, `?? scripts/gpui-migration/diff-data.ps1`, `?? scripts/gpui-migration/inventory.cjs`.

Rủi ro / điểm cần Claude kiểm tra:
- Cây làm việc đang có các tệp chưa theo dõi từ một phiếu khác chạy song song (`docs/gpui-migration/inventory/`, `docs/gpui-migration/parity/`, `scripts/gpui-migration/diff-data.ps1`, `scripts/gpui-migration/inventory.cjs`); khi nghiệm thu/commit cần tách đúng phạm vi từng phiếu.
- `vendor/gpui` chứa `465` tệp (~`13.85 MB`), vẫn giữ nguyên `vendor/gpui/rust-toolchain.toml` (`1.100.0`) và `vendor/gpui/.cargo/config.toml` (`MACOSX_DEPLOYMENT_TARGET = "12.0"`) như nguyên bản upstream; khi chạy Cargo từ gốc repo hoặc `crates/amdpit-native`, `rustup` dùng `rust-toolchain.toml` gốc (`1.100.1`), không bị ghi đè.
- `crates/amdpit-native/Cargo.lock` không thay đổi sau `cargo check`/`cargo test` vì đường dẫn path dependency mới vẫn trỏ cùng các crate `gpui* 0.3.0`; không cần cập nhật thủ công.
- Các `[patch.crates-io]` tùy chọn nêu trong `vendor/gpui/README.md` (Linux `calloop`/`khronos-egl`, `windows-capture`, Web `wasm_thread`) chưa thêm vào `Cargo.toml` gốc vì không cần ở Đợt 0 trên Windows; đã ghi chú trong `vendor/gpui/AMDPIT-PATCH.md`.

Câu hỏi:
- Không có.
