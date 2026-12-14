# AMD+Pit (AMD+)

> Ứng dụng desktop quản lý đa tài khoản AI, giám sát hạn mức theo thời gian thực, tự động nén và bàn giao ngữ cảnh liên ứng dụng (**Cross-App Handoff**), điều phối đa-AI qua **MCP Mesh**.
>
> **Tác giả & chủ sở hữu:** AMD+ · **Giấy phép:** CC-BY-NC-SA-4.0 · **Nền tảng chính:** Windows 10/11 (macOS, Linux đang hỗ trợ một phần)

**Trạng thái kỹ thuật (12/2026):** ứng dụng đang được chuyển từ **Tauri 2 + WebView2 + React** sang **một tiến trình Rust với giao diện GPUI** (GPU-accelerated, không WebView). Đợt 0–3 của lộ trình đã hoàn tất — xem [Lộ trình chuyển sang Rust + GPUI](#lộ-trình-chuyển-sang-rust--gpui).

---

## Mục lục

- [Tính năng](#tính-năng)
- [Kiến trúc](#kiến-trúc)
- [Cấu trúc repo](#cấu-trúc-repo)
- [Yêu cầu môi trường](#yêu-cầu-môi-trường)
- [Build & chạy](#build--chạy)
- [Kiểm thử](#kiểm-thử)
- [Dữ liệu & biến môi trường](#dữ-liệu--biến-môi-trường)
- [Lộ trình chuyển sang Rust + GPUI](#lộ-trình-chuyển-sang-rust--gpui)
- [Tài liệu](#tài-liệu)
- [Đóng góp, bảo mật, giấy phép](#đóng-góp-bảo-mật-giấy-phép)

---

## Tính năng

1. **Quản lý đa tài khoản AI tập trung** — Antigravity, Codex, Claude, Cursor, Windsurf, Kiro, GitHub Copilot, Gemini, Zed, Trae, Qoder, CodeBuddy, WorkBuddy, Grok, MiniMax…
   - Chuyển tài khoản nhanh, nhiều phiên độc lập (multi-instance), nhận diện **đúng tài khoản đang đăng nhập thực tế** trên từng app.
   - Theo dõi hạn mức theo cửa sổ 5 giờ / tuần, lịch sử tiêu thụ token theo phiên và từng lượt gọi mô hình.
2. **Cross-App Context Handoff**
   - Watchdog nền theo dõi `% context window` và `% quota còn lại` của Antigravity, Codex, Claude.
   - Khi chạm ngưỡng (mặc định ≥ 80% context hoặc ≤ 10% quota), bộ nén Hybrid trích transcript + trạng thái Git thành **Handoff Capsule** (~1,5–4 KB) để app đích làm tiếp qua MCP hoặc nút *Tiếp tục trên App X*.
3. **MCP Mesh — điều phối đa-AI**
   - Rust MCP Server (`amdpit-cli mcp`) nối với app desktop qua WebSocket cục bộ có xác thực (`127.0.0.1`).
   - Chia sẻ artifact, giao việc (Delegated Task) giữa các AI, khóa tệp chống ghi đè; cài đặt 1-click MCP Bridge cho 7 app Desktop/CLI (tự sao lưu cấu hình gốc).
4. **Công cụ đi kèm** — gateway/proxy Codex cục bộ, nhiệm vụ đánh thức (wakeup), 2FA, kỹ năng & plugin cho agent, AMD+ Studio (dựng video), Qwen cục bộ, nhật ký hoạt động.

---

## Kiến trúc

```
Hiện tại (bản phát hành)                 Đích (đang xây dựng)
┌──────────────────────────┐            ┌──────────────────────────────┐
│ AMD+.exe (Tauri 2)       │            │ AMD+ Native (1 tiến trình)   │
│  ├─ WebView2 + React UI  │   ──►      │  ├─ UI GPUI (D3D11/DirectWrite)│
│  └─ Backend Rust         │            │  └─ Backend Rust dùng chung   │
└──────────────────────────┘            └──────────────────────────────┘
            ▲                                         ▲
            └────── crates/amdpit-host (HostCtx, RuntimeBridge, InstanceLock)
                    src-tauri/src/boot.rs (khởi động dịch vụ nền 3 pha)
```

- **Backend dùng chung:** logic nghiệp vụ trong `src-tauri/src/modules/**` và `crates/amdpit-core`, không phụ thuộc trực tiếp vào giao diện; giao tiếp với UI qua trait `Host` (`emit`, `data_dir`, thông báo, clipboard…).
- **Một runtime tokio duy nhất** (`RuntimeBridge`) cho cả Tauri và GPUI; tác vụ GPUI chờ kết quả qua oneshot, tự hủy khi không còn người chờ.
- **Khóa dữ liệu (`InstanceLock`)** bảo đảm app cũ và app GPUI không bao giờ chạy song song trên cùng thư mục dữ liệu.
- **WebView** chỉ còn dùng cho cửa sổ web bắt buộc (OAuth, WorkBuddy, Pelican preview) qua `wry`.

---

## Cấu trúc repo

| Đường dẫn | Mô tả |
|---|---|
| `src/` | Giao diện React + TypeScript + Vite của bản hiện tại (chỉ bảo trì, không thêm tính năng mới) |
| `src-tauri/` | App desktop Tauri (`amdpit-tools` / `amdpit_tools_lib`): lệnh IPC, dịch vụ nền, `host.rs`, `boot.rs` |
| `crates/amdpit-core/` | Thư viện lõi dùng chung desktop + CLI (lưu trữ `.amdpit`, giao thức tự động hóa) |
| `crates/amdpit-cli/` | CLI `amdpit-cli` và MCP server |
| `crates/amdpit-host/` | Cầu nối backend ↔ UI: `Host`, `HostCtx`, `BackendEvent`, `RuntimeBridge`, `InstanceLock`, `EventCoalescer` |
| `crates/amdpit-ui/` | Bộ component GPUI: theme, 217 icon lucide, nút, ô nhập (IME tiếng Việt), select, modal, toast, bảng ảo hóa, biểu đồ, kéo-thả… |
| `crates/amdpit-desktop/` | App GPUI **AMD+ Native**: cửa sổ, điều hướng 48 trang, i18n, khay hệ thống, single-instance |
| `crates/amdpit-native/` | Thẻ quota nổi bằng GPUI (tiến trình phụ của bản Tauri) |
| `amd-studio/` | AMD+ Studio — trình dựng video (egui, các crate `amds-*`) |
| `packages/` | Plugin/runtime tiêm vào Antigravity (JS) |
| `vendor/` | Mã nguồn bên thứ ba có vá/ghim phiên bản: `gpui` (0.3.0, Apache-2.0), `tao`, `muda` — xem `AMDPIT-PATCH.md` từng thư mục |
| `scripts/` | Build, đóng gói, đo hiệu năng (`perf-baseline.ps1`), công cụ chuyển đổi (`scripts/gpui-migration/`) |
| `docs/` | Tài liệu thiết kế, hiệu năng (`docs/perf/`), chuyển đổi GPUI (`docs/gpui-migration/`) |
| `skills/`, `.agents/skills/` | Skill cho AI agent (MCP mesh, chuyển đổi GPUI, test/bench GPUI) |

---

## Yêu cầu môi trường

- **Windows 10/11 x64**, GPU hỗ trợ Direct3D 11.
- **Rust 1.100.1** (ghim trong `rust-toolchain.toml`, `rustup` tự cài), toolchain `x86_64-pc-windows-msvc`.
- **Visual Studio Build Tools** (workload *Desktop development with C++*, Windows SDK; cần `fxc.exe` cho build release GPUI).
- **Node.js 20+** và npm (cho giao diện React hiện tại).

## Build & chạy

```powershell
# Cài phụ thuộc giao diện React
npm install

# Build nhanh bản thử nghiệm AMD+.exe (profile ci, nhúng sẵn giao diện) — cách khuyến nghị khi phát triển
.\build_test.bat

# Build bản phát hành chính thức (xuất ra app_v2.0.0\AMD+.exe)
.\build.bat

# Chạy app GPUI AMD+ Native (luôn dùng thư mục dữ liệu thử nghiệm riêng)
$env:AMDPIT_TOOLS_DATA_DIR = "$env:TEMP\amdpit-gpui-test-data"
cargo run -p amdpit-desktop

# Xem bộ component GPUI
cargo run -p amdpit-ui --example gallery
```

Chi tiết chạy app GPUI và thử khóa dữ liệu hai chiều: [`docs/gpui-migration/RUN_GPUI.md`](docs/gpui-migration/RUN_GPUI.md).

## Kiểm thử

```powershell
cargo test -p amdpit-core -- --test-threads=1        # lõi dùng chung (78 test)
cargo test -p amdpit-host -p amdpit-ui -p amdpit-desktop   # cầu nối + GPUI (66 test)
cargo clippy -p amdpit-host -p amdpit-ui --all-targets -- -D warnings
cargo clippy -p amdpit-desktop --all-targets --no-deps -- -D warnings
cargo check -p amdpit-tools                          # app Tauri
cargo check -p amdpit-cli                            # CLI (chưa có bộ test tích hợp MCP)
npm run typecheck                                    # giao diện React
.\scripts\perf-baseline.ps1 -Scenario idle -Tag <nhãn>   # đo CPU/RAM, lưu vào docs/perf/
```

Test GPUI dùng `#[gpui::test]`, không `sleep`, có kiểm tra rò rỉ (`GPUI_LEAK_DETECTION=1`).

## Dữ liệu & biến môi trường

- Thư mục dữ liệu mặc định: `~/.amdpit` (tự nhận dữ liệu cũ từ `~/.amd+`). **Repo này không chứa bất kỳ dữ liệu người dùng nào.**
- `AMDPIT_TOOLS_PROFILE=dev` — chạy tách biệt trên `~/.amdpit_dev`.
- `AMDPIT_TOOLS_DATA_DIR=<đường_dẫn>` — dùng thư mục dữ liệu tùy chỉnh (bắt buộc khi thử app GPUI).
- `AMDPIT_PERF_OVERLAY=1` — bật overlay đo thời gian khung hình trong app GPUI.

---

## Lộ trình chuyển sang Rust + GPUI

| Đợt | Nội dung | Trạng thái |
|---|---|---|
| 0 | Chuẩn bị: git, backup, kiểm kê 1.383 lệnh / 48 trang, baseline hiệu năng, vendor GPUI | ✅ |
| 1 | Tách backend khỏi Tauri (`amdpit-host`, `boot.rs`), khóa dữ liệu, giảm CPU nền | ✅ |
| 2 | Vỏ app GPUI `amdpit-desktop` (cửa sổ, router 48 trang, i18n, khay, single-instance) | ✅ |
| 3 | Bộ component `amdpit-ui` (40 test) | ✅ |
| 4–9 | Viết lại các nhóm trang (lõi, Antigravity, Codex, nền tảng khác, công cụ, hệ thống) | ⏳ Kế hoạch sẵn sàng |
| 10–11 | Nghiệm thu, chuyển hẳn sang bản GPUI, gỡ React/WebView, đa nền tảng | ⏳ |

**Số đo sau Đợt 0–3:** CPU nền khi app ở khay giảm **25,8% → 4,25%** một nhân; app GPUI dùng **~130 MB RAM** so với ~420–457 MB của bản Tauri + WebView2.

- Báo cáo hoàn thành Đợt 0–3: [`BAO_CAO_DOT_0_3.md`](BAO_CAO_DOT_0_3.md)
- Kế hoạch chi tiết Đợt 4–11: [`KE_HOACH_CON_LAI_DOT_4_11.md`](KE_HOACH_CON_LAI_DOT_4_11.md)
- Kế hoạch gốc: [`docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md`](docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md)

## Tài liệu

- [`AGENT.md`](AGENT.md) — quy chuẩn bắt buộc cho mọi thay đổi (quy trình 6 bước, chuẩn hiệu năng; **mục 0: giao diện mới bắt buộc Rust + GPUI**).
- [`docs/gpui-migration/`](docs/gpui-migration/) — kiểm kê, danh sách đối chiếu chức năng, phiếu việc và báo cáo từng đợt.
- [`docs/perf/`](docs/perf/) — số đo hiệu năng thật trước/sau.
- [`docs/TAURI_BUILD_GUIDE.md`](docs/TAURI_BUILD_GUIDE.md), [`docs/release-process.md`](docs/release-process.md) — build và phát hành.

## Đóng góp, bảo mật, giấy phép

- Quy trình đóng góp: [`CONTRIBUTING.md`](CONTRIBUTING.md) và [`AGENT.md`](AGENT.md).
- Báo lỗ hổng bảo mật: [`SECURITY.md`](SECURITY.md). Không commit token, khóa ký, cấu hình `*.local.json` hay dữ liệu `~/.amdpit`.
- Giấy phép: **CC-BY-NC-SA-4.0** (phi thương mại, ghi nguồn, chia sẻ tương tự). Mã bên thứ ba trong `vendor/` giữ giấy phép gốc (GPUI: Apache-2.0).

© AMD+
