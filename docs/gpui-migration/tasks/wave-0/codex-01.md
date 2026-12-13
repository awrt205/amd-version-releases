# Phiếu wave-0 / codex-01 — Script kiểm kê app hiện tại + khung danh sách đối chiếu

**Người làm:** Codex  **Người nghiệm thu:** Claude  **Đợt:** 0 (chuẩn bị, KHÔNG đổi hành vi app)
**Skill dùng:** `amd-gpui-migration` (`.agents/skills/amd-gpui-migration/SKILL.md`) — đọc trước.

## Mục tiêu
Viết script Node.js chỉ-đọc kiểm kê toàn bộ app Tauri/React hiện tại, sinh dữ liệu JSON và các tệp danh sách đối chiếu chức năng (parity) để các đợt sau gán việc và nghiệm thu. Viết thêm script so sánh dữ liệu giữa 2 bản sao thư mục dữ liệu.

## Được phép sửa / tạo
- Tạo mới: `scripts/gpui-migration/inventory.cjs`, `scripts/gpui-migration/diff-data.ps1`
- Tạo mới (do script sinh ra): `docs/gpui-migration/inventory/*.json`, `docs/gpui-migration/inventory/SUMMARY.md`, `docs/gpui-migration/parity/*.md`
- Tạo báo cáo: `docs/gpui-migration/tasks/wave-0/codex-01.report.md`
- **Mọi tệp khác: không được sửa** (đặc biệt không sửa `src/`, `src-tauri/`, `package.json`). Không cài package npm mới — chỉ dùng module có sẵn của Node (`fs`, `path`).

## Tệp tham chiếu phải đọc trước
- `AGENT.md`, `docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md` (mục 3 Đợt 0, mục 4 mẫu parity)
- `src-tauri/src/lib.rs` (khối `tauri::generate_handler![...]` từ khoảng dòng 891)
- `src/types/navigation.ts`, `src/utils/tauriEventListener.ts`, `src/utils/durableUiSettings.ts`, `src/App.tsx`, `src/i18n/` (cách nạp locale), `src/locales/`

## Script `inventory.cjs` phải sinh ra
Chạy bằng `node scripts/gpui-migration/inventory.cjs` từ gốc repo, chỉ đọc tệp, ghi kết quả vào `docs/gpui-migration/inventory/`:
1. `commands.json` — mỗi lệnh Tauri: `name`, `rustFile`, `line`, `params` (có dùng `AppHandle` / `State` / `Window` / `WebviewWindow` không), `registered` (có trong `generate_handler!` không), `callers` (danh sách tệp TS/TSX gọi `invoke('<name>'...)`), `pages` (trang trong `navigation.ts` mà tệp gọi thuộc về — suy theo đường dẫn/tên tệp, ghi `"unknown"` nếu không xác định).
2. `events.json` — mỗi tên sự kiện: nơi `emit`/`emit_to` trong Rust (tệp:dòng), nơi `listen`/`listenSafely`/`subscribeTauriEvent` trong TS.
3. `pages.json` — 48 trang từ `navigation.ts`: tệp component chính, số dòng, số lệnh gọi, store/hook dùng.
4. `storage-keys.json` — mọi khóa `localStorage` dùng trong `src/`, và khóa đó đã được mirror trong `durableUiSettings.ts` chưa.
5. `i18n-keys.json` — tổng số khóa theo từng tệp `src/locales/*.json`.
6. `icons.json` — các icon `lucide-react` được import (tên + số tệp dùng).
7. `SUMMARY.md` (tiếng Việt có dấu) — bảng số liệu tổng. **Số liệu kỳ vọng để tự đối chiếu** (đã đo trước): khoảng 1.383 `#[tauri::command]`, ~1.149 tên lệnh khác nhau được frontend gọi, 51 tên sự kiện emit, 48 trang. Lệch nhiều → giải thích trong báo cáo.

## Danh sách đối chiếu `docs/gpui-migration/parity/`
Sinh 1 tệp Markdown cho mỗi nhóm đợt (đặt tên theo plan): `wave-4-core.md`, `wave-5-antigravity.md`, `wave-6-codex.md`, `wave-7-platforms.md`, `wave-8-tools.md`, `wave-9-system.md`. Mỗi tệp có bảng theo mẫu mục 4 của kế hoạch (`| # | Trang/Lệnh/Sự kiện | Hành vi cũ (React) | Bản GPUI | Test tự động | Test tay | Trạng thái |`), một dòng cho mỗi lệnh/sự kiện thuộc các trang của nhóm đó, cột "Trạng thái" để `⬜`. Lệnh không gán được trang → đưa vào `wave-9-system.md` mục "Chưa phân loại".

## Script `diff-data.ps1`
`.\scripts\gpui-migration\diff-data.ps1 -Left <thư mục dữ liệu A> -Right <thư mục dữ liệu B> [-IgnoreKeys updatedAt,lastSeen,...]`
- So sánh tệp có/không có, tệp `.json` theo nội dung (bỏ qua khóa trong `-IgnoreKeys` và các khóa có tên chứa `time`/`At`), tệp `.sqlite` theo danh sách bảng + số dòng mỗi bảng (dùng `sqlite3` nếu có trong PATH, không có thì chỉ so kích thước và ghi cảnh báo).
- In báo cáo tiếng Việt, mã thoát 0 nếu giống, 1 nếu khác. Lưu tệp với mã hóa UTF-8 **có BOM** (Windows PowerShell 5.1).

## Kiểm tra bắt buộc (ghi output thật vào báo cáo)
- `node --check scripts/gpui-migration/inventory.cjs`
- `node scripts/gpui-migration/inventory.cjs` chạy xong < 60 giây, in đường dẫn các tệp đã sinh.
- `powershell -NoProfile -Command "[ScriptBlock]::Create((Get-Content scripts\gpui-migration\diff-data.ps1 -Raw)) | Out-Null; 'ok'"`
- Chạy thử `diff-data.ps1` với `-Left` và `-Right` cùng trỏ tới `..\amd+_testdata\wave-0` → mã thoát 0.
- `git status --short` → chỉ có các tệp trong mục "Được phép sửa / tạo".

## Cấm
`git commit`/`push`/`reset`/`clean`, sửa mã app, cài package, ghi vào `~/.amdpit` hoặc `..\amd+_testdata` (chỉ đọc).

## Tiêu chí xong
Tất cả kiểm tra đạt; báo cáo theo mẫu trong skill đã ghi vào `codex-01.report.md`.
