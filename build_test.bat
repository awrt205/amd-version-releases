@echo off
setlocal EnableExtensions
chcp 65001 >nul

set "REPO_ROOT=%~dp0"
if "%REPO_ROOT:~-1%"=="\" set "REPO_ROOT=%REPO_ROOT:~0,-1%"
cd /d "%REPO_ROOT%" || exit /b 1

set "PROFILE=ci"
set "CARGO_PROFILE_ARGS=--profile ci"
set "AMDPIT_BUILD_CHANNEL=test"
set "SKIP_FRONTEND=0"
set "AUTO_RUN=0"
set "NO_PAUSE=0"
set "RUN_VERIFY=0"
set "SECURE_MODE=0"
set "KEEP_TEMP=0"
set "RUN_TYPECHECK=0"
set "FORCE_FRONTEND=0"
set "FAST_LINK=1"

:parse_args
if "%~1"=="" goto :args_done
if /I "%~1"=="--help" goto :show_help
if /I "%~1"=="-h" goto :show_help
if /I "%~1"=="--rust-only" (
    set "SKIP_FRONTEND=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--secure" (
    set "SECURE_MODE=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--run" (
    set "AUTO_RUN=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--verify" (
    set "RUN_VERIFY=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--no-pause" (
    set "NO_PAUSE=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--keep-temp" (
    set "KEEP_TEMP=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--typecheck" (
    set "RUN_TYPECHECK=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--force-frontend" (
    set "FORCE_FRONTEND=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--no-fast-link" (
    set "FAST_LINK=0"
    shift
    goto :parse_args
)
echo [CANH BAO] Bo qua tham so khong ho tro: %~1
shift
goto :parse_args

:show_help
echo.
echo Su dung: build_test.bat [tuy chon]
echo   (mac dinh)    Build NHANH de test (--profile ci, don tep AMD+.exe day du 100%% tai nguyen nhung)
echo   --rust-only   Bo qua build Frontend (dung lai dist\ hien co)
echo   --secure      Bat lam roi Frontend (javascript-obfuscator) de kiem thu bao mat
echo   --verify      Chay kiem dinh WebView2 tu dong tren AMD+.exe sau khi build
echo   --run         Tu dong mo AMD+.exe ngay sau khi build xong
echo   --no-pause    Khong dung cho nhan phim khi ket thuc
echo   --keep-temp   Giu lai tep tam/tep kiem dinh (khong don rac truoc/sau build)
echo   --typecheck   Chay them kiem tra kieu TypeScript (tsc, ~80 giay) truoc khi build
echo   --force-frontend  Bat buoc build lai Frontend du ma nguon khong doi
echo   --no-fast-link    Dung linker MSVC mac dinh thay cho rust-lld
echo.
echo   De build PHAT HANH CHINH THUC xuat vao app_v2.0.0\AMD+.exe: chay build.bat
echo.
exit /b 0

:args_done
set "START_TIME=%TIME%"
echo ====================================================================
echo   AMD+ V2.0.0 Fast Test Builder (Single-File Embedded Edition)
echo   Thu muc : %REPO_ROOT%
echo   Che do  : TEST NHANH (--profile ci, full Mihomo + CLI + Plugins)
echo ====================================================================
echo.

rem 1. Bo sung Cargo/Rust vao PATH neu chua co
where cargo.exe >nul 2>&1
if errorlevel 1 (
    if exist "%USERPROFILE%\.cargo\bin" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
)

rem 2. Tu dong nap MSVC vcvars64 neu chua co cl.exe
where cl.exe >nul 2>&1
if errorlevel 1 (
    for %%V in (
        "C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat"
        "C:\Program Files\Microsoft Visual Studio\2022\Enterprise\VC\Auxiliary\Build\vcvars64.bat"
        "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat"
        "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
    ) do (
        if exist %%~V (
            echo [INFO] Nap moi truong MSVC tu %%~V
            call "%%~V" >nul
            goto :msvc_ready
        )
    )
)
:msvc_ready

rem 3. Dung cache target-amd-build va bat incremental de build test nhanh
set "CARGO_TARGET_DIR=%REPO_ROOT%\target-amd-build"
set "CARGO_PROFILE_CI_INCREMENTAL=true"
set "CARGO_INCREMENTAL=1"

rem 3b. Don tep test/rac tu lan build truoc (verify-*, manifest cu, *.log, *.tmp...)
if "%KEEP_TEMP%"=="0" node "%REPO_ROOT%\scripts\clean-build-artifacts.cjs" --stage pre --profile %PROFILE%

rem 4. Buoc 0: Chuan bi toan bo tai nguyen nhung (V2.0.0 + Antigravity Engine + Skills + Mihomo)
echo [0/5] Dang chuan bi tai nguyen nhung ^(V2.0.0 + Plugins/Pets + Skills + Mihomo^)...
node "%REPO_ROOT%\scripts\prepare-embedded-assets.cjs" --stage pre-cli
if errorlevel 1 (
    echo [LOI] Chuan bi tai nguyen nhung that bai!
    goto :fail
)
echo.

if "%SECURE_MODE%"=="1" (
    set "AMDPIT_SECURE_BUILD=1"
    set "AMDPIT_OBFUSCATE_STRICT=1"
)

rem 5. Buoc 1: Build Frontend (bo qua tsc mac dinh + dung cache khi ma nguon khong doi)
echo [%TIME%] [1/5] Frontend...
if "%SKIP_FRONTEND%"=="1" goto :fe_skip_flag
node "%REPO_ROOT%\scripts\sync-version.js"
if errorlevel 1 (
    echo [LOI] Dong bo phien ban that bai!
    goto :fail
)
if "%FORCE_FRONTEND%"=="1" goto :fe_build
node "%REPO_ROOT%\scripts\frontend-build-cache.cjs" check
if not errorlevel 1 goto :fe_done
:fe_build
if "%RUN_TYPECHECK%"=="1" (
    echo       Dang kiem tra kieu TypeScript ^(tsc^)...
    call npx.cmd tsc --noEmit -p .
    if errorlevel 1 (
        echo [LOI] Kiem tra kieu TypeScript that bai!
        goto :fail
    )
)
echo       Dang build Frontend ^(vite build^)...
call npx.cmd vite build
if errorlevel 1 (
    echo [LOI] Build Frontend that bai!
    goto :fail
)
node "%REPO_ROOT%\scripts\obfuscate-dist.cjs"
if errorlevel 1 (
    echo [LOI] Buoc lam roi Frontend that bai!
    goto :fail
)
node "%REPO_ROOT%\scripts\frontend-build-cache.cjs" save
goto :fe_done
:fe_skip_flag
if not exist "%REPO_ROOT%\dist\index.html" (
    echo [LOI] Khong tim thay dist\index.html. Hay chay bo --rust-only de build Frontend.
    goto :fail
)
echo       Bo qua build Frontend ^(--rust-only^), dung dist\ hien co.
:fe_done
echo.

rem 5b. Linker nhanh rust-lld cho ban test (tu lui ve linker MSVC neu loi)
set "FAST_LINK_ACTIVE=0"
if "%FAST_LINK%"=="1" (
    set "CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER=rust-lld.exe"
    set "FAST_LINK_ACTIVE=1"
    echo [INFO] Dung linker nhanh rust-lld ^(tat bang --no-fast-link^).
)

rem 6. Buoc 2: Build amdpit-cli va nen nhung vao AMD+.exe
echo [%TIME%] [2/5] Dang build amdpit-cli ^(%PROFILE%^) va nen nhung vao tai nguyen...
cargo build %CARGO_PROFILE_ARGS% --package amdpit-cli --bin amdpit-cli
if errorlevel 1 if "%FAST_LINK_ACTIVE%"=="1" (
    echo [THU LAI] Linker rust-lld loi, build lai bang linker MSVC mac dinh...
    set "CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER="
    set "FAST_LINK_ACTIVE=0"
    cargo build %CARGO_PROFILE_ARGS% --package amdpit-cli --bin amdpit-cli
)
if errorlevel 1 (
    echo [LOI] Build amdpit-cli that bai!
    goto :fail
)
node "%REPO_ROOT%\scripts\prepare-embedded-assets.cjs" --stage pack-cli --profile %PROFILE%
if errorlevel 1 (
    echo [LOI] Nen nhung amdpit-cli that bai!
    goto :fail
)
if exist "%REPO_ROOT%\crates\amdpit-native\Cargo.toml" if exist "%REPO_ROOT%\..\gpui-main\crates\gpui\Cargo.toml" (
    echo [%TIME%] [2b/5] Dang build amdpit-native ^(GPUI, %PROFILE%^) va nen nhung...
    if not defined GPUI_FXC_PATH (
        for /f "delims=" %%F in ('dir /b /s "C:\Program Files (x86)\Windows Kits\10\bin\*\x64\fxc.exe" 2^>nul') do set "GPUI_FXC_PATH=%%F"
    )
    cargo build %CARGO_PROFILE_ARGS% --manifest-path "%REPO_ROOT%\crates\amdpit-native\Cargo.toml" --bin amdpit-native
    if not errorlevel 1 (
        node "%REPO_ROOT%\scripts\prepare-embedded-assets.cjs" --stage pack-native --profile %PROFILE%
    ) else (
        echo [CANH BAO] Build amdpit-native that bai; giu nguyen the noi WebView lam duong lui.
    )
)
echo.

rem 7. Buoc 3: Build amdpit-tools (nhung 100% tai nguyen)
echo [%TIME%] [3/5] Dang build amdpit-tools ^(%PROFILE%, --features tauri/custom-protocol^)...
cargo build %CARGO_PROFILE_ARGS% --package amdpit-tools --bin amdpit-tools --features tauri/custom-protocol
if errorlevel 1 if "%FAST_LINK_ACTIVE%"=="1" (
    echo [THU LAI] Linker rust-lld loi, build lai bang linker MSVC mac dinh...
    set "CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER="
    set "FAST_LINK_ACTIVE=0"
    cargo build %CARGO_PROFILE_ARGS% --package amdpit-tools --bin amdpit-tools --features tauri/custom-protocol
)
if errorlevel 1 (
    echo [LOI] Build amdpit-tools that bai!
    goto :fail
)
echo.

rem 8. Buoc 4: Dong AMD+.exe neu dang chay va xuat duy nhat AMD+.exe
echo [%TIME%] [4/5] Dang dong AMD+.exe ^(neu dang mo^) va xuat tep don AMD+.exe...
taskkill /F /IM "AMD+.exe" >nul 2>&1
taskkill /F /IM "amdpit-tools.exe" >nul 2>&1
ping -n 2 127.0.0.1 >nul 2>&1

set "SRC_APP=%CARGO_TARGET_DIR%\%PROFILE%\amdpit-tools.exe"
set "DST_APP=%REPO_ROOT%\AMD+.exe"

if not exist "%SRC_APP%" (
    echo [LOI] Khong tim thay file build dau ra: "%SRC_APP%"
    goto :fail
)

copy /Y "%SRC_APP%" "%DST_APP%" >nul
if errorlevel 1 (
    echo [THU LAI] File AMD+.exe dang bi khoa, cho 2 giay va thu ghi de lai...
    ping -n 3 127.0.0.1 >nul 2>&1
    copy /Y "%SRC_APP%" "%DST_APP%" >nul
    if errorlevel 1 (
        echo [LOI] Khong the ghi de "%DST_APP%". Hay dong han AMD+.exe roi chay lai!
        goto :fail
    )
)

rem Don dep amdpit-cli-bundled.exe roi de dam bao kiem thu dung moi truong don tep
if exist "%REPO_ROOT%\amdpit-cli-bundled.exe" (
    del /F /Q "%REPO_ROOT%\amdpit-cli-bundled.exe" >nul 2>&1
)

rem 9. Buoc 5: Kiem dinh WebView2 (neu bat --verify)
if "%RUN_VERIFY%"=="1" (
    echo [5/5] Dang chay kiem dinh WebView2 tu dong tren AMD+.exe...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$exe = (Resolve-Path '%DST_APP%').Path; $sha = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash; $ev = Join-Path '%CARGO_TARGET_DIR%' 'tmp\verify-test'; New-Item -ItemType Directory -Force -Path $ev | Out-Null; & '%REPO_ROOT%\scripts\release\verify-embedded-frontend.ps1' -Executable $exe -ExpectedSha256 $sha -EvidenceRoot $ev"
    if errorlevel 1 (
        echo [LOI] Kiem dinh WebView2 that bai!
        goto :fail
    )
) else (
    echo [5/5] Bo qua kiem dinh WebView2 tu dong ^(them --verify de kiem dinh^).
)

rem 10. Don tep trung gian/rac sau build (bundled CLI, *.pdb, *.map, *.log...)
if "%KEEP_TEMP%"=="0" node "%REPO_ROOT%\scripts\clean-build-artifacts.cjs" --stage post --profile %PROFILE%
rem Xoa ban bien dich cu cua Cargo (giu ban moi nhat -> lan build sau van nhanh)
if "%KEEP_TEMP%"=="0" node "%REPO_ROOT%\scripts\prune-cargo-target.cjs" --profile %PROFILE%

echo.
echo ====================================================================
echo   BUILD TEST DON TEP THANH CONG!
echo   Bat dau : %START_TIME%
echo   Ket thuc: %TIME%
for %%F in ("%DST_APP%") do echo   AMD+.exe : %%~zF bytes ^(%%~tF^)
powershell -NoProfile -Command "$i = Get-Item '%DST_APP%'; $h = (Get-FileHash -LiteralPath $i.FullName -Algorithm SHA256).Hash; Write-Host ('  Size     : ' + [math]::Round($i.Length/1MB, 2) + ' MB'); Write-Host ('  SHA-256  : ' + $h)"
echo ====================================================================
echo.

if "%AUTO_RUN%"=="1" (
    echo [INFO] Dang khoi dong AMD+.exe...
    start "" "%DST_APP%"
)

if "%NO_PAUSE%"=="0" pause
exit /b 0

:fail
echo.
echo ====================================================================
echo   BUILD TEST THAT BAI! Vui long kiem tra dong loi phia tren.
echo ====================================================================
echo.
if "%NO_PAUSE%"=="0" pause
exit /b 1
