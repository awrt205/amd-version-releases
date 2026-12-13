## Báo cáo phiếu wave-1 / antigravity-01
Trạng thái: XONG

Tệp đã sửa/tạo:
- Tạo mới: `crates/amdpit-host/Cargo.toml`
- Tạo mới: `crates/amdpit-host/src/lib.rs`
- Tạo mới: `crates/amdpit-host/src/event.rs`
- Tạo mới: `crates/amdpit-host/src/host.rs`
- Tạo mới: `crates/amdpit-host/src/runtime.rs`
- Tạo mới: `crates/amdpit-host/src/instance_lock.rs`
- Tạo mới: `crates/amdpit-host/src/coalesce.rs`
- Tạo mới: `crates/amdpit-host/src/testing.rs`
- Tạo mới: `crates/amdpit-host/tests/host_suite.rs`
- Sửa: `Cargo.toml` (chỉ thêm `"crates/amdpit-host"` vào `[workspace].members`)
- Sửa: `Cargo.lock` (Cargo tự thêm mục `[[package]] name = "amdpit-host"`, không thêm bất kỳ crate ngoài nào)
- Tạo mới: `docs/gpui-migration/tasks/wave-1/antigravity-01.report.md`

Tóm tắt thay đổi:
- Tạo crate thư viện `crates/amdpit-host` (`edition = "2024"`, `[lints] workspace = true`, `unsafe_code = "deny"`, không phụ thuộc `tauri` hay `gpui`, chỉ dùng đúng 7 phụ thuộc được phép: `tokio`, `serde`, `serde_json`, `fs2`, `futures`, `thiserror`, `tracing`) và thêm vào `[workspace].members` trong `Cargo.toml` gốc.
- `src/event.rs`: định nghĩa `EventName(Cow<'static, str>)` (`Clone, Debug, PartialEq, Eq, Hash`, `From<&'static str>`, `From<String>`, `as_str()`), `EventTarget { All, Window(String) }`, `BackendEvent` kèm `BackendEvent::all` và `BackendEvent::to_window`.
- `src/host.rs`: định nghĩa `UiKind { Tauri, Gpui, Headless }` (serialize lowercase `"tauri"|"gpui"|"headless"`), `Notification`, `HostError` (`thiserror`), trait `Host: Send + Sync + 'static` đủ 8 phương thức yêu cầu, và `HostCtx(Arc<dyn Host>)` (`Clone`, `new`, `emit`, `emit_json`, `emit_json_to_window`, `Deref<Target = dyn Host>`).
- `src/runtime.rs`: định nghĩa `RuntimeBridge` sở hữu một `tokio::runtime::Runtime` đa luồng tên luồng `amdpit-rt` khởi tạo lười qua `RuntimeBridge::global()` (`OnceLock`), cung cấp `handle()`, `spawn()`, `spawn_blocking()`, và `run<F, T>()` dùng `futures::channel::oneshot` cho executor ngoài tokio (GPUI) `.await` trực tiếp; bắt panic/cancel trả `BridgeError::Panicked` / `BridgeError::Canceled`; không có `block_on` công khai.
- `src/instance_lock.rs`: định nghĩa `InstanceLock::acquire(data_dir, owner)` mở/tạo `data_dir/.app-instance.lock`, dùng `fs2::FileExt::try_lock_exclusive`, ghi JSON 1 dòng `{"pid":..,"ui":"tauri|gpui|headless","since":<unix ms>}`, trả `InstanceLockError::AlreadyHeld { info: Option<LockInfo> }` khi đang bị giữ (không panic khi hỏng), và `Drop` chỉ gọi `unlock()` mà không xóa tệp khóa. Trên Windows bổ sung bản sao metadata `.app-instance.lock.info` đọc dự phòng khi `ReadFile` vào tệp khóa bị chặn bởi `LockFileEx` (`ERROR_LOCK_VIOLATION`).
- `src/coalesce.rs`: định nghĩa `EventCoalescer` thuần đồng bộ (không timer), gom sự kiện theo `(EventName, EventTarget)` (`PartialEq`/`Hash` viết tay destructure đủ trường), giữ payload mới nhất và bảo toàn thứ tự xuất hiện đầu tiên qua `push()`/`drain()`.
- `src/testing.rs`: bật dưới `#[cfg(any(test, feature = "test-support"))]`, cung cấp `RecordingHost` ghi nhận mọi `emit`, `notification`, URL, clipboard, exit/restart và dùng thư mục tạm riêng dưới `std::env::temp_dir()` (tự dọn khi drop, không đụng `~/.amdpit`).
- `src/lib.rs` & `tests/host_suite.rs`: re-export toàn bộ kiểu công khai và viết đủ bộ test bắt buộc (không dùng `sleep`).

