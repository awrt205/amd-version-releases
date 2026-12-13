## Báo cáo phiếu qa/codex-qa-03

Trạng thái: XONG

### Phát hiện mới trong `7b6c561`

#### [P1] Bảo đảm tiến trình Tauri còn chạy giữ khóa dữ liệu — `src-tauri/src/lib.rs:333`

**High · Tranh chấp khi khởi động.** A lấy khóa tệp rồi bị trì hoãn trước khi đăng ký plugin. B thấy PID Tauri còn sống nên đi tiếp mà không có khóa (`src-tauri/src/host.rs:220`, `src-tauri/src/host.rs:303`). Nếu B tạo mutex và cửa sổ nhận tham số trước, A sẽ chuyển tham số cho B rồi thoát, nhả khóa tệp. B vẫn chạy dịch vụ vì `.setup` chỉ còn `host::init` (`src-tauri/src/lib.rs:395`). GPUI có thể lấy khóa trên cùng dữ liệu. Điều này cũng xảy ra nếu A thoát trong khoảng từ lúc B kiểm khóa đến khi B đăng ký plugin. Trước commit, tiến trình qua được plugin mới lấy khóa ở `.setup`. Cần phân biệt phiên chỉ chuyển tiếp với phiên được phép chạy dịch vụ. Nếu plugin trả quyền chạy tiếp mà tiến trình chưa giữ khóa, phải lấy lại hoặc dừng an toàn trước khi mở các đường ghi và IPC.

**Căn cứ và cách kiểm chứng.** Tauri 2.10.3 gọi `initialize_plugins` trong `tauri-2.10.3/src/app.rs:2289`. Trên Windows, `tauri-plugin-single-instance-2.4.1/src/platform_impl/windows.rs:70` tạo mutex riêng theo định danh app, dòng 105 tạo cửa sổ đích, dòng 74 và 91–94 tìm cửa sổ, chuyển tham số và thoát. Không có liên kết giữa mutex và khóa tệp. Dùng thư mục thử, dừng A ngay sau dòng 333, cho B qua plugin rồi tiếp tục A. Khi chỉ còn B, tiến trình thử thứ ba phải nhận `AlreadyHeld` với PID B. Đây là phân tích thứ tự thực thi, chưa tái hiện bằng hai app thật.

#### [P2] Kiểm tra metadata GPUI cũ trước khi chặn lần mở Tauri tiếp theo — `src-tauri/src/host.rs:207`

**Medium · Từ chối nhầm kích hoạt cửa sổ.** Trên Windows, nếu bản sao cũ ghi GPUI và Tauri A đã lấy khóa nhưng thay `.info` thất bại, A chỉ cảnh báo rồi chạy (`src-tauri/src/host.rs:286`). Tauri B đọc bản sao cũ và bị chặn ngay cả khi PID GPUI đã chết. Nhánh này bỏ qua cả kiểm tra PID và thử lại. Trước commit, nếu cửa sổ nhận của A đã sẵn sàng thì plugin chuyển tiếp trước khi kiểm khóa. Nay B hiện cảnh báo và thoát trước plugin, làm mất yêu cầu mở hoặc liên kết sâu. Cần xác thực chủ khóa hiện tại cho cả hai loại UI và thử lại khi bản ghi không còn khớp. Kiểm tra với bản sao GPUI cũ, ép thay tệp thất bại rồi mở lại Tauri đã sẵn sàng.

#### [P2] Tách tín hiệu giữ khóa khỏi phần in tên test của libtest — `crates/amdpit-host/tests/instance_lock_multiprocess.rs:118`

