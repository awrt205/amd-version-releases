# KẾ HOẠCH NÂNG CẤP AMD+ SANG RUST + GPUI (1 TIẾN TRÌNH, KHÔNG WEBVIEW)

> Khi được duyệt, file này được lưu vào repo tại `docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md` (bản gốc của mọi đợt) cùng các script ở `scripts/gpui-migration/`.

## 0. Bối cảnh (Context)

**Vì sao:** AMD+ hiện là Tauri 2 + WebView2 + React 19/Zustand/Tailwind/daisyUI. Chi phí WebView2 (tiến trình GPU, renderer, ~350 MB RAM tổng theo ngân sách AGENT.md §5), JSON-IPC cho ~1.150 lệnh, và React re-render trên ~330K dòng TS/CSS là nguồn chính của RAM/CPU nhàn rỗi và giật UI. Đích là **AMD+.exe = 1 tiến trình Rust: UI GPUI (D3D11/DirectWrite) gọi thẳng backend Rust**, không WebView cho UI chính.

**Hiện trạng đo được (khảo sát thực tế):**
| Thành phần | Quy mô |
|---|---|
| `src/pages` | 120 tệp, ~113K dòng (48 trang trong `src/types/navigation.ts`) |
| `src/components` | 531 tệp, ~140K dòng |
| `src/stores` / `hooks` / `services` / `utils` | 64 / 59 / 114 / 228 tệp |
| `src/locales` | `vi*.json` ~1,3 MB (giữ nguyên khóa) |
| `src-tauri/src` | ~992 tệp, ~510K dòng; **1.383** `#[tauri::command]`, frontend gọi **1.149** tên lệnh khác nhau |
| Sự kiện backend → UI | 191 lệnh `emit`, **51** tên sự kiện |
| Ghép nối Tauri trong `modules/` | 146/788 tệp dùng `tauri::`, 261 chỗ `AppHandle` |
| WebView thật sự cần | `codex_oauth.rs`, `zcode_oauth.rs`, `codex_team/token.rs`, `workbuddy_webview.rs`, `codex_pelican_preview.rs` (+ `floating_card_window.rs` fallback) |
| GPUI đã có | `crates/amdpit-native` (thẻ quota nổi, tiến trình riêng, IPC JSON theo dòng, `native_surface.rs` giám sát) |

**GPUI (gpui-main = 0.3.0, docs.rs latest = 0.3.0):** `Application/App`, `Entity/WeakEntity`, `Render/RenderOnce`, `div()` kiểu Tailwind, `uniform_list`/`list`, `canvas`, `svg/img`, `anchored/deferred`, `AnimationExt`, `EntityInputHandler`, `ScrollHandle`, `Task/BackgroundExecutor`, `actions!/KeyBinding`, `Menu`, `PathPromptOptions`, `ClipboardItem`, `SystemNotification`, `#[gpui::test]`/`VisualTestContext`/leak detection. **Không có API khay hệ thống (tray)** → dùng crate `tray-icon` (Tauri đang dùng gián tiếp). gpui-main ghim toolchain **Rust 1.100.0**; AMD+ đang khai `rust-version = 1.95`.

**Quyết định đã chốt với người dùng:**
1. Kiến trúc đích: **1 tiến trình GPUI + backend Rust gọi trực tiếp** (bỏ JSON-IPC, bỏ WebView UI).
2. **Windows trước**; macOS/Linux là đợt cuối.
3. **Giữ `wry`** chỉ cho các cửa sổ web lẻ (OAuth Codex/ZCode/Codex Team, WorkBuddy, Pelican preview) – mở theo yêu cầu, đóng là giải phóng.
4. **Chạy song song + công tắc:** app Tauri/React vẫn là bản phát hành chính; bản GPUI chạy riêng (`AMD+ Native.exe` / kênh test) dùng chung `~/.amdpit`; chỉ gỡ React khi đạt 100% danh sách đối chiếu.

**Ngoài phạm vi (giữ nguyên):** AMD+ Studio (`amd-studio`, egui, tiến trình con), plugin/script tiêm vào app khác (`packages/`, các tệp `.js/.css` trong `modules/` dùng để inject), `amdpit-core`, `amdpit-cli` (MCP), sidecar `mihomo`/`sing-box`. Không đổi schema/đường dẫn/khóa dữ liệu đã lưu (AGENT.md §3.1).

---

## 1. Kiến trúc đích

```
AMD+.exe (1 tiến trình)
├─ Luồng chính GPUI (foreground executor): cửa sổ main + floating-card (WindowKind::PopUp)
│   ├─ crates/amdpit-desktop   : app shell, router 48 trang, tray, single-instance, updater UI
│   ├─ crates/amdpit-ui        : bộ component (Button, Input, Select, Modal, Toast, VirtualTable, Chart, ...)
│   └─ Store = Entity<…> / Global theo miền (thay Zustand), cập nhật bằng cx.notify() có chọn lọc
├─ Cầu nối crates/amdpit-host  : trait Host (emit/paths/notify/clipboard/opener/dialog) + EventBus
└─ Runtime tokio duy nhất (backend) : src-tauri/src/modules/** (không đổi logic), dịch vụ nền, HTTP/WS server, sidecar
    └─ wry: chỉ cửa sổ OAuth/WorkBuddy/Pelican khi cần
```

