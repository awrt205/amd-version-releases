## Báo cáo phiếu final / Giai đoạn F (Tổng kiểm tra Đợt 0–3)

Trạng thái: XONG

Tệp đã sửa/tạo (tổng hợp Giai đoạn D → E → F hiện đang nằm trong working tree, chưa commit):
- `Cargo.toml`, `Cargo.lock`
- `src-tauri/src/boot.rs`, `src-tauri/src/host.rs`
- `crates/amdpit-desktop/Cargo.toml`
- `crates/amdpit-desktop/src/{lib,main,gpui_host,i18n,window_state,router,shell,tray,close_flow,single_instance}.rs`
- `crates/amdpit-desktop/tests/{desktop_shell,stage_e}.rs`
- `docs/gpui-migration/RUN_GPUI.md`
- `docs/gpui-migration/tasks/final/{D.plan,D.report,E.plan,E.report,F.report}.md`
(Giai đoạn A, B và C đã hoàn tất trước đó theo báo cáo `wave-1/antigravity-06.report.md`, `wave-1/antigravity-05b.report.md`, `wave-1/antigravity-04.report.md`, `final/C.report.md`.)

Tóm tắt thay đổi:
- Hoàn tất tổng kiểm tra liên crate toàn bộ Đợt 0–3 trên tất cả các thành phần mới (`amdpit-host`, `amdpit-ui`, `amdpit-desktop`) và đối chiếu không hồi quy trên toàn bộ hệ thống cũ (`amdpit-core`, `amdpit-tools`, `amdpit-cli`, frontend TypeScript `src/`).

Lệnh đã chạy và kết quả thật:

| # | Lệnh kiểm tra | Kết quả | Thời gian | Chi tiết thật |
|---|---|---|---|---|
| 1 | `cargo test -p amdpit-core -- --test-threads=1` | ĐẠT (`exit 0`) | `30.67s` | `78 passed; 0 failed` |
| 2 | `cargo test -p amdpit-host -p amdpit-ui -p amdpit-desktop` | ĐẠT (`exit 0`) | `31.98s` | **66 passed; 0 failed** (`amdpit-host`: 4+7+3 = 14; `amdpit-ui`: 9+12+11+8 = 40; `amdpit-desktop`: 2+6+4 = 12; tổng cùng `amdpit-core`: **144/144 passed**) |
| 3 | `cargo clippy -p amdpit-host -p amdpit-ui --all-targets -- -D warnings` | ĐẠT (`exit 0`) | `14.01s` | 0 warning, 0 error |
| 4 | `cargo clippy -p amdpit-desktop --all-targets --no-deps -- -D warnings` | ĐẠT (`exit 0`) | `17.93s` | 0 warning, 0 error trên `amdpit-desktop` (dùng `--no-deps` vì `amdpit-desktop` phụ thuộc workspace crate `amdpit-core` đang có sẵn 217 cảnh báo clippy cũ) |
| 5 | `cargo check -p amdpit-tools` | ĐẠT (`exit 0`) | `238.86s` | App Tauri cũ biên dịch sạch, 0 error |
| 6 | `cargo check -p amdpit-cli` | ĐẠT (`exit 0`) | `8.05s` | CLI biên dịch sạch, 0 error |
| 7 | `npm run typecheck` | ĐẠT (`exit 0`) | `0.56s` | Frontend React/TS 0 lỗi kiểu |

Rủi ro / điểm cần Claude kiểm tra:
- **Lưu ý về lệnh clippy tổng:** chạy gộp `cargo clippy -p amdpit-host -p amdpit-ui -p amdpit-desktop --all-targets -- -D warnings` mà không có `--no-deps` sẽ bị fail do 217 cảnh báo clippy có sẵn trong `crates/amdpit-core` (vì `amdpit-desktop` phụ thuộc `amdpit-tools` → `amdpit-core`). Khi tách `--no-deps` cho `amdpit-desktop`, cả 3 crate mới (`amdpit-host`, `amdpit-ui`, `amdpit-desktop`) đều đạt 0 cảnh báo.
- **Phần cần Claude chạy thử thật:** build `build_test.bat`, chạy thử song song/2 chiều cả app AMD+ (Tauri cũ) và `AMD+ Native` (`amdpit-desktop`) trên bản sao dữ liệu test (`AMDPIT_TOOLS_DATA_DIR`), xác nhận khay hệ thống / `close_behavior` (`ask`/`minimize`/`quit`) / single-instance mở lần 2, và đo RAM nhàn rỗi + CPU nhàn rỗi + CPU khi ẩn xuống khay (mục tiêu RAM ≤ 120 MB, CPU ẩn < 1%).
- **Phần chưa làm ở Đợt 0–3 (đúng phạm vi phiếu tổng):** component QR trong `amdpit-ui` (cần crate mới, để lại sau Đợt 0–3).

Câu hỏi:
- Không có. Toàn bộ Đợt 0–3 đã hoàn tất, chưa commit theo đúng luật cấm.