**Medium · Treo test, đã tái hiện lỗi nhận tín hiệu.** Khi tiến trình con kế thừa `RUST_TEST_THREADS=1`, libtest in `test <tên> ... LOCKED <pid>` trên cùng dòng. Cha chỉ nhận tiền tố `LOCKED ` nên quay lại chờ dòng mới ở dòng 114. Con đang đợi cha gửi `release` ở dòng 70. Cả hai không có thời hạn chờ. Hai test đều gặp lỗi này. Nên tách kênh bắt tay hoặc buộc tín hiệu bắt đầu trên dòng riêng, xác minh PID bằng `child.id()`, đặt thời hạn cho cả bắt tay và thoát, thu hồi tiến trình con khi lỗi. Chạy thêm với biến môi trường trên vì đối số dòng lệnh của test cha không tự truyền cho con.

#### [P2] Giới hạn thời gian thử lại và tránh quét toàn bộ tiến trình ở mỗi lượt — `src-tauri/src/host.rs:215`

**Medium · Chậm khởi động.** Với metadata trống hoặc PID đã chết, vòng lặp dòng 197 thực hiện tối đa 7 lần lấy khóa và 7 lần gọi `processes_fresh()` đồng bộ, xen 6 lần ngủ 50 ms ở dòng 231. Riêng thời gian ngủ đã dùng hết 300 ms. Mỗi lần quét bỏ qua cache, lấy cả đường dẫn và dòng lệnh của mọi tiến trình (`src-tauri/src/host.rs:166`, `src-tauri/src/modules/process_snapshot.rs:45`, `src-tauri/src/modules/process_snapshot.rs:85`). Khi thiếu hẳn PID, kết quả 6 lần quét đầu không được dùng. Điều này trì hoãn thông báo hoặc chuyển tiếp dù chưa có vòng lặp UI. Dùng hạn chót tính từ thời điểm bắt đầu, chỉ đọc lại metadata khi chưa có PID và để dành lần quét đầy đủ cho nhánh dự phòng. Chưa đo thời gian thực tế trên máy nhiều tiến trình.

### Tóm tắt thay đổi:

- Rà toàn bộ `git show 7b6c561` và đối chiếu báo cáo QA-01, phiếu và kế hoạch antigravity-05, các đường gọi trước/sau khóa, plugin Windows và test. **Đề nghị xử lý P1 trước khi coi khóa đã bảo đảm loại trừ hai bộ dịch vụ.**
- Luồng desktop thông thường đi từ `src-tauri/src/main.rs:29` đến `run()`, khởi tạo logger, quyết định khóa, sau đó mới đến nhật ký hoạt động, cấu hình, runtime, plugin, setup và vòng lặp sự kiện. Chỉ `Acquired` đặt khóa trong `INSTANCE_LOCK` tại `src-tauri/src/host.rs:292`. `WarnAndContinue` và `Acquired` cùng trở về `run()`.
- Đã chạy đủ năm lượt lệnh theo phiếu và thử riêng giao thức của hai tiến trình con. Không sửa mã, không commit, không chạy `build_test.bat`, không mở ứng dụng trên dữ liệu thật.

### Đối chiếu năm phát hiện của QA-01