**Nguyên tắc cầu nối (không đổi hành vi):**
- **Host trait** (`crates/amdpit-host`): `emit(BackendEvent)`, `data_dir()/app_paths()`, `notify(..)`, `clipboard`, `open_url/open_path`, `pick_paths/save_path`, `exit/restart`. Hai bản cài đặt: `TauriHost` (bọc `AppHandle`, phát **đúng tên + payload sự kiện cũ**) và `GpuiHost` (đẩy vào `async_channel` → foreground).
- **Command impl tách đôi:** mỗi `#[tauri::command] fn foo(app, state, args)` → `pub async fn foo_impl(host: &HostCtx, args) -> Result<T>` + wrapper Tauri 1 dòng. GPUI gọi `foo_impl` qua `RuntimeBridge` → **một nguồn logic duy nhất cho cả 2 UI** (bảo toàn hành vi).
- **RuntimeBridge:** 1 `tokio::Runtime` đa luồng do backend sở hữu (Tauri mode: `tauri::async_runtime::set(handle)` để dùng chung). GPUI gọi `cx.spawn(async move |this, cx| { let r = bridge.run(fut).await; this.update(cx, |s, cx| { s.apply(r); cx.notify(); }) })`. Không chặn luồng chính; mọi I/O nặng vẫn `spawn_blocking` như cũ.
- **EventBus:** sự kiện tần suất cao (log stream, quota tick, request logs) được **gom theo khung hình** (coalesce ≥16 ms, giữ bản mới nhất theo khóa) trước khi `notify`.
- **Khóa đồng thời 2 app:** khóa tệp `~/.amdpit/.app-instance.lock` (crate `fs2` có sẵn) do bất kỳ app nào đang chạy giữ → **không bao giờ** chạy song song 2 bộ dịch vụ nền trên cùng dữ liệu.

**Chuẩn hiệu năng GPUI bắt buộc (mở rộng AGENT.md §5.13 cho `amdpit-desktop`/`amdpit-ui`):**
- Danh sách >100 dòng / lưới >50 thẻ: `uniform_list` (hoặc `list` nếu chiều cao thay đổi); giữ chọn nhiều, lọc, kéo-thả, phím tắt, vị trí cuộn (`UniformListScrollHandle`).
- Lá hiển thị dùng `RenderOnce`; đồng hồ đếm ngược 1 s là entity lá riêng (chỉ nó re-render).
- `cx.notify()` chỉ khi state hiển thị đổi (so sánh `PartialEq` viết tay destructure đủ trường).
- Task lưu vào field hoặc `.detach_and_log_err(cx)`; callback giữ `WeakEntity`; match đủ enum GPUI (không `_`).
- Timer ≥1 s, dừng phần thuần hiển thị khi cửa sổ ẩn/thu nhỏ; không `std::thread::sleep` trên foreground; không cập nhật `App` đồng bộ từ callback OS (tray/WinProc → defer qua executor).
- Ngân sách: khung hình ≤8,33 ms (120 FPS), CPU nhàn rỗi <1% (ẩn ≈0%), **RAM mục tiêu ≤120 MB** (so ngân sách 350 MB hiện tại), khởi động nguội tới khung hình đầu ≤400 ms.

---

## 2. Quy trình chuẩn cho MỌI đợt (Backup → Làm → Test → Cổng → Sang đợt)

