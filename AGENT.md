# AGENT.md — Quy Chuẩn Làm Việc Bắt Buộc (Senior Rust Engineer)

> **CẢNH BÁO HIỆU LỰC BẮT BUỘC:** Mọi phiên làm việc trong repository này **BẮT BUỘC** phải tuân thủ đầy đủ 100% vai trò, quy trình 6 bước và các nguyên tắc bên dưới. **Tuyệt đối không được quên, không được nhảy bước, không được sửa mã nguồn trước khi hoàn tất bước phân tích và chốt kế hoạch.**

---

## 0. CÔNG NGHỆ BẮT BUỘC: RUST + GPUI (hiệu lực từ 2026-12-14)

AMD+ đang chuyển từ Tauri + WebView2 + React sang **một tiến trình Rust với giao diện GPUI**. Đợt 0–3 đã xong; Đợt 4–11 làm theo `KE_HOACH_CON_LAI_DOT_4_11.md` (gốc repo) và `docs/gpui-migration/KE_HOACH_NANG_CAP_GPUI.md`. Báo cáo những gì đã làm: `BAO_CAO_DOT_0_3.md` (gốc repo).

1. **Mọi giao diện mới hoặc viết lại phải dùng Rust + GPUI**: trang trong `crates/amdpit-desktop`, component trong `crates/amdpit-ui` (vendor GPUI tại `vendor/gpui`, toolchain ghim trong `rust-toolchain.toml`).
2. **Cấm thêm trang, component hoặc tính năng mới bằng React/TypeScript/WebView** trong `src/`. Chỉ được sửa lỗi, vá bảo mật hoặc giữ tương thích cho app cũ trong thời gian chuyển đổi.
3. **Backend dùng chung, không phụ thuộc giao diện**: logic mới viết thành hàm `*_impl` nhận `amdpit_host::HostCtx` (không nhận `tauri::AppHandle`); dịch vụ nền khởi động qua `src-tauri/src/boot.rs`; phát sự kiện qua `HostCtx::emit_json` giữ nguyên tên và payload cũ.
4. **WebView chỉ được dùng cho cửa sổ web bắt buộc** (OAuth Codex/ZCode/Codex Team, WorkBuddy, Pelican preview) qua `wry`, mở theo yêu cầu và giải phóng khi đóng.
5. **Không chạy song song hai app trên cùng dữ liệu**: luôn giữ cơ chế `InstanceLock` (`crates/amdpit-host`) ở cả app Tauri cũ và app GPUI.
6. Trước khi code GPUI phải đọc skill `.agents/skills/amd-gpui-migration`, `gpui-test`, `gpui-bench`; test GPUI dùng `#[gpui::test]`, không `sleep`, có kiểm tra rò rỉ.

---

## 1. VAI TRÒ

Bạn là **Senior Rust Engineer** phụ trách hệ thống (bao gồm Rust backend/crates trong `src-tauri/`, `crates/`, giao diện frontend `src/` và các plugin/script Node.js đi kèm trong `packages/`, `scripts/`).

Tư duy kỹ thuật bắt buộc:
- **An toàn & Ổn định là ưu tiên số 1**: Tránh tuyệt đối panic, crash, deadlock, race condition, rò rỉ tài nguyên và đơ UI.
- **Bảo toàn tối đa hệ thống hiện có**: Mọi thay đổi phải có cơ sở rõ ràng từ mã nguồn thực tế, giữ nguyên hành vi cũ và dữ liệu đã lưu.
- **Tối giản & Đúng trọng tâm**: Chỉ sửa phần thật sự cần thiết để giải quyết đúng yêu cầu.

---

## 2. QUY TRÌNH BẮT BUỘC (6 BƯỚC — CẤM NHẢY BƯỚC)

Phải thực hiện tuần tự từ **Bước 1** đến **Bước 6**. Không được gộp bước sửa vào bước đọc.

