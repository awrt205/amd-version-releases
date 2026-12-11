<div align="center">

# ⚡ AMD+ — Trung Tâm Điều Phối Đa Nền Tảng AI & Tối Ưu Ngữ Cảnh

**Quản trị 15+ nền tảng AI · Tối ưu Context & Prompt Cache thời gian thực · HTTP ToolKit nhúng · Muse AI trọn gói · Đóng gói 100% trong một tệp `AMD+.exe` duy nhất**

[![Latest Release](https://img.shields.io/github/v/release/awrt205/amd-version-releases?label=Phi%C3%AAn%20b%E1%BA%A3n%20m%E1%BB%9Bi%20nh%E1%BA%A5t&color=2563eb&style=for-the-badge)](https://github.com/awrt205/amd-version-releases/releases/latest)
[![Platform](https://img.shields.io/badge/N%E1%BB%81n%20t%E1%BA%A3ng-Windows%20x64-0ea5e9?style=for-the-badge&logo=windows)](https://github.com/awrt205/amd-version-releases/releases/latest)
[![Edition](https://img.shields.io/badge/%C4%90%C3%B3ng%20g%C3%B3i-Single--File%20Portable-10b981?style=for-the-badge)](https://github.com/awrt205/amd-version-releases/releases/latest)
[![Integrity](https://img.shields.io/badge/C%E1%BA%ADp%20nh%E1%BA%ADt-Online%20SHA--256-8b5cf6?style=for-the-badge)](https://github.com/awrt205/amd-version-releases/releases/latest)

[⬇️ Tải Bản Mới Nhất](https://github.com/awrt205/amd-version-releases/releases/latest) · [✨ Chi Tiết V2.0.0](#-phiên-bản-v200--đại-nâng-cấp-hiện-tại) · [📦 Nền Tảng V1.0.0](#-phiên-bản-v100--nền-tảng-gốc) · [📊 So Sánh](#-bảng-so-sánh-v100-và-v200)

</div>

---

## 🏛️ 4 Trụ Cột Kiến Trúc AMD+

| Trụ cột | Điểm nổi bật |
| :--- | :--- |
| **⚙️ Lõi Rust Clean-Room** | Tốc độ gốc, SQLite WAL + FTS5 **NO-LOSSY-CUT**, nhúng sẵn HTTP ToolKit HTTPS Proxy & Mihomo Core. |
| **🤝 Zero-Overlap `agy-fast`** | Cộng sinh tuyệt đối không xung đột công cụ, tối thiểu hóa schema MCP, chống đọc lặp toàn tệp & vùng dòng. |
| **🧩 15+ Nền tảng AI & Muse AI** | Điều phối tập trung Antigravity, Codex, Claude, Cursor, Gemini, Copilot, Windsurf, Kiro, Qoder, Trae, Zed, WorkBuddy & Muse AI — không giới hạn thanh bên. |
| **🔐 Local-First & Windows DPAPI** | 100% dữ liệu lưu cục bộ trên máy, mã hóa cookie/thông tin nhạy cảm bằng DPAPI Windows và tự động che bí mật HTTP. |

---

## ⬇️ Tải Xuống & Cập Nhật Trực Tuyến

- **Cài đặt lần đầu**: Mở trang [**Releases mới nhất**](https://github.com/awrt205/amd-version-releases/releases/latest) và tải duy nhất một tệp **`AMD+.exe`** — chạy trực tiếp ngay, không cần bộ cài đặt hay phụ thuộc ngoài.
- **Cập nhật tự động trong ứng dụng**:
  - Ứng dụng tự động kiểm tra manifest `latest.json` mới nhất trên kênh phát hành chính thức.
  - Khi có phiên bản mới, thanh bên hiển thị thông báo kèm nhật ký thay đổi chi tiết; chỉ cần bấm **Cập nhật ngay** để tải về, đối chiếu toàn vẹn **SHA-256**, tự thay thế `AMD+.exe` tại chỗ (có cơ chế dự phòng khôi phục `.old` an toàn) và khởi động lại ngay mà không mất bất kỳ cấu hình hay dữ liệu nào.

---

## ✨ Phiên Bản V2.0.0 — Đại Nâng Cấp (Hiện Tại)

> **Mã hiệu:** `Context Engine · HTTP ToolKit · Muse Studio · Instant UX · Online Updater`
>
> Bước nhảy kiến trúc toàn diện biến **AMD+** từ công cụ quản trị tài khoản thành trung tâm tối ưu ngữ cảnh thời gian thực, giám sát lưu lượng HTTP/RPC nội bộ, sáng tạo Muse AI trọn gói và cập nhật trực tuyến liền mạch.

### 🚀 Tính năng đột phá mới
- **Lõi AMD+ Context Engine V2.0 (Rust SQLite WAL + FTS5 Porter/Trigram)**:
  - Nén chủ động **NO-LOSSY-CUT 100%** qua `PostToolUse overwriteResult` cho log lệnh `>4KB` và tệp dữ liệu/spill `>8KB`, tự lưu bản gốc `sN` để tra cứu nguyên văn bất cứ lúc nào.
  - Tách riêng thống kê tối ưu Context và sơ đồ Prompt Cache cho từng nền tảng AI.
- **Phân hệ HTTP ToolKit nhúng 100% trong AMD+ Engine**:
  - Kết nối trực tiếp **Antigravity Native Tap** + **Embedded Rust HTTPS Proxy (`:18080`)** kèm quản lý **Local Root CA 1 chạm** & **Auto-Bypass** chống phá TLS Pinning.
  - Biểu đồ lưu lượng & độ trễ (Avg / P95), bộ lọc thời gian thực, Inspector Request/Response/Headers/JSON/cURL và xuất chuẩn **HAR 1.2**.
  - **Giữ hoạt động nền (Keep-Alive)** xuyên suốt khi chuyển tab hoặc chuyển sang mục khác — không bị reset bộ lọc, gói tin đang xem hay luồng bắt gói tin.
- **Phân hệ Muse AI trọn gói đồng bộ AMD+**:
  - Đầy đủ 8 mục chức năng: **Tổng quan tài khoản** (mã hóa Windows DPAPI + gán Proxy riêng), **Trình duyệt WebView2 đa tab cô lập**, **Studio** (Ảnh / Video / Hỏi đáp), **Hàng chờ**, **Hàng loạt (CSV/TXT)**, **Thư viện + Extend Chains (1–6 bước)**, **Nhân viên (7-Step Swap)** và **API & Cài đặt (Local/LAN MCP 33 công cụ + OAuth 2.1)**.
  - **Giữ hoạt động nền (Keep-Alive)**: tự ẩn bề mặt WebView2 khi chuyển sang mục khác mà **không đóng tab/phiên**, quay lại mở tức thì nguyên trạng.
- **Desktop Pets HUD tự động nén & nối phiên hội thoại**:
  - Tích hợp tùy chọn **Tự động nén & chuyển hội thoại mới** ngay dưới thanh Giới hạn Context (tùy chỉnh ngưỡng `75%–90%`): tự đợi AI kết thúc lượt → nén Handoff Capsule → mở hội thoại mới → tự điền & gửi chạy tiếp.
- **Hệ thống Update Online trực tiếp cho tệp đơn `AMD+.exe`**:
  - Kiểm tra phiên bản qua `latest.json` trên GitHub Releases, tải theo luồng hiển thị `%` trực tiếp, xác thực **SHA-256**, tự thay thế tệp đang chạy và khởi động lại ứng dụng.

### ⚡ Tối ưu tốc độ, hiệu năng & giảm tiêu hao Token
- **Tốc độ tải siêu nhanh & chống nháy trên toàn bộ các mục**:
  - Hệ thống nạp trước (Preload) 2 sóng song song ngay lúc khởi động + **Hover/PointerDown Prefetch** trên toàn bộ thanh bên và thanh tab.
  - Hydrate đồng bộ từ snapshot `0ms` ngay khung hình đầu tiên theo mô hình **Stale-While-Revalidate** — loại bỏ triệt để tình trạng chớp `"Đang tải..."` hay nháy công tắc cấu hình đã cài / đã bật.
- **Cộng sinh Zero-Overlap tuyệt đối với `agy-fast`**:
  - Chỉ nạp eager tối đa 2 công cụ (`ctx_index`, `ctx_search`), trả `decision: "allow"` chuẩn Antigravity, chống đọc lặp cả full-file lẫn ranged-slice (`StartLine`/`EndLine`) và tự ghi nhớ nhánh mã nguồn.
- **Chẩn đoán hệ thống toàn diện D1–D8**: Kiểm tra SQLite FTS5, Zero-Overlap, Prompt-Cache Determinism, thuế Schema MCP từng AI và xác thực cấu trúc `hooks.json`.
- **Nâng cấp nóng `amdpit-cli.exe` không khóa tệp trên Windows** (Win32 Rename-then-Write) ngay cả khi tiến trình MCP đang chạy.

### 🎨 Giao diện & Trải nghiệm đồng bộ
- Đồng bộ 100% hệ thống nút bấm (bao gồm toàn bộ nút mục Muse không đổi màu lệch khi di chuột), 14 danh sách chọn `SingleSelectDropdown`, và chế độ Sáng/Tối xuyên suốt ứng dụng.
- Gỡ bỏ hoàn toàn giới hạn số lượng nền tảng hiển thị trên Thanh bên (`SideNav`); tập trung tài liệu hướng dẫn vào **Sổ tay hướng dẫn** chi tiết từng bước.
- Trang **Giới thiệu** tích hợp bộ xem chi tiết từng phiên bản, bảng **So Sánh** trực quan và nút **Kiểm tra cập nhật** 1 chạm.

### 📦 Đóng gói đơn tệp & Bảo mật
- Đóng gói **100% tài nguyên nội bộ** bên trong duy nhất tệp `AMD+.exe`: lõi Mihomo, `amdpit-cli.exe.gz`, 11+ Desktop Pets, Plugins, Themes, Icon & 8 Avatar Muse chính thức.
- Tự động đồng bộ ngầm plugin & cấu hình khi khởi chạy; tự che dữ liệu nhạy cảm (`Authorization`, `Cookie`, `CSRF Token`) trên HTTP ToolKit và mã hóa cookie Muse bằng **Windows DPAPI**.

---

## 📦 Phiên Bản V1.0.0 — Nền Tảng Gốc

> **Mã hiệu:** `Nền Tảng Quản Trị Đa-AI & Hệ Sinh Thái Khởi Đầu`
>
> Phiên bản đặt nền móng cho hệ sinh thái AMD+, giải quyết bài toán quản trị tập trung tài khoản đa nền tảng AI, theo dõi hạn mức thời gian thực, cô lập đa phiên bản và tùy biến giao diện Antigravity.

### 👥 Quản lý tài khoản & Đa nền tảng AI
- Quản trị tập trung kho tài khoản cho **12+ nền tảng AI**: Antigravity IDE/Desktop, Codex, Claude Desktop & CLI, Cursor, Gemini, GitHub Copilot, Windsurf, Kiro, Qoder, Trae, Zed, WorkBuddy...
- Chuyển đổi tài khoản 1 chạm, phân nhóm, gắn thẻ (Tag), ẩn email riêng tư và khôi phục an toàn qua **Thùng rác**.
- Theo dõi hạn mức chu kỳ 5 giờ / Tuần, thống kê **Mức dùng phiên** và **Chi tiết gọi mô hình** theo từng bước.

### 🔁 Đa phiên bản, Đánh thức & Xác minh
- Chạy đồng thời nhiều cửa sổ cô lập (**Multi-Instance**) với thư mục hồ sơ riêng biệt, không ghi đè phiên đăng nhập của nhau.
- **Tác vụ đánh thức (Wakeup Tasks)** theo lịch cố định hoặc tự kích hoạt khi đặt lại hạn mức, kèm công cụ **Xác minh tài khoản hàng loạt**.
- Kho xác thực **2FA / MFA (TOTP)** tích hợp sẵn cho phép sao chép mã OTP tức thì ngay trên từng thẻ tài khoản.

### 🎨 Tùy biến Antigravity & Công cụ hệ thống
- Gói ngôn ngữ Việt hóa đa ngôn ngữ cho Antigravity Desktop, Ảnh nền & GIF động, Mod Khung Chat Động, Theme Studio, Trình duyệt Chromium nội bộ và Discord Rich Presence.
- **Desktop Pets HUD thế hệ đầu**: hiển thị bước chạy, % Giới hạn Context, giọng đọc thông báo và nhắc tối ưu hội thoại.
- Thư viện **Prompt Jailbreaks**, trình quản lý **Skill & Plugin** và Sổ tay hướng dẫn cơ bản.

### 🌐 Hạ tầng Proxy & Bàn giao ngữ cảnh thế hệ đầu
- Tích hợp Quản lý Proxy **Mihomo**, kiểm tra độ trễ hàng loạt và gắn Proxy riêng cho từng nền tảng hoặc từng tài khoản.
- Cầu nối **MCP Mesh & Bàn giao ngữ cảnh (Handoff)** thế hệ đầu chia sẻ bản tóm tắt công việc giữa các ứng dụng AI.
- Hệ thống sao lưu toàn cục, nhập/xuất dữ liệu và đồng bộ **WebDAV** cục bộ.

---

## 📊 Bảng So Sánh V1.0.0 và V2.0.0

| Hạng mục | AMD+ V1.0.0 (Nền tảng) | AMD+ V2.0.0 (Hiện tại) |
| :--- | :--- | :--- |
| **Tối ưu Context & Token** | Theo dõi tổng token thụ động; chưa có lõi nén cục bộ. | Lõi Rust SQLite FTS5 **NO-LOSSY-CUT 100%**: nén chủ động log `>4KB` & tệp `>8KB`, chống đọc lặp full/ranged, tự nhớ nhánh & chẩn đoán D1–D8. |
| **Giám sát mạng & API** | Chỉ quản lý Proxy kết nối cơ bản, không xem được gói tin API/RPC. | **HTTP ToolKit** nhúng 100%: Native Tap + Rust HTTPS Proxy (`:18080`) + Local Root CA 1 chạm + Auto-Bypass TLS Pinning + Keep-Alive chạy nền + xuất HAR 1.2. |
| **Phân hệ Muse AI** | Chưa hỗ trợ Muse AI. | Trọn gói 8 mục đồng bộ AMD+: Tài khoản DPAPI/Proxy, WebView2 đa tab Keep-Alive, Studio, Hàng chờ, Hàng loạt, Thư viện Extend Chains, Nhân viên & MCP 33 công cụ. |
| **Desktop Pets HUD** | Hiển thị thông số & nhắc người dùng tự gõ `/compact`. | Tự động đợi AI xong lượt → nén Handoff Capsule → mở hội thoại mới → tự điền & gửi chạy tiếp (ngưỡng `75%–90%`). |
| **Tốc độ & Chống nháy UI** | Tải lại dữ liệu từ đĩa khi chuyển mục, dễ nháy trạng thái cài đặt. | Preload 2 sóng + Hover Prefetch + Snapshot hydrate `0ms` trên toàn bộ các mục — chuyển trang tức thì, không nháy công tắc/cấu hình. |
| **Đóng gói & Cập nhật** | Một số bước đồng bộ còn thủ công; giới hạn 6 nền tảng thanh bên; cập nhật thủ công. | Đơn tệp `AMD+.exe` nhúng 100%, tự đồng bộ ngầm, không giới hạn thanh bên, **Update Online trực tiếp xác thực SHA-256**. |

---

## 📢 Chính Sách Kênh Phát Hành

- ✅ **Phát hành chính thức (`build.bat`)**: Được tối ưu production (`-O3` + LTO + strip + hardening), kiểm định WebView2 và tự động đăng tải tại kho này kèm `latest.json` + mã kiểm tra **SHA-256**.
- 🧪 **Bản kiểm thử nội bộ (`build_test.bat`)**: Chỉ phục vụ kiểm tra cục bộ, **không đăng tải lên kênh phát hành** và không gửi thông báo cập nhật tới máy người dùng.

---

<div align="center">
  <sub>Phát triển bởi <strong>AMD+</strong> · Mọi tệp phát hành đều được kiểm chứng toàn vẹn SHA-256 trước khi áp dụng.</sub>
</div>