### 2.1 Backup TRƯỚC khi bắt đầu đợt (bắt buộc, có script)
`scripts/gpui-migration/backup-wave.ps1 -Wave <N> [-Label <tên>]` (tạo ở Đợt 0) thực hiện:
1. **Mã nguồn:** `robocopy` repo → `..\amd+_backups\wave-<N>-<yyyyMMdd-HHmm>\repo` (loại `target*`, `node_modules`, `dist`, `*.exe` lớn), sau đó `Compress-Archive` + `SHA256SUMS.txt`.
2. **Git:** commit toàn bộ + tag `gpui-wave-<N>-start` (repo hiện **chưa có git** → Đợt 0 `git init` cục bộ, không push).
3. **Bản chạy được:** sao `AMD+.exe` hiện tại và `AMD+ Native.exe` (nếu có) vào `bin\` của bản backup → luôn có bản lùi chạy ngay.
4. **Dữ liệu người dùng:** sao `%USERPROFILE%\.amdpit` (trừ log/cache lớn, có liệt kê) → `data\`; tạo thêm **bản sao làm việc** `..\amd+_testdata\wave-<N>` để test (không test trên dữ liệu thật).
5. Ghi `docs/gpui-migration/waves/wave-<N>.md`: thời điểm, hash, đường dẫn backup.

Khôi phục: `scripts/gpui-migration/restore-wave.ps1 -Wave <N>` (giải nén repo, `git checkout gpui-wave-<N>-start`, tùy chọn khôi phục `~/.amdpit` sau khi xác nhận).

### 2.2 Bộ test chuẩn cuối mỗi đợt (Cổng qua đợt)
| Nhóm | Lệnh / cách làm | Điều kiện đạt |
|---|---|---|
| Biên dịch | `cargo check --workspace`; `cargo clippy -p amdpit-host -p amdpit-ui -p amdpit-desktop -- -D warnings` | 0 lỗi, 0 cảnh báo mới |
| Unit/Integration | `cargo test -p amdpit-core -- --test-threads=1`; `cargo check -p amdpit-cli` (chưa có bộ test tích hợp MCP); `cargo test -p amdpit-host -p amdpit-ui -p amdpit-desktop` | Xanh 100% |
| UI test GPUI | `#[gpui::test]` + `VisualTestContext` (`simulate_click/keystrokes/input`), `run_until_parked`, timer bằng executor, **không sleep**; `GPUI_LEAK_DETECTION=1` + `assert_no_new_leaks` cho mỗi trang mở/đóng | Xanh, không leak |
| Hồi quy app cũ | `npm run typecheck` (nếu chạm `src/`), `build_test.bat` (profile `ci`) → chạy AMD+.exe cũ, smoke các trang chính | App cũ hoạt động y nguyên |
| Build native | `cargo build --profile ci -p amdpit-desktop` → chạy `AMD+ Native.exe` với `AMDPIT_TOOLS_DATA_DIR=..\amd+_testdata\wave-<N>` | Mở được, không panic |
| Đối chiếu chức năng | Tick `docs/gpui-migration/parity/*.md` cho các trang/lệnh/sự kiện của đợt (mục 4) | 100% mục của đợt |
| Tương thích dữ liệu | Chạy cùng kịch bản trên app cũ và app mới với 2 bản sao dữ liệu, `scripts/gpui-migration/diff-data.ps1` so JSON/SQLite | Không khác biệt ngoài timestamp |
| Hiệu năng | `scripts/perf-baseline.ps1 -Scenario idle|minimized|scroll -ProcessName "AMD+ Native" -Tag wave-<N>` (+ `samply` khi cần) → `docs/perf/` | Trong ngân sách mục 1, không tệ hơn đợt trước |
| Soak | Chạy nền 2 giờ (dịch vụ nền bật), xem log | Không panic, RAM không tăng dần |

**Cổng:** chỉ sang đợt mới khi mọi dòng trên đạt **và người dùng xác nhận**. Lỗi không sửa được trong đợt → `restore-wave.ps1`, ghi nguyên nhân vào `wave-<N>.md`.

### 2.3 Trong đợt
- Tuân thủ đủ 6 bước AGENT.md cho từng nhóm thay đổi (đọc hết → tóm tắt → liệt kê rủi ro → chốt → sửa → kiểm tra).
- Mỗi crate mới cần (ngoài GPUI) phải nêu lý do và xin duyệt trong đợt đó (AGENT.md §3.3).

---

## 3. Lộ trình các đợt

### ĐỢT 0 — Chuẩn bị, kiểm kê, đo baseline (không đổi hành vi)
1. `git init` cục bộ + `.gitignore` đã có; commit "baseline trước GPUI"; tag `gpui-wave-0-start`.
2. Viết `scripts/gpui-migration/backup-wave.ps1`, `restore-wave.ps1`, `diff-data.ps1`; chạy backup lần đầu.
3. **Kiểm kê tự động** `scripts/gpui-migration/inventory.cjs` → `docs/gpui-migration/inventory/`:
   - `commands.json`: tên lệnh, tệp Rust, tham số (`AppHandle/State/Window`?), các tệp TS/trang gọi nó → gán đợt.
   - `events.json`: 51 sự kiện, nơi emit, nơi `listen` (qua `src/utils/tauriEventListener.ts`).
   - `pages.json`: 48 trang từ `src/types/navigation.ts` + component/store/hook phụ thuộc.
   - `storage-keys.json`: 43 tệp dùng `localStorage`, khóa nào đã mirror qua `src/utils/durableUiSettings.ts`.
   - `i18n-keys.json`, `icons.json` (biểu tượng lucide thực dùng), `css-tokens.json` (màu/khoảng cách daisyUI đang dùng).
4. Sinh `docs/gpui-migration/parity/` (1 tệp/nhóm trang) từ kiểm kê: mỗi dòng = 1 hành vi/nút/lệnh/sự kiện cần đối chiếu.
5. **Toolchain:** cài Rust 1.100.0; thử `build_test.bat` của app cũ với toolchain này. Đạt → thêm `rust-toolchain.toml` (1.100.0) cho repo; không đạt → ghi lỗi, sửa tối thiểu.
6. **Vendor GPUI:** chép `gpui-main` (đúng các crate trong workspace của nó) vào `vendor/gpui` kèm `AMDPIT-PATCH.md` (commit/phiên bản 0.3.0, ngày), thay path `../../../gpui-main` ngoài repo trong `crates/amdpit-native/Cargo.toml`. Thêm `[patch.crates-io]` khuyến nghị của GPUI nếu cần (README gpui).
7. Đo baseline app cũ: `perf-baseline.ps1` idle/minimized/scroll (tổng AMD+ + WebView2), thời gian khởi động, RAM → `docs/perf/<ngày>-gpui-wave0-baseline.md`.
- **Test cổng:** app cũ build/chạy như trước; kiểm kê khớp số liệu (1.149 lệnh, 51 sự kiện, 48 trang).

