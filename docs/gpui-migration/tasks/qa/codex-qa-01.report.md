## Báo cáo phiếu qa/codex-qa-01

Trạng thái: XONG

### Phát hiện theo mức ưu tiên

Ba phát hiện High liên quan đến việc bảo vệ dữ liệu khi Tauri và GPUI dùng chung thư mục. Đây là kết quả đọc mã, chưa tái hiện bằng hai tiến trình. Các đường dẫn Rust viết gọn của ứng dụng Tauri tính từ `src-tauri/src/`.

#### [P1] Ngăn hai tiến trình cùng khởi động trong lúc công bố chủ khóa — `crates/amdpit-host/src/instance_lock.rs:76`

**High · Race khi lấy khóa · `fe5d251` và `d65289e`.** Tiến trình GPUI lấy khóa hệ điều hành ở dòng 55 rồi mới ghi thông tin. Trong khoảng đó, Tauri có thể nhận `AlreadyHeld` nhưng đọc phải thông tin Tauri từ lần chạy trước hoặc chưa có thông tin. Trên Windows, `fs2` khóa toàn tệp nên đường đọc dự phòng ở dòng 164 dùng `.app-instance.lock.info`. Lệnh `fs::write` cắt ngắn rồi ghi lại bản sao này. Nếu ghi thất bại, hàm vẫn trả thành công ở dòng 85. Trên các hệ có khóa tư vấn, tệp chính cũng trải qua bước cắt ngắn trước khi ghi.

`src-tauri/src/host.rs:164–175,233–235` cho phép chạy tiếp khi thấy Tauri hoặc không đọc được chủ khóa. Đây là chính sách phiếu gốc. Vấn đề là dữ liệu dùng để ra quyết định có thể thuộc lần giữ khóa khác. Khi đó Tauri bắt đầu dịch vụ dù GPUI đã nắm khóa. Tệp còn lại sau khi mở khóa tự nó không gây lỗi này.

**Đề nghị** đồng bộ bước lấy khóa và công bố danh tính giữa các tiến trình, xử lý lỗi công bố trước khi báo lấy khóa thành công. Chỉ thay tệp theo cách nguyên tử vẫn để lại khoảng đọc nhầm bản cũ. **Cần xác minh** tần suất trên Windows bằng hai tiến trình dùng thư mục tạm, đặt điểm dừng ngay sau khi GPUI lấy khóa, cho Tauri thử khi bản sao còn ghi Tauri và khi bản sao trống. Test hiện tại chỉ thử sau khi `acquire` đầu tiên đã hoàn tất.

#### [P1] Tách đường thoát khi bị từ chối khỏi quy trình dọn dẹp phiên đang hoạt động — `src-tauri/src/host.rs:199–200`

**High · Lỗi vòng đời · `d65289e`.** Khi phát hiện GPUI, `src-tauri/src/lib.rs:394–396` chỉ thoát khỏi callback setup. Đóng cảnh báo đặt cờ thoát rồi gọi `app.exit(0)`. Cờ này loại trừ nhánh giữ ứng dụng ở khay (`floating_card_window.rs:636–643`). Trình xử lý `ExitRequested` và `Exit` ở `lib.rs:2359–2436` vẫn chạy mà không kiểm tra phiên Tauri đã khởi động thành công hay chưa.

Nếu bật nhớ trạng thái, đường này có thể ghi `main_window_state.json` từ cửa sổ vừa bị ẩn, trước khi phục hồi vị trí. Với hồ sơ Codex đang nghỉ, có cấu hình mixed model và bản sao lưu phù hợp, `commands/codex_instance_app_exit.rs:58–75` gọi `modules/codex_local_access_provider_gateway.rs:411–423` để ghi lại cấu hình, xác thực và danh sách bản sao lưu. Việc này có thể thay đổi dữ liệu của phiên giữ khóa. Nhánh thoát còn lên lịch dọn gateway, nhưng chưa xác minh tác động thực tế lên tiến trình bên ngoài.

**Đề nghị** đánh dấu riêng trạng thái từ chối khởi động và bỏ qua dọn dẹp nghiệp vụ ở cả hai sự kiện thoát. **Cần xác minh** trên bản sao thử có hồ sơ thỏa điều kiện bằng cách so sánh nội dung các tệp trước và sau khi đóng cảnh báo. Không dùng hồ sơ thật.

#### [P1] Chặn tác vụ ghi và IPC của phiên bị từ chối ngay khi khởi động — `src-tauri/src/lib.rs:394–395`

**High · Thiếu cách ly khi khởi động · `d65289e`.** Khóa đặt đầu `.setup` theo phiếu, nhưng `lib.rs:330,335` đã gửi bản ghi hoạt động và nạp cấu hình trước đó. Luồng ghi có thể dọn nhật ký cũ và ghi lô vào thư mục dữ liệu (`modules/activity_log.rs:190–229,297,330–335`). Các lệnh này có sẵn từ trước. Điểm mới là nhánh từ chối vẫn cho phép chúng chạy khi tiến trình khác sở hữu khóa.

