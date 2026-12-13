---
name: amd-handoff-mesh
description: AMD+ V2.0.0 — Hệ sinh thái Tối ưu Context (Zero-Overlap với agy-fast), Kho tri thức FTS5 NO-LOSSY-CUT, Bộ nhớ kiến trúc dùng chung đa-AI, Bàn giao ngữ cảnh (Handoff Capsule V2) & MCP Mesh cho 9+ ứng dụng AI.
---

# AMD+ V2.0.0 — Tối Ưu Context & MCP Mesh Đa-AI (Zero-Overlap với `agy-fast`)

Sử dụng máy chủ MCP `amdpit-mesh` (do **AMD+ V2.0.0** quản lý) để tiết kiệm tối đa token, bảo toàn Prompt Cache và chia sẻ ngữ cảnh xuyên suốt giữa Antigravity, Claude Code, Codex, Cursor, Gemini CLI, Windsurf, Copilot, Kiro & OpenCode.

## 1. Ranh Giới Không Chồng Chéo (`Zero-Overlap` với `agy-fast`)

- **Khi có `agy-fast` trên Antigravity**: giữ nguyên `agy-fast` (`batch_search`, `quick_outline`, `read_slices`, `apply_edits`, `run_checks`) và built-in `read_file <= 800` dòng cho mọi thao tác mã nguồn cục bộ.
- **Dùng công cụ `ctx_*` của AMD+ V2.0.0** cho các miền dữ liệu mà `agy-fast` chưa xử lý:
  1. `ctx_index(url | path | content, mode)` — tải URL an toàn chống SSRF (`HTML -> Markdown`), nén log lớn (`mode: "logs"`), nén DOM/Playwright snapshot (`mode: "dom"`), hoặc lập chỉ mục tệp spill lớn (`>8.8 KB`) thành handle ngắn `s1..sN` (**NO-LOSSY-CUT**).
  2. `ctx_search(queries, source)` — truy vấn nhiều câu hỏi trong 1 lời gọi bằng FTS5 Hybrid (Porter + Trigram + RRF) trả đoạn ±300 ký tự; truyền `queries: [""]` để đọc tuần tự.
  3. `ctx_sandbox_run(language, code, filePath)` — xử lý dữ liệu nặng (log/CSV/JSON dump) trong Win32 JobObject cô lập; chỉ bản digest gọn vào context.
  4. `ctx_task_scope(action: "list" | "upsert", taskId, key, summary, depFiles)` — lưu/đọc sự thật kiến trúc đã xác minh theo nhánh Git (tự phát hiện `stale` theo SHA-256), tránh tốn hàng chục nghìn token khảo sát lại codebase.
  5. `ctx_resume(seq?)` — khôi phục `<amd_context_state>` (`<=2 KB`) sau `/compact` hoặc đọc nguyên văn sự kiện `#seq`.

## 2. Kỷ Luật Bảo Vệ Prompt Cache & Ngân Sách Token

- **Không đọc lặp tệp chưa đổi** (tận dụng ngữ cảnh đã có hoặc đọc dải dòng hẹp).
- **Không đọc nguyên tệp "hố đen token"** (`package-lock.json`, `Cargo.lock`, `*.min.js`, `*.map`, log/CSV/JSONL lớn) — luôn lập chỉ mục qua `ctx_index` rồi `ctx_search`.
- **Phân tầng Model (Smart Model Tiering)**: đẩy các tác vụ khảo sát rộng, đọc nhiều ảnh/QA/OCR hoặc phân tích log lớn sang subagent dùng model nhẹ (`flash`/`haiku`/`mini`) trả về **tóm tắt text-only <= 1 KB** — bắt buộc khi phiên đã vượt **150k tokens**.
- **Giữ nhịp dưới 60s** giữa các lượt để bảo vệ Implicit Prompt Cache; chạy `/compact` hoặc dùng **Clean Task Fork** trước khi ngữ cảnh chạm vùng auto-compaction.

## 3. Bàn Giao Ngữ Cảnh & MCP Mesh Đa-AI

1. Đầu phiên gọi `handoff_check_pending(workspacePath, consumerApp)` và `ctx_task_scope(action: "list")`.
2. Nếu có bàn giao hoặc công việc chờ: gọi `handoff_claim_snapshot`, `mesh_get_artifact`, `mesh_update_task(status: "in_progress")`.
3. Khi nhiều AI cùng sửa 1 repo: gọi `mesh_lock_files` trước khi sửa, `mesh_release_files` sau khi xong.
4. Khi sắp đầy context (>75%) hoặc chuyển app: gọi `handoff_create_snapshot` để đóng gói bản nén V2 gắn kèm handle `ctx_search`.