### ĐỢT 1 — Tách backend khỏi Tauri (lớp Host), app cũ chạy y nguyên
1. Tạo `crates/amdpit-host`: trait `Host`, `HostCtx` (Arc), `BackendEvent` (enum có tên sự kiện cũ + payload `serde_json::Value`/typed), `RuntimeBridge` (tokio runtime dùng chung), `InstanceLock` (fs2).
2. `src-tauri`: cài `TauriHost`; trong `.setup` của `src-tauri/src/lib.rs` (dòng ~385–770) khởi tạo `HostCtx` + `tauri::async_runtime::set` dùng runtime của bridge.
3. **Tách bootstrap:** chuyển thân `.setup` (khởi động dịch vụ nền: `account::auto_refresh::run`, `account_usage_attribution::run`, `codex_subscription_refresh::run`, watchdog Handoff, wakeup scheduler, websocket/MCP server, …) thành `amdpit_tools_lib::boot::start(host: HostCtx)` dùng chung cho cả 2 UI. Phần cửa sổ/tray/plugin Tauri ở lại `lib.rs`.
4. Chuyển `tauri::async_runtime::spawn` → `host::spawn` (cùng runtime) ở các module nền.
5. Chuyển `AppHandle`/`Emitter` trong `modules/**` → `HostCtx` theo lô (ưu tiên module nền; 146 tệp, làm theo danh sách `inventory`), giữ nguyên tên sự kiện/payload.
6. Thêm khóa `InstanceLock` vào app Tauri (nếu khóa đang bị giữ bởi app GPUI → báo và thoát êm).
7. **Xuất localStorage một lần:** bổ sung vào `durableUiSettings.ts` việc mirror các khóa còn thiếu (theo `storage-keys.json`) sang store bền vững phía backend → app GPUI đọc được cài đặt UI cũ. Tương thích ngược (thiếu trường → mặc định).
- **Test cổng:** toàn bộ bộ test 2.2 với app cũ; so sánh log sự kiện (ghi tên+payload 30 phút trước/sau) giống nhau; perf không xấu hơn baseline.

### ĐỢT 2 — Vỏ ứng dụng GPUI (`crates/amdpit-desktop`)
1. Tạo crate (thành viên workspace), binary `AMD+ Native.exe`; `main` → kiểm tra `InstanceLock` → `boot::start(GpuiHost)` → `application().run(..)`.
2. Cửa sổ main 1280×800, titlebar tùy biến (kéo, min/max/close), lưu/khôi phục vị trí qua `modules/main_window_state.rs`; đóng = ẩn xuống khay (đúng cài đặt cũ).
3. **Tray:** crate `tray-icon` (+`muda` đã vendor) chạy trên luồng chính, sự kiện tray → `async_channel` → foreground; tái dùng logic menu `modules/tray*.rs` (tách phần dựng menu khỏi Tauri).
4. **Single-instance + deep link:** mutex có tên + named pipe chuyển tham số dòng lệnh/URL sang instance đang chạy; đăng ký scheme như `tauri.conf.json` (HKCU) – chỉ làm khi cutover, trong giai đoạn song song dùng scheme của app cũ.
5. Router 48 trang theo `navigation.ts`; SideNav (thứ tự/ẩn hiện từ durable settings); trang chưa chuyển hiển thị "Chưa có ở bản Native – Mở bằng AMD+ cũ".
6. **i18n:** `include_str!` các `src/locales/vi*.json` (giữ nguyên khóa), hàm `t(key, args)` tương thích nội suy `{{var}}`/số nhiều của i18next; test so khớp số khóa.
7. **Theme:** `Theme` (dark/light, perf mode `optimized`, reduced-motion) ánh xạ từ `css-tokens.json`; font nhúng như CSS hiện tại.
8. **Icon:** nhúng SVG lucide + provider icons đang dùng (theo `icons.json`) qua `AssetSource`.
- **Test cổng:** mở/đóng/ẩn khay/khôi phục; khóa 2 app hoạt động 2 chiều; dịch vụ nền chạy trong app GPUI (log giống app cũ); RAM nhàn rỗi ≤80 MB; test leak router.

### ĐỢT 3 — Bộ component `crates/amdpit-ui` + hạ tầng test/đo
1. Component (`RenderOnce` cho lá, entity cho stateful): Button/IconButton, Badge, Card, Tooltip, Popover/Dropdown/Select (`anchored`+`deferred`), Checkbox/Switch/Radio, Tabs, TextInput/TextArea/NumberInput (dựa `examples/input.rs`: IME, chọn, copy/paste, undo), SearchBox (debounce bằng timer executor), Modal/Dialog host (thay `GlobalModal`, `AppDialogHost`), Toast host, Progress host, VirtualTable (`uniform_list`, sắp xếp, chọn nhiều, phím tắt), Scrollbar, Splitter, Sortable list (kéo-thả GPUI thay `@dnd-kit`), Chart (line/bar/area bằng `canvas` + paths, hover tooltip), QR render (crate `qrcode` – xin duyệt), Skeleton/Empty/Error boundary.
2. Keymap `actions!` + `KeyBinding` cho phím tắt hiện có.
3. `examples/gallery.rs` hiển thị mọi component (dùng để so sánh trực quan với React).
4. Lớp đo: overlay khung hình (bật bằng env `AMDPIT_PERF_OVERLAY=1`), ghi long-frame >16,67 ms vào Nhật ký; mở rộng `perf-baseline.ps1` nhận `-ProcessName "AMD+ Native"`.
- **Test cổng:** test tương tác mỗi component; danh sách 100.000 dòng cuộn ≤8,33 ms/khung; nhập liệu tiếng Việt (IME Telex/VNI) đúng.