| Phát hiện cũ | Kết luận | Lý do và nguồn tại commit được rà |
|---|---|---|
| P1 #1 · Công bố chủ khóa | **SỬA MỘT PHẦN** | Windows ghi tạm rồi đổi tên, có cờ báo lỗi và thử lại khi thiếu thông tin hoặc PID chết. Khóa hệ điều hành ở `crates/amdpit-host/src/instance_lock.rs:64` vẫn có trước đổi tên ở dòng 210. Trong khoảng đó hoặc khi công bố thất bại, bản sao Tauri cũ có PID được cấp lại cho tiến trình khác vẫn qua kiểm tra. `src-tauri/src/host.rs:167` chỉ so số PID, dòng 220 cho đi tiếp ngay cả khi probe cũng thấy GPUI. Chưa có bằng chứng PID đó sở hữu lần khóa này. |
| P1 #2 · Dọn dẹp khi từ chối | **ĐÃ SỬA** | Khi đã chọn `BlockByGpui`, hiện cảnh báo rồi thoát ở `src-tauri/src/host.rs:320`–321, trước `Builder` và `app.run` tại `src-tauri/src/lib.rs:364`, `src-tauri/src/lib.rs:2348`. Không vào `ExitRequested` hoặc `Exit` ở dòng 2357 và 2421, không lưu trạng thái cửa sổ hay phục hồi hồ sơ Codex qua đường này. |
| P1 #3 · Ghi dữ liệu và IPC trước khi bị chặn | **SỬA MỘT PHẦN** | Đã chặn đúng `activity_log`, diagnostics, nạp cấu hình, WebView, callback kích hoạt và IPC trong nhánh từ chối (`src-tauri/src/lib.rs:333`–339, 362–371). Điều kiện tuyệt đối “trước mọi ghi” vẫn có ngoại lệ. Dòng 329 gọi logger, có thể tạo thư mục, mở tệp, ghi log và chạy luồng xóa log quá hạn tại `src-tauri/src/modules/logger.rs:51`, dòng 269, 363–367 và 241. Đây là ngoại lệ có từ trước, kế hoạch đã giữ logger ở `docs/gpui-migration/tasks/wave-1/antigravity-05.plan.md:106`. Nếu chỉ xét dữ liệu nghiệp vụ và IPC nêu ở QA-01 thì phần đó đã sửa. |
| P2 #1 · Hủy tác vụ Tokio | **ĐÃ SỬA** | `crates/amdpit-host/src/runtime.rs:95` tạo guard trước khi trả future, kể cả khi chưa poll. Drop gọi abort ở dòng 35, nhận kết quả thì tháo guard ở dòng 101. Dòng 125–142 dùng một tác vụ, chuyển panic khi poll thành lỗi. `run_detached` ở dòng 108 cho phép chạy độc lập. Test tại `crates/amdpit-host/tests/host_suite.rs:154` và dòng 181 kiểm tra cả hai chiều bằng kênh. |
| P2 #2 · Đọc metadata | **ĐÃ SỬA** | `crates/amdpit-host/src/instance_lock.rs:243`–247 đọc tối đa 4.097 byte để phát hiện vượt ngưỡng, chỉ chấp nhận tối đa 4.096 byte. Tệp chính và bản sao đều dùng cùng hàm ở dòng 270 và 265. Bộ đếm ở dòng 325–338 kiểm tra giới hạn đọc, test tệp 64 KiB ở `crates/amdpit-host/tests/host_suite.rs:205` kiểm tra kết quả bị loại. |

### Tệp đã sửa/tạo:
- Chỉ tạo `docs/gpui-migration/tasks/qa/codex-qa-03.report.md`.

### Lệnh đã chạy và kết quả thật:

HEAD khi kiểm tra là `eeee82d`. `git diff 7b6c561 --name-only` chỉ có ba tệp tài liệu QA-02/QA-03. Mã chạy test trùng commit đích. `git diff --check 7b6c561^ 7b6c561` trả 0. Các lệnh Cargo dùng `CARGO_NET_OFFLINE=true` trên Windows, rustc 1.100.1.

| Lệnh | Mã thoát | Kết quả |
|---|---:|---|
| `cargo test -p amdpit-host` lần 1 | 0 | Unit 4, host_suite 7, multiprocess 2, doc-test 0. Nhóm hai tiến trình `2 passed; 0 failed` trong 0,05 s. |
| `cargo test -p amdpit-host` lần 2 | 0 | 4 + 7 + 2 đạt. Nhóm hai tiến trình `2 passed; 0 failed` trong 0,01 s. |
| `cargo test -p amdpit-host` lần 3 | 0 | 4 + 7 + 2 đạt. Nhóm hai tiến trình `2 passed; 0 failed` trong 0,06 s. |
| `cargo clippy -p amdpit-host --all-targets -- -D warnings` | 0 | `Finished ... in 1.47s`. Cargo cảnh báo thiếu kế thừa lints trong manifest core, tools và CLI. |
| `cargo check -p amdpit-tools` | 0 | `amdpit-tools (lib) generated 1003 warnings`, `Finished ... in 1m 37s`. Không quy toàn bộ cảnh báo cho commit này. |