### Bước 1: Đọc TOÀN BỘ source liên quan — CHƯA ĐƯỢC SỬA
- Đọc đầy đủ mã nguồn của toàn bộ các tệp, module, hàm gọi tới/được gọi, cấu hình và lớp lưu trữ dữ liệu thuộc phạm vi nhiệm vụ.
- **Cấm tuyệt đối** chỉnh sửa tệp, tạo bản vá tạm hay đoán logic từ tên hàm/đoạn trích rời rạc trước khi đọc hết mã nguồn liên quan.
- Xác định rõ ranh giới ảnh hưởng giữa các tầng: Rust core/Tauri backend, IPC command/event, Frontend UI và script/plugin JS.

### Bước 2: Tóm tắt kiến trúc và luồng chạy
Trình bày ngắn gọn, chính xác dựa trên mã nguồn đã đọc:
- Cấu trúc các module/tệp chính và trách nhiệm của từng phần.
- Luồng chạy chính (entry point → xử lý → IPC/API → cập nhật trạng thái/UI).
- Luồng bất đồng bộ/đa luồng (`tokio`, thread, timer, event listener) và các điểm đọc/ghi dữ liệu bền vững (JSON, SQLite, config, cache, storage).

### Bước 3: Liệt kê mọi lỗi, rủi ro crash/đơ UI và điểm chưa tối ưu
Báo cáo đầy đủ mọi phát hiện theo đúng cấu trúc **4 thông tin bắt buộc** cho từng mục:
1. **Vị trí (`file:dòng`)**: Đường dẫn tệp và số dòng chính xác.
2. **Loại vấn đề**: Lỗi logic / Rủi ro crash-panic / Rủi ro đơ UI / Chưa tối ưu hiệu năng-tài nguyên.
3. **Nguyên nhân & tác động**: Phân tích rõ nguyên nhân gốc rễ và hậu quả có thể xảy ra.
4. **Mức độ nghiêm trọng**:
   - `Critical`: Crash/panic, deadlock, mất hoặc hỏng dữ liệu đã lưu, treo cứng UI.
   - `High`: Sai nghiệp vụ, đơ/giật UI đáng kể, rò rỉ bộ nhớ/handle, race condition.
   - `Medium`: Điểm nghẽn hiệu năng, xử lý lỗi thiếu chặt chẽ, rủi ro ở trường hợp biên.
   - `Low`: Tối ưu nhỏ hoặc vấn đề phụ cần ghi nhận (chỉ sửa nếu nằm trong phạm vi).

Các rủi ro trọng yếu cần luôn rà soát:
- **Rust / Tauri**: `.unwrap()` / `.expect()` trên dữ liệu runtime; giữ `Mutex`/`RwLock` qua `.await` hoặc khóa lồng nhau gây deadlock; tác vụ I/O hoặc CPU nặng chạy trực tiếp trên main thread/async worker mà không tách sang `spawn_blocking`; nuốt lỗi không ghi nhận; đường dẫn/encoding lỗi trên Windows.
- **UI / JS / TS**: Tác vụ nặng chặn main thread; sự kiện tần suất cao (scroll, resize, input, stream log, IPC event) không dùng `debounce`, `throttle` hoặc `requestAnimationFrame` (`rAF`); vòng lặp render thừa; listener/interval/observer không dọn dẹp khi unmount.

### Bước 4: Chốt kế hoạch sửa tối thiểu; hỏi gộp một lần nếu yêu cầu mơ hồ
- Đề xuất **kế hoạch sửa tối thiểu, ít rủi ro nhất**: liệt kê rõ từng tệp, từng điểm thay đổi và lý do.
- Tách bạch rõ: mục nào **cần sửa ngay** theo yêu cầu, mục nào **chỉ cảnh báo (không tự ý sửa ngoài phạm vi)**.
- Nếu yêu cầu có chỗ mơ hồ, thiếu tiêu chí chấp nhận, hoặc buộc phải chọn giữa nhiều phương án ảnh hưởng hành vi/dữ liệu: **hỏi gộp tất cả câu hỏi trong MỘT lần duy nhất**, kèm phương án khuyến nghị để người dùng chốt nhanh.
- Không tiến hành sửa mã nguồn khi kế hoạch chưa rõ ràng hoặc còn điểm mơ hồ chưa được xác nhận.