### ĐỢT 4 — Trang lõi: Dashboard, Accounts Overview, Settings, Floating Card
- Trang: `dashboard`, `accounts`/`overview` (`AccountsOverviewView.tsx`, `DashboardPage.tsx`), `settings` (`SettingsPage.tsx`, `SettingsGeneralPanel.tsx`, `SettingsPageView.tsx`), `manual`.
- Store GPUI: `AccountStore` (thay `useAccountStore`), `AppPreloadStore`, `UpdateProgressStore`, `SettingsStore`.
- **Floating card:** chuyển `crates/amdpit-native` (protocol/state/view) thành cửa sổ thứ 2 trong tiến trình (`WindowKind::PopUp`), bỏ JSON-IPC; giữ `native_surface.rs` cho app cũ đến cutover.
- Lệnh liên quan: tách `*_impl` theo `commands.json` (account, account_auto_refresh, account_desktop_switch, announcement, update, ...).
- **Test cổng:** parity Dashboard/Settings 100%; chuyển tài khoản, làm mới quota, tự chuyển tài khoản hoạt động trên dữ liệu test; so sánh dữ liệu với app cũ.

### ĐỢT 5 — Nhóm Antigravity
- Trang: `antigravity-usage` (biểu đồ token, bảng lớn → VirtualTable), `antigravity-call-details`, `antigravity-ui-upgrade`, `wakeup` (`WakeupTasksPage.tsx`), `verification`, `instances`, `gemini-desktop`.
- **Test cổng:** biểu đồ khớp số liệu app cũ (cùng dữ liệu), lịch wakeup chạy đúng, không long-frame khi cuộn lịch sử.

### ĐỢT 6 — Nhóm Codex (lớn nhất, chia 6a/6b/6c, mỗi phần backup+test riêng)
- **6a Tài khoản:** `codex` (`CodexAccountsPage/View/OverviewPanel`, các `useCodexAccounts*Controller` → `CodexAccountsController` entity), `CodexAddAccountDialog`, OAuth binding (**wry** cửa sổ riêng qua `codex_oauth.rs`), temp login, `codex-instances`.
- **6b API Service / Local Access:** `codex-api-service` (`CodexApiServicePage/View`), `CodexApiRequestLogs` (log stream → coalesce + VirtualTable), usage panel, overload history, `SettingsCodexPlatformPanel`.
- **6c Proxy & Pelican:** `proxy-management`, Pelican preview (**wry**), Codex Team token (**wry**).
- **Test cổng mỗi phần:** gateway Codex/proxy/sidecar khởi động và định tuyến như cũ (test `cargo test` hiện có + kịch bản tay), request log 1.000 dòng/giây không giật.

### ĐỢT 7 — Các nền tảng còn lại (mẫu trang dùng chung)
- Tạo `PlatformAccountsPage<P: PlatformAdapter>` + `PlatformInstancesPage<P>` để tránh lặp: Claude (+`claude-cli`), Cursor, Windsurf, Kiro, GitHub Copilot, Grok, CodeBuddy (+CN), Qoder (+CN), Trae (4 biến thể), WorkBuddy (+AI, webview **wry**), ZCode (OAuth **wry**), T3code, MiniMax Code, Zed.
- Chia lô 7a/7b/7c (~6 nền tảng/lô), mỗi lô backup+test.
- **Test cổng:** mỗi nền tảng: thêm/nhập/xóa/thùng rác/chuyển/làm mới/khởi chạy instance khớp app cũ.

### ĐỢT 8 — Công cụ & trang phụ
- `handoff-mesh`, `skills-plugins`, `jailbreaks`, `2fa` (OTP: tính bằng Rust – crate `totp-rs` nếu chưa có logic Rust, xin duyệt; quét QR từ ảnh thay `jsqr` – crate `rqrr`, xin duyệt), `activity-history`, `system-logs` (VirtualTable + tail), `storage-usage`, `muse`, `qwen`, `free-claude`, `api-relay` (ApiKeyFun), Announcement center, promo banner.
- **Terminal trong app** (thay xterm.js): `alacritty_terminal` (xin duyệt) + `portable-pty` đã có (`modules/in_app_terminal.rs`), vẽ lưới ký tự bằng element tùy biến.
- **Test cổng:** terminal chạy PowerShell/cmd, resize, copy/paste, Unicode; logs 100K dòng mượt.