Tauri 2.10.3 tạo cửa sổ cấu hình trước khi gọi setup của app (`tauri/src/app.rs:2370–2381`). `host.rs:245–249` chỉ ẩn `main` và chờ phản hồi bất đồng bộ. Trong thời gian đó, handler ở `lib.rs:1374,2342–2345` vẫn nhận lệnh. Ví dụ, `src/main.tsx:192` gọi hydrate, `src/utils/durableUiSettings.ts:519` gọi `migrate_ui_preference_values` và `modules/ui_preferences.rs:94–97,126–127` ghi nếu có giá trị cũ còn thiếu. Khóa riêng của tùy chọn không kiểm tra quyền sở hữu phiên. Callback kích hoạt lại ở `lib.rs:367–388` cũng chưa kiểm tra trạng thái xung đột.

**Đề nghị** trì hoãn tác vụ ghi đến khi có quyết định cho phép chạy, chặn IPC và kích hoạt lại trên phiên bị từ chối, giữ nguyên đường kích hoạt Tauri hợp lệ. **Cần xác minh** bằng cách giữ hộp cảnh báo mở trên bộ dữ liệu thử có một khóa giao diện chưa di chuyển, theo dõi IPC và đối chiếu tệp. Chưa khẳng định WebView hoàn thành hydrate trong mọi lần chạy.

#### [P2] Gắn vòng đời tác vụ Tokio với future trả về — `crates/amdpit-host/src/runtime.rs:76–77`

**Medium · Rò rỉ công việc nền · `fe5d251`.** `run` tạo ngay tác vụ chính và một tác vụ chờ `inner.await`. Handle của tác vụ chờ bị thả ngay, còn future trả về chỉ giữ đầu nhận oneshot. Nếu giao diện hủy future, cả hai tác vụ vẫn có thể tồn tại đến khi công việc kết thúc, kể cả khi công việc chờ vô hạn. `BridgeError::Canceled` xử lý chiều tác vụ bị hủy, không truyền yêu cầu hủy từ bên nhận. Điều này ảnh hưởng vòng đời theo AGENT.md §5.10. Chưa có đường gọi nghiệp vụ dùng `run` trong hai commit.

**Đề nghị** giữ quyền hủy tác vụ chính trong future trả về và hủy khi bên nhận bị thả, hoặc cung cấp API tách tác vụ rõ ràng khi muốn chạy độc lập. Kiểm tra bằng future chờ tín hiệu, gửi xác nhận khi bắt đầu và khi bị drop, không dùng sleep.

#### [P2] Giới hạn lượng metadata đọc trên luồng khởi động — `crates/amdpit-host/src/instance_lock.rs:156,164`

**Medium · Rủi ro đơ UI và cấp phát lớn · `fe5d251` và `d65289e`.** Khi tranh khóa, cả hai đường đọc đều nạp toàn bộ tệp vào chuỗi trước khi kiểm tra JSON. `src-tauri/src/host.rs:217` gọi đồng bộ trong setup. Tệp thông tin hỏng có kích thước lớn hoặc nằm trên ổ chậm có thể giữ luồng giao diện trong lúc cần hiện cảnh báo. Test chuỗi JSON hỏng không kiểm tra giới hạn đọc.

**Đề nghị** đọc tối đa một ngưỡng nhỏ đủ cho `LockInfo` cộng một byte để phát hiện vượt giới hạn. Xác minh với tệp thử quá dài và theo dõi số byte thực đọc.

#### [P3] Tách thay đổi lockfile của GPUI khỏi commit nối Tauri — `Cargo.lock:569` tại `d65289e`

**Low · Khả năng tái lập và khoanh vùng hồi quy.** Commit thêm `amdpit-ui` và `gpui` vào lockfile (dòng 569 và 4672) trong khi workspace ở chính commit đó chưa có thành viên `amdpit-ui`. So với cha, 29 tên package mất ít nhất một phiên bản cũ, gồm Tokio 1.52.0 → 1.54.2 và futures 0.3.32 → 0.3.34. Vì vậy kiểm tra riêng commit Tauri cũng bao gồm thay đổi phụ thuộc của đợt UI. Commit kế tiếp `a9dbbc9` đã đưa crate UI vào workspace.

**Đề nghị** với các đợt song song sau, đối chiếu lockfile với manifest trong từng commit và kiểm tra `--locked` trên snapshot độc lập. Chưa thử build riêng commit lịch sử. Không đề xuất viết lại lịch sử đã nghiệm thu.

### Tệp đã sửa/tạo:
- `docs/gpui-migration/tasks/qa/codex-qa-01.report.md` (tạo mới).

### Tóm tắt thay đổi:
- Đọc diff bằng `git show fe5d251` và `git show d65289e`, đối chiếu mã gọi để kiểm tra Host, BackendEvent, RuntimeBridge, InstanceLock, EventCoalescer, hỗ trợ test, TauriHost và ba điểm nối trong `lib.rs`.
- Chạy đủ 7 lệnh của phiếu. **6 lệnh đạt, 1 lệnh lỗi trước khi chạy test.** Tổng cộng **117 test đạt**, không có test đã chạy nào thất bại. Phần MCP của CLI chưa được kiểm chứng.
- Chỉ lập báo cáo. Không sửa mã, không cài package, không commit, không chạy `build_test.bat`, không mở app trên dữ liệu thật hay dừng tiến trình.