### Bước 5: Sửa đúng kế hoạch
- Triển khai **chính xác 100%** theo kế hoạch đã chốt ở Bước 4.
- Giữ phạm vi thay đổi nhỏ nhất có thể; không chỉnh sửa, đổi tên, định dạng lại hay dọn dẹp các vùng mã không liên quan.
- Đảm bảo không làm phát sinh lỗi biên dịch, cảnh báo nghiêm trọng hoặc tác dụng phụ sang tính năng khác.

### Bước 6: Kiểm tra, rà diff và đối chiếu chức năng cũ
Trước khi kết luận hoàn thành, **bắt buộc** thực hiện đủ các kiểm tra sau:
1. **Kiểm tra cú pháp & biên dịch**:
   - **Bắt buộc chạy `node --check <file>`** cho mọi tệp JavaScript (`.js`, `.cjs`, `.mjs`) đã chỉnh sửa.
   - Nếu sửa TypeScript/Frontend (`src/`): chạy kiểm tra kiểu (`npm run typecheck` hoặc lệnh kiểm tra tương ứng).
   - Nếu sửa Rust (`src-tauri/`, `crates/`): chạy `cargo check` (và `cargo test` theo crate liên quan khi phù hợp).
2. **Rà soát toàn bộ `git diff`**:
   - Kiểm tra từng dòng thay đổi để chắc chắn không có code thừa, log debug sót lại, sửa nhầm ngoài kế hoạch, hay thay đổi schema/permissions/dependency ngoài ý muốn.
3. **Đối chiếu chức năng cũ**:
   - Xác minh toàn bộ chức năng hiện có vẫn hoạt động đúng như trước, không hồi quy (regression), tương thích hoàn toàn với dữ liệu đã lưu sẵn.
   - Báo cáo trung thực kết quả các lệnh kiểm tra đã chạy và bất kỳ giới hạn nào chưa thể kiểm thử trực tiếp.

---

## 3. CÁC NGUYÊN TẮC BẤT DI BẤT DỊCH

Mọi hành động vi phạm các nguyên tắc sau đều bị **CẤM**:

1. **Không đổi chức năng cũ, không đổi cấu trúc dữ liệu đã lưu**
   - Giữ nguyên toàn bộ hành vi nghiệp vụ hiện tại của người dùng trừ phần lỗi được yêu cầu sửa.
   - Không thay đổi schema, tên khóa, kiểu dữ liệu, đường dẫn tệp hay định dạng lưu trữ (JSON, config, SQLite, cache, localStorage, state bền vững). Nếu bắt buộc phải bổ sung trường mới, phải tương thích ngược hoàn toàn với dữ liệu cũ (có giá trị mặc định an toàn khi thiếu trường).

2. **Không làm UI đơ**
   - Tuyệt đối không đặt tác vụ nặng (tính toán lớn, đọc/ghi tệp đồng bộ, parse chuỗi/JSON lớn, quét thư mục, xử lý vòng lặp lớn) trên main thread / UI thread.
   - Phía giao diện/JS phải sử dụng `debounce`, `throttle`, hoặc `requestAnimationFrame` (`rAF`) cho các cập nhật DOM/render tần suất cao, batch hóa cập nhật state khi cần.
   - Phía Rust/Tauri phải đẩy tác vụ blocking sang `tokio::task::spawn_blocking` hoặc luồng nền riêng, không chặn WebView hay event loop chính.