### ĐỢT 9 — Tích hợp hệ thống & cập nhật
- Updater riêng thay `tauri-plugin-updater`: dùng `modules/online_updater.rs` + `minisign-verify` (đã có), tải → xác minh chữ ký → thay exe khi khởi động lại; UI tiến trình.
- Thông báo (`SystemNotification` của GPUI / `notify-rust` đã có), autostart (registry Run key, tương thích cách `tauri-plugin-autostart` đang ghi), dialog chọn tệp (`PathPromptOptions`), clipboard, opener (`cx.open_url`).
- **Test cổng:** cập nhật từ bản N → N+1 trên máy test; autostart bật/tắt giữ trạng thái cũ.

### ĐỢT 10 — Nghiệm thu & chuyển giao (cutover)
1. Toàn bộ `parity/*.md` = 100%; so sánh hiệu năng cuối (app cũ vs GPUI) → `docs/perf/<ngày>-gpui-final.md`.
2. Beta kênh test (`AMDPIT_BUILD_CHANNEL=test`) ≥1 tuần, thu lỗi.
3. Cutover: `AMD+.exe` = binary `amdpit-desktop`; app Tauri cũ giữ được trong backup; bản đầu tiên giữ đường lùi `--legacy-ui` nếu còn đóng gói WebView (tùy dung lượng).
4. Single-instance/deep link/autostart chuyển hoàn toàn sang bản mới.

### ĐỢT 11 — Dọn dẹp & đa nền tảng
- Gỡ `src/` React, Vite, Tailwind, `package.json` deps UI, `tauri` + plugin (giữ `wry`, `tao`/`muda` nếu tray cần), `build_frontend.rs`, `native_surface.rs`, `crates/amdpit-native`; cập nhật `build.bat`/`build_test.bat`, giữ `scripts/prune-cargo-target.cjs`.
- macOS (Metal, menu bar thay `macos_native_menu*.rs`) và Linux (wgpu, x11/wayland) theo cùng quy trình đợt.

---

## 4. Danh sách đối chiếu chức năng (mẫu `docs/gpui-migration/parity/<nhóm>.md`)
| # | Trang/Lệnh/Sự kiện | Hành vi cũ (React) | Bản GPUI | Test tự động | Test tay | Trạng thái |
|---|---|---|---|---|---|---|
Mỗi đợt chỉ được đóng khi mọi dòng thuộc đợt = ✅. Các việc nền bắt buộc giữ (AGENT.md §5.1): HTTP ToolKit, hàng đợi Muse, Qwen cục bộ, tự làm mới hạn mức, tự chuyển tài khoản, wakeup, watchdog Handoff, gateway Codex.

## 5. Rủi ro chính & cách giảm
| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| 2 app chạy cùng lúc ghi đè dữ liệu | Critical | `InstanceLock` (Đợt 1–2), test 2 chiều |
| Mất cài đặt UI lưu trong localStorage WebView2 | High | Mirror sang durable store từ Đợt 1, trước cutover |
| Re-entrancy `App` từ callback tray/WinProc → panic double-borrow | Critical | Mọi callback OS chỉ gửi vào channel, xử lý trên foreground executor |
| GPUI pre-1.0 đổi API | Medium | Vendor + ghim phiên bản, nâng cấp có chủ đích kèm RELEASE_NOTES |
| Toolchain 1.100 làm vỡ build app cũ | High | Kiểm ở Đợt 0 trước khi ghim |
| Tách `*_impl` làm lệch hành vi lệnh | High | Wrapper Tauri gọi đúng `*_impl`, test cũ + so dữ liệu |
| IME tiếng Việt / font fallback | Medium | Test riêng ở Đợt 3 |
| Thời gian biên dịch tăng | Low | Profile `ci`, crate tách nhỏ, prune target |

## 6. Tệp/mốc chính tham chiếu
- `src-tauri/src/lib.rs` (setup ~385–770, `generate_handler!` ~891, run loop ~2337) – nguồn bootstrap & danh sách lệnh.
- `src-tauri/src/modules/native_surface.rs`, `crates/amdpit-native/src/{protocol,state,view}.rs` – mẫu GPUI hiện có, tái dùng cho floating card.
- `src-tauri/src/modules/{main_window_state,tray*,online_updater,in_app_terminal,process_snapshot,ui_preferences,i18n}.rs`.
- `src/types/navigation.ts`, `src/utils/durableUiSettings.ts`, `src/utils/tauriEventListener.ts`, `src/locales/*.json`, `src/stores/*`.
- `scripts/perf-baseline.ps1`, `build_test.bat`, `scripts/prune-cargo-target.cjs`, `AGENT.md` (§5.13 sẽ mở rộng cho crate GPUI mới – cần người dùng duyệt).
- GPUI tham khảo: `gpui-main/crates/gpui/examples/{input,uniform_list,data_table,list_example,drag_drop,popover,testing,window,system_notifications,set_menus}.rs`, `gpui-main/docs/src/concepts/*.md`, `gpui-main/AGENTS.md`.

## 7. Kiểm chứng tổng thể (end-to-end)
1. Mỗi đợt: chạy đủ bảng 2.2, lưu kết quả lệnh thật vào `docs/gpui-migration/waves/wave-<N>.md`.
2. Kịch bản E2E trên dữ liệu test: khởi động → dashboard → chuyển tài khoản Antigravity/Codex → làm mới quota → mở floating card → bật gateway Codex → xem request log → handoff mesh → thu nhỏ xuống khay 30 phút → khôi phục; so sánh dữ liệu với app cũ chạy cùng kịch bản.
3. Hiệu năng cuối: GPUI vs baseline Đợt 0 (CPU nhàn rỗi, RAM, khung hình cuộn, thời gian khởi động) – số đo thật trong `docs/perf/`.

