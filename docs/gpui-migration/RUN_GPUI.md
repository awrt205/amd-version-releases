# Hướng dẫn chạy `AMD+ Native` (`crates/amdpit-desktop`) trên dữ liệu thử nghiệm

> **Cảnh báo:** Luôn trỏ `AMDPIT_TOOLS_DATA_DIR` tới một bản sao thư mục dữ liệu thử nghiệm riêng, không chạy thử trực tiếp trên thư mục dữ liệu thật (`~/.amdpit` hoặc `%APPDATA%\amdpit-tools`).

## Chạy trên Windows (PowerShell)

```powershell
# 1. Tạo thư mục dữ liệu test riêng (hoặc sao chép từ bản dữ liệu test có sẵn)
$testDir = Join-Path $env:TEMP "amdpit-gpui-test-data"
New-Item -ItemType Directory -Force -Path $testDir | Out-Null

# 2. Chạy AMD+ Native (tùy chọn bật AMDPIT_PERF_OVERLAY=1 để hiện bộ đo khung hình)
$env:AMDPIT_TOOLS_DATA_DIR = $testDir
$env:AMDPIT_PERF_OVERLAY = "1"
cargo run -p amdpit-desktop
```

## Kiểm tra khóa 2 chiều với app AMD+ (Tauri cũ)

1. Mở app AMD+ (Tauri) trỏ cùng `AMDPIT_TOOLS_DATA_DIR`.
2. Chạy `cargo run -p amdpit-desktop` với cùng `AMDPIT_TOOLS_DATA_DIR` → sẽ hiện hộp thoại **"AMD+ đang chạy, hãy đóng nó trước"** và thoát sạch mà không khởi động dịch vụ nền.
3. Chiều ngược lại: mở `amdpit-desktop` trước, rồi mở AMD+ (Tauri) trên cùng `AMDPIT_TOOLS_DATA_DIR` → app Tauri chặn đúng theo `GPUI_PROCESS_NAMES` (`amdpit-desktop.exe`).

## Dọn biến môi trường sau khi thử

```powershell
Remove-Item Env:AMDPIT_TOOLS_DATA_DIR -ErrorAction SilentlyContinue
Remove-Item Env:AMDPIT_PERF_OVERLAY -ErrorAction SilentlyContinue
```
