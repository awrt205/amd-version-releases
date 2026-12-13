# Phiếu QA codex-qa-01 — Rà soát code Antigravity đã commit + chạy bộ test hồi quy

**Người làm:** Codex (vai trò mới: build, kiểm tra, test, rà soát, sửa lặt vặt)  **Người nghiệm thu:** Claude
**Skill:** `amd-gpui-migration`, `review-agent` (rà soát mã), `gpui-test`.

## Việc 1 — Rà soát mã (KHÔNG sửa mã nguồn)
Rà soát các commit của Antigravity:
- `fe5d251` — crate `crates/amdpit-host` (Host, BackendEvent, RuntimeBridge, InstanceLock, EventCoalescer, testing).
- `d65289e` — `src-tauri/src/host.rs` + 3 điểm sửa trong `src-tauri/src/lib.rs` (TauriHost, `tauri::async_runtime::set`, InstanceLock trong `.setup`).
Dùng `git show <commit>`. Tìm: lỗi logic, panic/unwrap trên dữ liệu runtime, deadlock, race, rò rỉ, đổi hành vi app cũ, vi phạm AGENT.md §5 / skill amd-gpui-migration. Mỗi phát hiện ghi đủ 4 thông tin AGENT.md Bước 3 (`tệp:dòng`, loại, nguyên nhân & tác động, mức độ). Phát hiện nào chưa chắc chắn → ghi "cần xác minh" kèm cách xác minh.

## Việc 2 — Chạy bộ test hồi quy (ghi output thật)
- `cargo test -p amdpit-core -- --test-threads=1`
- `cargo test -p amdpit-cli --test local_mcp`
- `cargo test -p amdpit-host`
- `cargo test -p amdpit-ui`
- `cargo clippy -p amdpit-host -p amdpit-ui --all-targets -- -D warnings`
- `npm run typecheck`
- `cargo check -p amdpit-tools`
Lệnh nào lỗi: xác định do thay đổi gần đây (từ tag `gpui-wave-0-start`) hay lỗi có sẵn (đối chiếu bằng `git stash`-free cách: đọc diff, KHÔNG reset/checkout).

## Được phép
Chỉ tạo báo cáo `docs/gpui-migration/tasks/qa/codex-qa-01.report.md`. **Không sửa mã nguồn** (sửa lặt vặt sẽ có phiếu riêng khi Claude duyệt). Không chạy `build_test.bat` (nó tắt AMD+.exe, có thể ảnh hưởng phiên đo CPU của Antigravity).

## Cấm
commit/push/reset/checkout/clean/stash, cài package, kill tiến trình.