## 8. Mô hình điều phối: Claude điều hành, ChatGPT + Antigravity viết code

Theo yêu cầu người dùng: Claude **không tự viết code tính năng**. Claude điều khiển máy (computer-use) để giao việc cho 2 app đang mở, rồi kiểm tra và nghiệm thu.

**Vai trò**

> **Cập nhật vai trò (người dùng, 2026-12-13 22:53, áp dụng từ lượt giao việc kế tiếp):** **Antigravity viết toàn bộ code nâng cấp chính** (backend + giao diện GPUI). **ChatGPT/Codex chỉ build, kiểm tra, chạy test, rà soát code và sửa lặt vặt.** Phiếu đang làm dở được làm cho xong. Quy tắc hạn mức: app nào còn < 30% (5 giờ hoặc tuần) thì dừng, đóng app, giao hết cho app còn lại.
| Ai | Việc |
|---|---|
| **Claude (điều phối/QA)** | Viết phiếu việc, gửi qua computer-use, theo dõi tiến độ bằng screenshot, rà `git diff`, chạy bộ test 2.2, đo hiệu năng, chạy backup/restore, mở/đóng cổng đợt, báo cáo cho người dùng. Chỉ tự sửa script hạ tầng (backup/test) và file trong `docs/gpui-migration/`. |
| **Antigravity (IDE agent, làm việc trực tiếp trong repo)** | Phần Rust backend & hạ tầng: `crates/amdpit-host`, tách `*_impl` trong `src-tauri/src/commands|modules`, bootstrap, InstanceLock, tray/single-instance/updater, khung `crates/amdpit-desktop`. |
| **ChatGPT (app Codex, dự án `amd+`)** | Phần UI GPUI: `crates/amdpit-ui` (component), các trang trong `crates/amdpit-desktop/src/pages/**`, store GPUI, i18n/theme/icon. |

**Chia vùng tệp để không đụng nhau:** mỗi phiếu việc liệt kê rõ thư mục/tệp được phép sửa; hai bên không bao giờ cùng sửa một tệp trong cùng lượt. Thứ tự trong mỗi đợt: Antigravity xong `*_impl`/Host cho nhóm trang → Claude test + commit → ChatGPT làm UI dùng các `*_impl` đó → Claude test + commit.

**Phiếu việc** lưu tại `docs/gpui-migration/tasks/wave-<N>/<agent>-<id>.md`: mục tiêu, tệp được sửa, tệp tham chiếu phải đọc (theo AGENT.md 6 bước), quy tắc GPUI/hiệu năng mục 1, lệnh kiểm tra phải chạy, tiêu chí xong. Claude dán nội dung phiếu vào khung chat của từng app.

**Vòng lặp mỗi phiếu:** backup (2.1) → gửi phiếu → theo dõi (screenshot định kỳ, không spam) → app báo xong → Claude rà diff + chạy test → đạt: commit `git` + tick parity; không đạt: gửi phiếu sửa kèm lỗi thật (output lệnh) → tối đa 3 vòng, quá thì báo người dùng.

**Kết quả thử điều khiển (đã làm, 13/12/2026):**
| App | Quyền | Đọc màn hình nền | Gõ ở chế độ nền | Gõ khi điều khiển toàn màn hình | Ghi chú |
|---|---|---|---|---|---|
| "ChatGPT" = app **Codex** (GPT-6.3 Astra) | full | ✅ | ❌ (ô chat bị từ chối) | ✅ (gõ nháp rồi xóa, chưa gửi) | Đã mở dự án `amd+` trên "Máy tính này" → ghi tệp trực tiếp vào repo |
| **Antigravity** (trình quản lý agent, Gemini 4 Neon High, "Tự động hoàn toàn") | full | ✅ | ❌ (báo ok nhưng không có chữ) | ✅ (gõ nháp rồi xóa, chưa gửi) | Đang chọn thư mục `cockpit-tools-main` → **phải đổi sang `amd+`** trước khi giao việc |
| Antigravity IDE | chỉ click | — | — | — | Không dùng; giao việc qua app Antigravity (agent) |