**Kiểm tra bổ sung bằng `node -e`** — Gọi đúng binary `instance_lock_multiprocess-03d2dac8272a113f.exe` với `--exact <tên test> --nocapture`, đặt `AMDPIT_HOST_LOCK_HELPER_UI=gpui` và thư mục tạm riêng. Mô phỏng quy tắc đọc của cha, chủ động gửi `release` sau 1.500 ms nếu không nhận được tiền tố để tránh treo. Thử đầu tiên gặp `EPERM` khi phân giải thư mục tạm hệ thống. Đã chạy lại trong thư mục tạm dưới `target/debug` và dọn sau khi con thoát.

| Test con | `RUST_TEST_THREADS=1` | `RUST_TEST_THREADS=2` |
|---|---|---|
| `…enforce_exclusivity_and_report_child_pid` | `test … ... LOCKED 11188`, hết hạn | `LOCKED 20660`, nhận ngay |
| `…overwrites_stale_tauri_info_atomically` | `test … ... LOCKED 12568`, hết hạn | `LOCKED 20048`, nhận ngay |

Cả bốn tiến trình con trả 0 sau khi nhận lệnh nhả khóa. Đây là phép thử giao thức có giới hạn thời gian. Ba lượt Cargo ở cấu hình mặc định đạt 39/39 lượt test, tương ứng 13 test riêng biệt.

### Rủi ro / điểm cần Claude kiểm tra:

- **Mở lần hai.** Kết quả Claude cung cấp xác nhận tình huống A đã giữ khóa và B tự thoát. Callback tại `src-tauri/src/lib.rs:371`–392 vẫn xử lý liên kết sâu, nhập từ ngoài và hiện cửa sổ. Tôi chưa chạy lại app thật hoặc xác nhận cửa sổ đã được kích hoạt. Cần kiểm tra thêm trường hợp A và B khởi động sát nhau nêu ở P1.
- **Hộp thoại và thoát sớm.** `src-tauri/src/host.rs:346` gọi `MessageBoxW` đồng bộ với hai bộ đệm UTF-16 kết thúc NUL còn sống. Người dùng phải đóng hộp để tiến trình bị từ chối thoát. Chưa có vòng lặp Tauri ở tiến trình này và nhánh này không giữ khóa vừa lấy. Không thấy tài nguyên nghiệp vụ cần chạy dọn dẹp Tauri. Logger dùng hàng đợi và đã `forget` các guard tại `src-tauri/src/modules/logger.rs:356`, nên không bảo đảm dòng cảnh báo cuối đã ghi ra đĩa khi thoát ngay, nhất là trên hệ chỉ in stderr.
- **Giới hạn của phép thử.** Con chỉ báo `LOCKED` sau khi `acquire` và kiểm tra `info_published` xong (`crates/amdpit-host/tests/instance_lock_multiprocess.rs:57`–65). Cha mới thử khóa tại dòng 145 và 182. Hai test xác nhận loại trừ sau công bố, chưa quan sát khoảng trước đổi tên. Nên thêm điểm đồng bộ trước công bố, thử PID cũ trùng PID còn sống và thử ghi lỗi. Tám test trong `src-tauri/src/host.rs:401` trở đi không chạy qua `cargo test -p amdpit-host` hay `cargo check -p amdpit-tools`.
- **Nhận diện dự phòng.** `src-tauri/src/host.rs:168` chỉ khớp tên tiến trình trên máy. Khi metadata không rõ, tiến trình GPUI dùng thư mục khác cũng có thể làm nhánh ở dòng 237 chặn. Cần kiểm tra với hai thư mục tạm độc lập. Đây là giới hạn của hướng dự phòng đã duyệt.

### Câu hỏi:
Không có câu hỏi chặn việc rà soát.