### Lệnh đã chạy và kết quả thật:

Các lệnh Cargo chạy với `CARGO_NET_OFFLINE=true`. Lúc bắt đầu chạy test core, HEAD là `4b89a51`. Các lệnh còn lại chạy ở `dd70817`. So với `04fa9c5`, hai commit này chỉ thêm phiếu tài liệu. Đối chiếu `git diff fe5d251 HEAD -- crates/amdpit-host` và `git diff d65289e HEAD -- src-tauri/src/lib.rs src-tauri/src/host.rs` đều không có khác biệt.

| Lệnh theo phiếu | Kết quả và mã thoát | Trích output |
|---|---|---|
| `cargo test -p amdpit-core -- --test-threads=1` | Đạt (0) | `test result: ok. 78 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 13.34s` |
| `cargo test -p amdpit-cli --test local_mcp` | **Lỗi (1)** | ``error: no test target named `local_mcp` in `amdpit-cli` package`` |
| `cargo test -p amdpit-host` | Đạt (0), 7 test | Unit `3 passed; 0 failed`, host_suite `4 passed; 0 failed` |
| `cargo test -p amdpit-ui` | Đạt (0), 32 test | Components `9 passed; 0 failed`, input `12 passed; 0 failed`, overlay `11 passed; 0 failed` |
| `cargo clippy -p amdpit-host -p amdpit-ui --all-targets -- -D warnings` | Đạt (0) | ``Finished `dev` profile [unoptimized + debuginfo] target(s) in 48.61s`` |
| `npm run typecheck` | Đạt (0) | `> tsc --noEmit` |
| `cargo check -p amdpit-tools` | Đạt (0), có cảnh báo | ``warning: `amdpit-tools` (lib) generated 1003 warnings`` và ``Finished `dev` profile [unoptimized + debuginfo] target(s) in 1m 27s`` |

**Phân loại lỗi CLI — có sẵn từ mốc `gpui-wave-0-start` (`77adfa5`).** Lệnh trong phiếu dòng 14 và `docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md:80` yêu cầu target chưa có ở cả hai mốc.

- `git diff --exit-code gpui-wave-0-start HEAD -- crates/amdpit-cli` trả 0, không có diff. `git ls-tree -r --name-only` trên cả tag và HEAD chỉ liệt kê `Cargo.toml`, `build.rs`, `src/automation.rs`, `src/main.rs`, `src/mcp.rs` trong crate. Không có `tests/local_mcp.rs` hay khai báo `[[test]]` trong manifest.
- `cargo metadata --offline --locked --no-deps --format-version 1` chỉ ghi nhận binary `amdpit-cli` và `build-script-build` cho crate này.
- Kiểm tra bổ sung `cargo check --offline --locked -p amdpit-cli` đạt (0), ``Finished `dev` profile [unoptimized + debuginfo] target(s) in 4m 32s``. Kết quả này chỉ xác nhận CLI biên dịch qua bước check.

### Rủi ro / điểm cần Claude kiểm tra:

- Ưu tiên kiểm chứng ba tình huống P1 trên thư mục thử cô lập trước khi kết luận khóa bảo vệ được dữ liệu. Kiểm tra cả trường hợp mở Tauri lần hai để bảo toàn cơ chế kích hoạt cửa sổ cũ. Test khóa hiện tại chạy tuần tự trong một tiến trình. `cargo check -p amdpit-tools` không chạy ba test nằm trong `src-tauri/src/host.rs`.
- **Cần xác minh — panic lúc khởi động (Critical nếu xảy ra, chưa chứng minh hồi quy).** `crates/amdpit-host/src/runtime.rs:34` chuyển lỗi tạo runtime thành panic trong `global()`. Ở `src-tauri/src/lib.rs:358`, `tauri::async_runtime::set` cũng panic nếu runtime Tauri đã được khởi tạo (Tauri 2.10.3, `src/async_runtime.rs:246–253`). Lệnh set đứng trước Builder. Chưa thấy đường khởi tạo hai lần khi chạy bình thường. Runtime mặc định cũ cũng dùng `TokioRuntime::new().unwrap()` ở dòng 214. Kiểm tra bằng tiến trình thử cô lập, ghi backtrace khi gây lỗi cấp tài nguyên hoặc khởi tạo Tauri runtime trước `set`.
- Chưa thấy deadlock hay lời gọi trực tiếp `.unwrap()` hoặc `.expect()` trên dữ liệu runtime trong phần mã sản phẩm được thêm. Chưa có bằng chứng cho thấy toàn bộ cảnh báo của `amdpit-tools` đến từ hai commit. Chưa kiểm thử hành vi cửa sổ thật hay đo CPU.

### Câu hỏi:
- Claude muốn dùng bộ test nào cho MCP cục bộ trong các phiếu sau, hay cần phiếu riêng để bổ sung `local_mcp`?