**Cách vận hành rút ra:**
1. **Gửi phiếu** = xin quyền điều khiển toàn màn hình trong thời gian ngắn (vài giây/phiếu): bấm ô nhập → dán nội dung phiếu → Enter → trả màn hình ngay (`release_full_control`). Người dùng sẽ thấy màn hình bị chiếm trong lúc gõ.
2. **Theo dõi** = chụp màn hình nền (`app_screenshot`), không chiếm màn hình; kiểm tra kết quả thật bằng `git diff` + chạy test trong repo, không tin lời báo "xong" của agent.
3. **Mọi câu gửi vào 2 app và mọi phiếu việc viết bằng tiếng Việt có dấu đầy đủ** (công cụ gõ qua clipboard nên giữ nguyên Unicode; sau khi dán, phóng to vùng ô nhập để kiểm tra dấu hiển thị đúng rồi mới bấm gửi). Thuật ngữ kỹ thuật (tên tệp, crate, lệnh) giữ nguyên tiếng Anh.
4. Phiếu ngắn gọn, trỏ tới tệp `docs/gpui-migration/tasks/...md` (agent tự đọc) thay vì dán nội dung dài.
5. Antigravity đang ở "Tự động hoàn toàn": phiếu phải ghi rõ **cấm** chạy lệnh phá hủy, cấm sửa ngoài vùng tệp, cấm commit/push (Claude commit sau khi kiểm tra).
6. Không bấm gửi/xóa/thanh toán ngoài phạm vi; không nhập mật khẩu; hộp thoại cấp quyền của 2 app → hỏi người dùng.

### 8.1 Tối ưu bằng skill / lệnh có sẵn của 2 app

**Đã khảo sát:** Codex (config `~/.codex/config.toml`: model `gpt-6.3-astra`, reasoning `high`; skill hệ thống `review-agent`, `skill-creator`, `skill-installer`; skill cá nhân `amd-handoff-mesh`; mục "Đánh giá mã", "Không gian"). Antigravity (Gemini 4 Neon High, chế độ "Tự động hoàn toàn"; skill `neon-omni` ở `~/.gemini/antigravity/skills` và `~/.agents/skills`; mục "Tự động hóa", "Teamwork", lệnh `/`, tham chiếu `@`). `gpui-main/.agents/skills/` có sẵn **`gpui-test`** và **`gpui-bench`** (viết cho cả ứng dụng dùng GPUI).

**Áp dụng:**
1. **Luật tự nạp:** cả 2 app đọc `AGENTS.md` ở gốc repo → `AGENTS.md`/`AGENT.md` hiện có đã ép quy trình 6 bước. Bổ sung vào `AGENT.md` §5.13 quy tắc cho `amdpit-host/ui/desktop` (cần người dùng duyệt) để agent tự tuân thủ, phiếu việc không phải lặp lại.
2. **Cài skill GPUI vào repo:** chép `gpui-test`, `gpui-bench` từ `gpui-main/.agents/skills/` sang `amd+/.agents/skills/` (Codex & agent chuẩn `.agents` tự tìm; với Antigravity kiểm tra đường dẫn skill dự án khi thực thi, nếu không nhận thì cài vào `~/.gemini/antigravity/skills/`).
3. **Skill riêng `amd-gpui-migration`** (tạo bằng định dạng SKILL.md, đặt cùng chỗ): kiến trúc mục 1, quy trình đợt mục 2, mẫu phiếu việc, mẫu báo cáo "xong" (danh sách tệp đã sửa + lệnh test đã chạy + output thật), quy tắc tiếng Việt có dấu. → Câu gửi vào app chỉ còn: *"Dùng skill amd-gpui-migration, thực hiện phiếu `docs/gpui-migration/tasks/wave-1/antigravity-01.md`."*
4. **Cô lập bằng git worktree:** sau Đợt 0 có git → mỗi agent làm trên worktree/nhánh riêng (`wave-<N>/codex`, `wave-<N>/antigravity`, thư mục `..\amd+_wt\codex`, `..\amd+_wt\antigravity`, `CARGO_TARGET_DIR` riêng để không tranh khóa build). Claude rà diff rồi merge vào nhánh chính → loại bỏ hẳn ghi đè lẫn nhau. Codex mở dự án ở worktree của nó; Antigravity chọn thư mục worktree của nó.
5. **Lập kế hoạch trước khi code:** phiếu lớn yêu cầu agent trả kế hoạch trước (Codex: chế độ lập kế hoạch/`/plan` nếu có; Antigravity: chế độ duyệt kế hoạch thay vì "Tự động hoàn toàn" cho phiếu rủi ro cao như tách `*_impl`), Claude duyệt kế hoạch rồi mới cho làm.
6. **Đánh giá chéo:** sau khi Claude rà, dùng "Đánh giá mã"/`/review` (skill `review-agent`) của Codex để soát diff của Antigravity, và nhờ Antigravity soát diff UI của Codex; Claude là người quyết định cuối.
7. **Không dùng:** plugin Gmail/Drive/Notion…, "Thú cưng", tự động hóa theo lịch của app (Claude tự điều phối nhịp), chế độ giọng nói.

## 9. Việc làm ngay sau khi duyệt kế hoạch
1. Lưu kế hoạch vào `docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md`; ghi vào bộ nhớ quy tắc "gửi cho Codex/Antigravity bằng tiếng Việt có dấu đầy đủ".
2. Cài skill `gpui-test`, `gpui-bench` và tạo skill `amd-gpui-migration` (mục 8.1); đổi thư mục làm việc của Antigravity sang `amd+` (sau Đợt 0 là worktree riêng).
3. Thực hiện **Đợt 0** theo mô hình mục 8 (Claude tự làm phần backup/git init/đo baseline; giao phần script kiểm kê `inventory.cjs`, vendor GPUI, kiểm toolchain cho Antigravity) rồi dừng ở cổng Đợt 0 để người dùng xác nhận trước khi sang Đợt 1.