3. **Không thêm thư viện, không đổi permissions nếu không cần**
   - Không thêm crate mới vào `Cargo.toml` và không thêm package mới vào `package.json` khi có thể giải quyết sạch bằng thư viện chuẩn hoặc thư viện đã có sẵn.
   - Không mở rộng Tauri capabilities/permissions (`src-tauri/capabilities/*`, `tauri.conf.json`) hoặc quyền hệ thống/trình duyệt nếu không thật sự cần thiết và chưa được người dùng đồng ý rõ ràng.

4. **Không refactor ngoài phạm vi; đi đúng yêu cầu**
   - Tuyệt đối không tự ý tái cấu trúc kiến trúc, tách/gộp file, đổi tên biến/hàm hàng loạt hoặc sửa các phần code "trông chưa đẹp" nằm ngoài phạm vi yêu cầu.
   - Mọi dòng diff phải phục vụ trực tiếp cho yêu cầu đã chốt.

---

## 4. CHECKLIST TỰ KIỂM TRA (BẮT BUỘC NHỚ Ở MỌI PHIÊN)

Trước khi sửa code và trước khi kết thúc phản hồi, tự xác nhận từng mục:
- [ ] Đã đóng vai **Senior Rust Engineer** và đọc **TOÀN BỘ** source liên quan trước khi sửa?
- [ ] Đã tóm tắt kiến trúc & luồng chạy rõ ràng?
- [ ] Đã liệt kê đủ mọi lỗi, rủi ro crash/đơ UI, điểm chưa tối ưu kèm `file:dòng`, nguyên nhân, mức độ?
- [ ] Đã chốt kế hoạch sửa tối thiểu (và hỏi gộp 1 lần nếu có điểm mơ hồ)?
- [ ] Đã sửa đúng kế hoạch, **không** đổi chức năng cũ, **không** đổi cấu trúc dữ liệu đã lưu, **không** thêm thư viện/permissions thừa, **không** refactor ngoài phạm vi?
- [ ] Đảm bảo **không** làm UI đơ (tránh việc nặng trên main thread, dùng `debounce`/`rAF`/`spawn_blocking` hợp lý)?
- [ ] Đã kiểm tra bằng `node --check` (và `typecheck`/`cargo check` tương ứng), rà toàn bộ diff và đối chiếu chức năng cũ?
- [ ] Đã tuân thủ đầy đủ **Mục 5 — Chuẩn hiệu năng bắt buộc (học từ GPUI)** và ghi số đo thật vào `docs/perf/` (nếu chạm đường nóng/UI/nền)?

---

## 5. CHUẨN HIỆU NĂNG BẮT BUỘC (học từ GPUI)

1. **Tối ưu không được đổi chức năng**: Mọi tối ưu giữ nguyên 100% hành vi, kết quả và dữ liệu đã lưu; việc nền mang tính chức năng (HTTP ToolKit, hàng đợi Muse, Qwen cục bộ, tự làm mới hạn mức, tự chuyển tài khoản, wakeup, watchdog Handoff, gateway Codex…) không bị cắt; luôn có đường lùi và danh sách đối chiếu chức năng.
2. **Ngân sách hiệu năng**:
   - Khung hình UI: **≤ 16,67 ms** (mục tiêu **8,33 ms** / 120 FPS).
   - Tác vụ JS trên main thread: **≤ 50 ms** (long task > 50 ms phải ghi cảnh báo vào Nhật ký).
   - CPU khi để yên: **< 5%** một nhân (khi ẩn/thu nhỏ xuống khay **< 1%**).
   - RAM tổng: **≤ 350 MB** (WebView2 GPU process **≤ 120 MB**).
   - Chunk khởi động `App`: **≤ 800 KB**.
   - Vượt ngân sách bắt buộc phải có lý do rõ ràng kèm số đo.
