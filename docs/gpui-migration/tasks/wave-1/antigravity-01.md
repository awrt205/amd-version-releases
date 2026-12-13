# Phiếu wave-1 / antigravity-01 — Tạo crate `amdpit-host` (lớp cầu nối backend ↔ UI)

**Người làm:** Antigravity  **Người nghiệm thu:** Claude  **Đợt:** 1 (tách backend khỏi Tauri — bước nền móng, CHƯA nối vào app)
**Skill dùng:** `amd-gpui-migration` — đọc trước. Kế hoạch: `docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md` mục 1 và Đợt 1.

## Mục tiêu
Tạo crate thư viện mới `crates/amdpit-host` chứa các kiểu dùng chung để backend Rust (`src-tauri/src/modules/**`) không phụ thuộc trực tiếp `tauri::AppHandle`, giúp cả UI Tauri cũ và UI GPUI mới cùng dùng một backend. Phiếu này **chỉ tạo crate + test**, chưa sửa `src-tauri` (phiếu sau mới nối).

## Được phép sửa / tạo
- Tạo mới: `crates/amdpit-host/Cargo.toml`, `crates/amdpit-host/src/**`, `crates/amdpit-host/tests/**`
- Sửa `Cargo.toml` gốc: **chỉ** thêm `"crates/amdpit-host"` vào `[workspace].members`.
- `Cargo.lock` gốc (cargo tự cập nhật).
- Báo cáo: `docs/gpui-migration/tasks/wave-1/antigravity-01.report.md`
- Mọi tệp khác: không.

## Phụ thuộc được phép (đều đã có trong workspace / Cargo.lock)
`tokio` (workspace, cần `rt-multi-thread`, `sync`, `time`, `macros`), `serde` + `serde_json` (workspace), `fs2 = "0.4"`, `futures` (workspace), `thiserror` (workspace), `tracing` (workspace). Không thêm crate khác. **Không** phụ thuộc `tauri` hay `gpui`.

## Thiết kế bắt buộc (đặt tên đúng như dưới)
1. `src/event.rs`
   - `pub struct EventName(Cow<'static, str>)` (newtype, `Clone, Debug, PartialEq, Eq, Hash`, `From<&'static str>`, `From<String>`, `as_str()`).
   - `pub enum EventTarget { All, Window(String) }`
   - `pub struct BackendEvent { pub name: EventName, pub payload: serde_json::Value, pub target: EventTarget }` + hàm tạo `BackendEvent::all(name, payload: impl Serialize) -> Result<Self, serde_json::Error>` và `BackendEvent::to_window(label, name, payload)`.
2. `src/host.rs`
   - `pub trait Host: Send + Sync + 'static` với: `fn emit(&self, event: BackendEvent);` `fn data_dir(&self) -> PathBuf;` `fn open_url(&self, url: &str) -> Result<(), HostError>;` `fn write_clipboard_text(&self, text: String) -> Result<(), HostError>;` `fn show_notification(&self, n: Notification) -> Result<(), HostError>;` `fn request_exit(&self, code: i32);` `fn request_restart(&self);` `fn ui_kind(&self) -> UiKind;`
   - `pub enum UiKind { Tauri, Gpui, Headless }`; `pub struct Notification { pub title: String, pub body: String }`; `pub enum HostError` (thiserror).
   - `#[derive(Clone)] pub struct HostCtx(Arc<dyn Host>)` với `new`, `emit(...)` tiện dụng `emit_json(name, payload)`, và `Deref<Target = dyn Host>`.
3. `src/runtime.rs` — `RuntimeBridge`
   - Sở hữu **một** `tokio::runtime::Runtime` đa luồng (tên luồng `amdpit-rt`), tạo lười qua `RuntimeBridge::global() -> &'static RuntimeBridge` (`OnceLock`).
   - `handle() -> tokio::runtime::Handle`, `spawn(fut) -> JoinHandle`, `spawn_blocking(f)`.
   - `run<F, T>(&self, fut: F) -> impl Future<Output = Result<T, BridgeError>> + Send + 'static` (F: Future<Output=T> + Send + 'static, T: Send + 'static): chạy `fut` trên runtime tokio, trả kết quả qua `futures::channel::oneshot` để **executor khác (GPUI)** có thể `.await` mà không cần tokio context. Task bị hủy/panic → `BridgeError`.
   - Không dùng `block_on` ở bất kỳ API công khai nào ngoài test.
4. `src/instance_lock.rs` — `InstanceLock`
   - `InstanceLock::acquire(data_dir: &Path, owner: UiKind) -> Result<InstanceLock, InstanceLockError>`: mở/tạo `data_dir/.app-instance.lock`, `fs2::FileExt::try_lock_exclusive`; thành công thì ghi `{"pid":..,"ui":"tauri|gpui|headless","since":<unix ms>}` (JSON 1 dòng) vào tệp.
   - Đang bị giữ → `InstanceLockError::AlreadyHeld { info: Option<LockInfo> }` (đọc nội dung tệp nếu được, không panic khi hỏng).
   - `Drop` tự mở khóa. Không xóa tệp khóa khi drop (tránh race).
5. `src/coalesce.rs` — `EventCoalescer`: gom sự kiện cùng `EventName` (và cùng target) trong một cửa sổ thời gian, chỉ giữ payload mới nhất; API `push(event)`, `drain() -> Vec<BackendEvent>` (giữ thứ tự xuất hiện đầu tiên). Thuần đồng bộ, không timer (UI tự gọi `drain` mỗi khung hình).
6. `src/testing.rs` (bật bằng `cfg(any(test, feature = "test-support"))`): `RecordingHost` ghi lại mọi `emit`/`notification`, `data_dir` trỏ thư mục tạm.
7. `src/lib.rs` re-export các kiểu trên. `PartialEq`/`Hash` viết tay (nếu có) phải destructure đủ trường.

## Test bắt buộc (`cargo test -p amdpit-host`)
- `BackendEvent::all` serialize payload đúng; `EventName` so sánh/hash đúng.
- `HostCtx` clone dùng chung 1 host; `RecordingHost` nhận đủ sự kiện.
- `RuntimeBridge::run` trả kết quả khi `.await` bằng `futures::executor::block_on` (không có tokio context ở luồng test); task panic → `Err(BridgeError::..)`.
- `InstanceLock`: lấy khóa thành công; lần 2 trong cùng tiến trình với file handle khác → `AlreadyHeld` kèm `info.pid == std::process::id()`; drop xong lấy lại được. Dùng thư mục tạm riêng (tạo dưới `std::env::temp_dir()` với tên ngẫu nhiên, tự dọn), **không** đụng `~/.amdpit`.
- `EventCoalescer`: 3 sự kiện cùng tên → 1 sự kiện payload mới nhất; tên khác giữ thứ tự.
- Không dùng `sleep` để chờ thứ tự.

## Kiểm tra bắt buộc (ghi output thật)
- `cargo test -p amdpit-host`
- `cargo clippy -p amdpit-host --all-targets -- -D warnings`
- `cargo check -p amdpit-tools` (đảm bảo workspace không vỡ)
- `git status --short` chỉ có tệp được phép.

## Cấm
`git commit`/`push`/`reset`/`clean`, `cargo clean`, sửa `src-tauri/**` hoặc `src/**`, thêm crate ngoài danh sách, `unwrap()/expect()` trên dữ liệu runtime trong mã không phải test.
