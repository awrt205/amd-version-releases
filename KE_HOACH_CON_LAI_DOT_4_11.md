# Kế hoạch còn lại · Đợt 4–11 của AMD+ GPUI

> **Tạm hoãn toàn bộ Đợt 4–11.** Phạm vi đã chốt ngày 14/12/2026 là **chỉ thực hiện Đợt 0–3**. Tài liệu bàn giao dựa trên `da34cac` và phiếu tổng ở `ffe7580` là đề xuất để dùng sau khi người dùng mở lại phạm vi. Chưa cấp quyền triển khai, sao lưu, thay bản phát hành hay gỡ ứng dụng cũ.

**Khi mở lại**, kiểm chứng bốn điều kiện nền bên dưới, đối chiếu lại số liệu trên bản sao, sau đó giao X4-01 để chốt cách xử lý xuất dữ liệu #390. Bản Tauri/React vẫn là bản chính. Đích Windows là một tiến trình GPUI gọi chung backend Rust, chỉ mở web theo nhu cầu. Không chạy hai bộ dịch vụ cùng thư mục. Giữ AMD+ Studio, công cụ CLI/MCP, core, script tiêm, sidecar và định dạng dữ liệu hiện hữu trong phạm vi tương thích.

**Tra nhanh** · [Điều kiện nền](#nen) · [Rủi ro](#ruiro) · [Khởi động lại](#batdau) · [Dự toán](#cong) · [Cổng chung](#congchung) · [4](#w4) · [5](#w5) · [6](#w6) · [7](#w7) · [8](#w8) · [9](#w9) · [10](#w10) · [11](#w11) · [Phụ lục lệnh và sự kiện](#ipc).

<a id="nen"></a>


> ## Cập nhật trạng thái sau khi hoàn tất Đợt 0–3 (2026-12-14 05:10) — ĐỌC TRƯỚC
>
> - Đợt 0–3 đã xong toàn bộ. Báo cáo: `BAO_CAO_DOT_0_3.md` (gốc repo). Phiếu tổng đã làm: `docs/gpui-migration/tasks/antigravity-final-0-3.md` + báo cáo `docs/gpui-migration/tasks/final/*.report.md`.
> - Đã có sẵn để dùng ngay: `crates/amdpit-host` (Host/HostCtx, RuntimeBridge, InstanceLock), `src-tauri/src/boot.rs` (`start_background_services`), `crates/amdpit-ui` (40 test, đủ component kể cả VirtualTable/Chart/Sortable), `crates/amdpit-desktop` (vỏ app GPUI, router 48 trang dạng placeholder, khay, close_behavior, single-instance). Cách chạy: `docs/gpui-migration/RUN_GPUI.md`.
> - **Các thư mục backup cũ (`..\amd+_backups`, `..\amd+_testdata`, `..\amd+_perf`) đã bị xóa** theo yêu cầu. Trước Đợt 4 phải chạy lại `scripts/gpui-migration/backup-wave.ps1 -Wave 4` để tạo backup + bản sao dữ liệu test mới.
> - Codex đã dừng; người dùng sẽ đổi tài khoản Antigravity để tiếp tục. Quy trình: Claude soạn phiếu theo mục "Phiếu mẫu", Antigravity code, Claude build `build_test.bat` + chạy thật + commit.
> - Việc tồn đọng bổ sung (xem `BAO_CAO_DOT_0_3.md` mục 5): CPU khi mở cửa sổ ~11% (poll React + luồng Discord; app GPUI rảnh vẫn ~7–8% ở dịch vụ nền) — nên làm một phiếu tối ưu dịch vụ nền trước Đợt 4; hộp cảnh báo khóa dữ liệu cần thử tay; component QR chưa làm; binary đang tên `amdpit-desktop.exe`.
> - `AGENT.md` mục 0 đã bắt buộc: giao diện mới chỉ bằng Rust + GPUI, logic mới viết `*_impl` nhận `HostCtx`.

## 1. Điều kiện nền trước khi nhận Đợt 4

| Đợt | Bằng chứng đã có | Điều kiện để tiếp tục |
|---|---|---|
| 0 | [Biên bản đã qua cổng](docs/gpui-migration/waves/wave-0.md), tag `gpui-wave-0-start`, Rust 1.100.1, GPUI 0.3.0 tại `vendor/gpui`, kiểm kê, bản lùi và đo app cũ | Kiểm tra tag, khả năng khôi phục, toolchain và build cũ ở mốc mới. Đóng băng bản kiểm kê và parity đã bổ sung. Ghi chênh lệch do thay đổi sau Đợt 0. |
| 1 | [Biên bản đang làm](docs/gpui-migration/waves/wave-1.md), `amdpit-host`, TauriHost, sửa X lúc idle và mirror 7 khóa. [QA-01](docs/gpui-migration/tasks/qa/codex-qa-01.report.md) và [QA-03](docs/gpui-migration/tasks/qa/codex-qa-03.report.md) cập nhật sau biên bản | Nghiệm thu [05b](docs/gpui-migration/tasks/wave-1/antigravity-05b.md), [06](docs/gpui-migration/tasks/wave-1/antigravity-06.md) và [04](docs/gpui-migration/tasks/wave-1/antigravity-04.md) hoặc bằng chứng thay thế. Một chủ khóa thật, một runtime, bootstrap `boot::start_background_services` dùng chung, Host thay chỗ phụ thuộc Tauri của dịch vụ nền. So tên, đích và payload sự kiện 30 phút, đo lại CPU và hồi quy Tauri. |
| 2 | Kế hoạch gốc §3 mô tả vỏ ứng dụng. Ở mốc này workspace chưa có thành viên `amdpit-desktop` | Cần GpuiHost, router đủ 48 ID, trang chờ có đường về app cũ sau nhả khóa, cửa sổ 1280×800, lưu vị trí, khay, đóng theo cài đặt, kích hoạt lại. Chốt điểm tiếp nhận liên kết sâu với ứng dụng cũ trước Đợt 4. Kiểm dịch, font, biểu tượng, theme, chế độ giảm chuyển động, thử rò rỉ router và RAM nhàn rỗi vỏ ≤120 MB theo giai đoạn E (mốc phấn đấu ban đầu ≤80 MB). Chưa đổi scheme mặc định. |
| 3 | Đã có [lá và theme](docs/gpui-migration/tasks/wave-3/codex-03.report.md), [icon và lựa chọn](docs/gpui-migration/tasks/wave-3/codex-04.report.md), [nhập liệu](docs/gpui-migration/tasks/wave-3/codex-05.report.md), [lớp phủ](docs/gpui-migration/tasks/wave-3/codex-06.report.md) | Hoàn tất hoặc xác nhận tương đương cho VirtualTable, Scrollbar, Splitter, sắp xếp kéo thả, Chart 10.000 điểm, Skeleton/Empty/Error, keymap, gallery, đo khung và phát hiện rò rỉ. Thử thật Telex **và VNI** (báo cáo 05 mới thử trực tiếp Telex), cuộn 100.000 hàng ≤8,33 ms/khung. Chuyển QR sang X8-04 theo phạm vi mới. |

### Bàn giao từ [phiếu tổng 0–3](docs/gpui-migration/tasks/antigravity-final-0-3.md)

- Đối chiếu duyệt A (06, 05b), B (bootstrap), C (UI), D/E (vỏ, khay và single-instance) và biên bản tổng kiểm tra `tasks/final/F.report.md` khi có. Xác minh tên tiến trình `amdpit-native-app` khi chạy thử và `AMD+ Native` khi đóng gói đều khớp đường nhận diện khóa và lệnh đo. Trước khi cấp phiếu mới, đọc [kế hoạch gốc §1–§5](docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md), `AGENT.md` và từng phiếu mới. Antigravity viết mã chính cả backend và giao diện. Codex kiểm thử, rà soát chéo, sửa nhỏ theo phiếu. Claude chia tệp, nghiệm thu, quản lý mốc sao lưu và cổng. Không giao hai phiếu sửa cùng tệp đồng thời.
- [Host](crates/amdpit-host/src/host.rs) hiện có `emit`, `data_dir`, `open_url`, ghi clipboard, thông báo, thoát/khởi động lại và loại UI. Cần chốt đầu nối cho chọn/lưu tệp, mở đường dẫn và yêu cầu cửa sổ trước tính năng đầu tiên dùng chúng. Tách `foo_impl(&HostCtx, …)` hoặc tái dùng hàm nghiệp vụ độc lập đã có. Wrapper Tauri giữ tên, ánh xạ đối số, mã lỗi, quyền và định dạng trả về. Test hai đường gọi cùng dữ liệu giả bằng `RecordingHost` với `test-support`. Không đưa `Window` hoặc `AppHandle` vào entity.
- Backend dùng [RuntimeBridge](crates/amdpit-host/src/runtime.rs). `run` hủy tác vụ khi thả future, `run_detached` chỉ cho công việc có chủ quản riêng và chính sách dừng. Tách I/O đồng bộ, parse lớn bằng `spawn_blocking`. Dữ liệu về `Entity` qua foreground, xác nhận ID và revision trước khi cập nhật, giữ `Task` và `WeakEntity`. Chỉ `cx.notify()` khi phần hiển thị đổi.
- [BackendEvent](crates/amdpit-host/src/event.rs) giữ tên, đích toàn cục hoặc cửa sổ và payload. [EventCoalescer](crates/amdpit-host/src/coalesce.rs) chỉ giữ giá trị cuối theo tên và đích. Chỉ áp dụng cho trạng thái thay thế được. Với log, byte PTY, đoạn hội thoại và kết quả từng tài khoản, xếp hàng theo phiên, gom **lần vẽ** ≥16 ms, giữ thứ tự, phát hiện hụt và có cách nạp lại. Không bỏ sự kiện hoàn tất/hủy.
- [UI hiện có](crates/amdpit-ui/src/lib.rs) gồm Theme/PerfMode, Assets, Icon/IconButton, Button, Badge, Card, Divider, Tooltip, Checkbox, Switch, RadioGroup, Tabs, TextInput, TextArea, NumberInput, SearchBox, Popover, Select/MultiSelect, ModalHost, ToastHost, ProgressHost. Gắn host cạnh vùng cuộn ở mỗi cửa sổ, nối `ProgressCancelled` với tác vụ thật. Chốt khác biệt 5 toast ở gallery và 4 ở React trước Đợt 4. Dùng lại 217 SVG Lucide. Đối chiếu 9.165 khóa lá `vi.json` với bốn phần 4.124 + 2.013 + 1.628 + 1.400, không cộng hai bộ.

<a id="ruiro"></a>

## 2. Rủi ro và quyết định còn mở

| Mức · vị trí | Nguyên nhân và tác động | Cách xác minh hoặc xử lý đề xuất |
|---|---|---|
| Critical · `src-tauri/src/lib.rs:333`, `src-tauri/src/host.rs:220` | PID còn sống chưa chứng minh sở hữu khóa. Hai Tauri khởi động sát nhau có thể để phiên còn chạy mất khóa. | Cổng 05b phải kiểm Tauri ↔ GPUI, hai Tauri đổi thứ tự, PID tái sử dụng, bản sao cũ, lỗi ghi và phiên từ chối không dọn dữ liệu. Thử tiến trình thứ ba, chạy lại test với `RUST_TEST_THREADS=1` và timeout. Ghi rõ ngoại lệ logger trước khóa. |
| High · [QA-02 #390](docs/gpui-migration/tasks/qa/codex-qa-02.report.md), `src/pages/AccountsPage.tsx:443`, `src/pages/AccountsOverviewView.tsx:997` | JSON lỗi có thể trả chuỗi thô dù đã tắt xuất thông tin nhạy cảm. | X4-01 cần quyết định của Claude/người dùng trước khi đổi ứng xử. Đề xuất khi không lọc được thì chặn xem, lưu và sao chép, báo lỗi, xóa bản xem cũ. Dùng JSON giả lỗi, sai hình dạng, đổi cờ nhanh và phản hồi trễ. Khi tắt, cả bốn trường `two_factor_secret`, `account_password`, `phone_number`, `mail_url` phải vắng mặt. Ghi ngoại lệ parity đã duyệt hoặc giữ mở, không tái tạo rò rỉ để đạt 100%. |
| High · `src/App.tsx:3943`, `src/pages/WakeupTasksPage.tsx:958` và `:1437` | `handoff_detect_runtimes`, `wakeup_cancel_scope`, `wakeup_release_scope` có nơi gọi nhưng chưa thấy khai báo Rust cùng tên. Có thể bỏ sót runtime hoặc không dừng, không giải phóng tác vụ. | X4-02 truy vết cả macro và phiên bản chạy. Đợt 5 thử tạo, hủy, hủy lặp, dọn scope và kết quả muộn. Đợt 8 kiểm danh sách runtime sau quét CLI. `codex_wakeup_cancel_scope` ở `src-tauri/src/lib.rs:1617` là lệnh khác. Chỉ sửa ánh xạ hoặc bổ sung hợp đồng theo phiếu được duyệt. |
| High · `scripts/gpui-migration/inventory.cjs:136` | 21 tên có `registered=false`. Mẫu tĩnh không chứng minh lỗi ở mọi OS, cấu hình và bản dựng. | Tra bảng dưới. Đối soát khai báo, cfg, handler thực, caller, kết quả trên máy thử. Chưa rõ thì giữ mở và không tự đăng ký. |
| High · [phân loại khóa](docs/gpui-migration/inventory/storage-keys-classification.md), `src/utils/durableUiSettings.ts` | 208 khóa/mẫu ở mốc gốc, 85 mirror cùng tên. Trong 123 mục còn lại có 7 ưu tiên, 95 cache/phiên/chuyển tiếp và 21 có thể chứa bí mật. [Báo cáo 02](docs/gpui-migration/tasks/wave-1/codex-02.report.md) kiểm tra 85 → 92 trong bộ nhớ. `migrate_missing` không ghi đè giá trị đã tồn tại nên có thể bỏ sót chỉnh sửa sau đó. | Đợt 4 đọc cả trường thiếu/sai. Đợt 10 so ba phía (mốc sao chép, WebView mới nhất, kho bền), giữ phiên bản mới theo quy tắc duyệt, cách ly xung đột, không xuất bí mật hay tự mirror cả tiền tố. Không đổi khóa, đường dẫn, schema. |
| Critical · `src-tauri/src/modules/tray*.rs` và vòng đời GPUI | Gọi lại App từ callback OS có thể gây mượn lồng, panic hoặc kẹt UI. | Tray/WinProc chỉ gửi vào kênh, xử lý sau trên foreground. Thử đóng, khôi phục và nhận sự kiện muộn liên tục, hủy subscription khi tháo. |
| High · `src-tauri/src/lib.rs`, `Cargo.lock` | Tách hàm sai hợp đồng hoặc đổi thư viện cùng lúc làm lệch kết quả, khó khoanh vùng hồi quy. | Theo [QA-01](docs/gpui-migration/tasks/qa/codex-qa-01.report.md), rà riêng manifest và lockfile, kiểm tra build cũ bằng toolchain ghim. Không đổi quyền, không thêm crate khi chưa duyệt. |
| Medium · `vendor/gpui/AMDPIT-PATCH.md`, `crates/amdpit-ui/src/input/ime.rs` | API trước 1.0, độ dài UTF-16 và font dự phòng dễ làm lệch vùng soạn. | Cố định vendor, nâng riêng nếu có lý do, kiểm Telex/VNI, emoji, chọn và hoàn tác giữa các cửa sổ. |
| Low · `scripts/prune-cargo-target.cjs` | Mở rộng workspace làm build lâu và đầy ổ. | Dùng profile ci, đo thời gian build sạch/lặp, giữ cơ chế prune và không dọn cache của agent khác. |

### 21 tên cần kiểm chứng

[Kiểm kê lệnh](docs/gpui-migration/inventory/commands.json) có 1.383 khai báo và 1.362 tên handler. Trong 21 tên nghi vấn có 15 ChatGPT Plan, 4 Gemini và 2 Local Access. Tìm trực tiếp tại `da34cac` chưa thấy 21 mục dạng `::tên,` trong `lib.rs`. Mẫu `chatgpt_plan_list_accounts` **đã** có ở dòng 1524 và nằm ngoài 21 tên. Ghi kết quả từng tên theo OS, feature, caller, phép thử và quyết định giữ, thay thế hoặc loại có phê duyệt. Không coi tên thiếu đăng ký là API mới mặc định.

| Lô rà trước khi dùng | Lệnh | Khai báo trong src-tauri/src/commands/ | Nơi gọi theo kiểm kê |
|---|---|---|---|
| 6a → 6b | `chatgpt_plan_bind_account` | `chatgpt_plan.rs:69` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_cancel_login` | `chatgpt_plan.rs:17` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_check_authorization` | `chatgpt_plan.rs:62` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_disconnect` | `chatgpt_plan.rs:77` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_join` | `chatgpt_plan_service.rs:1` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_list_models` | `chatgpt_plan.rs:47` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_open_incognito_window` | `chatgpt_plan.rs:30` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_poll_login` | `chatgpt_plan.rs:12` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_release_authorization` | `chatgpt_plan_service.rs:47` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_remove_from_service` | `chatgpt_plan_service.rs:13` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_set_service_mode` | `chatgpt_plan_service.rs:17` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_start_login` | `chatgpt_plan.rs:5` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_submit_callback_url` | `chatgpt_plan.rs:22` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_unbind_account` | `chatgpt_plan_service.rs:35` | `src/services/chatgptPlanService.ts` |
| 6a → 6b | `chatgpt_plan_verify` | `chatgpt_plan.rs:54` | `src/services/chatgptPlanService.ts` |
| 6a → 6b → 9 | `codex_local_access_update_capability_fallback` | `codex_capability_fallback.rs:1` | Chưa thấy |
| 6a → 6b → 9 | `codex_local_access_update_multi_agent` | `codex_multi_agent.rs:1` | Chưa thấy |
| 4 → 5 | `gemini_desktop_open_account_picker` | `gemini_desktop.rs:24` | `src/services/geminiDesktopService.ts` |
| 4 → 5 | `gemini_desktop_windows_login_cancel` | `gemini_desktop_accounts.rs:148` | `src/services/geminiDesktopService.ts` |
| 4 → 5 | `gemini_desktop_windows_login_complete` | `gemini_desktop_accounts.rs:137` | `src/services/geminiDesktopService.ts` |
| 4 → 5 | `gemini_desktop_windows_login_start` | `gemini_desktop_accounts.rs:129` | `src/services/geminiDesktopService.ts` |

### Bảy khóa cần so lại ở Đợt 10

`agtools.active_page`, `agtools.antigravity.token_usage.range.v1`, `agtools.codex.launch_preview.last_instance.v1`, `agtools.gemini_desktop.launch_on_switch`, `agtools.gemini_desktop.overview.v1`, `agtools.workbuddy.probe_models.v1`, `amd_codex_team_warning_ack_v1`. Giữ `portable: false`, không xóa giá trị WebView. Thử thiếu khóa, dữ liệu hỏng, JSON quá giới hạn, hai bên cùng sửa và chạy lại lần hai.

<a id="batdau"></a>

## 3. Cách khởi động lại sau khi được duyệt

1. Đọc `AGENTS.md`, `AGENT.md`, skill `amd-gpui-migration`, biên bản gần nhất và báo cáo của phiếu phụ thuộc. Dùng `gpui-test` cho tương tác và `gpui-bench` cho số đo, `review-agent` cho rà soát độc lập. Kiểm tra `git status --short -uall`, `git log -1 --oneline`, `rustc --version`, `cargo metadata --locked --no-deps --format-version 1`. Đối chiếu tag, tình trạng build và các thay đổi ngoài phiếu.
2. Giữ bản sao sáu bảng gốc. **Chỉ chạy lại** `node scripts/gpui-migration/inventory.cjs` **trong bản sao repo riêng**. Dòng 329 và 370 sinh lại parity, có thể xóa chi tiết đã biên soạn. So theo tên lệnh, sự kiện, trang và case, nhập chênh lệch có rà soát, bảo toàn ID và kết quả cũ. Rà đặc biệt #390. Tính lại giờ nếu đổi phạm vi.
3. Claude thực hiện sao lưu cục bộ trước mỗi lô, kiểm tra nguồn dữ liệu đã được cho phép, ứng dụng ngừng ghi, dung lượng, giờ tạo và tag. Lệnh ví dụ dưới đây là các **mốc riêng**, chỉ chạy dòng tương ứng khi tới mốc. `-Wave 5`, `8`, `9`, `10`, `11` dùng như 4. Lặp lại với nhãn 6b, 6c, 7b, 7c. Đặt mốc bổ sung trước chuyển bản chính và trước từng lần gỡ phụ thuộc.

```powershell
.\scripts\gpui-migration\backup-wave.ps1 -Wave 4
.\scripts\gpui-migration\backup-wave.ps1 -Wave 6 -Label 6a
.\scripts\gpui-migration\backup-wave.ps1 -Wave 7 -Label 7a
```

[Script thật](scripts/gpui-migration/backup-wave.ps1) tạo tag nếu thiếu, **không tự commit**, dùng `AMDPIT_TOOLS_DATA_DIR` nếu đặt, nếu không mặc định thư mục hồ sơ. Xác nhận nguồn đúng trước khi chạy, đặc biệt khi dùng thư mục tùy chỉnh. Đối chiếu `manifest.md`, `SHA256SUMS.txt`, `repo.zip`, `data.zip` (loại logs, proxy-engine) và binary trong `..\amd+_backups\`. Kiểm tra tag trỏ đúng commit, vì tag có sẵn không được di chuyển. Dữ liệu thử `..\amd+_testdata\wave-6` không đổi theo nhãn và không tự làm mới nếu đã có. Mỗi lô dùng hai bản độc lập mới, cùng mốc, đã thay thông tin đăng nhập bằng dữ liệu giả, cô lập dịch vụ ngoài để không xoay refresh token. Không chia sẻ backup hoặc đưa dữ liệu, cookie và khóa vào báo cáo.

4. Chạy hai ứng dụng **lần lượt**, trong hai phiên PowerShell thử riêng. Ví dụ cho app cũ dùng `$env:AMDPIT_TOOLS_DATA_DIR = (Resolve-Path -LiteralPath '..\amd+_testdata\wave-4-old').Path`, tương tự app mới với `wave-4-native`. Kiểm tra cả hai biến ưu tiên `AMDPIT_TOOLS_TEST_DATA_DIR` và `AMDPIT_TEST_DATA_DIR`, xác minh đường dẫn thực tế trước khi mở. Không chạy nếu thư mục chưa có, trùng nhau hay trỏ hồ sơ thật. Sau khi dừng ghi, dùng `.\scripts\gpui-migration\diff-data.ps1 -Left '..\amd+_testdata\wave-4-old' -Right '..\amd+_testdata\wave-4-native'`. Script bỏ qua một số khóa chứa time/At, chỉ đếm bảng và số dòng SQLite, thiếu sqlite3 chỉ so kích thước. Phải kiểm riêng trường nghiệp vụ bị bỏ qua, nội dung bản ghi quan trọng, WAL và tệp ngoài JSON/SQLite. Không chấp nhận chênh lệch chưa giải thích.
5. Nếu thất bại, dừng cấp phiếu sau, lưu bằng chứng đã che thông tin, dừng phiên mới và kiểm khóa đã nhả. Ví dụ `.\scripts\gpui-migration\restore-wave.ps1 -Wave 6 -Label 6a` xác minh hash rồi giải nén mã riêng dưới `..\amd+_restore`. Kiểm tra bản cũ trong `bin` với bản sao dữ liệu trước khi phục hồi tuyến mở app, khay, deep link và autostart. Không tự ghi đè dữ liệu, reset Git hoặc phát hành. Ghi nguyên nhân và quyết định vào `waves/wave-<N>.md`.

### Phiếu mẫu để Claude tách khi tiếp tục

> **X4-01 · Hợp đồng xuất tài khoản khi JSON lỗi · tối đa 6 giờ**
> **Người thực hiện** Antigravity phân tích, Codex rà soát, Claude nghiệm thu. Dùng `amd-gpui-migration`. Chỉ bắt đầu sau khi đủ cổng nền và có backup 4.
> **Đọc** `AGENT.md`, [QA-02](docs/gpui-migration/tasks/qa/codex-qa-02.report.md), [parity #80, #389–391](docs/gpui-migration/parity/wave-4-core.md), `src/pages/AccountsPage.tsx`, `src/pages/AccountsOverviewView.tsx`, `src/services/accountService.ts`, `src-tauri/src/commands/import.rs` và hàm gọi tiếp.
> **Được tạo khi giao phiếu** `docs/gpui-migration/tasks/wave-4/antigravity-X4-01.plan.md` và báo cáo cùng tên đuôi `.report.md`. Chỉ phân tích, không đổi ứng xử trong phiếu này.
> **Đầu ra** ma trận bật/tắt, JSON hợp lệ/hỏng, giá trị nhạy cảm giả, phản hồi muộn, hủy và quyền lưu. Chốt tiêu chí lỗi an toàn cho D4-045 và phiếu giao diện xuất.
> **Kiểm tra** đối chiếu cả hai nhánh xử lý, `git diff --check`, kiểm tra UTF-8, `git status --short -uall`. Claude duyệt ngoại lệ trước phiếu triển khai riêng. Báo cáo theo mẫu skill gồm trạng thái, tệp, tóm tắt, lệnh và kết quả thật, rủi ro, câu hỏi. Không commit.

<a id="cong"></a>

## 4. Khối lượng và cách chia phiếu

**Dự toán cơ sở 5.786 giờ công agent** cho 1.204 phiếu đề xuất. Trong đó 3.864 giờ cho Đợt 4–9, 512 giờ chuyển giao và 1.410 giờ dọn dẹp, kiểm tra ba hệ điều hành. Dự trù thêm 25% cho vòng sửa và các view phụ chưa thống kê thì khoảng **7.233 giờ**. Đây là giả định lập kế hoạch, chưa phải tốc độ đã đo. Không tính chờ phê duyệt, hạ tầng ký, lịch máy thử hay ít nhất một tuần beta vào giờ công. Hiệu chỉnh sau 3 phiếu đầu mỗi loại dựa trên giờ thực và số ca chưa đạt. Nếu một phiếu vượt 6 giờ, chia theo hành vi hoặc nhánh OS trước khi giao, tổng hợp lại số giờ.

| Đợt/lô | Trang | Dòng riêng | Lệnh mới / dùng lại | Sự kiện trong lô | D giờ | E giờ | U giờ | X giờ | Q giờ | G giờ | Phiếu | Tổng giờ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 4 | 5 | 12474 | 278 / 0 | 15 | 272,5 | 28 | 168 | 156 | 115 | 24 | 163 | 763,5 |
| 5 | 7 | 10286 | 70 / 75 | 10 | 55 | 12 | 150 | 66 | 35 | 24 | 67 | 342 |
| 6a | 2 | 1987 | 138 / 109 | 36 | 122 | 51 | 30 | 90 | 60 | 24 | 95 | 377 |
| 6b | 1 | 4004 | 67 / 6 | 5 | 41 | 7 | 54 | 60 | 20 | 24 | 41 | 206 |
| 6c | 1 | 20 | 89 / 0 | 5 | 77,5 | 9 | 6 | 60 | 20 | 24 | 40 | 196,5 |
| 7a | 7 | 11586 | 193 / 22 | 3 | 212 | 4 | 162 | 48 | 45 | 24 | 98 | 495 |
| 7b | 8 | 6087 | 148 / 2 | 7 | 169 | 9 | 114 | 36 | 35 | 24 | 76 | 387 |
| 7c | 6 | 2629 | 175 / 0 | 4 | 197 | 7 | 54 | 54 | 40 | 24 | 72 | 376 |
| 8 | 11 | 9700 | 151 / 36 | 12 | 127 | 17 | 150 | 114 | 40 | 24 | 91 | 472 |
| 9 | 0 | 0 | 74 / 6 | 32 | 69 | 47 | 0 | 84 | 25 | 24 | 86 | 249 |
| 10 | 0 | 0 | 0 / 0 | 0 | 0 | 0 | 0 | 78 | 410 | 24 | 99 | 512 |
| 11 | 0 | 0 | 0 / 0 | 0 | 0 | 0 | 0 | 108 | 1230 | 72 | 276 | 1410 |
| **Tổng** | 48 | 58773 | 1383 / 256 | 129 | **1342** | **191** | **888** | **954** | **2075** | **336** | **1204** | **5786** |

Cột lệnh đếm tên đầu tiên và lần xuất hiện lại trong bảng khác. Cột sự kiện đếm lượt theo bảng, gồm 116 tên riêng. Đợt 6 tổng 779,5 giờ, Đợt 7 tổng 1.258 giờ. Dự toán Đợt 11 bao gồm 3 × 82 phiếu đối chiếu và 3 × 4 phiếu cổng. Tùy nền tảng, có thể cần tách thêm việc đóng gói, ký và xử lý khác biệt OS.

### Đơn vị tính và thứ tự giao

- Mỗi mã là **một phiếu tối đa 6 giờ**, nằm trong một ngày agent. Dòng có nhiều mã là dãy phiếu riêng. Thứ tự phụ thuộc mặc định là kiểm kê và chốt rủi ro → hợp đồng D/E → chức năng U/X → đối chiếu Q → nghiệm thu G → người dùng cho qua. Giao xen kẽ theo luồng đã đủ phụ thuộc, không chờ toàn bộ module khác. Phiếu X về quyết định, hạ tầng và mẫu dùng chung đi trước phần sử dụng. Phiếu Q phải ghi hành vi cũ trước khi giao phần UI tương ứng rồi hoàn tất đối chiếu sau khi có UI.
- **D** tách hoặc xác minh lệnh theo module. Dễ 0,5 giờ với wrapper thuần. Vừa 1 giờ khi `params` có AppHandle/Window. Khó 2 giờ cho tên chưa đăng ký, OAuth/login, webview, Pelican, updater, terminal, reset app, MFA, chuyển, cài, phục hồi, xóa, nhập/xuất hoặc proxy engine. Ưu tiên mức khó hơn. Gom trong một tệp đến 6 giờ. Định mức này gồm đối chiếu chữ ký và test hợp đồng, phần luồng phức tạp tính riêng ở X.
- **E** chuyển điểm phát/nghe, không tạo hàm `*_impl` cho tên sự kiện. Một nguồn và một nơi nghe tính 1 giờ, nhiều nguồn/đích, thiếu một phía hoặc luồng stream/progress/output tính 2 giờ. Gom theo nguồn đầu. [Phụ lục](#ipc) liệt kê mọi tên đã gán phiếu. Lặp giữa đợt chỉ tính công D/E lần đầu. Dùng lại vẫn phải kiểm qua Q. Nếu UI cần trước chủ sở hữu trong parity (ví dụ `handle_window_close` ở bảng 9 nhưng Đợt 4 #551 cần), kéo phiếu hợp đồng lên trước, giữ mã gốc, không tách hai bản.
- **U** cho tệp React chính, 6 giờ × số nhóm chức năng, ít nhất một nhóm, lấy số dòng chia 500 làm tròn lên. Tệp dùng chung tính một lần cộng một phiếu kiểm biến thể cho từng đường dẫn còn lại. Chia theo chức năng đã ghi, không cắt ngang hàm theo dòng. **X** 6 giờ/mục cho view con, controller, tích hợp, quyết định hoặc thao tác triển khai không phản ánh trong tệp chính. Dòng riêng tổng 58.773 trên 43 tệp, không phải toàn bộ frontend.
- **Q** 5 giờ/nhóm tối đa 25 dòng parity, gồm điền chi tiết còn thiếu, chạy ca và lưu bằng chứng. Trong mỗi lô sắp # tăng dần, ví dụ Q4-01 nhận 25 dòng đầu, Q4-02 nhận 25 dòng tiếp theo. Đợt 4 gồm cả #294–560. Đợt 6, 7 dùng lô ghi trong phụ lục, kiểm lại phần chia sẻ trong test tích hợp. Đợt 10 ghép sáu bảng theo đợt rồi theo #, tổng 2.035 dòng → 82 phiếu. Đợt 11 lặp riêng Windows, macOS và Linux → 246 phiếu. Mục không áp dụng phải ghi lý do và bằng chứng thay thế được duyệt. Thêm hành vi mới phải tăng Q tương ứng.
- **G** gồm G01 build và test tự động, G02 chạy hai bản và so dữ liệu, G03 đo và chạy bền, G04 rà lỗi tồn, bằng chứng và phục hồi. Mỗi phiếu 6 giờ cho mỗi lô, Đợt 11 lặp trên ba hệ. Ký hiệu như `G6a-02`, `Q11-mac-01`. Các giờ Q/G gồm công kiểm thử và rà soát, không nhân thêm theo số người. Sau mỗi lô 6a, 6b, 6c, 7a, 7b, 7c đều có backup, test và quyết định riêng.

<a id="congchung"></a>

## 5. Cổng chung cho mọi đợt và lô

**Chỉ dùng khi tiếp tục.** Theo [§2.2 kế hoạch gốc](docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md), kiểm tra trên môi trường cô lập sau khi crate đích đã có.

```powershell
cargo check --workspace
cargo clippy -p amdpit-host -p amdpit-ui -p amdpit-desktop --all-targets -- -D warnings
cargo test -p amdpit-core -- --test-threads=1
cargo check -p amdpit-cli
cargo test -p amdpit-host -p amdpit-ui -p amdpit-desktop
cargo test -p amdpit-host --features test-support
cargo build --profile ci -p amdpit-desktop
```

- G01 yêu cầu 0 lỗi, không cảnh báo mới so mốc cùng toolchain. [QA sửa tài liệu](docs/gpui-migration/tasks/qa/codex-fix-01.report.md) xác nhận CLI chưa có target `local_mcp`. Kiểm tra biên dịch không thay thế smoke MCP. Khi chạm JS chạy `node --check <tệp>`, chạm `src/` chạy `npm run typecheck`. Trước khi gỡ Tauri, Claude kiểm bản cũ theo quy trình build ci được phép và chạy các trang chính. Tách thay đổi tài nguyên tự sinh ra khỏi diff cần nghiệm thu. Sau khi gỡ, giữ binary đã lưu làm mẫu đối chiếu.
- Q và G02 yêu cầu 100% hành vi thuộc lô có nguồn, điểm GPUI, test tự động, test tay, trạng thái và bằng chứng. Sáu bảng hiện vẫn để trống cột nghiệm thu. Bảng Đợt 4 đã có mô tả chi tiết, bảng 5–9 mới chủ yếu ghi nơi gọi, cần bổ sung nút, điều kiện lỗi, lưu bền, i18n, phím, timer, sự kiện trước khi port. Các cảnh báo ⚠️ ở phần 5–11 bên dưới là đánh giá đề xuất, không phải cờ sẵn trong bảng gốc.
- Test `#[gpui::test]` bằng VisualTestContext, click, nhập, bàn phím, đồng hồ executor và `run_until_parked`, không sleep. Chạy lại với `GPUI_LEAK_DETECTION=1` và kiểm tra không tăng rò rỉ khi mở/đóng. Dùng `uniform_list` hoặc `list` khi >100 dòng hoặc >50 thẻ, giữ chọn, lọc, kéo, phím và vị trí. Lá dùng RenderOnce, đồng hồ 1 giây ở entity riêng. Dừng việc thuần hiển thị khi ẩn, không ngắt HTTP ToolKit, Muse, Qwen, refresh/chuyển tự động, wakeup, Handoff hoặc gateway Codex.
- G03 trên cùng máy, profile, bộ dữ liệu và dịch vụ. Đo cũ và mới 3 lượt mỗi trạng thái, ghi từng lượt, trung vị và đỉnh. Ví dụ `.\scripts\perf-baseline.ps1 -Scenario idle -ProcessName 'AMD+ Native' -Tag wave-4 -DurationSec 30`. Lặp `minimized`, `scroll`, app cũ dùng `-ProcessName 'AMD+'` và tag riêng. Kịch bản scroll phải thực sự cuộn. Script đo cây tiến trình, CPU một nhân và RAM riêng. Đo thời gian tới khung đầu và từng khung bằng mốc khởi động, overlay/trace Đợt 3, dùng samply nếu cần. Lưu trong `docs/perf/`, tách nền, WebView theo yêu cầu và sidecar.
- **Mục tiêu Native cho từng lô** khung ≤8,33 ms, ghi và điều tra mọi khung >16,67 ms, CPU idle <1% một nhân, ẩn tiến tới 0% và luôn <1%, RAM riêng mục tiêu ≤120 MB, khởi động nguội ≤400 ms, không xấu hơn mốc Native trước. Đo mở và sau đóng web riêng. Chạy bền ≥2 giờ với dịch vụ nền bật, không panic, rò handle hoặc RAM tăng dần. Dùng thêm ngưỡng AGENT.md khi kiểm app cũ, không lấy số đo cũ vượt ngân sách làm ngưỡng đạt.
- [Baseline 13/12](docs/perf/2026-12-13-gpui-wave0-baseline.md) toàn cây, 30,3 giây/lượt, idle 11,91% và 456,7 MB rồi 18,63% và 420 MB, thu nhỏ 25,82% và 96 MB. [Điều tra CPU](docs/perf/2026-12-13-idle-cpu-investigation.md) đo riêng host khoảng 65 giây, idle 11,20% và thu nhỏ 9,85%. Khác phạm vi và thời lượng nên không lấy hiệu hai số để kết luận tối ưu. Đo lại Discord Presence, băm CLI trong Handoff, băm gói nâng cấp và telemetry. Chưa có kết quả Native cuối.
- G04 chạy chuỗi mở Dashboard → chuyển Antigravity/Codex → quota → thẻ nổi → gateway và log → Handoff → khay 30 phút → phục hồi. Trước khi đủ trang, kiểm phần đã chuyển cùng đường lùi cho trang chưa có. Chỉ đóng khi đạt, lưu biên bản và có xác nhận. Nếu thất bại áp dụng §3. Không tính việc tắt tính năng nền là cải thiện hiệu năng.

<a id="w4"></a>

## Đợt 4 · Trang lõi và thẻ nổi

**763,5 giờ · 163 phiếu.** [Lệnh và sự kiện theo module](#ipc4) · [Đối chiếu](docs/gpui-migration/parity/wave-4-core.md).

### Mục tiêu và đường đi

Thay màn hình chính, quản lý tài khoản, cài đặt, trợ giúp và cửa sổ nổi. [Bảng 4](docs/gpui-migration/parity/wave-4-core.md) có 278 lệnh, 15 sự kiện và 267 mục giao diện/bổ sung. Hai ID accounts và overview vào cùng AccountsPage. FloatingCardWindow, DashboardAllAccounts, AccountsOverviewView, SettingsGeneralPanel, SettingsPageView và SideNav là phần bổ sung, không cộng thành Page. Dùng Card, Badge, Tabs, SearchBox, MultiSelect, NumberInput, RadioGroup, ModalHost, ProgressHost và ToastHost. Cần ghép thanh bộ lọc, lưới thẻ ảo, đồng hồ quota, trình chọn đường dẫn, ngăn trợ giúp và vùng xem trước xuất có che dữ liệu.

**Thứ tự** X4-01/02 → hợp đồng tài khoản, tùy chọn, preload, cập nhật và sự kiện chung → Dashboard và danh sách tài khoản → hộp nhập, xuất, xóa và cài đặt → Manual, SideNav, popup → Q/G. Tái dùng protocol, state và view của `amdpit-native` trong `WindowKind::PopUp`, bỏ IPC dòng ở bản mới, giữ `native_surface.rs` cho Tauri. Chưa xác định nút mở lịch sử ở #135/#494 hay bên nhận #177/#288/#290 thì phải truy vết, không giả định có nút.

### Xử lý đủ 62 mục ⚠️ của bảng 4

| ID | Phương án và phép thử bắt buộc |
|---|---|
| #21, #30, #45, #46, #47, #155, #242, #307, #317, #366, #377, #378, #382, #401, #439, #443, #496, #554 | Dùng đầu nối mở trình duyệt, đường dẫn và khởi chạy có kết quả. Tách hủy với lỗi, không lặp callback. Thử thiếu ứng dụng, hủy OAuth, xác minh, lỗi CLI/SSH và thử lại đúng tài khoản. |
| #356, #358, #362, #397, #534, #540, #543 | Định danh ổn định cho nhóm và tài khoản. Kéo qua vùng ảo rồi hủy, lọc, cuộn lại, lưu thứ tự một lần, phục hồi khi lưu lỗi. |
| #194, #373, #375, #390, #391, #395, #429, #430, #467, #472, #478, #479 | Che cookie và bí mật, xác nhận xóa/reset, tách hộp con, hủy chọn tệp không ghi. Thử hết dung lượng, đổi thư mục lỗi, khôi phục bản trước và không lưu chuỗi thô. |
| #414, #431, #432, #493, #499, #546 | Quy đổi DPI, giải mã ảnh nền ngoài foreground, giới hạn cache. Thử ảnh hỏng, đổi tỷ lệ, tìm không dấu và đưa focus đúng mục sau điều hướng. |
| #218, #420, #421, #551, #553 | Tray gửi sự kiện qua kênh. Thử khay hiện/ẩn, X lúc idle >15 giây với cả hai giá trị boolean, hủy và nhớ lựa chọn. Giữ ca Dock/menu bar cho macOS ở Đợt 11. |
| #177, #196, #213, #233, #288, #290, #423, #507, #513, #522, #524, #527, #528, #529 | Phân biệt cửa sổ chính và phiên, định tuyến theo nhãn. Kiểm đổi nền tảng, ghim, kéo, resize không lặp, lỗi liên kết, xác nhận đóng và tài nguyên sau đóng. |

**Nghiệm thu bổ sung** chạy chuyển tài khoản, làm mới, tự chuyển khi đủ ngưỡng, hủy khi đang soạn IME, phân trang 20/50/100, lưu cấu hình chung sau 300 ms và nút Lưu mạng riêng. Kiểm popup đổi mức mờ, tự làm mới 60 giây chỉ khi hiện, mở lại đúng dữ liệu. Đạt 560/560 mục hiện có cùng ca mới, cuộn 100.000 hàng ≤8,33 ms/khung, RAM sau đóng popup trở về ngân sách chung.

### Phiếu lô 4 · 763,5 giờ

| Trang · tệp React chính | Dòng | IPC gán / trực tiếp | Store | Hook |
|---|---:|---:|---|---|
| `dashboard` · `src/pages/DashboardPage.tsx` | 4178 | 87 / 0 | `useAccountStore`, `useClaudeAccountStore`, `useCodebuddyAccountStore`, `useCodebuddyCnAccountStore`, `useCodexAccountStore`, `useCursorAccountStore`, `useGeminiAccountStore`, `useGitHubCopilotAccountStore`, `useGrokAccountStore`, `useKiroAccountStore`, `useMinimaxCodeAccountStore`, `usePlatformLayoutStore`, `useQoderAccountStore`, `useQoderCnAccountStore`, `useRemoteConfigStore`, `useSponsorStore`, `useT3codeAccountStore`, `useTraeAccountStore`, `useWindsurfAccountStore`, `useWorkbuddyAccountStore`, `useWorkbuddyAiAccountStore`, `useZcodeAccountStore`, `useZedAccountStore` | `useAntigravityRuntimeTarget`, `useCallback`, `useCodexAccountWakeupResults`, `useCodexRelayBalanceDisabled`, `useEffect`, `useMemo`, `useRef`, `useShallow`, `useState`, `useTranslation` |
| `accounts` · `src/pages/AccountsPage.tsx` | 3855 | 88 / 4 | `useAccountStore`, `useAntigravityProxyStore` | `useAccountFormLoad`, `useAccountNoteMailPreview`, `useAccountsOverviewFilterState`, `useAccountsPageController`, `useAntigravityRecycleJob`, `useAntigravityRuntimeTarget`, `useCallback`, `useDurableUiSetting`, `useEffect`, `useEnterConfirm`, `useEscClose`, `useExportJsonModal`, `useLocalHistory`, `useMemo`, `useMfaCountdown`, `useModalErrorState`, `usePagination`, `useParentScroll`, `usePlatformAccountGroups`, `useRef`, `useRememberMfaQuery`, `useShallow`, `useState`, `useToastState`, `useTranslation` |
| `overview` · `src/pages/AccountsPage.tsx` | 3855 | 88 / 4 | `useAccountStore`, `useAntigravityProxyStore` | `useAccountFormLoad`, `useAccountNoteMailPreview`, `useAccountsOverviewFilterState`, `useAccountsPageController`, `useAntigravityRecycleJob`, `useAntigravityRuntimeTarget`, `useCallback`, `useDurableUiSetting`, `useEffect`, `useEnterConfirm`, `useEscClose`, `useExportJsonModal`, `useLocalHistory`, `useMemo`, `useMfaCountdown`, `useModalErrorState`, `usePagination`, `useParentScroll`, `usePlatformAccountGroups`, `useRef`, `useRememberMfaQuery`, `useShallow`, `useState`, `useToastState`, `useTranslation` |
| `settings` · `src/pages/SettingsPage.tsx` | 4022 | 181 / 14 | `useAppPreloadStore`, `useClaudeAccountStore`, `useCodebuddyAccountStore`, `useCodebuddyCnAccountStore`, `useCursorAccountStore`, `useGitHubCopilotAccountStore`, `useGrokAccountStore`, `useKiroAccountStore`, `useMinimaxCodeAccountStore`, `usePlatformLayoutStore`, `useQoderAccountStore`, `useSideNavLayoutStore`, `useT3codeAccountStore`, `useTraeAccountStore`, `useWindsurfAccountStore`, `useWorkbuddyAccountStore`, `useZcodeAccountStore`, `useZedAccountStore` | `useAntigravityQuotaCapsuleSyncStatus`, `useAntigravityRuntimeTarget`, `useEffect`, `useEscClose`, `useMemo`, `usePlatformRuntimeSupport`, `useRef`, `useSettingsPageController`, `useState`, `useTranslation` |
| `manual` · `src/pages/ManualPage.tsx` | 419 | 0 / 0 | — | `useEffect`, `useMemo`, `useState`, `useTranslation` |

**U · 6 giờ mỗi mã.** Mỗi mục phân cách bằng dấu → là một phiếu theo thứ tự mã, gồm hành vi chính, trạng thái rỗng/lỗi và test tương tác.

- `U4-01` đến `U4-09` · `dashboard` — khởi tạo và preload → bố cục thẻ và ẩn danh → đếm và gom nhóm → quota và đề xuất Antigravity → Codex và relay → đề xuất đa nền tảng → làm mới và chuyển → toàn bộ tài khoản và phân trang → dự báo và thông báo.
- `U4-10` đến `U4-17` · `accounts` — dữ liệu và lỗi tệp → tìm, lọc và sắp → nhóm nhãn và phân trang → ảo hóa và chọn nhiều → kéo thả và lưu thứ tự → hạn mức và tự chuyển → nhãn, ghi chú và lịch sử → chuyển, chạy và khôi phục lỗi.
- `U4-18` · `overview` (chung tệp với `accounts`) — điều hướng, trạng thái dùng chung và quay về.
- `U4-19` đến `U4-27` · `settings` — tab và nạp ban đầu → bản nháp và lưu nối tiếp → giao diện, ngôn ngữ và tỷ lệ → cửa sổ, khay và khởi động → chu kỳ và cảnh báo → đường dẫn và cấu hình nền tảng → mạng và proxy → hiệu năng và nhật ký → giới thiệu, CLI và cập nhật.
- `U4-28` · `manual` — chủ đề, tìm kiếm bỏ dấu, liên kết đến mục.

**X · 6 giờ mỗi phiếu**

- `X4-01` · Chốt #390 và hợp đồng xuất lỗi với dữ liệu giả.
- `X4-02` · Xác minh bốn lệnh Gemini, ba tên gọi thiếu và các đường chuyển tiếp từ App.
- `X4-03` · AccountStore và sự kiện đa cửa sổ.
- `X4-04` · AppPreloadStore, ưu tiên, hủy và giới hạn đồng thời.
- `X4-05` · SettingsStore, xung đột revision và khôi phục.
- `X4-06` · UpdateProgressStore và hủy tải.
- `X4-07` · Popup và context theo phiên.
- `X4-08` · Ghim, kéo, co theo DPI và lưu tọa độ.
- `X4-09` · Xem trước, chuyển, quota và đồng bộ thẻ.
- `X4-10` · Đóng, thu nhỏ và ẩn từng cửa sổ.
- `X4-11` · SideNav, nhóm và thứ tự.
- `X4-12` · Ảnh riêng và xử lý thay đổi kích thước.
- `X4-13` · Ngăn trợ giúp và focus.
- `X4-14` · Hộp OAuth và callback.
- `X4-15` · Nhập JSON, token và tiến độ.
- `X4-16` · Ghi chú nhạy cảm, liên kết và 2FA.
- `X4-17` · Xuất có lọc và lưu an toàn.
- `X4-18` · Xóa theo lô và phục hồi.
- `X4-19` · Cài nhanh, nhóm quota và proxy.
- `X4-20` · Sao lưu, lịch và dọn.
- `X4-21` · WebDAV và xung đột.
- `X4-22` · Di chuyển dữ liệu và hủy.
- `X4-23` · Nền và thư viện ảnh.
- `X4-24` · Cài đặt riêng từng nền tảng và đường dẫn.
- `X4-25` · Cài đặt Codex, dự thảo và quyền riêng tư.
- `X4-26` · Hộp xác nhận lồng và lỗi phục hồi.

**Kiểm soát lô 4.** 69 phiếu D, 13 phiếu E trong phụ lục. 23 phiếu Q cho 560 dòng. 4 phiếu G theo §5. Khi một dòng liên quan nhiều lô, chạy lại ca liên quan trước khi đóng lô sau.


<a id="w5"></a>

## Đợt 5 · Antigravity và Gemini Desktop

**342 giờ · 67 phiếu.** [Lệnh và sự kiện theo module](#ipc5) · [Đối chiếu](docs/gpui-migration/parity/wave-5-antigravity.md).

### Mục tiêu và đường đi

[Đợt Antigravity](docs/gpui-migration/parity/wave-5-antigravity.md) dùng dữ liệu và chọn tài khoản Đợt 4. Ghép Tabs, Card, Select, NumberInput, TextArea, ProgressHost với Chart và VirtualTable Đợt 3. Bổ sung bộ chọn khoảng ngày, chú giải biểu đồ, chi tiết bước gọi, trình sửa lịch có xem trước, hàng xác minh theo tác vụ và bộ chọn phiên.

**Thứ tự** giải quyết hợp đồng wakeup → token usage và CallDetailsPanel → quản lý phiên cũ/IDE → Gemini → wakeup và verification → nâng cấp UI có bản lùi. `GeminiDesktopPage.tsx` chỉ 8 dòng nên đọc cả `gemini/useGeminiAccountsController` và `GeminiAccountsOverviewView`. Bảo toàn tách biệt ngữ cảnh IDE và legacy. Thay đổi trình nâng cấp chính nó cần phiếu riêng ngoài phần giao diện.

**⚠️** Giữ múi giờ, biên ngày, khoảng trống số liệu khi nhận token live. Đối chiếu tổng theo mô hình với chi tiết, tránh tính lại dữ liệu chồng. Với lịch cron, kiểm đồng hồ giả qua nửa đêm, ngủ máy, chạy trùng, hủy, lỗi từng tài khoản, xác nhận và khởi động lại. Đặt ID lượt cho tiến độ xác minh. Sao lưu, thử patch lỗi và khôi phục trên môi trường thử. Không gọi ngầm ba lệnh chưa xác minh.

**Nghiệm thu bổ sung** 155 dòng và các hành vi vừa điền, biểu đồ và bảng khớp cùng tập dữ liệu, không mất kết quả khi chuyển tab, không chạy lịch hai lần. Kiểm tải và chọn tài khoản Gemini trên Windows, lập và chạy phiên thử, hủy nâng cấp và nạp lại. Lịch sử 100.000 hàng ≤8,33 ms/khung, không khung dài >16,67 ms trong lượt chuẩn, CPU ẩn <1% khi lịch vẫn hoạt động.

### Phiếu lô 5 · 342 giờ

| Trang · tệp React chính | Dòng | IPC gán / trực tiếp | Store | Hook |
|---|---:|---:|---|---|
| `antigravity-usage` · `src/pages/AntigravityTokenUsagePage.tsx` | 2754 | 8 / 0 | — | `useAntigravityUsageRange`, `useCallback`, `useEffect`, `useEscClose`, `useEscCloseTopmost`, `useMemo`, `useRef`, `useState`, `useTranslation` |
| `antigravity-call-details` · `src/pages/AntigravityCallDetailsPage.tsx` | 23 | 1 / 0 | — | — |
| `antigravity-ui-upgrade` · `src/pages/AntigravityUiUpgradePage.tsx` | 2414 | 47 / 22 | `useAppPreloadStore` | `useCallback`, `useEffect`, `useMemo`, `useRef`, `useState`, `useToastState` |
| `instances` · `src/pages/InstancesPage.tsx` | 169 | 43 / 0 | `useAccountStore`, `useAntigravityLegacyInstanceStore`, `useInstanceStore`, `useSyncExternalStore` | `useAccountsOverviewFilterState`, `useAntigravityRuntimeTarget`, `useDurableUiSetting`, `useEffect`, `useMemo`, `useState`, `useTranslation` |
| `wakeup` · `src/pages/WakeupTasksPage.tsx` | 3332 | 21 / 9 | `useAccountStore` | `useAntigravityRuntimeTarget`, `useCallback`, `useEffect`, `useEscClose`, `useLocalHistory`, `useMemo`, `useModalErrorState`, `useRef`, `useState`, `useToastState`, `useTranslation` |
| `verification` · `src/pages/WakeupVerificationPage.tsx` | 1586 | 8 / 5 | `useAccountStore` | `useCallback`, `useEffect`, `useEscClose`, `useLocalHistory`, `useMemo`, `useModalErrorState`, `useRef`, `useState`, `useToastState`, `useTranslation` |
| `gemini-desktop` · `src/pages/GeminiDesktopPage.tsx` | 8 | 27 / 0 | — | `useGeminiAccountsController` |

**U · 6 giờ mỗi mã.** Mỗi mục phân cách bằng dấu → là một phiếu theo thứ tự mã, gồm hành vi chính, trạng thái rỗng/lỗi và test tương tác.

- `U5-01` đến `U5-06` · `antigravity-usage` — chọn thời gian → nguồn và nhóm mô hình → tổng và hạn mức → đồ thị và tooltip → bảng chi tiết → live, lọc và đối soát.
- `U5-07` · `antigravity-call-details` — CallDetailsPanel và chuyển nền tảng.
- `U5-08` đến `U5-12` · `antigravity-ui-upgrade` — trạng thái và phiên bản → nền và theme → plugin và kho lưu trữ → thú cưng và ngôn ngữ → tiến độ cập nhật và hoàn tác.
- `U5-13` · `instances` — danh sách và mặc định.
- `U5-14` đến `U5-20` · `wakeup` — nạp lịch → soạn tác vụ → xác thực cron → chọn tài khoản và mô hình → chạy và hủy → kết quả và lịch sử → thông báo và chạy lại.
- `U5-21` đến `U5-24` · `verification` — chọn phạm vi → tiến độ theo lô → lỗi từng mục → lịch sử và xóa.
- `U5-25` · `gemini-desktop` — kết nối controller và view.

**X · 6 giờ mỗi phiếu**

- `X5-01` · Đối soát ba lệnh gọi thiếu với kết quả Đợt 4 và kiểm tra vòng đời scope.
- `X5-02` · Đường dẫn, liên kết và hồ sơ Antigravity cũ so với IDE.
- `X5-03` · Chạy, dừng, đổi và lỗi phiên.
- `X5-04` · Gemini đăng nhập và bộ chọn Windows.
- `X5-05` · Gemini nhập, quota, chuyển và khôi phục.
- `X5-06` · Gemini nhãn, ghi chú và thùng rác.
- `X5-07` · Lập lịch, ngủ máy và đổi múi giờ.
- `X5-08` · Xác nhận tác vụ, lỗi và thông báo trùng.
- `X5-09` · Chi tiết từng bước gọi và phân quyền xem.
- `X5-10` · Sao lưu trước patch và phục hồi giữa chừng.
- `X5-11` · Theo dõi thay đổi, sự kiện HTTP ToolKit và trạng thái nền.

**Kiểm soát lô 5.** 13 phiếu D, 7 phiếu E trong phụ lục. 7 phiếu Q cho 155 dòng. 4 phiếu G theo §5. Khi một dòng liên quan nhiều lô, chạy lại ca liên quan trước khi đóng lô sau.


<a id="w6"></a>

## Đợt 6 · Codex

**779,5 giờ · 176 phiếu.** [Lệnh và sự kiện theo module](#ipc6) · [Đối chiếu](docs/gpui-migration/parity/wave-6-codex.md).

### Mục tiêu và đường đi

[Đợt Codex](docs/gpui-migration/parity/wave-6-codex.md) có 455 dòng, trong đó 409 lệnh và 46 sự kiện. Chia ba cổng nối tiếp, **mỗi lô backup và test riêng**. Dùng Tabs, Badge, Popover, MultiSelect, TextInput, SearchBox, ModalHost, ProgressHost và bảng ảo. Bổ sung hộp thêm nhiều bước, hiển thị khóa có che, trình xem JSON/log, biểu đồ sử dụng, cấu hình tuyến, khung preview và host cửa sổ web theo phiên.

- **6a · Tài khoản và phiên.** Phụ thuộc hợp đồng Đợt 4 và mẫu phiên Đợt 5. Đối chiếu các controller trong bảng với CodexAccountsView/OverviewPanel, đưa trạng thái vào CodexAccountsController. Mở riêng cửa sổ OAuth qua `codex_oauth.rs`, hủy và bỏ callback cũ theo ID. ⚠️ Thử lỗi ràng buộc, đăng nhập tạm, đăng nhập thiết bị, nhập/xóa theo lô bị ngắt rồi tiếp tục, khôi phục và phiên xung đột. Sau đóng không còn cửa sổ web hay token trong log.
- **6b · API Service và Local Access.** Chỉ tiếp tục sau 6a. Nối CodexApiServicePage/View → cấu hình, thành viên, gateway → CodexApiRequestLogs → usage, quá tải và SettingsCodexPlatformPanel. ⚠️ Duy trì thứ tự các bản ghi, phân trang lịch sử, không gom mất lần tính phí. Thử cổng bận, lỗi đổi cấu hình, timeout, khởi động lại và đối chiếu tổng theo request ID.
- **6c · Proxy, Pelican và Team.** Sau 6b, theo `CodexProxyWorkspace` và provider, kiểm accountId, platform, section, revision. ⚠️ Dọn hoạt động quét khi đóng, cô lập session web, mở `wry` cho Pelican preview và Team khi cần. Thử hủy, hết hạn, lỗi từng thành viên và chuyển tuyến, không thay nội dung sidecar. Đóng preview trả tài nguyên và không đổi proxy tài khoản khác.

**Nghiệm thu từng lô** kiểm cùng kịch bản gateway/proxy/sidecar kể cả phần chưa chuyển dùng bản tham chiếu. Đối soát đường đi và lỗi, đổi tài khoản giữa phiên, chạy lại bộ test Rust đúng target sau khi liệt kê. Phát log giả 1.000 dòng/giây trong 60 giây, kiểm đủ 60.000 ID tại nơi nhận, giới hạn phần vẽ, khung ≤8,33 ms, không mất đoạn khi lọc hoặc tạm dừng cuộn. Chỉ đóng cả đợt khi đủ 455 dòng và ca bổ sung.

### Phiếu lô 6a · 377 giờ

| Trang · tệp React chính | Dòng | IPC gán / trực tiếp | Store | Hook |
|---|---:|---:|---|---|
| `codex` · `src/pages/CodexAccountsPage.tsx` | 1113 | 211 / 0 | — | `useCodexAccountsAccessController`, `useCodexAccountsBaseController`, `useCodexAccountsLocalAccessController`, `useCodexAccountsOAuthController`, `useCodexAccountsOverviewController`, `useCodexAccountsPageController`, `useCodexAccountsRenderers`, `useCodexAddGrokController`, `useCodexTempLoginController` |
| `codex-instances` · `src/pages/CodexInstancesPage.tsx` | 874 | 84 / 0 | `useCodexAccountStore`, `useCodexInstanceStore` | `useCallback`, `useCodexRelayBalanceDisabled`, `useCodexRemoteUsageCache`, `useEffect`, `useEscClose`, `useLaunchTerminalOptions`, `useMemo`, `usePlatformRuntimeSupport`, `useRef`, `useState`, `useTranslation` |

**U · 6 giờ mỗi mã.** Mỗi mục phân cách bằng dấu → là một phiếu theo thứ tự mã, gồm hành vi chính, trạng thái rỗng/lỗi và test tương tác.

- `U6a-01` đến `U6a-03` · `codex` — CodexAccountsController và nạp store → bộ lọc và chọn tài khoản → quyền và thao tác theo lô.
- `U6a-04` đến `U6a-05` · `codex-instances` — liên kết tài khoản và trạng thái phiên → chạy, dừng và lỗi khởi chạy.

**X · 6 giờ mỗi phiếu**

- `X6a-01` · Rà 15 tên ChatGPT Plan và hai tên local access với chủ Đợt 9.
- `X6a-02` · Giao diện CodexAccountsView và OverviewPanel.
- `X6a-03` · Hộp thêm, kiểm dữ liệu và trạng thái.
- `X6a-04` · Nhập theo lô, xem trước và tiếp tục.
- `X6a-05` · Xóa, thùng rác và phục hồi.
- `X6a-06` · Hạn mức, lịch sử và tự chuyển.
- `X6a-07` · Đánh thức và xác nhận.
- `X6a-08` · Tách nguồn mô hình và sửa danh mục.
- `X6a-09` · Quản lý vòng đời cửa sổ OAuth wry.
- `X6a-10` · Liên kết, hủy, hết hạn và callback muộn.
- `X6a-11` · Đăng nhập tạm và dọn trạng thái.
- `X6a-12` · Đăng nhập thiết bị và lỗi.
- `X6a-13` · Đổi hồ sơ và xung đột phiên.
- `X6a-14` · Lịch sử, chuyển phiên và dọn dẹp.
- `X6a-15` · Đối soát dữ liệu sau khi dừng lỗi.

**Kiểm soát lô 6a.** 35 phiếu D, 24 phiếu E trong phụ lục. 12 phiếu Q cho 283 dòng. 4 phiếu G theo §5. Khi một dòng liên quan nhiều lô, chạy lại ca liên quan trước khi đóng lô sau.

### Phiếu lô 6b · 206 giờ

| Trang · tệp React chính | Dòng | IPC gán / trực tiếp | Store | Hook |
|---|---:|---:|---|---|
| `codex-api-service` · `src/pages/CodexApiServicePage.tsx` | 4004 | 222 / 0 | `useCodexAccountStore`, `usePlatformLayoutStore` | `useCallback`, `useChatGptPlanOverview`, `useCodexAccountOverviewMemberView`, `useCodexApiKeyInspection`, `useCodexApiServicePageController`, `useCodexApiServiceRestart`, `useCodexLocalAccessPortRecovery`, `useCodexStatsRangeSelection`, `useCodexTimeoutSettingsNavigation`, `useDurableUiSetting`, `useEffect`, `useMemo`, `useRef`, `useRefreshSafeDraft`, `useRefreshSafeRecordDraft`, `useSampledRevision`, `useState`, `useToastState`, `useTranslation` |

**U · 6 giờ mỗi mã.** Mỗi mục phân cách bằng dấu → là một phiếu theo thứ tự mã, gồm hành vi chính, trạng thái rỗng/lỗi và test tương tác.

- `U6b-01` đến `U6b-09` · `codex-api-service` — trạng thái và bản nháp → chọn thành viên → cổng và chỉ dẫn lỗi → quy tắc định tuyến → danh mục mô hình → thời gian chờ → lưu lượng và chi phí → thống kê theo khoảng → khởi động lại và phục hồi.

**X · 6 giờ mỗi phiếu**

- `X6b-01` · Tách điều khiển gateway và đồng bộ trạng thái.
- `X6b-02` · Cấu hình Local Access và phục hồi khi cổng bận.
- `X6b-03` · Nhận log theo lô và chống mất thứ tự.
- `X6b-04` · Bảng log, tìm và neo vị trí.
- `X6b-05` · Chi tiết yêu cầu và ẩn dữ liệu.
- `X6b-06` · Usage, giá mô hình và tính lại.
- `X6b-07` · Lịch sử quá tải và phục hồi.
- `X6b-08` · SettingsCodexPlatformPanel và tương thích Đợt 4.
- `X6b-09` · Chat thử và hủy luồng.
- `X6b-10` · Đối soát thay đổi cấu hình khi đang chạy.

**Kiểm soát lô 6b.** 9 phiếu D, 5 phiếu E trong phụ lục. 4 phiếu Q cho 78 dòng. 4 phiếu G theo §5. Khi một dòng liên quan nhiều lô, chạy lại ca liên quan trước khi đóng lô sau.

### Phiếu lô 6c · 196,5 giờ

| Trang · tệp React chính | Dòng | IPC gán / trực tiếp | Store | Hook |
|---|---:|---:|---|---|
| `proxy-management` · `src/pages/ProxyManagementPage.tsx` | 20 | 52 / 0 | `useCodexAccountStore` | `useEffect`, `useProxyManagementNavigation` |

**U · 6 giờ mỗi mã.** Mỗi mục phân cách bằng dấu → là một phiếu theo thứ tự mã, gồm hành vi chính, trạng thái rỗng/lỗi và test tương tác.

- `U6c-01` · `proxy-management` — CodexProxyWorkspace theo section, platform và accountId.

**X · 6 giờ mỗi phiếu**

- `X6c-01` · Kho proxy, nhãn và lựa chọn.
- `X6c-02` · Liên kết tài khoản và khôi phục.
- `X6c-03` · Cấu hình máy khách và tuyến trực tiếp.
- `X6c-04` · Sự kiện quét theo lô, tiến độ và hủy.
- `X6c-05` · Vòng đời sidecar và lỗi.
- `X6c-06` · Pelican tác vụ, trạng thái và hủy.
- `X6c-07` · Preview wry và giải phóng.
- `X6c-08` · Team đăng nhập và giới hạn phạm vi token.
- `X6c-09` · Team tiến độ kiểm tra và xử lý lỗi từng mục.
- `X6c-10` · Phục hồi sau khi chuyển mạng.

**Kiểm soát lô 6c.** 18 phiếu D, 3 phiếu E trong phụ lục. 4 phiếu Q cho 94 dòng. 4 phiếu G theo §5. Khi một dòng liên quan nhiều lô, chạy lại ca liên quan trước khi đóng lô sau.


<a id="w7"></a>

## Đợt 7 · Các nền tảng còn lại

**1258 giờ · 246 phiếu.** [Lệnh và sự kiện theo module](#ipc7) · [Đối chiếu](docs/gpui-migration/parity/wave-7-platforms.md).

### Mục tiêu và đường đi

[Bảng nền tảng](docs/gpui-migration/parity/wave-7-platforms.md) gồm 21 ID và 554 dòng. Dùng Card, Badge, Tabs, Checkbox, SearchBox, MultiSelect, TextInput, Popover, ModalHost, ProgressHost và lưới Đợt 4. Bổ sung `PlatformAccountsPage<P: PlatformAdapter>`, `PlatformInstancesPage<P>`, ma trận khả năng từng adapter và hàng quota theo nhà cung cấp. Khóa trạng thái theo nền tảng, vùng, ID và phiên. Không hiển thị thao tác thiếu hỗ trợ.

- **7a** sau 6c. Tạo mẫu và test hợp đồng với Claude/Claude CLI dùng chung tệp. Áp dụng Cursor, Windsurf, Kiro, GitHub Copilot, Grok. ⚠️ Phân biệt desktop/CLI, tài khoản bị cấm, quota không rõ, chỉ mục phục hồi và OAuth hết hạn. Kiểm so sánh đề xuất với Dashboard.
- **7b** sau khi chốt mẫu 7a. CodeBuddy và Qoder mỗi loại hai vùng, Trae bốn biến thể. ⚠️ Qoder CN là wrapper hai dòng, Trae dùng một tệp cho bốn ID. Thử cùng ID giả khác vùng, đổi liên tục, kiểm token, nhãn, phiên, điểm danh và sự kiện muộn không đi nhầm kho. Không suy diễn khả năng mở phiên ở biến thể CN.
- **7c** sau 7b. WorkBuddy và WorkBuddy AI là hai nguồn, dùng đúng `workbuddy_ai`. Mở web theo yêu cầu cho WorkBuddy và OAuth ZCode. T3 Code nối T3codeAccountLinkPage. Thêm MiniMax Code, Zed. ⚠️ Thử đổi nguồn, hủy đăng nhập, mất phiên, tác vụ điểm danh nền và lỗi riêng từng nhà cung cấp.

**Nghiệm thu từng lô** backup riêng. Với mỗi ID thử thêm, nhập, tìm/lọc, sửa, xóa, thùng rác, phục hồi, chuyển, làm mới và khởi chạy phiên theo ma trận hỗ trợ, bao gồm lỗi hoặc hủy. Mỗi adapter kiểm cô lập dữ liệu và sự kiện ở ít nhất hai tài khoản giả. Thử >50 thẻ và >100 dòng ở mỗi mẫu ≤8,33 ms/khung, không tăng RAM sau 20 vòng đổi nền tảng.

### Phiếu lô 7a · 495 giờ

| Trang · tệp React chính | Dòng | IPC gán / trực tiếp | Store | Hook |
|---|---:|---:|---|---|
| `claude` · `src/pages/ClaudeAccountsPage.tsx` | 4151 | 85 / 0 | `useClaudeAccountStore`, `useClaudeInstanceStore`, `usePlatformLayoutStore`, `useRemoteConfigStore` | `useAccountFormLoad`, `useCallback`, `useDurableUiBooleanSetting`, `useDurableUiSetting`, `useEffect`, `useEnterConfirm`, `useEscClose`, `useExportJsonModal`, `useLaunchTerminalOptions`, `useMemo`, `useModalErrorState`, `usePlatformAccountGroups`, `useRef`, `useState`, `useToastState`, `useTranslation` |
| `claude-cli` · `src/pages/ClaudeAccountsPage.tsx` | 4151 | 85 / 0 | `useClaudeAccountStore`, `useClaudeInstanceStore`, `usePlatformLayoutStore`, `useRemoteConfigStore` | `useAccountFormLoad`, `useCallback`, `useDurableUiBooleanSetting`, `useDurableUiSetting`, `useEffect`, `useEnterConfirm`, `useEscClose`, `useExportJsonModal`, `useLaunchTerminalOptions`, `useMemo`, `useModalErrorState`, `usePlatformAccountGroups`, `useRef`, `useState`, `useToastState`, `useTranslation` |
| `cursor` · `src/pages/CursorAccountsPage.tsx` | 1287 | 56 / 0 | `useCursorAccountStore` | `useAccountsOverviewFilterState`, `useCallback`, `useEffect`, `useMemo`, `useModalErrorState`, `usePagination`, `usePlatformAccountGroups`, `useProviderAccountsPage`, `useRef`, `useState`, `useTranslation` |
| `windsurf` · `src/pages/WindsurfAccountsPage.tsx` | 1926 | 54 / 0 | `useWindsurfAccountStore` | `useAccountsOverviewFilterState`, `useCallback`, `useEffect`, `useMemo`, `usePagination`, `usePlatformAccountGroups`, `useProviderAccountsPage`, `useRef`, `useState` |
| `kiro` · `src/pages/KiroAccountsPage.tsx` | 1502 | 56 / 0 | `useKiroAccountStore` | `useAccountsOverviewFilterState`, `useCallback`, `useEffect`, `useMemo`, `usePagination`, `usePlatformAccountGroups`, `useProviderAccountsPage`, `useState` |
| `github-copilot` · `src/pages/GitHubCopilotAccountsPage.tsx` | 1465 | 54 / 0 | `useGitHubCopilotAccountStore` | `useAccountsOverviewFilterState`, `useCallback`, `useMemo`, `usePagination`, `usePlatformAccountGroups`, `useProviderAccountsPage`, `useState` |
| `grok` · `src/pages/GrokAccountsPage.tsx` | 1255 | 36 / 0 | `useGrokAccountStore` | `useCallback`, `useEffect`, `useEscClose`, `useLaunchTerminalOptions`, `useMemo`, `useProviderAccountsPage`, `useState`, `useTranslation` |

**U · 6 giờ mỗi mã.** Mỗi mục phân cách bằng dấu → là một phiếu theo thứ tự mã, gồm hành vi chính, trạng thái rỗng/lỗi và test tương tác.

- `U7a-01` đến `U7a-09` · `claude` — danh sách → nhập → đăng nhập desktop → lọc và nhãn → quota → chuyển hồ sơ → instance → liên kết CLI → thùng rác.
- `U7a-10` · `claude-cli` (chung tệp với `claude`) — ngữ cảnh CLI, quay về và tách tùy chọn.
- `U7a-11` đến `U7a-13` · `cursor` — thêm và nhập → chuyển và quota → instance và phục hồi chỉ mục.
- `U7a-14` đến `U7a-17` · `windsurf` — danh sách và nhập → hạn mức và credits → chuyển và chạy → phiên và xóa.
- `U7a-18` đến `U7a-21` · `kiro` — đăng nhập → lỗi tài khoản bị cấm → token và chuyển → phiên và thùng rác.
- `U7a-22` đến `U7a-24` · `github-copilot` — OAuth và hủy → hạn mức và chuyển → phiên và thùng rác.
- `U7a-25` đến `U7a-27` · `grok` — nhập và điều kiện hợp lệ → gợi ý và chuyển → phiên mặc định và đang chạy.

**X · 6 giờ mỗi phiếu**

- `X7a-01` · Ma trận tính năng và hợp đồng PlatformAdapter.
- `X7a-02` · Khung PlatformAccountsPage và hàng ảo.
- `X7a-03` · Khung PlatformInstancesPage và khả năng hỗ trợ phiên.
- `X7a-04` · Mẫu nhập và OAuth dùng chung.
- `X7a-05` · Mẫu quota, nhãn và xóa có phục hồi.
- `X7a-06` · Xử lý lỗi khi không tìm thấy client.
- `X7a-07` · Bộ test hợp đồng adapter dùng chung.
- `X7a-08` · Claude desktop và CLI cùng một nguồn trạng thái.

**Kiểm soát lô 7a.** 48 phiếu D, 2 phiếu E trong phụ lục. 9 phiếu Q cho 218 dòng. 4 phiếu G theo §5. Khi một dòng liên quan nhiều lô, chạy lại ca liên quan trước khi đóng lô sau.

### Phiếu lô 7b · 387 giờ

| Trang · tệp React chính | Dòng | IPC gán / trực tiếp | Store | Hook |
|---|---:|---:|---|---|
| `codebuddy` · `src/pages/CodebuddyAccountsPage.tsx` | 1113 | 62 / 0 | `useCodebuddyAccountStore`, `useUiConfigStore` | `useAccountsOverviewFilterState`, `useCallback`, `useMemo`, `usePagination`, `usePlatformAccountGroups`, `useProviderAccountsPage`, `useState` |
| `codebuddy-cn` · `src/pages/CodebuddyCnAccountsPage.tsx` | 343 | 40 / 0 | `useCodebuddyCnAccountStore` | `useEffect`, `useMemo`, `useProviderAccountsPage`, `useState`, `useWorkbuddyProbeAutoRecheck` |
| `qoder` · `src/pages/QoderAccountsPage.tsx` | 2513 | 60 / 0 | `useQoderAccountStore`, `useQoderCnAccountStore` | `useAccountsOverviewFilterState`, `useCallback`, `useDropdownPanelPlacement`, `useDurableUiBooleanSetting`, `useDurableUiSetting`, `useEffect`, `useEnterConfirm`, `useEscClose`, `useExportJsonModal`, `useMemo`, `useModalErrorState`, `usePagination`, `usePlatformAccountGroups`, `usePlatformRuntimeSupport`, `useRef`, `useState`, `useToastState`, `useTranslation` |
| `qoder-cn` · `src/pages/QoderCnAccountsPage.tsx` | 2 | 46 / 0 | — | — |
| `trae` · `src/pages/TraeAccountsPage.tsx` | 2116 | 64 / 0 | `useTraeAccountStore` | `useAccountsOverviewFilterState`, `useCallback`, `useEffect`, `useMemo`, `usePagination`, `usePlatformAccountGroups`, `useProviderAccountsPage`, `useRef`, `useState` |
| `trae-solo` · `src/pages/TraeAccountsPage.tsx` | 2116 | 64 / 0 | `useTraeAccountStore` | `useAccountsOverviewFilterState`, `useCallback`, `useEffect`, `useMemo`, `usePagination`, `usePlatformAccountGroups`, `useProviderAccountsPage`, `useRef`, `useState` |
| `trae-cn` · `src/pages/TraeAccountsPage.tsx` | 2116 | 64 / 0 | `useTraeAccountStore` | `useAccountsOverviewFilterState`, `useCallback`, `useEffect`, `useMemo`, `usePagination`, `usePlatformAccountGroups`, `useProviderAccountsPage`, `useRef`, `useState` |
| `trae-solo-cn` · `src/pages/TraeAccountsPage.tsx` | 2116 | 64 / 0 | `useTraeAccountStore` | `useAccountsOverviewFilterState`, `useCallback`, `useEffect`, `useMemo`, `usePagination`, `usePlatformAccountGroups`, `useProviderAccountsPage`, `useRef`, `useState` |

**U · 6 giờ mỗi mã.** Mỗi mục phân cách bằng dấu → là một phiếu theo thứ tự mã, gồm hành vi chính, trạng thái rỗng/lỗi và test tương tác.

- `U7b-01` đến `U7b-03` · `codebuddy` — danh sách và quota → CLI và session → chuyển và phiên.
- `U7b-04` · `codebuddy-cn` — phân vùng CN và đường dẫn client.
- `U7b-05` đến `U7b-10` · `qoder` — nguồn tài khoản → đăng nhập và nhập → nhãn và hạn mức → chuyển IDE → phiên → xóa và phục hồi.
- `U7b-11` · `qoder-cn` — region=cn, cô lập kho và ẩn tính năng thiếu.
- `U7b-12` đến `U7b-16` · `trae` — nguồn và platformId → nhập → token và chuyển → điểm danh → phiên.
- `U7b-17` · `trae-solo` (chung tệp với `trae`) — luồng Solo và cô lập lựa chọn.
- `U7b-18` · `trae-cn` (chung tệp với `trae`) — luồng CN và dữ liệu vùng.
- `U7b-19` · `trae-solo-cn` (chung tệp với `trae`) — luồng Solo CN và dữ liệu vùng.

**X · 6 giờ mỗi phiếu**

- `X7b-01` · Phân vùng cache và sự kiện CN.
- `X7b-02` · Ánh xạ CodeBuddy IDE, CLI và extension.
- `X7b-03` · Khôi phục phiên và đường dẫn Qoder.
- `X7b-04` · Tham số bốn biến thể Trae.
- `X7b-05` · Điểm danh, lịch và thay đổi cấu hình.
- `X7b-06` · Kiểm tra chéo cùng ID khác vùng.

**Kiểm soát lô 7b.** 37 phiếu D, 3 phiếu E trong phụ lục. 7 phiếu Q cho 157 dòng. 4 phiếu G theo §5. Khi một dòng liên quan nhiều lô, chạy lại ca liên quan trước khi đóng lô sau.

### Phiếu lô 7c · 376 giờ

| Trang · tệp React chính | Dòng | IPC gán / trực tiếp | Store | Hook |
|---|---:|---:|---|---|
| `workbuddy` · `src/pages/WorkbuddyAccountsPage.tsx` | 366 | 44 / 0 | `useWorkbuddyAccountStore` | `useEffect`, `useMemo`, `useProviderAccountsPage`, `useState`, `useWorkbuddyProbeAutoRecheck` |
| `workbuddy_ai` · `src/pages/WorkbuddyAiAccountsPage.tsx` | 113 | 14 / 0 | `useWorkbuddyAiAccountStore` | `useEffect`, `useProviderAccountsPage` |
| `zcode` · `src/pages/ZcodeAccountsPage.tsx` | 268 | 29 / 0 | `useZcodeAccountStore` | `useEffect`, `useMemo`, `useProviderAccountsPage`, `useRef`, `useState`, `useTranslation` |
| `t3code` · `src/pages/T3codeAccountsPage.tsx` | 10 | 40 / 0 | — | — |
| `minimaxcode` · `src/pages/MinimaxCodeAccountsPage.tsx` | 151 | 33 / 0 | `useMinimaxCodeAccountStore` | `useMemo`, `useProviderAccountsPage`, `useState` |
| `zed` · `src/pages/ZedAccountsPage.tsx` | 1721 | 51 / 0 | `useZedAccountStore` | `useAccountsOverviewFilterState`, `useCallback`, `useEffect`, `useMemo`, `usePagination`, `usePlatformAccountGroups`, `usePlatformRuntimeSupport`, `useProviderAccountsPage`, `useTranslation` |

**U · 6 giờ mỗi mã.** Mỗi mục phân cách bằng dấu → là một phiếu theo thứ tự mã, gồm hành vi chính, trạng thái rỗng/lỗi và test tương tác.

- `U7c-01` · `workbuddy` — tài khoản và điểm danh.
- `U7c-02` · `workbuddy_ai` — tách tài khoản AI và chuyển.
- `U7c-03` · `zcode` — danh sách và chuyển.
- `U7c-04` · `t3code` — T3codeAccountLinkPage và liên kết nguồn.
- `U7c-05` · `minimaxcode` — tài khoản và điểm danh.
- `U7c-06` đến `U7c-09` · `zed` — nguồn và thêm → quota và gợi ý → chuyển → thùng rác.

**X · 6 giờ mỗi phiếu**

- `X7c-01` · Vòng đời wry cho WorkBuddy.
- `X7c-02` · Hủy đăng nhập và đóng cửa sổ WorkBuddy.
- `X7c-03` · Danh sách, ghi chú và quota WorkBuddy AI.
- `X7c-04` · ZCode OAuth wry và callback trễ.
- `X7c-05` · ZCode phiên và thùng rác.
- `X7c-06` · Liên kết T3 Code và lỗi từng nguồn.
- `X7c-07` · Hạn mức và điểm danh MiniMax Code.
- `X7c-08` · Tách lịch sử điểm danh các nền tảng.
- `X7c-09` · Dọn tài nguyên trình duyệt sau đổi tài khoản.

**Kiểm soát lô 7c.** 38 phiếu D, 4 phiếu E trong phụ lục. 8 phiếu Q cho 179 dòng. 4 phiếu G theo §5. Khi một dòng liên quan nhiều lô, chạy lại ca liên quan trước khi đóng lô sau.


<a id="w8"></a>

## Đợt 8 · Công cụ và trang phụ

**472 giờ · 91 phiếu.** [Lệnh và sự kiện theo module](#ipc8) · [Đối chiếu](docs/gpui-migration/parity/wave-8-tools.md).

### Mục tiêu và đường đi

[Bảng công cụ](docs/gpui-migration/parity/wave-8-tools.md) có 11 trang, 187 lệnh và 12 sự kiện. Dùng SearchBox, Tabs, TextArea, Switch, ModalHost, ToastHost, ProgressHost và bảng ảo. Bổ sung trình xem luồng có vùng đệm giới hạn, lưới terminal, trình tạo QR, đọc QR từ ảnh và thẻ OTP có đồng hồ lá. Terminal, trung tâm thông báo và banner là bề mặt dùng chung, không thêm ID Page.

**Thứ tự** xác nhận runtime Handoff → skills, plugin và jailbreaks → hoạt động, log và dung lượng → kho 2FA và relay → Muse, Qwen và Free Claude → terminal → thông báo, banner và hồi quy nền. Đọc MfaVaultManager thay vì chỉ dựa vào 13 dòng của trang 2FA. Tận dụng `portable-pty` và `modules/in_app_terminal.rs`. Kiểm khả năng sẵn có trước khi xin duyệt `alacritty_terminal`, `totp-rs`, `qrcode` hoặc `rqrr`. Không tạo bộ tính OTP song song nếu đã có trong Rust.

**⚠️** Giữ nguyên byte và ranh giới chuỗi UTF-8 khi chia gói PTY, xử lý ký tự rộng, phím tắt và thay kích thước. Tách luồng Qwen theo ID, kiểm hủy tải và tiếp tục an toàn. Đảm bảo hàng đợi Muse và watchdog Handoff chạy khi ẩn. Xác minh lệnh `muse_browser_*` với chủ tính năng, không tự mở rộng phạm vi WebView. Dùng mã OTP mẫu với đồng hồ giả ngay trước/sau đổi chu kỳ, không log khóa, QR hoặc nội dung clipboard. Kiểm xóa dữ liệu chỉ trong tập đã xác nhận.

**Nghiệm thu bổ sung** đủ 199 dòng và thao tác bổ sung. PowerShell/cmd chạy, đổi kích thước, copy/paste tiếng Việt, thoát và nhả PTY. Log 100.000 dòng có tail và đổi tệp, thử cuộn ≤8,33 ms/khung. Đối chiếu số đoạn và thứ tự Qwen, số tác vụ Muse hoàn tất, không lặp tác vụ sau khi mở lại. CPU thu nhỏ <1% khi dịch vụ bật.

### Phiếu lô 8 · 472 giờ

| Trang · tệp React chính | Dòng | IPC gán / trực tiếp | Store | Hook |
|---|---:|---:|---|---|
| `handoff-mesh` · `src/pages/HandoffMeshPage.tsx` | 1644 | 39 / 2 | `useAppPreloadStore`, `useInAppTerminalStore` | `useCallback`, `useEffect`, `useMemo`, `useRef`, `useState`, `useToastState`, `useTranslation` |
| `skills-plugins` · `src/pages/SkillsPluginsPage.tsx` | 946 | 21 / 9 | `useAppPreloadStore` | `useCallback`, `useEffect`, `useMemo`, `useRef`, `useState` |
| `jailbreaks` · `src/pages/JailbreaksPage.tsx` | 416 | 14 / 2 | `useAppPreloadStore` | `useCallback`, `useEffect`, `useMemo`, `useState` |
| `2fa` · `src/pages/TwoFactorAuthPage.tsx` | 13 | 7 / 0 | — | `useTranslation` |
| `activity-history` · `src/pages/ActivityHistoryPage.tsx` | 434 | 6 / 0 | — | `useCallback`, `useEffect`, `useMemo`, `useParentScroll`, `useRef`, `useState`, `useToastState` |
| `system-logs` · `src/pages/SystemLogsPage.tsx` | 399 | 2 / 0 | — | `useCallback`, `useEffect`, `useMemo`, `useParentScroll`, `useRef`, `useState`, `useToastState` |
| `storage-usage` · `src/pages/StorageUsagePage.tsx` | 225 | 8 / 0 | — | `useCallback`, `useEffect`, `useMemo`, `useRef`, `useState` |
| `muse` · `src/pages/MusePage.tsx` | 599 | 72 / 0 | `useAppPreloadStore`, `usePlatformLayoutStore` | `useCallback`, `useEffect`, `useMemo`, `useState`, `useToastState`, `useTranslation` |
| `qwen` · `src/pages/QwenPage.tsx` | 2723 | 50 / 0 | `useAppPreloadStore`, `usePlatformLayoutStore` | `useCallback`, `useEffect`, `useMemo`, `useRef`, `useState`, `useToastState`, `useTranslation` |
| `free-claude` · `src/pages/FreeClaudePage.tsx` | 1251 | 29 / 5 | `useAppPreloadStore`, `useInAppTerminalStore`, `usePlatformLayoutStore`, `useRemoteConfigStore` | `useCallback`, `useEffect`, `useMemo`, `useState`, `useToastState`, `useTranslation` |
| `api-relay` · `src/pages/ApiKeyFunPage.tsx` | 1050 | 12 / 0 | `useSponsorStore` | `useCallback`, `useEffect`, `useKey`, `useMemo`, `useModalErrorState`, `useRef`, `useState`, `useTranslation` |

**U · 6 giờ mỗi mã.** Mỗi mục phân cách bằng dấu → là một phiếu theo thứ tự mã, gồm hành vi chính, trạng thái rỗng/lỗi và test tương tác.

- `U8-01` đến `U8-04` · `handoff-mesh` — tổng quan và quét → snapshot → tiếp tục phiên → cài đặt và đồng bộ.
- `U8-05` đến `U8-06` · `skills-plugins` — danh mục và tìm → cài, gỡ và lỗi.
- `U8-07` · `jailbreaks` — danh sách và trạng thái theo dữ liệu cũ.
- `U8-08` · `2fa` — mở MfaVaultManager và khóa lại.
- `U8-09` · `activity-history` — lọc và xuất hoạt động.
- `U8-10` · `system-logs` — chọn tệp và xem cuối.
- `U8-11` · `storage-usage` — dung lượng và xem trước dọn.
- `U8-12` đến `U8-13` · `muse` — tổng quan và tài khoản → danh sách công việc.
- `U8-14` đến `U8-19` · `qwen` — máy và engine → tải mô hình → máy chủ cục bộ → hội thoại → dự án và bộ nhớ → kỹ năng và benchmark.
- `U8-20` đến `U8-22` · `free-claude` — trạng thái và quét → cấu hình → thao tác và phản hồi lỗi.
- `U8-23` đến `U8-25` · `api-relay` — API Key Fun và trạng thái → chọn nguồn → lỗi và lưu tùy chọn.

**X · 6 giờ mỗi phiếu**

- `X8-01` · Xác nhận nguồn trạng thái Handoff thay cho tên thiếu.
- `X8-02` · Rà xoay khóa, khôi phục và dữ liệu giả MFA.
- `X8-03` · OTP và mốc thời gian.
- `X8-04` · Tạo QR, đọc ảnh mẫu và xử lý lỗi sau khi duyệt thư viện.
- `X8-05` · Phiên PTY và hủy.
- `X8-06` · Mô hình ô terminal và ký tự rộng.
- `X8-07` · Vẽ, chọn và cuộn terminal.
- `X8-08` · Bàn phím, IME, clipboard và resize.
- `X8-09` · Bộ đệm log, tail và đổi tệp.
- `X8-10` · Dọn dữ liệu có xem trước và kiểm tra phạm vi.
- `X8-11` · Hàng đợi Muse và khôi phục tác vụ.
- `X8-12` · Nhân viên, tệp và snapshot Muse.
- `X8-13` · Tích hợp Muse Studio và sự kiện.
- `X8-14` · Đánh giá nhu cầu trình duyệt Muse trước khi chốt giải pháp.
- `X8-15` · Qwen truyền dần, dừng và hủy.
- `X8-16` · Qwen tải lỗi và khởi động lại.
- `X8-17` · Kho khóa API relay và quyền xem.
- `X8-18` · Tin, banner, đánh dấu đã đọc và liên kết.
- `X8-19` · Kiểm tra watchdog Handoff và chi phí quét CLI.

**Kiểm soát lô 8.** 29 phiếu D, 6 phiếu E trong phụ lục. 8 phiếu Q cho 199 dòng. 4 phiếu G theo §5. Khi một dòng liên quan nhiều lô, chạy lại ca liên quan trước khi đóng lô sau.


<a id="w9"></a>

## Đợt 9 · Tích hợp hệ thống và cập nhật

**249 giờ · 86 phiếu.** [Lệnh và sự kiện theo module](#ipc9) · [Đối chiếu](docs/gpui-migration/parity/wave-9-system.md).

### Mục tiêu và đường đi

[Tích hợp hệ thống](docs/gpui-migration/parity/wave-9-system.md) không có trang riêng trong `pages.json`. Kiểm lại App, Settings, hộp cập nhật, thanh tiêu đề, menu và khay. 112 dòng gồm 3 lệnh + 3 sự kiện hệ thống có nhãn, còn **77 lệnh + 29 sự kiện chưa phân trang**. Đây là trách nhiệm đối soát cuối, không mặc định mọi mục thuộc updater. Dùng Button, Switch, ModalHost, ToastHost, ProgressHost, bổ sung hộp phiên bản, tải lại, phục hồi và đầu nối hệ điều hành.

**Thứ tự** phân loại từng dòng unknown theo khai báo, nơi gọi trực tiếp/suy ra, cfg, emit/listen. Ví dụ đưa khôi phục thùng rác về chủ tài khoản, `wakeup_run_enabled_tasks` về lịch, `tray:navigate` về router và `cli_deep_scan_machine` về quét CLI. Hoàn thành tên còn mở ở Đợt 4–8 trước khi chốt. Sau đó tách kiểm phiên bản → tải → xác thực → áp dụng khi khởi động lại → phục hồi. Dùng `online_updater.rs` và `minisign-verify` đã có. Nối thông báo GPUI hoặc `notify-rust`, Run key tương thích, PathPromptOptions, clipboard và opener.

**⚠️** Không thay binary trước khi xác minh chữ ký. Kiểm mạng ngắt, gói sai, hủy, ổ đầy, chạy lại sau lỗi và khôi phục gateway. Callback hệ điều hành chỉ gửi sự kiện về foreground, không tạo hai chủ đăng ký deep link/autostart. Kiểm đường dẫn có dấu, Esc chọn tệp, quyền bị từ chối, khay khi X đang hỏi và thông báo tới đúng cửa sổ.

**Nghiệm thu bổ sung** máy thử cập nhật N → N+1 và lùi được về N, bản lỗi giữ nguyên executable và dữ liệu. Bật/tắt autostart qua hai bản không tạo mục trùng. Đủ 112 dòng với quyết định có bằng chứng cho mọi mục unknown. Tải và xác minh chạy nền, di chuyển cửa sổ ≤8,33 ms/khung trong lúc tải, khởi động nguội bình thường ≤400 ms.

### Phiếu lô 9 · 249 giờ

**X · 6 giờ mỗi phiếu**

- `X9-01` · Đối chiếu 77 lệnh chưa phân trang theo điểm gọi.
- `X9-02` · Rà 29 sự kiện chưa phân trang và tên một phía.
- `X9-03` · Xác minh hai lệnh local access và chốt phần không dùng.
- `X9-04` · Nguồn bản cập nhật và kiểm phiên bản.
- `X9-05` · Tải tạm, tiến độ và hủy.
- `X9-06` · Xác thực chữ ký và gói lỗi.
- `X9-07` · Thay khi khởi động lại và quay lui.
- `X9-08` · Giữ gateway khi cập nhật thất bại.
- `X9-09` · Thông báo hệ điều hành và hành động.
- `X9-10` · Đăng ký tự khởi động tương thích.
- `X9-11` · Hộp chọn đường dẫn, hủy và Unicode.
- `X9-12` · Clipboard, opener và lỗi quyền.
- `X9-13` · Khay, X và luồng chuyển tiếp.
- `X9-14` · Kiểm thử phục hồi sau cập nhật gián đoạn.

**Kiểm soát lô 9.** 37 phiếu D, 26 phiếu E trong phụ lục. 5 phiếu Q cho 112 dòng. 4 phiếu G theo §5. Khi một dòng liên quan nhiều lô, chạy lại ca liên quan trước khi đóng lô sau.


<a id="w10"></a>

## Đợt 10 · Nghiệm thu và chuyển giao

**512 giờ · 99 phiếu.** [Trang nguồn](#w4) · [Danh mục hợp đồng dùng lại](#ipc).

### Mục tiêu, phụ thuộc và khối lượng

Chỉ mở sau cổng 9 và không còn dòng parity chưa có kết luận. **0 trang, 0 lệnh và 0 sự kiện mới**. Dùng lại bảng trang Đợt 4–8 (48 ID, 43 tệp, 58.773 dòng chính, store và hook theo từng hàng) cùng toàn bộ phụ lục D/E của Đợt 4–9 (1.383 tên lệnh, 116 sự kiện). Không tách `*_impl` lần hai. Rà chữ ký và hợp đồng theo từng module, chạy lại 2.035 mục hiện có. Dùng ModalHost, ProgressHost, ToastHost, màn hình About và phục hồi Đợt 9. Cần chỉ báo kênh, cảnh báo chuyển phiên và đường về bản cũ rõ ràng nếu còn đóng gói song song.

**Trình tự quyết định.** X10-01 đến 04 và Q chạy trên bản ứng viên đã đóng băng. X10-05 đến 08 dùng `AMDPIT_BUILD_CHANNEL=test` trong **ít nhất 7 ngày**. Ghi phiên bản, lỗi theo mức độ, crash, mất dữ liệu, tài nguyên, lần cập nhật và phản hồi theo ngày. Phát hiện lỗi chặn thì dừng, mở phiếu sửa riêng và kiểm lại phần bị ảnh hưởng. Chỉ sau khi người dùng đồng ý mới diễn tập và chuyển mặc định ở X10-09 đến 13. Giữ Tauri trong backup, chỉ hứa `--legacy-ui` nếu đã đóng gói và thử thật. Tránh chạy hai UI đồng thời trên cùng kho.

**⚠️** Trước chuyển, khóa ghi, so lại bảy giá trị giao diện, lưu bản mới nhất và kiểm khôi phục. Không nhập đè từ hồ sơ cũ sau khi Native đã ghi dữ liệu mới. Kiểm một chủ duy nhất cho mutex, liên kết sâu, autostart, cập nhật và khay. Nếu lỗi, chặn mở thêm, thoát và nhả khóa, thử dữ liệu mới trên bản sao với app cũ rồi lùi binary và đăng ký hệ thống theo biên bản. Không tự thay dữ liệu người dùng.

**Nghiệm thu** bằng chứng 100% theo sáu bảng, không còn P0/P1 hoặc lỗi dữ liệu chưa xử lý. E2E §5, soak ≥2 giờ, chạy thử gói có tên `AMD+.exe`, một lần khởi động lạnh và một lần phục hồi từ khay cho mỗi cấu hình đóng cửa sổ. So khớp trước/sau trong `docs/perf/<ngày>-gpui-final.md`, ngưỡng ≤400 ms, ≤120 MB, <1% idle, ẩn gần 0%, khung ≤8,33 ms. Không gỡ React trong đợt này.

### Phiếu lô 10 · 512 giờ

**X · 6 giờ mỗi phiếu**

- `X10-01` · Đóng băng danh mục và đối chiếu thay đổi sau kiểm kê.
- `X10-02` · Đối chiếu lần cuối khóa UI và xử lý xung đột.
- `X10-03` · So JSON, SQLite và phiên bản dữ liệu.
- `X10-04` · Tổng hợp hiệu năng và báo cáo cuối.
- `X10-05` · Dựng gói kênh test và xác nhận bản lùi.
- `X10-06` · Mở beta và kiểm tra số liệu ngày đầu.
- `X10-07` · Phân loại lỗi giữa tuần beta.
- `X10-08` · Tổng kết sau ít nhất 7 ngày và xin phép chuyển.
- `X10-09` · Diễn tập đổi binary và đường dẫn.
- `X10-10` · Chuyển quyền single-instance và deep link.
- `X10-11` · Chuyển autostart, updater và kiểm tra khởi động.
- `X10-12` · Diễn tập lùi về Tauri trên bản sao.
- `X10-13` · Kiểm thử sau đổi và quyết định giữ hoặc lùi.

**Kiểm soát lô 10.** 82 phiếu Q cho một lượt kiểm tra cuối. 4 phiếu G theo §5. Ghi bản dựng, OS, bộ dữ liệu và đường lùi trong biên bản.


<a id="w11"></a>

## Đợt 11 · Dọn dẹp và đa nền tảng

**1410 giờ · 276 phiếu.** [Trang nguồn](#w4) · [Danh mục hợp đồng dùng lại](#ipc).

### Mục tiêu, phụ thuộc và khối lượng

Sau khi bản Windows mới ổn định, có quyết định kết thúc thời hạn quay lui và backup đã thử phục hồi. **0 Page, 0 tên IPC hay sự kiện mới theo kiểm kê**. Kiểm lại 48 ID trong bảng trang 4–8, 1.383 hợp đồng D và 116 hợp đồng E theo module ở phụ lục. Không xóa phần nghiệp vụ `*_impl` còn dùng khi bỏ wrapper Tauri. Dùng lại toàn bộ component Đợt 3–9. Bổ sung lớp menu bar/Dock, phím tắt theo OS, hộp tệp và hành vi cửa sổ theo nền tảng khi chưa có tương đương.

**Ba lần nghiệm thu riêng.** Windows kiểm gói sạch trước và sau gỡ. macOS kiểm Metal, menu thay `macos_native_menu*.rs`, khay, Command, IME, ký, thông báo và updater. Linux kiểm wgpu trên X11 và Wayland, focus, scale, khay, portal và tự mở. Chạy Q riêng trên từng hệ, lặp ca cửa sổ và nhập liệu trên cả hai phiên Linux. Mỗi hệ có backup, test và G riêng, lưu cấu hình máy. Nếu thiếu máy hoặc chữ ký, giữ trạng thái chờ, không dùng kết quả Windows thay bằng chứng.

**⚠️** Rà đồ thị phụ thuộc và duyệt từng nhóm trước khi gỡ. Chuyển locale, asset, giấy phép và kiểm thử so sánh ra khỏi đường dẫn định xóa. Chỉ khi không còn tham chiếu mới bỏ frontend React, Vite, Tailwind, deps UI trong `package.json`, `build_frontend.rs`, Tauri/plugin thừa, `native_surface.rs` và `crates/amdpit-native`. Giữ `wry` cho luồng web được duyệt, `tao`/muda nếu cần, script tiêm, công cụ ngoài UI và `scripts/prune-cargo-target.cjs`. Cập nhật `build.bat`, `build_test.bat` và tài liệu theo phiếu tương lai. Không xóa công cụ Node còn phục vụ build.

**Nghiệm thu** build sạch, cài mới và nâng từ bản cũ, chạy lại OAuth, thẻ nổi, terminal, khay, nhập liệu, cập nhật, lùi phiên bản và toàn bộ parity trên từng hệ. Không còn WebView UI chính, không sót tiến trình web sau đóng. So khung ≤8,33 ms, CPU idle <1%, RAM ≤120 MB và khởi động ≤400 ms trên từng máy. Dùng công cụ đo tương đương trên macOS/Linux, ghi sai khác cách tính RAM. Nếu chức năng/hiệu năng lùi, khôi phục gói theo hệ từ mốc đã kiểm tra.

### Phiếu lô 11 · 1410 giờ

**X · 6 giờ mỗi phiếu**

- `X11-01` · Chốt danh sách phụ thuộc còn dùng và thời hạn giữ bản lùi.
- `X11-02` · Lưu tài nguyên dùng chung, locale, icon và giấy phép.
- `X11-03` · Tách build frontend khỏi quy trình đóng gói.
- `X11-04` · Loại phụ thuộc UI React, Vite và Tailwind sau duyệt.
- `X11-05` · Rà lệnh và lớp bọc Tauri còn được gọi.
- `X11-06` · Loại plugin Tauri đã thay thế.
- `X11-07` · Gỡ đường IPC thẻ cũ và amdpit-native sau duyệt.
- `X11-08` · Cập nhật hai script build, kiểm tra prune và bản sạch.
- `X11-09` · macOS dựng gói, Metal và font.
- `X11-10` · macOS menu bar, Dock và tray.
- `X11-11` · macOS liên kết, thông báo, tự mở và quyền.
- `X11-12` · macOS ký, cập nhật và quay lui.
- `X11-13` · Linux dựng gói và wgpu.
- `X11-14` · X11 cửa sổ, khay và DPI.
- `X11-15` · Wayland cửa sổ, khay và DPI.
- `X11-16` · Linux hộp tệp, chuyển tiếp, IME và clipboard.
- `X11-17` · Linux cập nhật và khôi phục.
- `X11-18` · Kiểm lại gói Windows và lập biên bản bàn giao.

**Kiểm soát lô 11.** 246 phiếu Q cho ba lượt kiểm tra theo hệ điều hành. 12 phiếu G theo §5. Ghi bản dựng, OS, bộ dữ liệu và đường lùi trong biên bản.

<a id="ipc"></a>

## Phụ lục · Danh mục phiếu backend và sự kiện

Nguồn [SUMMARY](docs/gpui-migration/inventory/SUMMARY.md), [pages](docs/gpui-migration/inventory/pages.json), [commands](docs/gpui-migration/inventory/commands.json), [events](docs/gpui-migration/inventory/events.json), [khóa](docs/gpui-migration/inventory/storage-keys.json), [i18n](docs/gpui-migration/inventory/i18n-keys.json) và [icon](docs/gpui-migration/inventory/icons.json). Trang và số dòng là ảnh chụp Đợt 0. IPC gán là commandCount, trực tiếp là directCommandCount trong đúng tệp chính. Dấu — chỉ mảng rỗng ở tệp đó. Lệnh trang dùng chung nên không cộng số theo trang. 1.169 tên invoke trực tiếp khác với 1.149 của mẫu hẹp. Tương tự có 110 tên phát từ Rust và 102 tên nghe, hợp là 116.

Mỗi dòng D/E mới là một phiếu. # là số dòng logic trong bảng parity của đợt, số sau dấu × là giờ cho mục đó. Tên tệp Rust tương đối với `src-tauri/src/`. Dấu † cần xác minh đăng ký trước khi tách. Lệnh chưa có caller phải kiểm cả nơi gọi suy ra, không tự mở API. Dòng dùng lại trỏ đến mã đã tách ở lô trước, không cộng giờ lần hai. Nguồn E là tệp phát đầu tiên, nếu thiếu dùng tệp nghe đầu tiên. Hai số P/N là số vị trí phát/nghe trong inventory, cần tra **tất cả** vị trí theo tên. Ghi rõ lý do nếu chỉ có một phía.

Quy tắc gán theo danh sách từng bảng, gồm cả thẻ nổi ở 4, thông báo/terminal ở 8 và phần chưa phân loại ở 9. Trong cùng đợt, lấy lô đầu có trang liên quan. Ưu tiên Local Access ở 6b, proxy, Pelican, Team và quét proxy ở 6c. Những mục dùng sớm hơn được tách hợp đồng trước theo §4. Các ca UI #294–560 của Đợt 4 có thêm lệnh và sự kiện dùng chung ngoài nhãn gốc, tra tên xuyên đợt trước khi đánh dấu xong.

<a id="ipc4"></a>

### Đợt 4 · 278 lệnh và 15 sự kiện · [về kế hoạch](#w4)

#### 4 · Tách hàm và kiểm tra đăng ký

| Mã | Module | Giờ | # và lệnh tương ứng |
|---|---|---:|---|
| `D4-001` | `commands/account_cli_launch.rs` | 3 | #18 `antigravity_cli_launch_command` ×0,5 · #155 `launch_antigravity_cli` ×0,5 · #246 `switch_antigravity_cli` ×2 |
| `D4-002` | `commands/account.rs` | 5 | #1 `add_account` ×0,5 · #21 `antigravity_launch_current` ×0,5 · #35 `clear_antigravity_switch_history` ×2 · #56 `create_pending_oauth_account` ×2 |
| `D4-003` | `commands/account.rs` | 6 | #61 `delete_account` ×2 · #62 `delete_accounts` ×2 · #83 `fetch_account_note_mail_url` ×0,5 · #84 `fetch_account_quota` ×0,5 · #103 `get_antigravity_quota_capsule_sync_status` ×0,5 · #120 `get_current_account` ×0,5 |
| `D4-004` | `commands/account.rs` | 6 | #156 `list_accounts` ×0,5 · #162 `load_account_group_snapshot` ×0,5 · #163 `load_antigravity_switch_history` ×2 · #184 `refresh_all_quotas` ×1 · #193 `reorder_accounts` ×0,5 · #204 `save_account_groups` ×0,5 · #216 `save_platform_account_groups` ×0,5 · #224 `seed_account_groups` ×0,5 |
| `D4-005` | `commands/account.rs` | 6 | #228 `set_current_account` ×1 · #239 `start_antigravity_batch_delete` ×0,5 · #244 `switch_account` ×2 · #245 `switch_antigravity_account_from_dialog` ×2 · #249 `sync_antigravity_standalone_acp` ×0,5 |
| `D4-006` | `commands/account.rs` | 3,5 | #251 `sync_current_from_client` ×1 · #252 `sync_from_extension` ×1 · #255 `update_account_note` ×0,5 · #256 `update_account_notes` ×0,5 · #257 `update_account_tags` ×0,5 |
| `D4-007` | `commands/announcement.rs` | 3,5 | #7 `announcement_force_refresh` ×0,5 · #8 `announcement_force_refresh_sponsor_module` ×0,5 · #9 `announcement_get_sponsor_module` ×0,5 · #10 `announcement_get_state` ×0,5 · #11 `announcement_mark_all_as_read` ×0,5 · #12 `announcement_mark_as_read` ×0,5 · #13 `announcement_sync_sponsor_routes` ×0,5 |
| `D4-008` | `commands/antigravity_cli_install.rs` | 6 | #14 `antigravity_cli_install_cancel` ×2 · #15 `antigravity_cli_install_estimate` ×2 · #16 `antigravity_cli_install_start` ×2 |
| `D4-009` | `commands/antigravity_cli_install.rs` | 4 | #17 `antigravity_cli_install_status` ×2 · #19 `antigravity_cli_uninstall` ×2 |
| `D4-010` | `commands/antigravity_proxy.rs` | 3 | #22 `antigravity_proxy_bind` ×0,5 · #23 `antigravity_proxy_bind_direct` ×0,5 · #24 `antigravity_proxy_clear` ×0,5 · #25 `antigravity_proxy_get` ×0,5 · #26 `antigravity_proxy_list` ×0,5 · #27 `antigravity_proxy_set_mode` ×0,5 |
| `D4-011` | `commands/antigravity_token_usage.rs` | 0,5 | #20 `antigravity_get_byok_token_usage` ×0,5 |
| `D4-012` | `commands/antigravity_ui_upgrade.rs` | 1 | #28 `antigravity_ui_get_state` ×0,5 · #78 `discord_presence_get_status` ×0,5 |
| `D4-013` | `commands/cli_launch_path.rs` | 1 | #134 `get_platform_launch_path` ×0,5 · #223 `scan_platform_launch_paths` ×0,5 |
| `D4-014` | `commands/codex_account_commands.rs` | 5,5 | #2 `add_codex_account_from_grok` ×0,5 · #3 `add_codex_account_from_workbuddy` ×0,5 · #4 `add_codex_account_from_zcode` ×0,5 · #5 `add_codex_account_with_api_key` ×0,5 · #6 `add_codex_account_with_token` ×0,5 · #32 `cancel_codex_batch_import` ×0,5 · #36 `clear_codex_batch_delete` ×0,5 · #38 `close_codex_oauth_port` ×2 |
| `D4-015` | `commands/codex_account_commands.rs` | 6 | #41 `codex_oauth_device_auth_start` ×2 · #42 `codex_oauth_login_cancel` ×2 · #43 `codex_oauth_login_completed` ×2 |
| `D4-016` | `commands/codex_account_commands.rs` | 6 | #44 `codex_oauth_login_start` ×2 · #45 `codex_oauth_open_browser` ×2 · #46 `codex_oauth_open_incognito_browser` ×2 |
| `D4-017` | `commands/codex_account_commands.rs` | 5,5 | #47 `codex_oauth_open_incognito_window` ×2 · #48 `codex_oauth_submit_callback_url` ×2 · #51 `confirm_codex_batch_import` ×1 · #53 `create_codex_workbuddy_delegate_profile` ×0,5 |
| `D4-018` | `commands/codex_account_commands.rs` | 6 | #55 `create_pending_codex_oauth_account` ×2 · #63 `delete_codex_account` ×2 · #64 `delete_codex_accounts` ×2 |
| `D4-019` | `commands/codex_account_commands.rs` | 6 | #81 `export_codex_accounts` ×2 · #82 `export_codex_model_config` ×2 · #86 `fetch_codex_account_note_mail_url` ×0,5 · #88 `force_refresh_codex_tokens` ×0,5 · #105 `get_codex_api_service_app_speed_config` ×0,5 · #106 `get_codex_app_speed_config` ×0,5 |
| `D4-020` | `commands/codex_account_commands.rs` | 6 | #107 `get_codex_base_catalog_source` ×0,5 · #108 `get_codex_batch_delete` ×0,5 · #109 `get_codex_batch_import_preview` ×2 · #110 `get_codex_config_toml_path` ×0,5 · #111 `get_codex_model_instructions` ×0,5 · #112 `get_codex_model_reasoning_efforts` ×0,5 · #113 `get_codex_profile_lifetime_tokens` ×0,5 · #114 `get_codex_quick_config` ×0,5 · #116 `get_codex_reset_credits` ×0,5 |
| `D4-021` | `commands/codex_account_commands.rs` | 6 | #117 `get_codex_storage_paths` ×0,5 · #118 `get_codex_subagent_defaults` ×0,5 · #119 `get_codex_workbuddy_delegate_catalog` ×0,5 · #121 `get_current_codex_account` ×0,5 · #143 `import_codex_access_token_account` ×2 · #144 `import_codex_from_files` ×2 |
| `D4-022` | `commands/codex_account_commands.rs` | 6 | #145 `import_codex_from_json` ×2 · #146 `import_codex_from_local` ×2 · #147 `import_codex_model_config` ×2 |
| `D4-023` | `commands/codex_account_commands.rs` | 6 | #153 `is_codex_oauth_port_in_use` ×2 · #157 `list_codex_accounts` ×0,5 · #158 `list_codex_workbuddy_delegate_profiles` ×0,5 · #169 `open_codex_config_toml` ×1 · #174 `pause_codex_batch_delete` ×0,5 · #176 `preview_codex_model_config_import` ×0,5 · #182 `refresh_all_codex_quotas` ×1 |
| `D4-024` | `commands/codex_account_commands.rs` | 5,5 | #185 `refresh_codex_account_profile` ×0,5 · #186 `refresh_codex_quota` ×1 · #187 `refresh_codex_quotas_batch` ×1 · #188 `refresh_codex_subscription_info` ×1 · #197 `restore_codex_active_takeover_if_enabled` ×2 |
| `D4-025` | `commands/codex_account_commands.rs` | 6 | #198 `restore_codex_workbuddy_delegate_profile` ×2 · #201 `resume_codex_batch_delete` ×0,5 · #202 `resume_codex_batch_import` ×1 · #203 `retry_failed_codex_batch_delete` ×0,5 · #206 `save_codex_api_service_app_speed` ×0,5 · #207 `save_codex_app_speed` ×0,5 · #208 `save_codex_context_management` ×0,5 · #209 `save_codex_model_catalog` ×0,5 |
| `D4-026` | `commands/codex_account_commands.rs` | 6 | #211 `save_codex_quick_config` ×0,5 · #226 `set_codex_model_instructions` ×0,5 · #227 `set_codex_subagent_defaults` ×0,5 · #240 `start_codex_batch_delete` ×0,5 · #241 `start_codex_batch_import_from_files` ×2 · #250 `sync_codex_api_key_provider_accounts` ×0,5 · #258 `update_codex_account_api_model_mappings` ×0,5 · #259 `update_codex_account_app_speed` ×0,5 · #260 `update_codex_account_egress_proxy` ×0,5 |
| `D4-027` | `commands/codex_account_commands.rs` | 4,5 | #261 `update_codex_account_instance_access` ×0,5 · #262 `update_codex_account_name` ×0,5 · #263 `update_codex_account_note` ×0,5 · #264 `update_codex_account_tags` ×0,5 · #265 `update_codex_api_key_bound_oauth_account` ×2 · #266 `update_codex_api_key_credentials` ×0,5 |
| `D4-028` | `commands/codex_model_provider_commands.rs` | 2,5 | #39 `codex_discover_remote_service` ×0,5 · #40 `codex_list_model_provider_models` ×0,5 · #49 `codex_query_model_provider_usage` ×0,5 · #205 `save_codex_account_groups` ×0,5 · #210 `save_codex_model_providers` ×0,5 |
| `D4-029` | `commands/codex_path_recovery_commands.rs` | 2 | #247 `switch_codex_account` ×2 |
| `D4-030` | `commands/codex_recycle_bin_commands.rs` | 2,5 | #65 `delete_codex_recycled_account` ×2 · #79 `empty_codex_recycle_bin` ×0,5 |
| `D4-031` | `commands/codex_reset_automation_commands.rs` | 1 | #52 `consume_codex_reset_credit` ×0,5 · #115 `get_codex_reset_credit_confirmation` ×0,5 |
| `D4-032` | `commands/data_transfer.rs` | 2,5 | #57 `data_transfer_apply_user_config` ×1 · #58 `data_transfer_get_instance_store` ×0,5 · #59 `data_transfer_get_user_config` ×0,5 · #60 `data_transfer_replace_instance_store` ×0,5 |
| `D4-033` | `commands/desktop_cli.rs` | 3 | #71 `desktop_cli_export_skill` ×2 · #72 `desktop_cli_mcp_config` ×0,5 · #73 `desktop_cli_status` ×0,5 |
| `D4-034` | `commands/free_claude.rs` | 0,5 | #89 `free_claude_get_status` ×0,5 |
| `D4-035` | `commands/gemini_desktop_accounts.rs` | 6 | #66 `delete_gemini_desktop_account` ×2 · #67 `delete_gemini_desktop_accounts` ×2 · #68 `delete_gemini_desktop_recycled_accounts` ×2 |
| `D4-036` | `commands/gemini_desktop_accounts.rs` | 6 | #92 `gemini_desktop_oauth_cancel` ×2 · #93 `gemini_desktop_oauth_complete` ×2 · #94 `gemini_desktop_oauth_peek` ×2 |
| `D4-037` | `commands/gemini_desktop_accounts.rs` | 6 | #95 `gemini_desktop_oauth_start` ×2 · #96 `gemini_desktop_oauth_submit_callback` ×2 · #99 `gemini_desktop_windows_login_cancel`† ×2 |
| `D4-038` | `commands/gemini_desktop_accounts.rs` | 6 | #100 `gemini_desktop_windows_login_complete`† ×2 · #101 `gemini_desktop_windows_login_start`† ×2 · #122 `get_current_gemini_desktop_account_id` ×0,5 · #128 `get_gemini_desktop_account_note` ×0,5 · #159 `list_gemini_desktop_accounts` ×0,5 · #160 `list_gemini_desktop_recycled_accounts` ×0,5 |
| `D4-039` | `commands/gemini_desktop_accounts.rs` | 6 | #183 `refresh_all_gemini_desktop_accounts` ×1 · #189 `refresh_gemini_desktop_account` ×1 · #199 `restore_gemini_desktop_recycled_account` ×2 · #268 `update_gemini_desktop_account_note` ×1 · #269 `update_gemini_desktop_account_tags` ×1 |
| `D4-040` | `commands/gemini_desktop.rs` | 5,5 | #90 `gemini_desktop_client_info` ×0,5 · #91 `gemini_desktop_launch` ×0,5 · #97 `gemini_desktop_open_account_picker`† ×2 · #98 `gemini_desktop_status` ×0,5 · #248 `switch_gemini_desktop_account` ×2 |
| `D4-041` | `commands/grok.rs` | 1 | #138 `grok_get_cli_status` ×0,5 · #139 `grok_update_cli_runtime_config` ×0,5 |
| `D4-042` | `commands/group.rs` | 5,5 | #69 `delete_group` ×2 · #130 `get_group_settings` ×0,5 · #192 `remove_model_group` ×1 · #214 `save_group_settings` ×1 · #234 `set_group_name` ×1 |
| `D4-043` | `commands/group.rs` | 2 | #235 `set_model_group` ×1 · #270 `update_group_order` ×1 |
| `D4-044` | `commands/handoff_mesh.rs` | 0,5 | #140 `handoff_get_dashboard_state` ×0,5 |
| `D4-045` | `commands/import.rs` | 6 | #80 `export_accounts` ×2 · #148 `import_from_files` ×2 · #149 `import_from_json` ×2 |
| `D4-046` | `commands/import.rs` | 4 | #150 `import_from_local` ×2 · #151 `import_from_old_tools` ×2 |
| `D4-047` | `commands/in_app_terminal.rs` | 0,5 | #37 `cli_get_deep_scan_state` ×0,5 |
| `D4-048` | `commands/jailbreaks.rs` | 0,5 | #154 `jailbreaks_list` ×0,5 |
| `D4-049` | `commands/muse.rs` | 0,5 | #168 `muse_get_dashboard_state` ×0,5 |
| `D4-050` | `commands/oauth.rs` | 6 | #33 `cancel_oauth_login` ×2 · #50 `complete_oauth_login` ×2 · #175 `prepare_oauth_url` ×2 |
| `D4-051` | `commands/oauth.rs` | 4 | #242 `start_oauth_login` ×2 · #243 `submit_oauth_callback_url` ×2 |
| `D4-052` | `commands/qwen.rs` | 0,5 | #178 `qwen_get_dashboard_state` ×0,5 |
| `D4-053` | `commands/remote_config.rs` | 1 | #190 `remote_config_force_refresh` ×0,5 · #191 `remote_config_get_state` ×0,5 |
| `D4-054` | `commands/skills_plugins.rs` | 0,5 | #238 `skills_plugins_get_state` ×0,5 |
| `D4-055` | `commands/system_app_commands.rs` | 6 | #74 `detect_app_path` ×0,5 · #102 `get_antigravity_installed_version_info` ×2 · #126 `get_floating_card_context` ×0,5 · #127 `get_floating_card_native_gpui_enabled` ×0,5 · #131 `get_local_timezone` ×0,5 · #141 `hide_current_floating_card_window` ×1 · #142 `hide_floating_card_window` ×1 |
| `D4-056` | `commands/system_app_commands.rs` | 5,5 | #165 `load_user_memory` ×0,5 · #166 `mark_user_memory_dismissed` ×0,5 · #171 `open_folder` ×0,5 · #177 `push_native_floating_card_snapshot` ×0,5 · #194 `reset_app_data` ×2 · #196 `resize_current_floating_card_window` ×1 · #213 `save_floating_card_position` ×0,5 |
| `D4-057` | `commands/system_app_commands.rs` | 6 | #218 `save_tray_platform_layout` ×1 · #219 `save_user_memory_list` ×0,5 · #221 `scan_app_launch_targets` ×0,5 · #225 `set_app_path` ×0,5 · #229 `set_current_floating_card_window_always_on_top` ×1 · #231 `set_floating_card_always_on_top` ×1 · #232 `set_floating_card_confirm_on_close` ×0,5 · #233 `set_floating_card_native_gpui_enabled` ×1 |
| `D4-058` | `commands/system_app_commands.rs` | 3 | #236 `show_floating_card_window` ×1 · #237 `show_instance_floating_card_window` ×1 · #267 `update_floating_card_appearance` ×1 |
| `D4-059` | `commands/system_backup_webdav.rs` | 6 | #70 `delete_webdav_backup_file` ×2 · #123 `get_data_directory_settings` ×0,5 · #125 `get_downloads_dir` ×0,5 · #137 `get_webdav_sync_settings` ×0,5 · #161 `list_webdav_backup_files` ×0,5 · #170 `open_data_folder` ×0,5 · #181 `read_webdav_backup_file` ×0,5 · #217 `save_text_file` ×0,5 · #220 `save_webdav_sync_settings` ×0,5 |
| `D4-060` | `commands/system_backup_webdav.rs` | 1,5 | #230 `set_data_directory` ×0,5 · #253 `test_webdav_sync_connection` ×0,5 · #272 `upload_auto_backup_to_webdav` ×0,5 |
| `D4-061` | `commands/system_mfa_recovery.rs` | 2 | #87 `find_mfa_recovery_records` ×2 |
| `D4-062` | `commands/system_mfa_vault.rs` | 6 | #34 `change_mfa_vault` ×2 · #54 `create_mfa_recovery_checkpoint` ×2 · #152 `import_mfa_vault_batch` ×2 |
| `D4-063` | `commands/system_mfa_vault.rs` | 5 | #179 `read_legacy_webkit_vault` ×1 · #180 `read_mfa_vault` ×2 · #200 `restore_mfa_recovery_checkpoint` ×2 |
| `D4-064` | `commands/system_network_general.rs` | 6 | #75 `diagnostics_capture_event` ×0,5 · #76 `diagnostics_frontend_ready` ×0,5 · #77 `diagnostics_frontend_stage` ×0,5 · #104 `get_available_terminals` ×2 · #124 `get_diagnostics_config` ×0,5 · #129 `get_general_config` ×1 · #132 `get_network_config` ×0,5 · #133 `get_perf_stats` ×0,5 |
| `D4-065` | `commands/system_network_general.rs` | 3,5 | #172 `patch_general_config` ×1 · #195 `reset_perf_stats` ×0,5 · #212 `save_diagnostics_config` ×0,5 · #215 `save_network_config` ×0,5 · #222 `scan_auto_local_import` ×1 |
| `D4-066` | `commands/system.rs` | 2 | #164 `load_ui_preferences` ×0,5 · #167 `migrate_ui_preference_values` ×0,5 · #271 `update_ui_preference` ×1 |
| `D4-067` | `commands/update.rs` | 1,5 | #135 `get_release_history` ×0,5 · #136 `get_update_settings` ×0,5 · #173 `patch_update_settings` ×0,5 |
| `D4-068` | `commands/wakeup.rs` | 5 | #85 `fetch_available_models` ×0,5 · #254 `trigger_wakeup` ×0,5 · #273 `wakeup_ensure_runtime_ready` ×0,5 · #274 `wakeup_get_default_transport_mode` ×0,5 · #275 `wakeup_initialize_state` ×1 · #276 `wakeup_load_state` ×0,5 · #277 `wakeup_sync_state` ×1 · #278 `wakeup_verification_load_history` ×0,5 |
| `D4-069` | `modules/authorization_browser.rs` | 2 | #29 `authorization_list_browsers` ×0,5 · #30 `authorization_open_link` ×1 · #31 `authorization_validate_browser` ×0,5 |

#### 4 · Chuyển điểm phát và nghe

| Mã | Module hoặc nơi nghe | Giờ | # và sự kiện · P/N |
|---|---|---:|---|
| `E4-001` | `commands/account_auto_refresh.rs` | 2 | #279 `accounts:changed` ×2 (13/9) |
| `E4-002` | `commands/system_app_commands.rs` | 2 | #287 `floating-card:appearance-changed` ×2 (2/1) |
| `E4-003` | `commands/system_backup_webdav.rs` | 2 | #285 `backup-directory-migration-progress` ×2 (1/1) |
| `E4-004` | `modules/antigravity_composer_status.rs` | 1 | #284 `antigravity:quota-capsule-sync-changed` ×1 (1/1) |
| `E4-005` | `modules/antigravity_ui_upgrade.rs` | 2 | #283 `antigravity-ui-state-changed` ×2 (1/2) |
| `E4-006` | `modules/client_initialization.rs` | 2 | #286 `client-initialization-progress` ×2 (1/1) |
| `E4-007` | `modules/floating_card_window.rs` | 2 | #288 `floating-card:context-changed` ×2 (1/0) |
| `E4-008` | `modules/import.rs` | 4 | #280 `accounts:extension-import-progress` ×2 (1/1) · #281 `accounts:file-import-progress` ×2 (1/1) |
| `E4-009` | `modules/native_surface.rs` | 2 | #290 `native-floating-card:action` ×2 (1/0) |
| `E4-010` | `modules/oauth_server.rs` | 3 | #291 `oauth-callback-received` ×2 (2/1) · #292 `oauth-url-generated` ×1 (1/1) |
| `E4-011` | `modules/websocket.rs` | 2 | #282 `accounts:refresh` ×2 (1/2) |
| `E4-012` | `src/hooks/useFloatingCardAppearance.ts` | 2 | #293 `tauri://focus` ×2 (0/3) |
| `E4-013` | `src/stores/useAppPreloadStore.ts` | 2 | #289 `handoff-mesh-updated` ×2 (0/1) |

<a id="ipc5"></a>

### Đợt 5 · 145 lệnh và 10 sự kiện · [về kế hoạch](#w5)

#### 5 · Tách hàm và kiểm tra đăng ký

| Mã | Module | Giờ | # và lệnh tương ứng |
|---|---|---:|---|
| `D5-001` | `commands/antigravity_legacy_instance.rs` | 6 | #5 `antigravity_legacy_close_all_instances` ×0,5 · #6 `antigravity_legacy_create_instance` ×0,5 · #7 `antigravity_legacy_delete_instance` ×2 · #8 `antigravity_legacy_get_instance_defaults` ×0,5 · #9 `antigravity_legacy_list_instances` ×0,5 · #10 `antigravity_legacy_open_instance_window` ×0,5 · #11 `antigravity_legacy_start_instance` ×0,5 · #12 `antigravity_legacy_stop_instance` ×0,5 · #13 `antigravity_legacy_update_instance` ×0,5 |
| `D5-002` | `commands/antigravity_token_usage.rs` | 3,5 | #1 `antigravity_analyze_quota_capacity` ×0,5 · #3 `antigravity_get_conversation_token_detail` ×0,5 · #4 `antigravity_get_token_usage_settings` ×0,5 · #14 `antigravity_query_token_usage` ×0,5 · #15 `antigravity_set_rehydrate_enabled` ×0,5 · #16 `antigravity_set_token_usage_data_dir` ×0,5 · #17 `antigravity_sync_token_usage` ×0,5 |
| `D5-003` | `commands/antigravity_ui_upgrade.rs` | 5,5 | #18 `antigravity_ui_check_release` ×0,5 · #19 `antigravity_ui_create_backup` ×0,5 · #20 `antigravity_ui_create_plugin` ×0,5 · #21 `antigravity_ui_delete_backup` ×2 · #22 `antigravity_ui_delete_plugin` ×2 |
| `D5-004` | `commands/antigravity_ui_upgrade.rs` | 4,5 | #23 `antigravity_ui_delete_theme` ×2 · #24 `antigravity_ui_delete_wallpaper` ×2 · #25 `antigravity_ui_get_pet_spritesheet` ×0,5 |
| `D5-005` | `commands/antigravity_ui_upgrade.rs` | 6 | #27 `antigravity_ui_import_wallpaper` ×2 · #28 `antigravity_ui_read_plugin_files` ×0,5 · #29 `antigravity_ui_read_theme` ×0,5 · #30 `antigravity_ui_restore_backup` ×2 · #31 `antigravity_ui_run_patcher` ×0,5 · #32 `antigravity_ui_save_plugin_files` ×0,5 |
| `D5-006` | `commands/antigravity_ui_upgrade.rs` | 5 | #33 `antigravity_ui_save_theme` ×0,5 · #34 `antigravity_ui_seed_default_pets` ×0,5 · #35 `antigravity_ui_select_active_pet` ×0,5 · #36 `antigravity_ui_stop_legacy_langpack` ×0,5 · #37 `antigravity_ui_sync_langpack_config` ×0,5 · #38 `antigravity_ui_update_plugin_storage` ×0,5 · #39 `antigravity_ui_update_settings` ×0,5 · #52 `discord_presence_connect` ×0,5 · #53 `discord_presence_disconnect` ×0,5 · #55 `discord_presence_save_config` ×0,5 |
| `D5-007` | `commands/call_details.rs` | 0,5 | #72 `get_call_details` ×0,5 |
| `D5-008` | `commands/http_toolkit.rs` | 6 | #85 `http_toolkit_clear_entries` ×0,5 · #86 `http_toolkit_export_har` ×2 · #87 `http_toolkit_get_entry_detail` ×0,5 · #88 `http_toolkit_get_status` ×0,5 · #89 `http_toolkit_install_ca_cert` ×2 · #90 `http_toolkit_query_entries` ×0,5 |
| `D5-009` | `commands/http_toolkit.rs` | 2,5 | #91 `http_toolkit_set_capture` ×0,5 · #92 `http_toolkit_uninstall_ca_cert` ×2 |
| `D5-010` | `commands/instance.rs` | 6 | #43 `close_all_instances` ×0,5 · #45 `create_instance` ×0,5 · #51 `delete_instance` ×2 · #79 `get_instance_defaults` ×0,5 · #96 `list_instances` ×0,5 · #101 `open_instance_window` ×0,5 · #124 `start_instance` ×0,5 · #125 `stop_instance` ×0,5 · #132 `update_instance` ×0,5 |
| `D5-011` | `commands/system_app_commands.rs` | 1,5 | #111 `save_refresh_interval_config` ×0,5 · #122 `show_main_window_and_navigate` ×1 |
| `D5-012` | `commands/wakeup.rs` | 5 | #40 `cancel_wakeup_task` ×0,5 · #41 `check_wakeup_timeouts` ×1 · #44 `confirm_wakeup_task` ×1 · #133 `wakeup_add_history` ×0,5 · #134 `wakeup_clear_history` ×0,5 · #138 `wakeup_load_history` ×0,5 · #141 `wakeup_take_failure_alerts` ×0,5 · #142 `wakeup_validate_crontab` ×0,5 |
| `D5-013` | `commands/wakeup.rs` | 3 | #143 `wakeup_verification_delete_history` ×2 · #145 `wakeup_verification_run_batch` ×1 |
| Dùng lại | `commands/account.rs` | 0 | #97 `load_account_group_snapshot` → D4-004 · #108 `save_account_groups` → D4-004 · #113 `seed_account_groups` → D4-004 |
| Dùng lại | `commands/antigravity_token_usage.rs` | 0 | #2 `antigravity_get_byok_token_usage` → D4-011 |
| Dùng lại | `commands/antigravity_ui_upgrade.rs` | 0 | #26 `antigravity_ui_get_state` → D4-012 · #54 `discord_presence_get_status` → D4-012 |
| Dùng lại | `commands/codex_recycle_bin_commands.rs` | 0 | #46 `delete_codex_recycled_account` → D4-030 · #56 `empty_codex_recycle_bin` → D4-030 |
| Dùng lại | `commands/free_claude.rs` | 0 | #58 `free_claude_get_status` → D4-034 |
| Dùng lại | `commands/gemini_desktop.rs` | 0 | #59 `gemini_desktop_client_info` → D4-040 · #60 `gemini_desktop_launch` → D4-040 · #66 `gemini_desktop_open_account_picker` → D4-040 · #67 `gemini_desktop_status` → D4-040 · #126 `switch_gemini_desktop_account` → D4-040 |
| Dùng lại | `commands/gemini_desktop_accounts.rs` | 0 | #47 `delete_gemini_desktop_account` → D4-035 · #48 `delete_gemini_desktop_accounts` → D4-035 · #49 `delete_gemini_desktop_recycled_accounts` → D4-035 · #61 `gemini_desktop_oauth_cancel` → D4-036 · #62 `gemini_desktop_oauth_complete` → D4-036 · #63 `gemini_desktop_oauth_peek` → D4-036 |
| Dùng lại | `commands/gemini_desktop_accounts.rs` | 0 | #64 `gemini_desktop_oauth_start` → D4-037 · #65 `gemini_desktop_oauth_submit_callback` → D4-037 · #68 `gemini_desktop_windows_login_cancel` → D4-037 · #69 `gemini_desktop_windows_login_complete` → D4-038 · #70 `gemini_desktop_windows_login_start` → D4-038 · #73 `get_current_gemini_desktop_account_id` → D4-038 |
| Dùng lại | `commands/gemini_desktop_accounts.rs` | 0 | #76 `get_gemini_desktop_account_note` → D4-038 · #94 `list_gemini_desktop_accounts` → D4-038 · #95 `list_gemini_desktop_recycled_accounts` → D4-038 · #103 `refresh_all_gemini_desktop_accounts` → D4-039 · #104 `refresh_gemini_desktop_account` → D4-039 · #107 `restore_gemini_desktop_recycled_account` → D4-039 |
| Dùng lại | `commands/gemini_desktop_accounts.rs` | 0 | #129 `update_gemini_desktop_account_note` → D4-039 · #130 `update_gemini_desktop_account_tags` → D4-039 |
| Dùng lại | `commands/group.rs` | 0 | #50 `delete_group` → D4-042 · #78 `get_group_settings` → D4-042 · #105 `remove_model_group` → D4-042 · #110 `save_group_settings` → D4-042 · #118 `set_group_name` → D4-042 · #119 `set_model_group` → D4-043 |
| Dùng lại | `commands/group.rs` | 0 | #131 `update_group_order` → D4-043 |
| Dùng lại | `commands/handoff_mesh.rs` | 0 | #82 `handoff_get_dashboard_state` → D4-044 |
| Dùng lại | `commands/in_app_terminal.rs` | 0 | #42 `cli_get_deep_scan_state` → D4-047 |
| Dùng lại | `commands/jailbreaks.rs` | 0 | #93 `jailbreaks_list` → D4-048 |
| Dùng lại | `commands/muse.rs` | 0 | #100 `muse_get_dashboard_state` → D4-049 |
| Dùng lại | `commands/qwen.rs` | 0 | #102 `qwen_get_dashboard_state` → D4-052 |
| Dùng lại | `commands/skills_plugins.rs` | 0 | #123 `skills_plugins_get_state` → D4-054 |
| Dùng lại | `commands/system_app_commands.rs` | 0 | #71 `get_antigravity_installed_version_info` → D4-055 · #74 `get_floating_card_context` → D4-055 · #75 `get_floating_card_native_gpui_enabled` → D4-055 · #83 `hide_current_floating_card_window` → D4-055 · #84 `hide_floating_card_window` → D4-055 · #98 `load_user_memory` → D4-056 |
| Dùng lại | `commands/system_app_commands.rs` | 0 | #99 `mark_user_memory_dismissed` → D4-056 · #106 `resize_current_floating_card_window` → D4-056 · #109 `save_floating_card_position` → D4-056 · #112 `save_user_memory_list` → D4-057 · #114 `set_current_floating_card_window_always_on_top` → D4-057 · #115 `set_floating_card_always_on_top` → D4-057 |
| Dùng lại | `commands/system_app_commands.rs` | 0 | #116 `set_floating_card_confirm_on_close` → D4-057 · #117 `set_floating_card_native_gpui_enabled` → D4-057 · #120 `show_floating_card_window` → D4-058 · #121 `show_instance_floating_card_window` → D4-058 · #128 `update_floating_card_appearance` → D4-058 |
| Dùng lại | `commands/system_network_general.rs` | 0 | #77 `get_general_config` → D4-064 · #80 `get_network_config` → D4-064 |
| Dùng lại | `commands/update.rs` | 0 | #81 `get_update_settings` → D4-067 |
| Dùng lại | `commands/wakeup.rs` | 0 | #57 `fetch_available_models` → D4-068 · #127 `trigger_wakeup` → D4-068 · #135 `wakeup_ensure_runtime_ready` → D4-068 · #136 `wakeup_get_default_transport_mode` → D4-068 · #137 `wakeup_initialize_state` → D4-068 · #139 `wakeup_load_state` → D4-068 |
| Dùng lại | `commands/wakeup.rs` | 0 | #140 `wakeup_sync_state` → D4-068 · #144 `wakeup_verification_load_history` → D4-068 |

#### 5 · Chuyển điểm phát và nghe

| Mã | Module hoặc nơi nghe | Giờ | # và sự kiện · P/N |
|---|---|---:|---|
| `E5-001` | `modules/antigravity_ui_upgrade.rs` | 4 | #147 `antigravity:live-quota-bridge-updated` ×2 (1/2) · #148 `antigravity:token-usage-live-updated` ×2 (2/1) |
| `E5-002` | `modules/http_toolkit/mod.rs` | 1 | #151 `http-toolkit:update` ×1 (1/1) |
| `E5-003` | `modules/startup_warmup.rs` | 1 | #149 `discord-presence-status-changed` ×1 (1/1) |
| `E5-004` | `modules/wakeup_failure_alerts.rs` | 1 | #153 `wakeup://failure-alerts-available` ×1 (1/1) |
| `E5-005` | `modules/wakeup_scheduler.rs` | 1 | #154 `wakeup://notification-mapping` ×1 (1/1) |
| `E5-006` | `modules/wakeup_verification.rs` | 2 | #155 `wakeup://verification-progress` ×2 (2/1) |
| `E5-007` | `src/utils/wakeupNotificationListener.ts` | 2 | #152 `notification://action` ×2 (0/1) |
| Dùng lại | `modules/antigravity_ui_upgrade.rs` | 0 | #146 `antigravity-ui-state-changed` → E4-005 (1/2) |
| Dùng lại | `src/stores/useAppPreloadStore.ts` | 0 | #150 `handoff-mesh-updated` → E4-013 (0/1) |

<a id="ipc6"></a>

### Đợt 6 · 409 lệnh và 46 sự kiện · [về kế hoạch](#w6)

#### 6a · Tách hàm và kiểm tra đăng ký

| Mã | Module | Giờ | # và lệnh tương ứng |
|---|---|---:|---|
| `D6a-001` | `commands/chatgpt_plan_service.rs` | 6 | #15 `chatgpt_plan_join`† ×2 · #20 `chatgpt_plan_release_authorization`† ×2 · #21 `chatgpt_plan_remove_from_service`† ×2 |
| `D6a-002` | `commands/chatgpt_plan_service.rs` | 4 | #22 `chatgpt_plan_set_service_mode`† ×2 · #25 `chatgpt_plan_unbind_account`† ×2 |
| `D6a-003` | `commands/chatgpt_plan.rs` | 6 | #11 `chatgpt_plan_bind_account`† ×2 · #12 `chatgpt_plan_cancel_login`† ×2 · #13 `chatgpt_plan_check_authorization`† ×2 |
| `D6a-004` | `commands/chatgpt_plan.rs` | 4,5 | #14 `chatgpt_plan_disconnect`† ×2 · #16 `chatgpt_plan_list_accounts` ×0,5 · #17 `chatgpt_plan_list_models`† ×2 |
| `D6a-005` | `commands/chatgpt_plan.rs` | 6 | #18 `chatgpt_plan_open_incognito_window`† ×2 · #19 `chatgpt_plan_poll_login`† ×2 · #23 `chatgpt_plan_start_login`† ×2 |
| `D6a-006` | `commands/chatgpt_plan.rs` | 4 | #24 `chatgpt_plan_submit_callback_url`† ×2 · #26 `chatgpt_plan_verify`† ×2 |
| `D6a-007` | `commands/cli_launch_path.rs` | 1 | #323 `inspect_cli_launch_path` ×0,5 · #363 `save_cli_launch_path` ×0,5 |
| `D6a-008` | `commands/codex_account_commands.rs` | 6 | #7 `cancel_codex_account_egress_proxy` ×0,5 · #35 `codex_cancel_account_switch` ×1 · #253 `codex_wakeup_cancel_scope` ×0,5 · #254 `codex_wakeup_clear_history` ×0,5 · #255 `codex_wakeup_get_cli_status` ×0,5 · #256 `codex_wakeup_get_overview` ×0,5 · #257 `codex_wakeup_get_pool_accounts` ×0,5 · #258 `codex_wakeup_get_state` ×0,5 · #259 `codex_wakeup_load_history` ×0,5 · #260 `codex_wakeup_pending_confirmations` ×0,5 · #261 `codex_wakeup_release_scope` ×0,5 |
| `D6a-009` | `commands/codex_account_commands.rs` | 4,5 | #262 `codex_wakeup_respond_confirmation` ×0,5 · #263 `codex_wakeup_run_task` ×1 · #264 `codex_wakeup_save_state` ×0,5 · #265 `codex_wakeup_test` ×1 · #266 `codex_wakeup_update_runtime_config` ×0,5 · #288 `get_codex_account_proxy_status` ×0,5 · #332 `measure_codex_account_proxy_latency` ×0,5 |
| `D6a-010` | `commands/codex_account_commands.rs` | 3 | #354 `restore_codex_account_proxy_entry` ×2 · #391 `test_codex_account_egress_proxy` ×0,5 · #405 `use_codex_client_proxy_defaults` ×0,5 |
| `D6a-011` | `commands/codex_cookie_import.rs` | 6 | #37 `codex_cancel_j2team_cookie_import` ×0,5 · #42 `codex_delete_saved_j2team_cookies` ×2 · #54 `codex_import_j2team_cookies` ×2 · #59 `codex_list_saved_j2team_cookie_accounts` ×0,5 · #200 `codex_refresh_from_saved_j2team_cookies` ×1 |
| `D6a-012` | `commands/codex_instance_history_repair.rs` | 1 | #201 `codex_repair_session_visibility_across_instances` ×1 |
| `D6a-013` | `commands/codex_instance_profile_switch.rs` | 2 | #220 `codex_switch_instance_account` ×2 |
| `D6a-014` | `commands/codex_instance.rs` | 6 | #36 `codex_cancel_instance_start` ×1 · #39 `codex_close_all_instances` ×0,5 · #40 `codex_create_instance` ×0,5 · #41 `codex_delete_instance` ×2 · #43 `codex_delete_trashed_sessions_across_instances` ×2 |
| `D6a-015` | `commands/codex_instance.rs` | 6 | #45 `codex_empty_session_trash_across_instances` ×0,5 · #46 `codex_execute_instance_launch_command` ×0,5 · #47 `codex_export_sessions` ×2 · #48 `codex_focus_runtime_owner` ×0,5 · #49 `codex_get_instance_defaults` ×0,5 · #50 `codex_get_instance_launch_command` ×0,5 · #51 `codex_get_instance_quick_config` ×0,5 · #52 `codex_get_session_resume_settings` ×0,5 · #53 `codex_get_session_token_stats_across_instances` ×0,5 |
| `D6a-016` | `commands/codex_instance.rs` | 6 | #55 `codex_import_sessions` ×2 · #58 `codex_list_instances` ×0,5 · #60 `codex_list_session_visibility_repair_instances` ×0,5 · #61 `codex_list_session_visibility_repair_providers` ×0,5 · #62 `codex_list_sessions_across_instances` ×0,5 · #63 `codex_list_trashed_sessions_across_instances` ×0,5 · #127 `codex_move_sessions_to_trash_across_instances` ×0,5 · #136 `codex_open_instance_config_toml` ×1 |
| `D6a-017` | `commands/codex_instance.rs` | 4,5 | #137 `codex_open_instance_window` ×0,5 · #138 `codex_open_session_location` ×1 · #139 `codex_open_session_rollout` ×1 · #155 `codex_preview_instance_launch_command` ×0,5 · #156 `codex_preview_session_export` ×0,5 · #157 `codex_preview_session_import` ×0,5 · #192 `codex_query_session_usage` ×0,5 |
| `D6a-018` | `commands/codex_instance.rs` | 6 | #204 `codex_restore_sessions_from_trash_across_instances` ×2 · #205 `codex_retry_desktop_resume` ×0,5 · #206 `codex_save_instance_configuration` ×0,5 · #207 `codex_save_instance_context_management` ×0,5 · #208 `codex_save_instance_model_catalog` ×0,5 · #209 `codex_save_instance_quick_config` ×0,5 · #210 `codex_save_session_resume_settings` ×0,5 · #217 `codex_start_instance` ×1 |
| `D6a-019` | `commands/codex_instance.rs` | 4,5 | #218 `codex_stop_instance` ×0,5 · #221 `codex_sync_session_usage` ×0,5 · #222 `codex_sync_sessions_to_instance` ×0,5 · #223 `codex_sync_threads_across_instances` ×0,5 · #251 `codex_update_instance` ×0,5 · #252 `codex_validate_session_import_paths` ×2 |
| `D6a-020` | `commands/codex_local_access_commands.rs` | 0,5 | #33 `codex_account_proxy_recent_requests` ×0,5 |
| `D6a-021` | `commands/codex_model_provider_commands.rs` | 3 | #38 `codex_cancel_model_provider_chat_test` ×0,5 · #126 `codex_model_provider_chat_test_batch` ×1 · #191 `codex_query_remote_key_data` ×0,5 · #246 `codex_test_model_provider_connection` ×0,5 · #330 `load_codex_model_providers` ×0,5 |
| `D6a-022` | `commands/codex_reset_automation_commands.rs` | 1 | #304 `get_codex_reset_credit_history` ×0,5 · #306 `get_codex_reset_usage_history` ×0,5 |
| `D6a-023` | `commands/codex_session_usage.rs` | 0,5 | #193 `codex_query_session_usage_requests` ×0,5 |
| `D6a-024` | `commands/codex_temp_login_commands.rs` | 6 | #9 `cancel_codex_temp_login` ×2 · #30 `cleanup_codex_temp_login_artifacts` ×2 · #359 `retry_codex_temp_login_import` ×2 |
| `D6a-025` | `commands/codex_temp_login_commands.rs` | 2 | #388 `start_codex_temp_login` ×2 |
| `D6a-026` | `commands/system_app_commands.rs` | 1,5 | #378 `set_codex_launch_on_switch` ×0,5 · #379 `set_codex_local_access_entry_visible` ×0,5 · #406 `validate_codex_app_path` ×0,5 |
| `D6a-027` | `commands/system_backup_webdav.rs` | 6 | #6 `cancel_backup_directory_change` ×0,5 · #10 `change_backup_directory` ×1 · #28 `cleanup_auto_backup_files` ×0,5 · #29 `cleanup_behavior_backups` ×0,5 · #269 `copy_auto_backup_file` ×0,5 · #276 `delete_auto_backup_file` ×2 · #285 `get_auto_backup_settings` ×0,5 · #287 `get_backup_usage` ×0,5 |
| `D6a-028` | `commands/system_backup_webdav.rs` | 3,5 | #325 `list_auto_backup_files` ×0,5 · #334 `open_auto_backup_dir` ×0,5 · #339 `preview_backup_directory_change` ×0,5 · #346 `read_auto_backup_file` ×0,5 · #362 `save_auto_backup_settings` ×0,5 · #393 `update_auto_backup_last_run` ×0,5 · #409 `write_auto_backup_file` ×0,5 |
| `D6a-029` | `commands/system_network_general.rs` | 4,5 | #211 `codex_ssh_delete_server` ×2 · #212 `codex_ssh_list_servers` ×0,5 · #213 `codex_ssh_select_server` ×0,5 · #214 `codex_ssh_sync_current` ×0,5 · #215 `codex_ssh_test_connection` ×0,5 · #216 `codex_ssh_upsert_server` ×0,5 |
| `D6a-030` | `modules/codex_cli_daemon.rs` | 0,5 | #202 `codex_restart_cli_daemon` ×0,5 |
| `D6a-031` | `modules/codex_device_restrictions.rs` | 1 | #34 `codex_allow_device_restriction_retry` ×0,5 · #56 `codex_list_device_restrictions` ×0,5 |
| `D6a-032` | `modules/codex_quota_history_management.rs` | 2,5 | #194 `codex_quota_history_cleanup` ×0,5 · #195 `codex_quota_history_cleanup_preview` ×0,5 · #196 `codex_quota_history_settings` ×0,5 · #197 `codex_quota_history_stats` ×0,5 · #383 `set_codex_quota_history_settings` ×0,5 |
| `D6a-033` | `modules/codex_quota_history.rs` | 0,5 | #302 `get_codex_quota_history` ×0,5 |
| `D6a-034` | `modules/codex_quota_recovery.rs` | 1,5 | #198 `codex_quota_recovery_enabled` ×0,5 · #199 `codex_quota_recovery_set_token` ×1 |
| `D6a-035` | `modules/codex_quota_sync.rs` | 0,5 | #384 `set_codex_quota_sync_disabled_emails` ×0,5 |
| Dùng lại | `commands/account.rs` | 0 | #361 `save_account_groups` → D4-004 · #372 `save_platform_account_groups` → D4-004 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #1 `add_codex_account_from_grok` → D4-014 · #2 `add_codex_account_from_workbuddy` → D4-014 · #3 `add_codex_account_from_zcode` → D4-014 · #4 `add_codex_account_with_api_key` → D4-014 · #5 `add_codex_account_with_token` → D4-014 · #8 `cancel_codex_batch_import` → D4-014 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #31 `clear_codex_batch_delete` → D4-014 · #32 `close_codex_oauth_port` → D4-014 · #128 `codex_oauth_device_auth_start` → D4-015 · #129 `codex_oauth_login_cancel` → D4-015 · #130 `codex_oauth_login_completed` → D4-015 · #131 `codex_oauth_login_start` → D4-016 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #132 `codex_oauth_open_browser` → D4-016 · #133 `codex_oauth_open_incognito_browser` → D4-016 · #134 `codex_oauth_open_incognito_window` → D4-017 · #135 `codex_oauth_submit_callback_url` → D4-017 · #267 `confirm_codex_batch_import` → D4-017 · #270 `create_codex_workbuddy_delegate_profile` → D4-017 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #271 `create_pending_codex_oauth_account` → D4-018 · #277 `delete_codex_account` → D4-018 · #278 `delete_codex_accounts` → D4-018 · #281 `export_codex_accounts` → D4-019 · #282 `export_codex_model_config` → D4-019 · #283 `fetch_codex_account_note_mail_url` → D4-019 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #284 `force_refresh_codex_tokens` → D4-019 · #289 `get_codex_api_service_app_speed_config` → D4-019 · #290 `get_codex_app_speed_config` → D4-019 · #291 `get_codex_base_catalog_source` → D4-020 · #292 `get_codex_batch_delete` → D4-020 · #293 `get_codex_batch_import_preview` → D4-020 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #294 `get_codex_config_toml_path` → D4-020 · #295 `get_codex_model_instructions` → D4-020 · #296 `get_codex_model_reasoning_efforts` → D4-020 · #297 `get_codex_profile_lifetime_tokens` → D4-020 · #301 `get_codex_quick_config` → D4-020 · #305 `get_codex_reset_credits` → D4-020 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #307 `get_codex_storage_paths` → D4-021 · #308 `get_codex_subagent_defaults` → D4-021 · #309 `get_codex_workbuddy_delegate_catalog` → D4-021 · #310 `get_current_codex_account` → D4-021 · #318 `import_codex_access_token_account` → D4-021 · #319 `import_codex_from_files` → D4-021 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #320 `import_codex_from_json` → D4-022 · #321 `import_codex_from_local` → D4-022 · #322 `import_codex_model_config` → D4-022 · #324 `is_codex_oauth_port_in_use` → D4-023 · #326 `list_codex_accounts` → D4-023 · #327 `list_codex_workbuddy_delegate_profiles` → D4-023 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #335 `open_codex_config_toml` → D4-023 · #338 `pause_codex_batch_delete` → D4-023 · #340 `preview_codex_model_config_import` → D4-023 · #348 `refresh_all_codex_quotas` → D4-023 · #349 `refresh_codex_account_profile` → D4-024 · #350 `refresh_codex_quota` → D4-024 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #351 `refresh_codex_quotas_batch` → D4-024 · #352 `refresh_codex_subscription_info` → D4-024 · #355 `restore_codex_active_takeover_if_enabled` → D4-024 · #356 `restore_codex_workbuddy_delegate_profile` → D4-025 · #357 `resume_codex_batch_delete` → D4-025 · #358 `resume_codex_batch_import` → D4-025 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #360 `retry_failed_codex_batch_delete` → D4-025 · #365 `save_codex_api_service_app_speed` → D4-025 · #366 `save_codex_app_speed` → D4-025 · #367 `save_codex_context_management` → D4-025 · #368 `save_codex_model_catalog` → D4-025 · #370 `save_codex_quick_config` → D4-026 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #380 `set_codex_model_instructions` → D4-026 · #385 `set_codex_subagent_defaults` → D4-026 · #386 `start_codex_batch_delete` → D4-026 · #387 `start_codex_batch_import_from_files` → D4-026 · #390 `sync_codex_api_key_provider_accounts` → D4-026 · #394 `update_codex_account_api_model_mappings` → D4-026 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #395 `update_codex_account_app_speed` → D4-026 · #396 `update_codex_account_egress_proxy` → D4-026 · #397 `update_codex_account_instance_access` → D4-027 · #398 `update_codex_account_name` → D4-027 · #399 `update_codex_account_note` → D4-027 · #400 `update_codex_account_tags` → D4-027 |
| Dùng lại | `commands/codex_account_commands.rs` | 0 | #401 `update_codex_api_key_bound_oauth_account` → D4-027 · #402 `update_codex_api_key_credentials` → D4-027 |
| Dùng lại | `commands/codex_model_provider_commands.rs` | 0 | #364 `save_codex_account_groups` → D4-028 · #369 `save_codex_model_providers` → D4-028 |
| Dùng lại | `commands/codex_path_recovery_commands.rs` | 0 | #389 `switch_codex_account` → D4-029 |
| Dùng lại | `commands/codex_reset_automation_commands.rs` | 0 | #268 `consume_codex_reset_credit` → D4-031 · #303 `get_codex_reset_credit_confirmation` → D4-031 |
| Dùng lại | `commands/data_transfer.rs` | 0 | #272 `data_transfer_apply_user_config` → D4-032 · #273 `data_transfer_get_instance_store` → D4-032 · #274 `data_transfer_get_user_config` → D4-032 · #275 `data_transfer_replace_instance_store` → D4-032 |
| Dùng lại | `commands/grok.rs` | 0 | #316 `grok_get_cli_status` → D4-041 · #317 `grok_update_cli_runtime_config` → D4-041 |
| Dùng lại | `commands/system_app_commands.rs` | 0 | #280 `detect_app_path` → D4-055 · #376 `scan_app_launch_targets` → D4-057 · #377 `set_app_path` → D4-057 |
| Dùng lại | `commands/system_backup_webdav.rs` | 0 | #279 `delete_webdav_backup_file` → D4-059 · #311 `get_downloads_dir` → D4-059 · #315 `get_webdav_sync_settings` → D4-059 · #328 `list_webdav_backup_files` → D4-059 · #347 `read_webdav_backup_file` → D4-059 · #373 `save_text_file` → D4-059 |
| Dùng lại | `commands/system_backup_webdav.rs` | 0 | #375 `save_webdav_sync_settings` → D4-059 · #392 `test_webdav_sync_connection` → D4-060 · #404 `upload_auto_backup_to_webdav` → D4-060 |
| Dùng lại | `commands/system_network_general.rs` | 0 | #286 `get_available_terminals` → D4-064 · #312 `get_general_config` → D4-064 · #337 `patch_general_config` → D4-065 |
| Dùng lại | `commands/wakeup.rs` | 0 | #407 `wakeup_sync_state` → D4-068 |

#### 6a · Chuyển điểm phát và nghe

| Mã | Module hoặc nơi nghe | Giờ | # và sự kiện · P/N |
|---|---|---:|---|
| `E6a-001` | `commands/codex_account_commands.rs` | 6 | #420 `codex-oauth-login-completed` ×2 (3/1) · #447 `codex:ssh-sync-result` ×2 (2/1) · #449 `codex:switch-progress` ×2 (9/2) |
| `E6a-002` | `commands/codex_client_proxy.rs` | 1 | #437 `codex:proxy-direct-hosts-changed` ×1 (1/1) |
| `E6a-003` | `commands/codex_instance_history_repair.rs` | 2 | #446 `codex:session_visibility_repair_progress` ×2 (1/1) |
| `E6a-004` | `commands/codex_instance.rs` | 4 | #436 `codex:instance-launch-progress` ×2 (1/1) · #445 `codex:session-transfer-progress` ×2 (2/1) |
| `E6a-005` | `commands/codex_model_provider_commands.rs` | 2 | #424 `codex://model-provider-test-progress` ×2 (1/1) |
| `E6a-006` | `commands/system_network_general.rs` | 1 | #443 `codex:relay-balance-changed` ×1 (1/1) |
| `E6a-007` | `modules/codex_account_import.rs` | 4 | #430 `codex:batch-import-completed` ×1 (1/1) · #431 `codex:batch-import-preview` ×1 (1/1) · #432 `codex:batch-import-progress` ×2 (1/1) |
| `E6a-008` | `modules/codex_cli_daemon.rs` | 1 | #433 `codex:cli-daemon-restart-required` ×1 (1/1) |
| `E6a-009` | `modules/codex_cookie_import.rs` | 2 | #413 `codex-j2team-cookie-import-progress` ×2 (3/1) |
| `E6a-010` | `modules/codex_device_restrictions.rs` | 1 | #435 `codex:device-restrictions-changed` ×1 (1/1) |
| `E6a-011` | `modules/codex_local_access_model_config_transfer.rs` | 1 | #419 `codex-model-config-apply-error` ×1 (1/1) |
| `E6a-012` | `modules/codex_oauth.rs` | 3 | #412 `codex-device-auth-error` ×1 (1/1) · #421 `codex-oauth-login-timeout` ×2 (2/1) |
| `E6a-013` | `modules/codex_proxy_country_reports.rs` | 2 | #434 `codex:country-check` ×2 (1/2) |
| `E6a-014` | `modules/codex_quota_history.rs` | 4 | #438 `codex:quota-history-cleaned` ×1 (1/1) · #439 `codex:quota-history-recorded` ×1 (1/1) · #440 `codex:quota-history-settings-changed` ×2 (1/2) |
| `E6a-015` | `modules/codex_quota_recovery.rs` | 1 | #441 `codex:quota-recovery-settings-changed` ×1 (1/1) |
| `E6a-016` | `modules/codex_quota_sync.rs` | 2 | #442 `codex:quota-updated` ×2 (1/2) |
| `E6a-017` | `modules/codex_reset_automation.rs` | 1 | #444 `codex:reset-automation-updated` ×1 (1/1) |
| `E6a-018` | `modules/codex_session_usage_projects.rs` | 1 | #422 `codex-session-usage-projects-updated` ×1 (1/1) |
| `E6a-019` | `modules/codex_subscription_refresh.rs` | 1 | #448 `codex:subscription-updated` ×1 (1/1) |
| `E6a-020` | `modules/codex_temp_login.rs` | 2 | #450 `codex:temp-login-progress` ×2 (1/1) |
| `E6a-021` | `modules/codex_wakeup_confirmation.rs` | 2 | #451 `codex:wakeup-confirmation` ×1 (1/1) · #452 `codex:wakeup-confirmation-ended` ×1 (1/1) |
| `E6a-022` | `modules/codex_wakeup_scheduler.rs` | 2 | #428 `codex://wakeup-quota-refreshed` ×1 (1/1) · #429 `codex://wakeup-task-finished` ×1 (1/1) |
| `E6a-023` | `modules/codex_wakeup.rs` | 3 | #426 `codex://wakeup-history-changed` ×1 (1/1) · #427 `codex://wakeup-progress` ×2 (1/1) |
| `E6a-024` | `src/App.tsx` | 2 | #411 `accounts:current-changed` ×2 (0/6) |
| Dùng lại | `commands/account_auto_refresh.rs` | 0 | #410 `accounts:changed` → E4-001 (13/9) |

#### 6b · Tách hàm và kiểm tra đăng ký

| Mã | Module | Giờ | # và lệnh tương ứng |
|---|---|---:|---|
| `D6b-001` | `commands/codex_local_access_commands.rs` | 5,5 | #57 `codex_list_instance_gateways` ×0,5 · #65 `codex_local_access_append_accounts` ×0,5 · #66 `codex_local_access_apply_claude_code_settings` ×0,5 · #67 `codex_local_access_change_random_port` ×0,5 · #68 `codex_local_access_chat_test` ×0,5 · #69 `codex_local_access_chat_test_stream` ×1 · #70 `codex_local_access_clear_pool_failure` ×0,5 · #71 `codex_local_access_clear_request_payloads` ×0,5 · #72 `codex_local_access_clear_stats` ×0,5 · #73 `codex_local_access_create_api_key` ×0,5 |
| `D6b-002` | `commands/codex_local_access_commands.rs` | 6 | #74 `codex_local_access_delete_account_pool` ×2 · #75 `codex_local_access_delete_api_key` ×2 · #76 `codex_local_access_detach_api_key_from_pool` ×0,5 · #77 `codex_local_access_get_request_detail` ×0,5 · #78 `codex_local_access_get_request_payload_logging` ×0,5 · #79 `codex_local_access_get_request_payload_logging_status` ×0,5 |
| `D6b-003` | `commands/codex_local_access_commands.rs` | 6 | #80 `codex_local_access_get_state` ×0,5 · #81 `codex_local_access_kill_port` ×0,5 · #82 `codex_local_access_monthly_token_alert` ×0,5 · #83 `codex_local_access_prepare_restart` ×0,5 · #84 `codex_local_access_preview_claude_code_settings` ×0,5 · #85 `codex_local_access_query_account_window_stats` ×0,5 · #86 `codex_local_access_query_overload_attempts` ×0,5 · #87 `codex_local_access_query_overload_counts` ×0,5 · #88 `codex_local_access_query_request_logs` ×0,5 · #89 `codex_local_access_query_stats` ×0,5 · #90 `codex_local_access_recover_accounts` ×0,5 · #91 `codex_local_access_refresh_model_data` ×0,5 |
| `D6b-004` | `commands/codex_local_access_commands.rs` | 6 | #92 `codex_local_access_remove_account` ×0,5 · #93 `codex_local_access_reprice_request_logs` ×0,5 · #94 `codex_local_access_restart_sidecar` ×0,5 · #95 `codex_local_access_restore_claude_code_settings` ×2 · #96 `codex_local_access_rotate_api_key` ×0,5 · #97 `codex_local_access_rotate_named_api_key` ×0,5 · #98 `codex_local_access_save_account_pool` ×0,5 · #99 `codex_local_access_save_accounts` ×0,5 · #100 `codex_local_access_set_api_key_account_priority` ×0,5 |
| `D6b-005` | `commands/codex_local_access_commands.rs` | 6 | #101 `codex_local_access_set_enabled` ×0,5 · #102 `codex_local_access_test` ×0,5 · #103 `codex_local_access_update_access_scope` ×0,5 · #104 `codex_local_access_update_account_concurrency_limit` ×0,5 · #105 `codex_local_access_update_account_model_rules` ×0,5 · #106 `codex_local_access_update_account_quota_floor` ×0,5 · #107 `codex_local_access_update_account_speed` ×0,5 · #108 `codex_local_access_update_api_key` ×0,5 · #109 `codex_local_access_update_bound_oauth_account` ×2 |
| `D6b-006` | `commands/codex_local_access_commands.rs` | 6 | #110 `codex_local_access_update_client_base_url_host` ×0,5 · #111 `codex_local_access_update_custom_routing` ×0,5 · #112 `codex_local_access_update_debug_logs` ×0,5 · #113 `codex_local_access_update_image_generation_accounts` ×0,5 · #114 `codex_local_access_update_image_generation_main_model` ×0,5 · #115 `codex_local_access_update_image_generation_model` ×0,5 · #116 `codex_local_access_update_image_generation_model_catalog` ×0,5 · #117 `codex_local_access_update_model_pricings` ×1 · #118 `codex_local_access_update_model_rules` ×0,5 · #119 `codex_local_access_update_port` ×0,5 · #120 `codex_local_access_update_request_payload_logging` ×0,5 |
| `D6b-007` | `commands/codex_local_access_commands.rs` | 3,5 | #121 `codex_local_access_update_routing_options` ×0,5 · #122 `codex_local_access_update_routing_strategy` ×0,5 · #123 `codex_local_access_update_timeout_presets` ×0,5 · #124 `codex_local_access_update_timeouts` ×0,5 · #125 `codex_local_access_update_upstream_proxy_config` ×0,5 · #203 `codex_restart_instance_gateway` ×0,5 · #219 `codex_stop_instance_gateway` ×0,5 |
| `D6b-008` | `commands/codex_path_recovery_commands.rs` | 1 | #64 `codex_local_access_activate` ×1 |
| `D6b-009` | `commands/system_backup_webdav.rs` | 1 | #336 `open_local_path` ×0,5 · #408 `windows_elevated_close_processes` ×0,5 |
| Dùng lại | `commands/account.rs` | 0 | #329 `load_account_group_snapshot` → D4-004 |
| Dùng lại | `commands/codex_model_provider_commands.rs` | 0 | #44 `codex_discover_remote_service` → D4-028 |
| Dùng lại | `commands/system.rs` | 0 | #331 `load_ui_preferences` → D4-066 · #333 `migrate_ui_preference_values` → D4-066 · #403 `update_ui_preference` → D4-066 |
| Dùng lại | `commands/system_app_commands.rs` | 0 | #374 `save_tray_platform_layout` → D4-057 |

#### 6b · Chuyển điểm phát và nghe

| Mã | Module hoặc nơi nghe | Giờ | # và sự kiện · P/N |
|---|---|---:|---|
| `E6b-001` | `modules/automation/mod.rs` | 2 | #417 `codex-local-access-state-updated` ×2 (6/4) |
| `E6b-002` | `modules/codex_local_access_probe_chat.rs` | 2 | #414 `codex-local-access-chat-test-stream` ×2 (1/2) |
| `E6b-003` | `modules/codex_local_access_request_logs.rs` | 1 | #415 `codex-local-access-model-pricing-reprice` ×1 (1/1) |
| `E6b-004` | `modules/codex_local_access_sidecar_runtime.rs` | 1 | #416 `codex-local-access-recovery-result` ×1 (1/1) |
| `E6b-005` | `modules/codex_local_access_usage_writer.rs` | 1 | #418 `codex-local-access-usage-committed` ×1 (1/1) |

#### 6c · Tách hàm và kiểm tra đăng ký

| Mã | Module | Giờ | # và lệnh tương ứng |
|---|---|---:|---|
| `D6c-001` | `commands/codex_client_proxy.rs` | 2 | #180 `codex_proxy_direct_hosts_get` ×0,5 · #181 `codex_proxy_direct_hosts_save` ×1 · #190 `codex_proxy_target_get` ×0,5 |
| `D6c-002` | `commands/codex_pelican.rs` | 6 | #140 `codex_pelican_active` ×2 · #141 `codex_pelican_artifact` ×2 · #143 `codex_pelican_cancel` ×2 |
| `D6c-003` | `commands/codex_pelican.rs` | 6 | #144 `codex_pelican_cleanup_expired` ×2 · #145 `codex_pelican_clear_all` ×2 · #146 `codex_pelican_delete` ×2 |
| `D6c-004` | `commands/codex_pelican.rs` | 6 | #147 `codex_pelican_dismiss` ×2 · #148 `codex_pelican_get` ×2 · #149 `codex_pelican_history` ×2 |
| `D6c-005` | `commands/codex_pelican.rs` | 6 | #151 `codex_pelican_retention_settings` ×2 · #152 `codex_pelican_retry` ×2 · #153 `codex_pelican_start` ×2 |
| `D6c-006` | `commands/codex_pelican.rs` | 2 | #154 `codex_pelican_update_retention_days` ×2 |
| `D6c-007` | `commands/codex_proxy_catalog.rs` | 6 | #162 `codex_proxy_catalog_bind` ×0,5 · #163 `codex_proxy_catalog_cancel` ×0,5 · #164 `codex_proxy_catalog_clear_default` ×0,5 · #165 `codex_proxy_catalog_dependencies` ×0,5 · #166 `codex_proxy_catalog_group_insecure` ×0,5 · #167 `codex_proxy_catalog_import` ×0,5 · #168 `codex_proxy_catalog_insecure` ×0,5 · #169 `codex_proxy_catalog_latency` ×0,5 · #170 `codex_proxy_catalog_list` ×0,5 · #171 `codex_proxy_catalog_network` ×0,5 · #172 `codex_proxy_catalog_preview` ×0,5 · #173 `codex_proxy_catalog_probe` ×0,5 |
| `D6c-008` | `commands/codex_proxy_catalog.rs` | 4 | #174 `codex_proxy_catalog_refresh` ×0,5 · #175 `codex_proxy_catalog_remove` ×0,5 · #176 `codex_proxy_catalog_rename` ×0,5 · #177 `codex_proxy_catalog_reorder` ×0,5 · #178 `codex_proxy_catalog_set_auto_update` ×0,5 · #179 `codex_proxy_catalog_set_default` ×0,5 · #188 `codex_proxy_strategy_remove` ×0,5 · #189 `codex_proxy_strategy_save` ×0,5 |
| `D6c-009` | `commands/codex_proxy_country.rs` | 4 | #27 `check_codex_proxy_country` ×1 · #298 `get_codex_proxy_country_checks` ×0,5 · #299 `get_codex_proxy_country_policy` ×0,5 · #300 `get_codex_proxy_env` ×0,5 · #353 `reset_damaged_codex_proxy_country_policies` ×0,5 · #381 `set_codex_proxy_country_policy` ×0,5 · #382 `set_codex_proxy_env` ×0,5 |
| `D6c-010` | `commands/codex_proxy_engine.rs` | 6 | #158 `codex_proxy_activity_clear` ×0,5 · #159 `codex_proxy_activity_set_enabled` ×0,5 · #160 `codex_proxy_activity_snapshot` ×0,5 · #161 `codex_proxy_activity_summary` ×0,5 · #182 `codex_proxy_engine_cancel` ×2 · #183 `codex_proxy_engine_install` ×2 |
| `D6c-011` | `commands/codex_proxy_engine.rs` | 6 | #184 `codex_proxy_engine_preflight` ×2 · #185 `codex_proxy_engine_status` ×2 · #186 `codex_proxy_engine_uninstall` ×2 |
| `D6c-012` | `commands/codex_proxy_engine.rs` | 1 | #187 `codex_proxy_instance_preflight` ×1 |
| `D6c-013` | `commands/codex_team.rs` | 6 | #224 `codex_team_accept_all_requests` ×0,5 · #225 `codex_team_accept_request` ×0,5 · #226 `codex_team_bulk_remove` ×0,5 · #227 `codex_team_bulk_status` ×0,5 · #228 `codex_team_cancel_email_check` ×0,5 · #229 `codex_team_cancel_invite` ×0,5 · #230 `codex_team_change_role` ×0,5 · #231 `codex_team_change_seat` ×0,5 · #232 `codex_team_check_emails` ×1 · #233 `codex_team_clear_cache` ×0,5 · #234 `codex_team_clear_web_session` ×0,5 |
| `D6c-014` | `commands/codex_team.rs` | 6 | #235 `codex_team_email_check_network` ×0,5 · #236 `codex_team_invite` ×0,5 · #237 `codex_team_list_invites` ×0,5 · #238 `codex_team_list_join_requests` ×0,5 · #239 `codex_team_list_members` ×0,5 · #240 `codex_team_overview` ×0,5 · #241 `codex_team_probe` ×0,5 · #242 `codex_team_remove_member` ×0,5 · #243 `codex_team_resend_invite` ×0,5 · #244 `codex_team_start_web_session` ×1 · #245 `codex_team_tasks` ×0,5 |
| `D6c-015` | `commands/codex_unified_proxy.rs` | 2 | #247 `codex_unified_proxy_apply` ×0,5 · #248 `codex_unified_proxy_disable` ×0,5 · #249 `codex_unified_proxy_get` ×0,5 · #250 `codex_unified_proxy_preview` ×0,5 |
| `D6c-016` | `commands/proxy_scanner.rs` | 3 | #341 `proxy_scanner_check_single` ×0,5 · #342 `proxy_scanner_fetch_url` ×0,5 · #343 `proxy_scanner_harvest_free` ×0,5 · #344 `proxy_scanner_start` ×1 · #345 `proxy_scanner_stop` ×0,5 |
| `D6c-017` | `commands/system_network_general.rs` | 1,5 | #313 `get_global_proxy_config` ×0,5 · #314 `get_platform_proxy_overrides` ×0,5 · #371 `save_global_proxy_config` ×0,5 |
| `D6c-018` | `modules/codex_pelican_preview.rs` | 4 | #142 `codex_pelican_browser` ×2 · #150 `codex_pelican_preview` ×2 |

#### 6c · Chuyển điểm phát và nghe

| Mã | Module hoặc nơi nghe | Giờ | # và sự kiện · P/N |
|---|---|---:|---|
| `E6c-001` | `modules/codex_pelican.rs` | 2 | #425 `codex://pelican-progress` ×2 (3/1) |
| `E6c-002` | `modules/codex_team/email_check.rs` | 2 | #423 `codex-team-email-check-progress` ×2 (3/1) |
| `E6c-003` | `modules/proxy_scanner.rs` | 5 | #453 `proxy-scanner:batch` ×2 (2/1) · #454 `proxy-scanner:done` ×1 (1/1) · #455 `proxy-scanner:progress` ×2 (1/1) |

<a id="ipc7"></a>

### Đợt 7 · 540 lệnh và 14 sự kiện · [về kế hoạch](#w7)

#### 7a · Tách hàm và kiểm tra đăng ký

| Mã | Module | Giờ | # và lệnh tương ứng |
|---|---|---:|---|
| `D7a-001` | `commands/claude_instance.rs` | 6 | #20 `claude_apply_cli_account_to_user_config` ×1 · #23 `claude_close_all_instances` ×0,5 · #24 `claude_create_instance` ×0,5 · #25 `claude_delete_instance` ×2 · #31 `claude_execute_instance_launch_command` ×0,5 · #34 `claude_get_instance_defaults` ×0,5 · #35 `claude_get_instance_launch_command` ×0,5 · #37 `claude_list_instances` ×0,5 |
| `D7a-002` | `commands/claude_instance.rs` | 2 | #38 `claude_open_instance_window` ×0,5 · #40 `claude_start_instance` ×0,5 · #41 `claude_stop_instance` ×0,5 · #43 `claude_update_instance` ×0,5 |
| `D7a-003` | `commands/claude.rs` | 4,5 | #21 `claude_cli_login_open` ×2 · #22 `claude_cli_login_status` ×2 · #26 `claude_desktop_gateway_list_models` ×0,5 |
| `D7a-004` | `commands/claude.rs` | 6 | #27 `claude_desktop_login_cancel` ×2 · #28 `claude_desktop_login_complete` ×2 · #29 `claude_desktop_login_start` ×2 |
| `D7a-005` | `commands/claude.rs` | 5,5 | #30 `claude_execute_cli_launch_command` ×1 · #32 `claude_get_cli_launch_command` ×1 · #33 `claude_get_desktop_login_component_storage` ×2 · #36 `claude_launch_cli` ×1 · #39 `claude_open_verification_window` ×0,5 |
| `D7a-006` | `commands/claude.rs` | 6 | #42 `claude_uninstall_desktop_login_component` ×2 · #96 `delete_claude_account` ×2 · #97 `delete_claude_accounts` ×2 |
| `D7a-007` | `commands/claude.rs` | 4,5 | #131 `export_claude_accounts` ×2 · #155 `get_claude_accounts_index_path` ×0,5 · #226 `import_claude_api_key` ×2 |
| `D7a-008` | `commands/claude.rs` | 6 | #227 `import_claude_cli_from_local` ×2 · #228 `import_claude_desktop_gateway` ×2 · #229 `import_claude_from_json` ×2 |
| `D7a-009` | `commands/claude.rs` | 6 | #306 `list_claude_accounts` ×0,5 · #374 `refresh_all_claude_quotas` ×1 · #391 `refresh_claude_quota` ×1 · #432 `switch_claude_account` ×2 · #465 `update_claude_account_note` ×0,5 · #466 `update_claude_account_plan` ×0,5 · #467 `update_claude_account_tags` ×0,5 |
| `D7a-010` | `commands/claude.rs` | 1 | #468 `update_claude_desktop_gateway` ×1 |
| `D7a-011` | `commands/cursor_instance.rs` | 6 | #84 `cursor_close_all_instances` ×0,5 · #85 `cursor_create_instance` ×0,5 · #86 `cursor_delete_instance` ×2 · #87 `cursor_get_instance_defaults` ×0,5 · #88 `cursor_list_instances` ×0,5 · #92 `cursor_open_instance_window` ×0,5 · #93 `cursor_start_instance` ×0,5 · #94 `cursor_stop_instance` ×0,5 · #95 `cursor_update_instance` ×0,5 |
| `D7a-012` | `commands/cursor.rs` | 5 | #3 `add_cursor_account_with_token` ×1 · #89 `cursor_oauth_login_cancel` ×2 · #90 `cursor_oauth_login_complete` ×2 |
| `D7a-013` | `commands/cursor.rs` | 6 | #91 `cursor_oauth_login_start` ×2 · #102 `delete_cursor_account` ×2 · #103 `delete_cursor_accounts` ×2 |
| `D7a-014` | `commands/cursor.rs` | 4,5 | #134 `export_cursor_accounts` ×2 · #158 `get_cursor_accounts_index_path` ×0,5 · #234 `import_cursor_from_json` ×2 |
| `D7a-015` | `commands/cursor.rs` | 5,5 | #235 `import_cursor_from_local` ×2 · #273 `inject_cursor_account` ×1 · #309 `list_cursor_accounts` ×0,5 · #377 `refresh_all_cursor_tokens` ×1 · #394 `refresh_cursor_token` ×1 |
| `D7a-016` | `commands/cursor.rs` | 1,5 | #413 `retry_cursor_failed_quotas` ×1 · #471 `update_cursor_account_tags` ×0,5 |
| `D7a-017` | `commands/github_copilot_instance.rs` | 6 | #197 `github_copilot_close_all_instances` ×0,5 · #198 `github_copilot_create_instance` ×0,5 · #199 `github_copilot_delete_instance` ×2 · #200 `github_copilot_get_instance_defaults` ×0,5 · #201 `github_copilot_list_instances` ×0,5 · #205 `github_copilot_open_instance_window` ×0,5 · #206 `github_copilot_start_instance` ×0,5 · #207 `github_copilot_stop_instance` ×0,5 · #208 `github_copilot_update_instance` ×0,5 |
| `D7a-018` | `commands/github_copilot.rs` | 5 | #4 `add_github_copilot_account_with_token` ×1 · #104 `delete_github_copilot_account` ×2 · #105 `delete_github_copilot_accounts` ×2 |
| `D7a-019` | `commands/github_copilot.rs` | 4,5 | #135 `export_github_copilot_accounts` ×2 · #161 `get_github_copilot_accounts_index_path` ×0,5 · #202 `github_copilot_oauth_login_cancel` ×2 |
| `D7a-020` | `commands/github_copilot.rs` | 6 | #203 `github_copilot_oauth_login_complete` ×2 · #204 `github_copilot_oauth_login_start` ×2 · #236 `import_github_copilot_from_json` ×2 |
| `D7a-021` | `commands/github_copilot.rs` | 6 | #237 `import_github_copilot_from_local` ×2 · #274 `inject_github_copilot_to_vscode` ×1 · #310 `list_github_copilot_accounts` ×0,5 · #378 `refresh_all_github_copilot_tokens` ×1 · #395 `refresh_github_copilot_token` ×1 · #472 `update_github_copilot_account_tags` ×0,5 |
| `D7a-022` | `commands/grok_instance.rs` | 6 | #209 `grok_close_all_instances` ×0,5 · #210 `grok_create_instance` ×0,5 · #211 `grok_delete_instance` ×2 · #213 `grok_execute_instance_launch_command` ×0,5 · #215 `grok_get_instance_defaults` ×0,5 · #216 `grok_get_instance_launch_command` ×0,5 · #217 `grok_list_instances` ×0,5 · #221 `grok_open_instance_window` ×0,5 · #222 `grok_start_instance` ×0,5 |
| `D7a-023` | `commands/grok_instance.rs` | 1 | #223 `grok_stop_instance` ×0,5 · #225 `grok_update_instance` ×0,5 |
| `D7a-024` | `commands/grok.rs` | 4,5 | #5 `add_grok_account_with_api_key` ×0,5 · #106 `delete_grok_account` ×2 · #107 `delete_grok_accounts` ×2 |
| `D7a-025` | `commands/grok.rs` | 5 | #136 `export_grok_accounts` ×2 · #162 `get_grok_accounts_index_path` ×0,5 · #163 `get_grok_current_account_id` ×0,5 · #212 `grok_execute_cli_install_command` ×2 |
| `D7a-026` | `commands/grok.rs` | 6 | #218 `grok_oauth_login_cancel` ×2 · #219 `grok_oauth_login_complete` ×2 · #220 `grok_oauth_login_start` ×2 |
| `D7a-027` | `commands/grok.rs` | 5,5 | #238 `import_grok_from_json` ×2 · #239 `import_grok_from_local` ×2 · #311 `list_grok_accounts` ×0,5 · #379 `refresh_all_grok_accounts` ×1 |
| `D7a-028` | `commands/grok.rs` | 4 | #396 `refresh_grok_account` ×1 · #433 `switch_grok_account` ×2 · #473 `update_grok_account_tags` ×0,5 · #474 `update_grok_account_working_dir` ×0,5 |
| `D7a-029` | `commands/kiro_instance.rs` | 6 | #291 `kiro_close_all_instances` ×0,5 · #292 `kiro_create_instance` ×0,5 · #293 `kiro_delete_instance` ×2 · #294 `kiro_get_instance_defaults` ×0,5 · #295 `kiro_list_instances` ×0,5 · #300 `kiro_open_instance_window` ×0,5 · #302 `kiro_start_instance` ×0,5 · #303 `kiro_stop_instance` ×0,5 · #304 `kiro_update_instance` ×0,5 |
| `D7a-030` | `commands/kiro.rs` | 5 | #6 `add_kiro_account_with_token` ×1 · #108 `delete_kiro_account` ×2 · #109 `delete_kiro_accounts` ×2 |
| `D7a-031` | `commands/kiro.rs` | 4,5 | #137 `export_kiro_accounts` ×2 · #164 `get_kiro_accounts_index_path` ×0,5 · #240 `import_kiro_from_json` ×2 |
| `D7a-032` | `commands/kiro.rs` | 5 | #241 `import_kiro_from_local` ×2 · #275 `inject_kiro_to_vscode` ×1 · #296 `kiro_oauth_login_cancel` ×2 |
| `D7a-033` | `commands/kiro.rs` | 6 | #297 `kiro_oauth_login_complete` ×2 · #298 `kiro_oauth_login_start` ×2 · #299 `kiro_oauth_submit_callback_url` ×2 |
| `D7a-034` | `commands/kiro.rs` | 5 | #301 `kiro_open_official_login` ×2 · #312 `list_kiro_accounts` ×0,5 · #380 `refresh_all_kiro_tokens` ×1 · #397 `refresh_kiro_token` ×1 · #475 `update_kiro_account_tags` ×0,5 |
| `D7a-035` | `commands/platform_account_proxy.rs` | 2 | #343 `platform_account_proxy_bind` ×0,5 · #344 `platform_account_proxy_clear` ×0,5 · #345 `platform_account_proxy_get` ×0,5 · #346 `platform_account_proxy_list` ×0,5 |
| `D7a-036` | `commands/platform_cookie_import.rs` | 5,5 | #347 `platform_cancel_j2team_cookie_import` ×0,5 · #348 `platform_cookie_support` ×0,5 · #349 `platform_delete_saved_j2team_cookies` ×2 · #350 `platform_import_j2team_cookies` ×2 · #351 `platform_list_saved_j2team_cookie_accounts` ×0,5 |
| `D7a-037` | `commands/platform_cookie_import.rs` | 1 | #352 `platform_refresh_from_saved_j2team_cookies` ×1 |
| `D7a-038` | `commands/provider_current.rs` | 1 | #172 `get_provider_current_account_id` ×1 |
| `D7a-039` | `commands/ssh_server.rs` | 5 | #116 `delete_ssh_server` ×2 · #316 `list_ssh_servers` ×0,5 · #428 `select_ssh_servers` ×0,5 · #430 `set_ssh_server_selected` ×0,5 · #437 `sync_current_codex_account_to_ssh_server` ×0,5 · #451 `test_ssh_server_connection` ×0,5 · #489 `upsert_ssh_server` ×0,5 |
| `D7a-040` | `commands/system_app_commands.rs` | 2 | #148 `external_import_fetch_import_url` ×2 |
| `D7a-041` | `commands/system_network_general.rs` | 1 | #170 `get_platform_proxy_config` ×0,5 · #420 `save_platform_proxy_config` ×0,5 |
| `D7a-042` | `commands/windsurf_instance.rs` | 6 | #491 `windsurf_close_all_instances` ×0,5 · #492 `windsurf_create_instance` ×0,5 · #493 `windsurf_delete_instance` ×2 · #494 `windsurf_get_instance_defaults` ×0,5 · #495 `windsurf_list_instances` ×0,5 · #496 `windsurf_open_instance_window` ×0,5 · #497 `windsurf_start_instance` ×0,5 · #498 `windsurf_stop_instance` ×0,5 · #499 `windsurf_update_instance` ×0,5 |
| `D7a-043` | `commands/windsurf.rs` | 6 | #9 `add_windsurf_account_with_devin_code` ×1 · #10 `add_windsurf_account_with_password` ×1 · #11 `add_windsurf_account_with_token` ×1 · #12 `add_windsurf_accounts_with_password` ×1 · #121 `delete_windsurf_account` ×2 |
| `D7a-044` | `commands/windsurf.rs` | 4,5 | #122 `delete_windsurf_accounts` ×2 · #143 `export_windsurf_accounts` ×2 · #189 `get_windsurf_accounts_index_path` ×0,5 |
| `D7a-045` | `commands/windsurf.rs` | 5,5 | #256 `import_windsurf_from_json` ×2 · #257 `import_windsurf_from_local` ×2 · #283 `inject_windsurf_to_vscode` ×1 · #319 `list_windsurf_accounts` ×0,5 |
| `D7a-046` | `commands/windsurf.rs` | 2,5 | #386 `refresh_all_windsurf_tokens` ×1 · #405 `refresh_windsurf_token` ×1 · #484 `update_windsurf_account_tags` ×0,5 |
| `D7a-047` | `modules/antigravity_ssh.rs` | 2,5 | #151 `get_antigravity_ssh_sync_config` ×1 · #305 `list_antigravity_ssh_targets` ×0,5 · #417 `save_antigravity_ssh_sync_config` ×1 |
| `D7a-048` | `modules/platform_quota_history.rs` | 0,5 | #171 `get_platform_quota_history` ×0,5 |
| Dùng lại | `commands/cli_launch_path.rs` | 0 | #169 `get_platform_launch_path` → D4-013 · #287 `inspect_cli_launch_path` → D6a-007 · #418 `save_cli_launch_path` → D6a-007 · #426 `scan_platform_launch_paths` → D4-013 |
| Dùng lại | `commands/codex_model_provider_commands.rs` | 0 | #82 `codex_list_model_provider_models` → D4-028 · #83 `codex_query_model_provider_usage` → D4-028 |
| Dùng lại | `commands/grok.rs` | 0 | #214 `grok_get_cli_status` → D4-041 · #224 `grok_update_cli_runtime_config` → D4-041 |
| Dùng lại | `commands/remote_config.rs` | 0 | #410 `remote_config_force_refresh` → D4-053 · #411 `remote_config_get_state` → D4-053 |
| Dùng lại | `commands/system.rs` | 0 | #325 `load_ui_preferences` → D4-066 · #326 `migrate_ui_preference_values` → D4-066 · #483 `update_ui_preference` → D4-066 |
| Dùng lại | `commands/system_app_commands.rs` | 0 | #130 `detect_app_path` → D4-055 · #423 `save_tray_platform_layout` → D4-057 · #425 `scan_app_launch_targets` → D4-057 · #429 `set_app_path` → D4-057 |
| Dùng lại | `commands/system_backup_webdav.rs` | 0 | #159 `get_downloads_dir` → D4-059 · #421 `save_text_file` → D4-059 |
| Dùng lại | `commands/system_network_general.rs` | 0 | #152 `get_available_terminals` → D4-064 · #160 `get_general_config` → D4-064 · #342 `patch_general_config` → D4-065 |

#### 7a · Chuyển điểm phát và nghe

| Mã | Module hoặc nơi nghe | Giờ | # và sự kiện · P/N |
|---|---|---:|---|
| `E7a-001` | `modules/claude_account_desktop_profile.rs` | 2 | #544 `claude:desktop-login-progress` ×2 (1/1) |
| `E7a-002` | `modules/platform_cookie_import.rs` | 2 | #548 `platform-j2team-cookie-import-progress` ×2 (2/1) |
| Dùng lại | `commands/account_auto_refresh.rs` | 0 | #541 `accounts:changed` → E4-001 (13/9) |

#### 7b · Tách hàm và kiểm tra đăng ký

| Mã | Module | Giờ | # và lệnh tương ứng |
|---|---|---:|---|
| `D7b-001` | `commands/codebuddy_cli.rs` | 5 | #48 `codebuddy_cli_launch` ×0,5 · #49 `codebuddy_cli_launch_command` ×0,5 · #50 `codebuddy_cli_terminal_follow_install` ×2 · #51 `codebuddy_cli_terminal_follow_status` ×2 |
| `D7b-002` | `commands/codebuddy_cli.rs` | 2,5 | #52 `codebuddy_cli_terminal_follow_uninstall` ×2 · #53 `codebuddy_cli_working_dir` ×0,5 |
| `D7b-003` | `commands/codebuddy_cn_instance.rs` | 6 | #55 `codebuddy_cn_close_all_instances` ×0,5 · #56 `codebuddy_cn_create_instance` ×0,5 · #57 `codebuddy_cn_delete_instance` ×2 · #58 `codebuddy_cn_get_instance_defaults` ×0,5 · #59 `codebuddy_cn_list_instances` ×0,5 · #63 `codebuddy_cn_open_instance_window` ×0,5 · #64 `codebuddy_cn_start_instance` ×0,5 · #65 `codebuddy_cn_stop_instance` ×0,5 · #66 `codebuddy_cn_update_instance` ×0,5 |
| `D7b-004` | `commands/codebuddy_cn.rs` | 5 | #2 `add_codebuddy_cn_account_with_token` ×1 · #60 `codebuddy_cn_oauth_login_cancel` ×2 · #61 `codebuddy_cn_oauth_login_complete` ×2 |
| `D7b-005` | `commands/codebuddy_cn.rs` | 6 | #62 `codebuddy_cn_oauth_login_start` ×2 · #67 `codebuddy_cn_wxide_login_cancel` ×2 · #68 `codebuddy_cn_wxide_login_complete` ×2 |
| `D7b-006` | `commands/codebuddy_cn.rs` | 6 | #69 `codebuddy_cn_wxide_login_start` ×2 · #100 `delete_codebuddy_cn_account` ×2 · #101 `delete_codebuddy_cn_accounts` ×2 |
| `D7b-007` | `commands/codebuddy_cn.rs` | 4,5 | #133 `export_codebuddy_cn_accounts` ×2 · #157 `get_codebuddy_cn_accounts_index_path` ×0,5 · #230 `import_codebuddy_cn_from_json` ×2 |
| `D7b-008` | `commands/codebuddy_cn.rs` | 6 | #231 `import_codebuddy_cn_from_local` ×2 · #268 `inject_codebuddy_cn_to_cli` ×0,5 · #270 `inject_codebuddy_cn_to_vscode` ×1 · #271 `inject_codebuddy_cn_to_vscode_ext` ×0,5 · #289 `issue_inject_confirm_token` ×0,5 · #308 `list_codebuddy_cn_accounts` ×0,5 · #375 `refresh_all_codebuddy_cn_tokens` ×1 |
| `D7b-009` | `commands/codebuddy_cn.rs` | 2,5 | #392 `refresh_codebuddy_cn_token` ×1 · #436 `sync_codebuddy_cn_to_workbuddy` ×1 · #470 `update_codebuddy_cn_account_tags` ×0,5 |
| `D7b-010` | `commands/codebuddy_instance.rs` | 6 | #54 `codebuddy_close_all_instances` ×0,5 · #70 `codebuddy_create_instance` ×0,5 · #71 `codebuddy_delete_instance` ×2 · #72 `codebuddy_get_instance_defaults` ×0,5 · #73 `codebuddy_list_instances` ×0,5 · #78 `codebuddy_open_instance_window` ×0,5 · #79 `codebuddy_start_instance` ×0,5 · #80 `codebuddy_stop_instance` ×0,5 · #81 `codebuddy_update_instance` ×0,5 |
| `D7b-011` | `commands/codebuddy_session.rs` | 1 | #74 `codebuddy_list_session_overview` ×0,5 · #512 `workbuddy_rebind_workspace` ×0,5 |
| `D7b-012` | `commands/codebuddy.rs` | 5 | #1 `add_codebuddy_account_with_token` ×1 · #75 `codebuddy_oauth_login_cancel` ×2 · #76 `codebuddy_oauth_login_complete` ×2 |
| `D7b-013` | `commands/codebuddy.rs` | 6 | #77 `codebuddy_oauth_login_start` ×2 · #98 `delete_codebuddy_account` ×2 · #99 `delete_codebuddy_accounts` ×2 |
| `D7b-014` | `commands/codebuddy.rs` | 4,5 | #132 `export_codebuddy_accounts` ×2 · #156 `get_codebuddy_accounts_index_path` ×0,5 · #232 `import_codebuddy_from_json` ×2 |
| `D7b-015` | `commands/codebuddy.rs` | 6 | #233 `import_codebuddy_from_local` ×2 · #272 `inject_codebuddy_to_vscode` ×1 · #307 `list_codebuddy_accounts` ×0,5 · #376 `refresh_all_codebuddy_tokens` ×1 · #393 `refresh_codebuddy_token` ×1 · #469 `update_codebuddy_account_tags` ×0,5 |
| `D7b-016` | `commands/jetbrains.rs` | 1 | #269 `inject_codebuddy_cn_to_jetbrains` ×0,5 · #290 `jetbrains_list_targets` ×0,5 |
| `D7b-017` | `commands/provider_current.rs` | 0,5 | #188 `get_trae_current_accounts` ×0,5 |
| `D7b-018` | `commands/qoder_cn.rs` | 4,5 | #18 `claim_qoder_cn_checkin` ×0,5 · #114 `delete_qoder_cn_account` ×2 · #115 `delete_qoder_cn_accounts` ×2 |
| `D7b-019` | `commands/qoder_cn.rs` | 5 | #140 `export_qoder_cn_accounts` ×2 · #174 `get_qoder_cn_accounts_index_path` ×0,5 · #175 `get_qoder_cn_checkin_status` ×0,5 · #244 `import_qoder_cn_from_json` ×2 |
| `D7b-020` | `commands/qoder_cn.rs` | 6 | #245 `import_qoder_cn_from_local` ×2 · #246 `import_qoder_cn_native` ×2 · #278 `inject_qoder_cn_account` ×1 · #279 `inject_qoder_cn_native` ×1 |
| `D7b-021` | `commands/qoder_cn.rs` | 4,5 | #315 `list_qoder_cn_accounts` ×0,5 · #357 `qoder_cn_oauth_login_cancel` ×2 · #358 `qoder_cn_oauth_login_complete` ×2 |
| `D7b-022` | `commands/qoder_cn.rs` | 5,5 | #359 `qoder_cn_oauth_login_peek` ×2 · #360 `qoder_cn_oauth_login_start` ×2 · #369 `qoder_open_client` ×0,5 · #382 `refresh_all_qoder_cn_tokens` ×1 |
| `D7b-023` | `commands/qoder_cn.rs` | 1,5 | #399 `refresh_qoder_cn_token` ×1 · #478 `update_qoder_cn_account_tags` ×0,5 |
| `D7b-024` | `commands/qoder_instance.rs` | 6 | #356 `qoder_close_all_instances` ×0,5 · #361 `qoder_create_instance` ×0,5 · #362 `qoder_delete_instance` ×2 · #363 `qoder_get_instance_defaults` ×0,5 · #364 `qoder_list_instances` ×0,5 · #370 `qoder_open_instance_window` ×0,5 · #371 `qoder_start_instance` ×0,5 · #372 `qoder_stop_instance` ×0,5 · #373 `qoder_update_instance` ×0,5 |
| `D7b-025` | `commands/qoder.rs` | 6 | #112 `delete_qoder_account` ×2 · #113 `delete_qoder_accounts` ×2 · #139 `export_qoder_accounts` ×2 |
| `D7b-026` | `commands/qoder.rs` | 4,5 | #173 `get_qoder_accounts_index_path` ×0,5 · #247 `import_qoder_from_json` ×2 · #248 `import_qoder_from_local` ×2 |
| `D7b-027` | `commands/qoder.rs` | 4,5 | #249 `import_qoder_native` ×2 · #277 `inject_qoder_account` ×1 · #280 `inject_qoder_native` ×1 · #314 `list_qoder_accounts` ×0,5 |
| `D7b-028` | `commands/qoder.rs` | 6 | #365 `qoder_oauth_login_cancel` ×2 · #366 `qoder_oauth_login_complete` ×2 · #367 `qoder_oauth_login_peek` ×2 |
| `D7b-029` | `commands/qoder.rs` | 4,5 | #368 `qoder_oauth_login_start` ×2 · #383 `refresh_all_qoder_tokens` ×1 · #400 `refresh_qoder_token` ×1 · #477 `update_qoder_account_tags` ×0,5 |
| `D7b-030` | `commands/trae_instance.rs` | 6 | #452 `trae_close_all_instances` ×0,5 · #453 `trae_create_instance` ×0,5 · #454 `trae_delete_instance` ×2 · #455 `trae_get_instance_defaults` ×0,5 · #456 `trae_list_instances` ×0,5 · #461 `trae_open_instance_window` ×0,5 · #462 `trae_start_instance` ×0,5 · #463 `trae_stop_instance` ×0,5 · #464 `trae_update_instance` ×0,5 |
| `D7b-031` | `commands/trae.rs` | 6 | #8 `add_trae_account_with_token` ×1 · #19 `claim_trae_checkin` ×0,5 · #45 `clear_trae_auto_checkin_logs` ×0,5 · #119 `delete_trae_account` ×2 · #120 `delete_trae_accounts` ×2 |
| `D7b-032` | `commands/trae.rs` | 6 | #142 `export_trae_accounts` ×2 · #184 `get_trae_accounts_index_path` ×0,5 · #185 `get_trae_auto_checkin_config` ×0,5 · #186 `get_trae_auto_checkin_logs` ×0,5 · #187 `get_trae_checkin_status` ×0,5 · #254 `import_trae_from_json` ×2 |
| `D7b-033` | `commands/trae.rs` | 5,5 | #255 `import_trae_from_local` ×2 · #282 `inject_trae_account` ×1 · #318 `list_trae_accounts` ×0,5 · #385 `refresh_all_trae_tokens` ×1 · #403 `refresh_trae_token` ×1 |
| `D7b-034` | `commands/trae.rs` | 4,5 | #404 `refresh_trae_tokens_for_platform` ×1 · #415 `run_trae_auto_checkin_now` ×1 · #422 `save_trae_auto_checkin_config` ×0,5 · #457 `trae_oauth_login_cancel` ×2 |
| `D7b-035` | `commands/trae.rs` | 6 | #458 `trae_oauth_login_complete` ×2 · #459 `trae_oauth_login_start` ×2 · #460 `trae_oauth_submit_callback_url` ×2 |
| `D7b-036` | `commands/trae.rs` | 0,5 | #482 `update_trae_account_tags` ×0,5 |
| `D7b-037` | `commands/workbuddy.rs` | 2,5 | #17 `checkin_workbuddy` ×1 · #154 `get_checkin_status_workbuddy` ×0,5 · #438 `sync_workbuddy_to_codebuddy_cn` ×1 |
| Dùng lại | `commands/system_app_commands.rs` | 0 | #165 `get_local_timezone` → D4-055 · #340 `open_folder` → D4-056 |

#### 7b · Chuyển điểm phát và nghe

| Mã | Module hoặc nơi nghe | Giờ | # và sự kiện · P/N |
|---|---|---:|---|
| `E7b-001` | `modules/minimax_code_auto_checkin.rs` | 2 | #546 `minimax-code-auto-checkin-config-changed` ×2 (2/1) |
| `E7b-002` | `modules/trae_auto_checkin.rs` | 5 | #550 `trae-auto-checkin-accounts-changed` ×1 (1/1) · #551 `trae-auto-checkin-config-changed` ×2 (2/1) · #552 `trae-auto-checkin-logs-changed` ×2 (2/1) |
| `E7b-003` | `modules/workbuddy_auto_checkin.rs` | 2 | #553 `workbuddy-auto-checkin-config-changed` ×2 (2/1) |
| Dùng lại | `src/App.tsx` | 0 | #542 `accounts:current-changed` → E6a-024 (0/6) |
| Dùng lại | `modules/client_initialization.rs` | 0 | #545 `client-initialization-progress` → E4-006 (1/1) |

#### 7c · Tách hàm và kiểm tra đăng ký

| Mã | Module | Giờ | # và lệnh tương ứng |
|---|---|---:|---|
| `D7c-001` | `commands/minimax_code_instance.rs` | 6 | #327 `minimax_code_close_all_instances` ×0,5 · #328 `minimax_code_create_instance` ×0,5 · #329 `minimax_code_delete_instance` ×2 · #330 `minimax_code_get_instance_defaults` ×0,5 · #331 `minimax_code_list_instances` ×0,5 · #336 `minimax_code_open_instance_window` ×0,5 · #337 `minimax_code_start_instance` ×0,5 · #338 `minimax_code_stop_instance` ×0,5 · #339 `minimax_code_update_instance` ×0,5 |
| `D7c-002` | `commands/minimax_code.rs` | 4,5 | #7 `add_minimax_code_account_with_token` ×1 · #16 `checkin_minimax_code` ×1 · #44 `clear_minimax_code_auto_checkin_logs` ×0,5 · #110 `delete_minimax_code_account` ×2 |
| `D7c-003` | `commands/minimax_code.rs` | 6 | #111 `delete_minimax_code_accounts` ×2 · #138 `export_minimax_code_accounts` ×2 · #153 `get_checkin_status_minimax_code` ×0,5 · #166 `get_minimax_code_accounts_index_path` ×0,5 · #167 `get_minimax_code_auto_checkin_config` ×0,5 · #168 `get_minimax_code_auto_checkin_logs` ×0,5 |
| `D7c-004` | `commands/minimax_code.rs` | 5,5 | #242 `import_minimax_code_from_json` ×2 · #243 `import_minimax_code_from_local` ×2 · #276 `inject_minimax_code_to_client` ×1 · #313 `list_minimax_code_accounts` ×0,5 |
| `D7c-005` | `commands/minimax_code.rs` | 6 | #332 `minimax_code_oauth_login_cancel` ×2 · #333 `minimax_code_oauth_login_complete` ×2 · #334 `minimax_code_oauth_login_peek` ×2 |
| `D7c-006` | `commands/minimax_code.rs` | 6 | #335 `minimax_code_oauth_login_start` ×2 · #381 `refresh_all_minimax_code_tokens` ×1 · #398 `refresh_minimax_code_token` ×1 · #414 `run_minimax_code_auto_checkin_now` ×1 · #419 `save_minimax_code_auto_checkin_config` ×0,5 · #476 `update_minimax_code_account_tags` ×0,5 |
| `D7c-007` | `commands/t3code_instance.rs` | 6 | #439 `t3code_close_all_instances` ×0,5 · #440 `t3code_create_instance` ×0,5 · #441 `t3code_delete_instance` ×2 · #442 `t3code_get_instance_defaults` ×0,5 · #445 `t3code_list_instances` ×0,5 · #446 `t3code_open_instance_window` ×0,5 · #447 `t3code_start_instance` ×0,5 · #448 `t3code_stop_instance` ×0,5 · #450 `t3code_update_instance` ×0,5 |
| `D7c-008` | `commands/t3code.rs` | 5 | #15 `bind_t3code_provider_instance_account` ×1 · #117 `delete_t3code_account` ×2 · #118 `delete_t3code_accounts` ×2 |
| `D7c-009` | `commands/t3code.rs` | 6 | #141 `export_t3code_accounts` ×2 · #176 `get_t3code_accounts_index_path` ×0,5 · #177 `get_t3code_api_service_quota` ×0,5 · #178 `get_t3code_current_account_id` ×0,5 · #179 `get_t3code_native_settings` ×0,5 · #180 `get_t3code_privacy_settings` ×0,5 · #181 `get_t3code_provider_runtime_status` ×0,5 · #182 `get_t3code_provider_workspace` ×0,5 · #183 `get_t3code_usage_summary` ×0,5 |
| `D7c-010` | `commands/t3code.rs` | 6 | #250 `import_t3code_from_file` ×2 · #251 `import_t3code_from_json` ×2 · #252 `import_t3code_from_local` ×2 |
| `D7c-011` | `commands/t3code.rs` | 5,5 | #253 `import_t3code_token` ×2 · #281 `inject_t3code_account` ×1 · #317 `list_t3code_accounts` ×0,5 · #355 `promote_t3code_provider_account` ×1 · #384 `refresh_all_t3code_accounts` ×1 |
| `D7c-012` | `commands/t3code.rs` | 5 | #401 `refresh_t3code_account` ×1 · #402 `refresh_t3code_provider_account_quota` ×1 · #412 `remove_t3code_provider_instance` ×1 · #434 `switch_t3code_provider_instance_account` ×2 |
| `D7c-013` | `commands/t3code.rs` | 5,5 | #443 `t3code_install_antigravity_runtime` ×2 · #444 `t3code_launch_current` ×0,5 · #449 `t3code_sync_provider_launch_paths` ×0,5 · #479 `update_t3code_account_tags` ×0,5 · #480 `update_t3code_native_settings` ×0,5 · #481 `update_t3code_privacy_settings` ×0,5 · #490 `upsert_t3code_provider_instance` ×1 |
| `D7c-014` | `commands/workbuddy_ai.rs` | 5 | #14 `add_workbuddy_ai_account_with_token` ×1 · #125 `delete_workbuddy_ai_accounts` ×2 · #145 `export_workbuddy_ai_accounts` ×2 |
| `D7c-015` | `commands/workbuddy_ai.rs` | 5,5 | #258 `import_workbuddy_ai_from_json` ×2 · #259 `import_workbuddy_ai_from_local` ×2 · #321 `list_workbuddy_ai_accounts` ×0,5 · #387 `refresh_all_workbuddy_ai_tokens` ×0,5 · #406 `refresh_workbuddy_ai_token` ×0,5 |
| `D7c-016` | `commands/workbuddy_ai.rs` | 4,5 | #435 `switch_workbuddy_ai_account` ×2 · #486 `update_workbuddy_ai_account_tags` ×0,5 · #500 `workbuddy_ai_oauth_login_cancel` ×2 |
| `D7c-017` | `commands/workbuddy_ai.rs` | 4 | #501 `workbuddy_ai_oauth_login_complete` ×2 · #502 `workbuddy_ai_oauth_login_start` ×2 |
| `D7c-018` | `commands/workbuddy_instance.rs` | 6 | #503 `workbuddy_close_all_instances` ×0,5 · #504 `workbuddy_create_instance` ×0,5 · #505 `workbuddy_delete_instance` ×2 · #506 `workbuddy_get_instance_defaults` ×0,5 · #507 `workbuddy_list_instances` ×0,5 · #511 `workbuddy_open_instance_window` ×0,5 · #513 `workbuddy_start_instance` ×0,5 · #514 `workbuddy_stop_instance` ×0,5 · #515 `workbuddy_update_instance` ×0,5 |
| `D7c-019` | `commands/workbuddy.rs` | 5,5 | #13 `add_workbuddy_account_with_token` ×1 · #46 `clear_workbuddy_auto_checkin_logs` ×0,5 · #123 `delete_workbuddy_account` ×2 · #124 `delete_workbuddy_accounts` ×2 |
| `D7c-020` | `commands/workbuddy.rs` | 5,5 | #144 `export_workbuddy_accounts` ×2 · #149 `fetch_codebuddy_cn_cloud_models` ×0,5 · #150 `fetch_workbuddy_cloud_models` ×0,5 · #190 `get_workbuddy_accounts_index_path` ×0,5 · #191 `get_workbuddy_auto_checkin_config` ×0,5 · #192 `get_workbuddy_auto_checkin_logs` ×0,5 · #193 `get_workbuddy_credit_packages` ×0,5 · #194 `get_workbuddy_recent_credit_usage` ×0,5 |
| `D7c-021` | `commands/workbuddy.rs` | 6 | #260 `import_workbuddy_from_json` ×2 · #261 `import_workbuddy_from_local` ×2 · #284 `inject_workbuddy_to_vscode` ×1 · #320 `list_workbuddy_accounts` ×0,5 · #353 `probe_codebuddy_cn_model` ×0,5 |
| `D7c-022` | `commands/workbuddy.rs` | 5 | #354 `probe_workbuddy_model` ×0,5 · #388 `refresh_all_workbuddy_tokens` ×1 · #407 `refresh_workbuddy_token` ×1 · #416 `run_workbuddy_auto_checkin_now` ×1 · #424 `save_workbuddy_auto_checkin_config` ×0,5 · #431 `stage_workbuddy_auto_checkin_legacy_logs` ×0,5 · #485 `update_workbuddy_account_tags` ×0,5 |
| `D7c-023` | `commands/workbuddy.rs` | 6 | #508 `workbuddy_oauth_login_cancel` ×2 · #509 `workbuddy_oauth_login_complete` ×2 · #510 `workbuddy_oauth_login_start` ×2 |
| `D7c-024` | `commands/zcode_instance.rs` | 6 | #516 `zcode_close_all_instances` ×0,5 · #517 `zcode_create_instance` ×0,5 · #518 `zcode_delete_instance` ×2 · #519 `zcode_get_instance_defaults` ×0,5 · #520 `zcode_list_instances` ×0,5 · #526 `zcode_open_instance_window` ×0,5 · #527 `zcode_start_instance` ×0,5 · #528 `zcode_stop_instance` ×0,5 · #529 `zcode_update_instance` ×0,5 |
| `D7c-025` | `commands/zcode.rs` | 6 | #126 `delete_zcode_account` ×2 · #127 `delete_zcode_accounts` ×2 · #146 `export_zcode_accounts` ×2 |
| `D7c-026` | `commands/zcode.rs` | 5 | #195 `get_zcode_accounts_index_path` ×0,5 · #196 `get_zcode_current_account_id` ×0,5 · #262 `import_zcode_api_key` ×2 · #263 `import_zcode_from_file` ×2 |
| `D7c-027` | `commands/zcode.rs` | 5,5 | #264 `import_zcode_from_json` ×2 · #265 `import_zcode_from_local` ×2 · #285 `inject_zcode_account` ×1 · #323 `list_zcode_accounts` ×0,5 |
| `D7c-028` | `commands/zcode.rs` | 4,5 | #389 `refresh_all_zcode_accounts` ×1 · #408 `refresh_zcode_account` ×1 · #487 `update_zcode_account_tags` ×0,5 · #521 `zcode_oauth_login_cancel` ×2 |
| `D7c-029` | `commands/zcode.rs` | 6 | #522 `zcode_oauth_login_complete` ×2 · #523 `zcode_oauth_login_start` ×2 · #524 `zcode_oauth_open_window` ×2 |
| `D7c-030` | `commands/zcode.rs` | 2 | #525 `zcode_oauth_submit_callback_url` ×2 |
| `D7c-031` | `commands/zed.rs` | 6 | #128 `delete_zed_account` ×2 · #129 `delete_zed_accounts` ×2 · #147 `export_zed_accounts` ×2 |
| `D7c-032` | `commands/zed.rs` | 5,5 | #266 `import_zed_from_json` ×2 · #267 `import_zed_from_local` ×2 · #286 `inject_zed_account` ×1 · #324 `list_zed_accounts` ×0,5 |
| `D7c-033` | `commands/zed.rs` | 4,5 | #390 `refresh_all_zed_tokens` ×1 · #409 `refresh_zed_token` ×1 · #488 `update_zed_account_tags` ×0,5 · #530 `zed_focus_default_session` ×0,5 · #531 `zed_get_runtime_status` ×0,5 · #532 `zed_logout_current_account` ×1 |
| `D7c-034` | `commands/zed.rs` | 6 | #533 `zed_oauth_login_cancel` ×2 · #534 `zed_oauth_login_complete` ×2 · #535 `zed_oauth_login_peek` ×2 |
| `D7c-035` | `commands/zed.rs` | 5,5 | #536 `zed_oauth_login_start` ×2 · #537 `zed_oauth_submit_callback_url` ×2 · #538 `zed_restart_default_session` ×0,5 · #539 `zed_start_default_session` ×0,5 · #540 `zed_stop_default_session` ×0,5 |
| `D7c-036` | `modules/workbuddy_log_limits.rs` | 0,5 | #427 `scan_workbuddy_log_limits` ×0,5 |
| `D7c-037` | `modules/workbuddy_webview.rs` | 6 | #47 `close_workbuddy_webview` ×2 · #288 `is_workbuddy_webview_supported` ×2 · #322 `list_workbuddy_webview_sessions` ×2 |
| `D7c-038` | `modules/workbuddy_webview.rs` | 2 | #341 `open_workbuddy_webview` ×2 |

#### 7c · Chuyển điểm phát và nghe

| Mã | Module hoặc nơi nghe | Giờ | # và sự kiện · P/N |
|---|---|---:|---|
| `E7c-001` | `commands/minimax_code.rs` | 2 | #547 `minimax-code-auto-checkin-logs-changed` ×2 (3/1) |
| `E7c-002` | `modules/automation/rate_limits.rs` | 1 | #543 `automation:codebuddy-rate-limits` ×1 (1/1) |
| `E7c-003` | `modules/t3code_app_injection.rs` | 2 | #549 `t3code-provider-binding-changed` ×2 (1/2) |
| `E7c-004` | `modules/workbuddy_auto_checkin.rs` | 2 | #554 `workbuddy-auto-checkin-logs-changed` ×2 (2/1) |

<a id="ipc8"></a>

### Đợt 8 · 187 lệnh và 12 sự kiện · [về kế hoạch](#w8)

#### 8 · Tách hàm và kiểm tra đăng ký

| Mã | Module | Giờ | # và lệnh tương ứng |
|---|---|---:|---|
| `D8-001` | `commands/activity.rs` | 4,5 | #1 `activity_clear` ×0,5 · #2 `activity_export` ×0,5 · #3 `activity_list` ×0,5 · #4 `activity_open_directory` ×0,5 · #5 `activity_record` ×0,5 · #6 `activity_stats` ×0,5 · #18 `app_footprint_clear` ×0,5 · #19 `app_footprint_open` ×0,5 · #20 `app_footprint_scan` ×0,5 |
| `D8-002` | `commands/announcement.rs` | 1 | #9 `announcement_force_refresh_top_right_ad` ×0,5 · #12 `announcement_get_top_right_ad` ×0,5 |
| `D8-003` | `commands/desktop_cli.rs` | 2 | #33 `desktop_cli_install` ×2 |
| `D8-004` | `commands/free_claude.rs` | 2 | #39 `free_claude_probe_provider` ×0,5 · #40 `free_claude_save_env` ×0,5 · #41 `free_claude_start_server` ×0,5 · #42 `free_claude_stop_server` ×0,5 |
| `D8-005` | `commands/handoff_mesh.rs` | 6 | #28 `context_engine_get_doctor` ×0,5 · #29 `context_engine_install_v2_plugin` ×2 · #30 `context_engine_uninstall_v2_plugin` ×2 · #46 `handoff_continue_in_app` ×1 · #47 `handoff_create_manual_snapshot` ×0,5 |
| `D8-006` | `commands/handoff_mesh.rs` | 5,5 | #48 `handoff_delete_snapshot` ×2 · #50 `handoff_save_settings` ×0,5 · #51 `handoff_scan_live_sessions` ×0,5 · #65 `mcp_bridge_connect_target` ×0,5 · #66 `mcp_bridge_disconnect_target` ×0,5 · #67 `mcp_bridge_get_overview` ×0,5 · #68 `mesh_create_artifact_from_ui` ×0,5 · #69 `mesh_create_task_from_ui` ×0,5 |
| `D8-007` | `commands/handoff_mesh.rs` | 5 | #70 `mesh_delete_artifact` ×2 · #71 `mesh_delete_task` ×2 · #72 `mesh_force_release_lock` ×0,5 · #73 `mesh_update_task_status_from_ui` ×0,5 |
| `D8-008` | `commands/in_app_terminal.rs` | 5 | #25 `cli_list_quick_tools` ×0,5 · #53 `in_app_launch_ide` ×0,5 · #54 `in_app_terminal_create` ×2 · #55 `in_app_terminal_kill` ×2 |
| `D8-009` | `commands/in_app_terminal.rs` | 6 | #56 `in_app_terminal_list` ×2 · #57 `in_app_terminal_resize` ×2 · #58 `in_app_terminal_write` ×2 |
| `D8-010` | `commands/instance_storage_cleanup.rs` | 4 | #22 `cancel_storage_overview_scan` ×0,5 · #32 `delete_orphan_instance_dirs` ×2 · #167 `read_cached_storage_overview` ×0,5 · #170 `refresh_storage_overview` ×0,5 · #176 `scan_orphan_instance_dirs` ×0,5 |
| `D8-011` | `commands/jailbreaks.rs` | 0,5 | #59 `jailbreaks_get_content` ×0,5 |
| `D8-012` | `commands/logs.rs` | 1 | #63 `logs_get_snapshot` ×0,5 · #64 `logs_open_log_directory` ×0,5 |
| `D8-013` | `commands/muse_studio.rs` | 6 | #113 `muse_studio_close` ×0,5 · #114 `muse_studio_frame` ×0,5 · #115 `muse_studio_hide` ×0,5 · #116 `muse_studio_list_projects` ×0,5 · #117 `muse_studio_new_project_from_assets` ×0,5 · #118 `muse_studio_open` ×1 · #119 `muse_studio_render` ×1 · #120 `muse_studio_set_bounds` ×1 · #121 `muse_studio_status` ×0,5 |
| `D8-014` | `commands/muse.rs` | 6 | #74 `muse_browser_close_tab` ×1 · #75 `muse_browser_hide_all` ×1 · #76 `muse_browser_navigate` ×1 · #77 `muse_browser_set_bounds` ×1 · #78 `muse_cancel_job` ×0,5 · #79 `muse_check_account` ×0,5 · #80 `muse_clear_studio_chat` ×0,5 · #81 `muse_create_account` ×0,5 |
| `D8-015` | `commands/muse.rs` | 4,5 | #82 `muse_create_api_key` ×0,5 · #83 `muse_create_employee` ×0,5 · #84 `muse_create_employee_snapshot` ×0,5 · #85 `muse_create_employee_task` ×0,5 · #86 `muse_create_proxy` ×0,5 · #87 `muse_delete_account` ×2 |
| `D8-016` | `commands/muse.rs` | 6 | #88 `muse_delete_asset` ×2 · #89 `muse_delete_employee` ×2 · #90 `muse_delete_proxy` ×2 |
| `D8-017` | `commands/muse.rs` | 6 | #91 `muse_export_employee_zip` ×2 · #92 `muse_generate_pairing_code` ×0,5 · #94 `muse_import_employee_zip` ×2 · #95 `muse_list_employee_files` ×0,5 · #96 `muse_list_employee_snapshots` ×0,5 · #97 `muse_list_employee_swaps` ×0,5 |
| `D8-018` | `commands/muse.rs` | 5,5 | #98 `muse_list_task_turns` ×0,5 · #99 `muse_open_asset_folder` ×0,5 · #100 `muse_open_login_window` ×2 · #101 `muse_parse_and_save_quota` ×0,5 · #102 `muse_read_employee_file` ×0,5 · #103 `muse_reply_employee_task` ×0,5 · #104 `muse_rescan_library` ×0,5 · #105 `muse_reset_circuit_breaker` ×0,5 |
| `D8-019` | `commands/muse.rs` | 6 | #106 `muse_restore_employee_snapshot` ×2 · #107 `muse_retry_job` ×0,5 · #108 `muse_revoke_api_key` ×0,5 · #109 `muse_run_employee_swap` ×0,5 · #110 `muse_start_extend_chain` ×0,5 · #111 `muse_start_gateway` ×0,5 · #112 `muse_stop_gateway` ×0,5 · #122 `muse_submit_batch` ×0,5 · #123 `muse_submit_job` ×0,5 |
| `D8-020` | `commands/muse.rs` | 5 | #124 `muse_sync_login_cookies` ×2 · #125 `muse_sync_remote_media` ×0,5 · #126 `muse_test_proxy` ×0,5 · #127 `muse_toggle_asset_favorite` ×0,5 · #128 `muse_update_account_cookies` ×0,5 · #129 `muse_update_account_settings` ×0,5 · #130 `muse_write_employee_file` ×0,5 |
| `D8-021` | `commands/qwen.rs` | 5,5 | #132 `qwen_add_memory` ×0,5 · #133 `qwen_cancel_llama_install` ×2 · #134 `qwen_cancel_model_download` ×0,5 · #135 `qwen_chat_send` ×1 · #136 `qwen_chat_stop` ×0,5 · #137 `qwen_compact_conversation` ×0,5 · #138 `qwen_create_conversation` ×0,5 |
| `D8-022` | `commands/qwen.rs` | 6 | #139 `qwen_delete_conversation` ×2 · #140 `qwen_delete_memory` ×2 · #141 `qwen_delete_project` ×2 |
| `D8-023` | `commands/qwen.rs` | 6 | #142 `qwen_delete_skill` ×2 · #143 `qwen_detect_hardware` ×0,5 · #144 `qwen_download_gguf_model` ×1 · #146 `qwen_get_llama_install_status` ×2 · #147 `qwen_get_messages` ×0,5 |
| `D8-024` | `commands/qwen.rs` | 6 | #148 `qwen_install_llama_server` ×2 · #149 `qwen_list_conversations` ×0,5 · #150 `qwen_list_llama_engines` ×0,5 · #151 `qwen_list_local_models` ×0,5 · #152 `qwen_list_memories` ×0,5 · #153 `qwen_list_projects` ×0,5 · #154 `qwen_list_skills` ×0,5 · #155 `qwen_rename_conversation` ×0,5 · #156 `qwen_run_benchmark` ×0,5 |
| `D8-025` | `commands/qwen.rs` | 6 | #157 `qwen_save_config` ×0,5 · #158 `qwen_save_project` ×0,5 · #159 `qwen_save_skill` ×0,5 · #160 `qwen_select_llama_engine` ×0,5 · #161 `qwen_server_start` ×0,5 · #162 `qwen_server_status` ×0,5 · #163 `qwen_server_stop` ×0,5 · #164 `qwen_toggle_skill` ×0,5 · #165 `qwen_uninstall_llama_engine` ×2 |
| `D8-026` | `commands/qwen.rs` | 0,5 | #166 `qwen_update_memory` ×0,5 |
| `D8-027` | `commands/skills_plugins.rs` | 3,5 | #179 `skills_plugins_remove_custom_skill` ×0,5 · #180 `skills_plugins_toggle_detected_item` ×0,5 · #181 `skills_plugins_toggle_extra_pack` ×0,5 · #182 `skills_plugins_toggle_extra_pack_skill` ×0,5 · #183 `skills_plugins_toggle_native_plugin` ×0,5 · #184 `skills_plugins_toggle_pack` ×0,5 · #185 `skills_plugins_toggle_skill` ×0,5 |
| `D8-028` | `commands/system_apikey_fun_gemini_cli.rs` | 0,5 | #21 `apply_apikey_fun_gemini_cli_env` ×0,5 |
| `D8-029` | `commands/system_apikey_fun_vault.rs` | 5,5 | #36 `export_legacy_apikey_fun_vault` ×2 · #61 `load_apikey_fun_vault` ×0,5 · #173 `restore_apikey_fun_vault` ×2 · #177 `schedule_apikey_fun_recovery_checkpoint` ×0,5 · #187 `write_apikey_fun_vault` ×0,5 |
| Dùng lại | `commands/announcement.rs` | 0 | #7 `announcement_force_refresh` → D4-007 · #8 `announcement_force_refresh_sponsor_module` → D4-007 · #10 `announcement_get_sponsor_module` → D4-007 · #11 `announcement_get_state` → D4-007 · #13 `announcement_mark_all_as_read` → D4-007 · #14 `announcement_mark_as_read` → D4-007 |
| Dùng lại | `commands/announcement.rs` | 0 | #15 `announcement_sync_sponsor_routes` → D4-007 |
| Dùng lại | `commands/antigravity_token_usage.rs` | 0 | #16 `antigravity_get_byok_token_usage` → D4-011 |
| Dùng lại | `commands/antigravity_ui_upgrade.rs` | 0 | #17 `antigravity_ui_get_state` → D4-012 · #35 `discord_presence_get_status` → D4-012 |
| Dùng lại | `commands/codex_model_provider_commands.rs` | 0 | #26 `codex_list_model_provider_models` → D4-028 · #27 `codex_query_model_provider_usage` → D4-028 |
| Dùng lại | `commands/desktop_cli.rs` | 0 | #34 `desktop_cli_status` → D4-033 |
| Dùng lại | `commands/free_claude.rs` | 0 | #38 `free_claude_get_status` → D4-034 |
| Dùng lại | `commands/handoff_mesh.rs` | 0 | #49 `handoff_get_dashboard_state` → D4-044 |
| Dùng lại | `commands/in_app_terminal.rs` | 0 | #24 `cli_get_deep_scan_state` → D4-047 |
| Dùng lại | `commands/jailbreaks.rs` | 0 | #60 `jailbreaks_list` → D4-048 |
| Dùng lại | `commands/muse.rs` | 0 | #93 `muse_get_dashboard_state` → D4-049 |
| Dùng lại | `commands/qwen.rs` | 0 | #145 `qwen_get_dashboard_state` → D4-052 |
| Dùng lại | `commands/remote_config.rs` | 0 | #171 `remote_config_force_refresh` → D4-053 · #172 `remote_config_get_state` → D4-053 |
| Dùng lại | `commands/skills_plugins.rs` | 0 | #178 `skills_plugins_get_state` → D4-054 |
| Dùng lại | `commands/system.rs` | 0 | #62 `load_ui_preferences` → D4-066 · #186 `update_ui_preference` → D4-066 |
| Dùng lại | `commands/system_app_commands.rs` | 0 | #131 `open_folder` → D4-056 · #175 `save_tray_platform_layout` → D4-057 |
| Dùng lại | `commands/system_mfa_recovery.rs` | 0 | #37 `find_mfa_recovery_records` → D4-061 |
| Dùng lại | `commands/system_mfa_vault.rs` | 0 | #23 `change_mfa_vault` → D4-062 · #31 `create_mfa_recovery_checkpoint` → D4-062 · #52 `import_mfa_vault_batch` → D4-062 · #168 `read_legacy_webkit_vault` → D4-063 · #169 `read_mfa_vault` → D4-063 · #174 `restore_mfa_recovery_checkpoint` → D4-063 |
| Dùng lại | `commands/system_network_general.rs` | 0 | #43 `get_general_config` → D4-064 · #44 `get_network_config` → D4-064 |
| Dùng lại | `commands/update.rs` | 0 | #45 `get_update_settings` → D4-067 |

#### 8 · Chuyển điểm phát và nghe

| Mã | Module hoặc nơi nghe | Giờ | # và sự kiện · P/N |
|---|---|---:|---|
| `E8-001` | `modules/activity_log.rs` | 1 | #188 `activity-log-appended` ×1 (1/1) |
| `E8-002` | `modules/handoff_mesh_store.rs` | 4 | #191 `handoff-mesh:auto-handoff-created` ×2 (1/2) · #192 `handoff-mesh:updated` ×2 (1/2) |
| `E8-003` | `modules/in_app_terminal.rs` | 3 | #193 `in-app-terminal:exit` ×1 (1/1) · #194 `in-app-terminal:output` ×2 (1/1) |
| `E8-004` | `modules/muse_studio.rs` | 2 | #196 `muse-studio-progress` ×2 (1/1) |
| `E8-005` | `modules/process_memory.rs` | 1 | #195 `main-window-content-visibility` ×1 (1/1) |
| `E8-006` | `modules/qwen_local.rs` | 6 | #197 `qwen://llama-install-progress` ×2 (1/1) · #198 `qwen://model-download-progress` ×2 (1/1) · #199 `qwen://stream` ×2 (3/1) |
| Dùng lại | `modules/antigravity_ui_upgrade.rs` | 0 | #189 `antigravity-ui-state-changed` → E4-005 (1/2) |
| Dùng lại | `src/stores/useAppPreloadStore.ts` | 0 | #190 `handoff-mesh-updated` → E4-013 (0/1) |

<a id="ipc9"></a>

### Đợt 9 · 80 lệnh và 32 sự kiện · [về kế hoạch](#w9)

#### 9 · Tách hàm và kiểm tra đăng ký

| Mã | Module | Giờ | # và lệnh tương ứng |
|---|---|---:|---|
| `D9-001` | `commands/account.rs` | 5,5 | #31 `delete_antigravity_recycled_accounts` ×2 · #36 `export_antigravity_recycled_accounts` ×2 · #49 `list_antigravity_recycled_accounts` ×0,5 · #51 `load_account_groups` ×0,5 · #53 `load_platform_account_groups` ×0,5 |
| `D9-002` | `commands/account.rs` | 3 | #65 `refresh_current_quota` ×1 · #67 `restore_antigravity_recycled_account` ×2 |
| `D9-003` | `commands/antigravity_ide_initialization.rs` | 1 | #9 `antigravity_ide_needs_initialization` ×0,5 · #46 `initialize_antigravity_ide` ×0,5 |
| `D9-004` | `commands/antigravity_legacy_instance.rs` | 0,5 | #10 `antigravity_legacy_active_accounts` ×0,5 |
| `D9-005` | `commands/antigravity_token_usage.rs` | 0,5 | #11 `antigravity_query_account_window_costs` ×0,5 |
| `D9-006` | `commands/antigravity_ui_upgrade.rs` | 3,5 | #12 `antigravity_ui_get_wallpaper_data_url` ×0,5 · #13 `antigravity_ui_install_community_item` ×2 · #14 `antigravity_ui_probe_external_api` ×0,5 · #15 `antigravity_ui_refresh_catalog` ×0,5 |
| `D9-007` | `commands/codebuddy_cli.rs` | 2 | #18 `codebuddy_cli_available` ×0,5 · #19 `codebuddy_cli_list_instances` ×0,5 · #20 `codebuddy_cli_remove_instance` ×0,5 · #21 `codebuddy_cli_save_instance` ×0,5 |
| `D9-008` | `commands/codebuddy_cn_instance.rs` | 0,5 | #22 `codebuddy_cn_launch_current` ×0,5 |
| `D9-009` | `commands/codebuddy_instance.rs` | 0,5 | #23 `codebuddy_launch_current` ×0,5 |
| `D9-010` | `commands/codebuddy_session.rs` | 0,5 | #24 `codebuddy_list_sessions` ×0,5 |
| `D9-011` | `commands/codex_account_commands.rs` | 2 | #29 `codex_wakeup_run_enabled_tasks` ×1 · #64 `refresh_current_codex_quota` ×1 |
| `D9-012` | `commands/codex_capability_fallback.rs` | 2 | #26 `codex_local_access_update_capability_fallback`† ×2 |
| `D9-013` | `commands/codex_local_access_commands.rs` | 0,5 | #25 `codex_local_access_resume_after_failed_update` ×0,5 |
| `D9-014` | `commands/codex_model_provider_commands.rs` | 0,5 | #52 `load_codex_account_groups` ×0,5 |
| `D9-015` | `commands/codex_multi_agent.rs` | 2 | #27 `codex_local_access_update_multi_agent`† ×2 |
| `D9-016` | `commands/codex_recycle_bin_commands.rs` | 4,5 | #37 `export_codex_recycled_accounts` ×2 · #50 `list_codex_recycled_accounts` ×0,5 · #68 `restore_codex_recycled_account` ×2 |
| `D9-017` | `commands/cursor_instance.rs` | 0,5 | #30 `cursor_launch_current` ×0,5 |
| `D9-018` | `commands/desktop_cli.rs` | 4,5 | #33 `desktop_cli_add_to_path` ×0,5 · #34 `desktop_cli_install_cancel` ×2 · #35 `desktop_cli_uninstall` ×2 |
| `D9-019` | `commands/grok.rs` | 1 | #39 `force_refresh_grok_account` ×1 |
| `D9-020` | `commands/group.rs` | 0,5 | #41 `get_display_groups` ×0,5 |
| `D9-021` | `commands/http_toolkit.rs` | 0,5 | #45 `http_toolkit_get_ca_cert_path` ×0,5 |
| `D9-022` | `commands/in_app_terminal.rs` | 0,5 | #17 `cli_deep_scan_machine` ×0,5 |
| `D9-023` | `commands/minimax_code.rs` | 0,5 | #55 `migrate_minimax_code_auto_checkin_config` ×0,5 |
| `D9-024` | `commands/system_app_commands.rs` | 6 | #32 `delete_corrupted_file` ×2 · #38 `external_import_take_pending` ×2 · #44 `handle_window_close` ×1 · #48 `launch_opencode_current` ×0,5 · #54 `main_window_take_pending_navigation` ×0,5 |
| `D9-025` | `commands/system_app_commands.rs` | 2 | #71 `scan_claude_desktop_launch_targets` ×0,5 · #72 `set_claude_app_scan_roots` ×0,5 · #73 `set_trae_app_scan_roots` ×0,5 · #74 `set_wakeup_override` ×0,5 |
| `D9-026` | `commands/system_mfa_vault.rs` | 2 | #79 `verify_mfa_recovery_checkpoint` ×2 |
| `D9-027` | `commands/system_network_general.rs` | 0,5 | #28 `codex_managed_lb_provider_id` ×0,5 |
| `D9-028` | `commands/system.rs` | 0,5 | #70 `save_ui_preferences` ×0,5 |
| `D9-029` | `commands/trae_instance.rs` | 0,5 | #76 `trae_launch_current` ×0,5 |
| `D9-030` | `commands/trae.rs` | 0,5 | #56 `migrate_trae_auto_checkin_config` ×0,5 |
| `D9-031` | `commands/update.rs` | 6 | #16 `check_version_jump` ×0,5 · #40 `get_bundled_release_notes` ×0,5 · #42 `get_pending_release_notes` ×0,5 · #43 `get_update_runtime_info` ×0,5 · #47 `install_linux_update` ×2 · #58 `online_updater_apply_and_restart` ×2 |
| `D9-032` | `commands/update.rs` | 6 | #59 `online_updater_cancel_download` ×2 · #60 `online_updater_check` ×2 · #61 `online_updater_download` ×2 |
| `D9-033` | `commands/update.rs` | 5 | #62 `online_updater_get_info` ×2 · #66 `relaunch_after_update` ×1 · #69 `save_pending_update_notes` ×0,5 · #75 `should_check_updates` ×0,5 · #77 `update_last_check_time` ×0,5 · #78 `update_log` ×0,5 |
| `D9-034` | `commands/wakeup.rs` | 1,5 | #80 `wakeup_run_enabled_tasks` ×1 · #81 `wakeup_verification_load_state` ×0,5 |
| `D9-035` | `commands/workbuddy_ai.rs` | 0,5 | #82 `workbuddy_ai_launch_current` ×0,5 |
| `D9-036` | `commands/workbuddy.rs` | 0,5 | #57 `migrate_workbuddy_auto_checkin_config` ×0,5 |
| `D9-037` | `commands/zcode.rs` | 0,5 | #83 `zcode_launch_current` ×0,5 |
| Dùng lại | `commands/announcement.rs` | 0 | #7 `announcement_force_refresh_top_right_ad` → D8-002 · #8 `announcement_get_top_right_ad` → D8-002 |
| Dùng lại | `commands/system_app_commands.rs` | 0 | #63 `push_native_floating_card_snapshot` → D4-056 |
| Dùng lại | `commands/update.rs` | 0 | #1 `get_release_history` → D4-067 · #2 `get_update_settings` → D4-067 · #3 `patch_update_settings` → D4-067 |

#### 9 · Chuyển điểm phát và nghe

| Mã | Module hoặc nơi nghe | Giờ | # và sự kiện · P/N |
|---|---|---:|---|
| `E9-001` | `commands/account.rs` | 2 | #86 `app:path_missing` ×2 (22/1) |
| `E9-002` | `commands/antigravity_legacy_instance_accounts.rs` | 2 | #85 `antigravity:desktop-usage-changed` ×2 (1/0) |
| `E9-003` | `commands/codex_account_commands.rs` | 4 | #92 `codex:model-config-imported` ×2 (2/0) · #96 `ghcp-oauth-login-completed` ×2 (2/0) |
| `E9-004` | `commands/codex_instance_gateway_watchdog.rs` | 2 | #91 `codex:mixed-model-routing-unavailable` ×2 (1/0) |
| `E9-005` | `commands/minimax_code.rs` | 2 | #98 `minimaxcode:checkin_completed` ×2 (1/0) |
| `E9-006` | `commands/system.rs` | 1 | #108 `ui-preferences:updated` ×1 (1/1) |
| `E9-007` | `commands/workbuddy.rs` | 2 | #112 `workbuddy:checkin_completed` ×2 (1/0) |
| `E9-008` | `lib.rs` | 1 | #111 `window:close_requested` ×1 (1/1) |
| `E9-009` | `modules/account.rs` | 2 | #102 `quota:alert` ×2 (5/1) |
| `E9-010` | `modules/antigravity_auto_switch_notify.rs` | 2 | #84 `antigravity:auto-switched` ×2 (1/0) |
| `E9-011` | `modules/auto_local_import.rs` | 2 | #87 `auto_local_import:completed` ×2 (1/0) |
| `E9-012` | `modules/chatgpt_plan_status.rs` | 2 | #88 `chatgpt-plan-updated` ×2 (1/0) |
| `E9-013` | `modules/cli_discovery.rs` | 2 | #89 `cli-deep-scan-updated` ×2 (2/1) |
| `E9-014` | `modules/codex_account_mutations_quota.rs` | 2 | #90 `codex:file-import-progress` ×2 (2/0) |
| `E9-015` | `modules/codex_oauth.rs` | 2 | #97 `ghcp-oauth-login-timeout` ×2 (1/0) |
| `E9-016` | `modules/cursor_account.rs` | 1 | #93 `cursor:index-recovered` ×1 (1/1) |
| `E9-017` | `modules/external_import.rs` | 1 | #94 `external:provider-import` ×1 (1/1) |
| `E9-018` | `modules/floating_card_window.rs` | 1 | #106 `tray:navigate` ×1 (1/1) |
| `E9-019` | `modules/linux_updater.rs` | 2 | #109 `update://linux-progress` ×2 (1/1) |
| `E9-020` | `modules/online_updater.rs` | 2 | #100 `online-update://progress` ×2 (1/1) |
| `E9-021` | `modules/t3code_account.rs` | 2 | #104 `t3code-accounts-updated` ×2 (2/0) |
| `E9-022` | `modules/tray.rs` | 1 | #107 `tray:refresh_quota` ×1 (1/1) |
| `E9-023` | `modules/wakeup_scheduler.rs` | 1 | #110 `wakeup://task-result` ×1 (1/1) |
| `E9-024` | `modules/websocket.rs` | 2 | #103 `settings:language_changed` ×2 (1/2) |
| `E9-025` | `src/components/layout/LinuxWindowTitlebar.tsx` | 2 | #105 `tauri://resize` ×2 (0/1) |
| `E9-026` | `src/pages/FloatingCardWindow.tsx` | 2 | #101 `platform:active-focus` ×2 (0/1) |
| Dùng lại | `modules/process_memory.rs` | 0 | #4 `main-window-content-visibility` → E8-005 (1/1) |
| Dùng lại | `src/utils/wakeupNotificationListener.ts` | 0 | #5 `notification://action` → E5-007 (0/1) |
| Dùng lại | `src/hooks/useFloatingCardAppearance.ts` | 0 | #6 `tauri://focus` → E4-012 (0/3) |
| Dùng lại | `modules/floating_card_window.rs` | 0 | #95 `floating-card:context-changed` → E4-007 (1/0) |
| Dùng lại | `modules/native_surface.rs` | 0 | #99 `native-floating-card:action` → E4-009 (1/0) |

[Trở về điều kiện nền](#nen) · [Cách khởi động lại](#batdau) · [Cổng nghiệm thu](#congchung)