Lệnh đã chạy và kết quả thật:
- `cargo test -p amdpit-host` → đạt (`TEST_DEFAULT_EXIT=0`):
  - Unit tests (`src/lib.rs`): `3 passed; 0 failed` (`parse_lock_info_handles_corrupted_and_valid_payloads`, `host_ctx_clone_shares_single_recording_host`, `recording_host_temp_dir_is_cleaned_up_on_drop`).
  - Integration tests (`tests/host_suite.rs`): `4 passed; 0 failed` (`backend_event_serializes_and_event_name_hashes_consistently`, `event_coalescer_keeps_latest_payload_and_preserves_first_seen_order`, `runtime_bridge_runs_without_tokio_context_and_reports_panic`, `instance_lock_prevents_double_acquire_reports_pid_and_reacquires_after_drop`).
- `cargo test -p amdpit-host --features test-support` → đạt (`TEST_SUPPORT_EXIT=0`, `3 passed` unit + `5 passed` integration gồm cả `host_ctx_clone_shares_recording_host_via_test_support_feature`).
- `cargo clippy -p amdpit-host --all-targets -- -D warnings` → đạt (`CLIPPY_DEFAULT_EXIT=0`, 0 cảnh báo trên `amdpit-host`).
- `cargo clippy -p amdpit-host --all-targets --features test-support -- -D warnings` → đạt (`CLIPPY_SUPPORT_EXIT=0`, 0 cảnh báo trên `amdpit-host`).
- `cargo check -p amdpit-tools` → đạt (`TOOLS_CHECK_EXIT=0`, `Finished 'dev' profile [unoptimized + debuginfo] target(s) in 3m 32s`, không phát sinh lỗi workspace).
- `git diff Cargo.toml` → chỉ thêm 1 dòng `"crates/amdpit-host",` vào `[workspace].members`.
- `git diff Cargo.lock` → chỉ thêm 1 khối `[[package]] name = "amdpit-host"` với 7 phụ thuộc sẵn có.
- `git status --short` → hiển thị:
  - Các tệp thuộc phiếu này: `M Cargo.toml`, `M Cargo.lock`, `?? crates/amdpit-host/`, `?? docs/gpui-migration/tasks/wave-1/antigravity-01.report.md`.
  - Ngoài ra trong cùng cây làm việc có các tệp sửa/tạo song song từ phiếu khác (`M .amd-handoff/LATEST.md`, `M src/App.tsx`, `M src/components/CloseConfirmDialog.css`, `M src/utils/uiPerfMode.ts`, `?? docs/gpui-migration/tasks/wave-1/codex-01.report.md`); phiếu này không chạm vào các tệp đó.

Rủi ro / điểm cần Claude kiểm tra:
- **Hành vi `LockFileEx` bắt buộc trên Windows (`src/instance_lock.rs`)**: `fs2 0.4.3` gọi `LockFileEx(handle, LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY, 0, !0, !0, ...)` khóa toàn bộ dải byte `0..u64::MAX`, khiến mọi handle/tiến trình thứ hai đọc trực tiếp `.app-instance.lock` bị lỗi OS 33 (`ERROR_LOCK_VIOLATION`). Để vẫn trả được `AlreadyHeld { info: Some(LockInfo) }` cả trong cùng tiến trình lẫn giữa 2 tiến trình (Tauri vs GPUI) trên Windows, `InstanceLock::acquire` ghi JSON 1 dòng vào `.app-instance.lock` như yêu cầu và ghi kèm bản sao `.app-instance.lock.info` (chỉ bật `#[cfg(windows)]`) dùng làm fallback khi đọc `.app-instance.lock` thất bại. Xin Claude xác nhận hướng này là chấp nhận được hoặc có muốn đổi tên/cơ chế khác không.
- **`RuntimeBridge::global()`**: dùng `OnceLock<RuntimeBridge>`; chỉ panic nếu hệ điều hành không thể tạo thread pool cho tokio runtime toàn cục (không gọi `.unwrap()`/`.expect()` trên dữ liệu runtime). `RuntimeBridge::new()` trả `Result<Self, BridgeError>` cho các trường hợp cần xử lý lỗi tường minh.
- **Tệp từ phiếu song song trong `git status`**: khi nghiệm thu/commit cần tách riêng phần `codex-01` (`src/**`, `codex-01.report.md`) và `.amd-handoff/LATEST.md` khỏi phạm vi phiếu `antigravity-01`.

Câu hỏi:
- Không có.