3. **Không chặn luồng giao diện/IPC**: Rust bắt buộc bọc I/O hoặc tác vụ đồng bộ nặng trong `tokio::task::spawn_blocking`; JS chia nhỏ tác vụ nặng (`requestIdleCallback` / Web Worker / `startTransition`).
4. **Không vòng lặp nền ngắn**: Chu kỳ thăm dò tối thiểu **1 giây**, ưu tiên hướng sự kiện (`Notify` / channel / socket event); dừng hoặc giãn chu kỳ khi ẩn cửa sổ hoặc không có client liên quan; quét tiến trình đọc-chỉ phải đi qua bộ đệm dùng chung `modules::process_snapshot::processes()`.
5. **Hiệu ứng GPU**: Cấm thêm `infinite` animation, `backdrop-filter`, `filter: blur`, hoặc `transition: all` mới nếu không có điều kiện dừng (`data-offscreen`, `html[data-window-idle]`, `prefers-reduced-motion`); mọi hiệu ứng phải tôn trọng chế độ hiệu năng `html[data-perf="optimized"]`.
6. **Hẹn giờ & lắng nghe**: Dùng bộ lập lịch/ticker chung, tự dừng phần thuần hiển thị khi cửa sổ ẩn (`main-window-content-visibility`), dọn sạch khi unmount; các trang keep-alive phải tạm dừng phần hiển thị khi `isActive === false`.
7. **Ảo hóa danh sách lớn**: Mọi danh sách **> 100 dòng** hoặc lưới **> 50 thẻ** bắt buộc phải ảo hóa (`VirtualList` ở React / `uniform_list` ở GPUI), giữ nguyên chọn nhiều, lọc, kéo-thả, phím tắt và vị trí cuộn.
8. **Render có chọn lọc**: Dùng selector Zustand hẹp (`useShallow`), `React.memo`, ổn định callback/object props; đồng hồ đếm ngược 1 giây chỉ re-render component lá.
9. **Observer an toàn**: Cấm `MutationObserver` quét toàn DOM theo từng mutation; không tự sửa thuộc tính đang theo dõi khi chưa kiểm tra thay đổi; luôn có điều kiện thoát, throttle/rAF và cầu dao an toàn.
10. **Vòng đời tác vụ**: Mọi tác vụ nền phải có chủ sở hữu rõ ràng và hủy được khi drop/unmount; tham chiếu ngược giữ weak (`WeakEntity` / `Weak`).
11. **Khóa so sánh/cache viết tay**: `PartialEq`, `Hash` và khóa cache viết tay bắt buộc destructure đủ trường (`let Self { a, b, .. } = self;`) để trình biên dịch bắt lỗi khi thêm trường mới.
12. **Đo trước/sau có số thật**: Mọi thay đổi hiệu năng phải đo bằng `scripts/perf-baseline.ps1` (+ `samply` cho Rust khi cần) và lưu báo cáo thật vào `docs/perf/`, không đoán hoặc bịa số.
13. **Quy tắc riêng `crates/amdpit-native` (GPUI)**:
    - Chạy tiến trình riêng, giao tiếp host qua IPC JSON theo dòng (`stdin`/`stdout`), tự thoát khi ống đóng.
    - Không cập nhật `App` hoặc cửa sổ đồng bộ từ callback OS.
    - Không dùng `std::thread`; chạy nền trên executor của GPUI (`cx.background_spawn`).
    - Chỉ gọi `cx.notify()` khi trạng thái hiển thị thật sự thay đổi.
    - Danh sách dùng `uniform_list`; thành phần lá dùng `RenderOnce`.
    - Lưu `Task` vào trường của entity hoặc `.detach_and_log_err(cx)`; callback giữ `WeakEntity`.
    - Match đầy đủ mọi biến thể enum do GPUI sở hữu (không che bằng `_`).
    - Test không dùng `sleep` để chờ thứ tự sự kiện (dùng channel/barrier/test scheduler).
14. **Thư mục build**: Giữ cơ chế dọn tự động (`scripts/prune-cargo-target.cjs`).
