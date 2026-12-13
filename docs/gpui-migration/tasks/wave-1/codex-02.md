# Phiếu wave-1 / codex-02 — Mirror các khóa localStorage còn thiếu sang store bền vững

**Người làm:** Codex  **Người nghiệm thu:** Claude  **Đợt:** 1
**Skill dùng:** `amd-gpui-migration`.

## Bối cảnh
Cài đặt UI đang nằm trong `localStorage` của WebView2. Sau khi chuyển sang GPUI sẽ không còn WebView để đọc. `src/utils/durableUiSettings.ts` đã mirror một phần khóa sang backend (store bền vững qua `invoke`). Kiểm kê `docs/gpui-migration/inventory/storage-keys.json` cho thấy 208 khóa/mẫu khóa, mới 85 khóa được mirror.

## Mục tiêu
Bảo đảm **mọi khóa thể hiện cài đặt/ưu tiên của người dùng** đều được mirror sang store bền vững bằng đúng cơ chế hiện có của `durableUiSettings.ts`, để bản GPUI sau này đọc được. Không đổi giá trị, không đổi tên khóa, không xóa khóa cũ.

## Yêu cầu
1. Từ `storage-keys.json`, phân loại từng khóa chưa mirror thành: (a) **cài đặt người dùng** (cần mirror), (b) **cache/tạm/trạng thái phiên** (không cần), (c) **dữ liệu nhạy cảm** (token, cookie, mật khẩu… — **không** được mirror; liệt kê để Claude xem). Ghi bảng phân loại vào `docs/gpui-migration/inventory/storage-keys-classification.md`.
2. Với nhóm (a): thêm vào cơ chế mirror trong `durableUiSettings.ts` theo đúng cách các khóa hiện có đang được đăng ký (validator, revision…). Khóa động (`{id}`, hậu tố profile) dùng cơ chế tiền tố nếu file đã có; nếu chưa có thì ghi rõ trong báo cáo và chỉ làm phần chắc chắn an toàn.
3. Tương thích ngược: khi backend chưa có giá trị → giữ giá trị localStorage hiện tại; khi có cả hai → giữ quy tắc ưu tiên hiện có của file (đọc kỹ `hydrateDurableUiSettings`). Không ghi đè giá trị người dùng đang có.
4. Hiệu năng: không thêm `invoke` mỗi lần render; mirror theo cơ chế batch/debounce sẵn có.

## Được phép sửa / tạo
- `src/utils/durableUiSettings.ts`; các tệp hằng khóa mà nó đã import (chỉ để export hằng còn thiếu, không đổi giá trị chuỗi khóa)
- Tạo `docs/gpui-migration/inventory/storage-keys-classification.md`, báo cáo `docs/gpui-migration/tasks/wave-1/codex-02.report.md`
- Mọi tệp khác: không (đặc biệt không sửa Rust).

## Tệp tham chiếu phải đọc
`AGENT.md`, `src/utils/durableUiSettings.ts` (toàn bộ), các nơi gọi `hydrateDurableUiSettings`/`saveDurableUiSetting`/`readDurableUiSetting`, `docs/gpui-migration/inventory/storage-keys.json`, lệnh Rust nhận dữ liệu mirror (tìm theo tên lệnh `invoke` trong `durableUiSettings.ts`) để hiểu giới hạn kích thước/định dạng.

## Kiểm tra bắt buộc
`npm run typecheck`; `node --check` nếu sửa tệp JS; chạy lại `node scripts/gpui-migration/inventory.cjs` và báo số khóa mirrored mới; `git status --short` chỉ có tệp được phép.

## Cấm
`git commit`/`push`/`reset`/`clean`, cài package, mirror dữ liệu nhạy cảm, đổi tên/giá trị khóa.
