@echo off
setlocal EnableExtensions
chcp 65001 >nul

set "REPO_ROOT=%~dp0"
if "%REPO_ROOT:~-1%"=="\" set "REPO_ROOT=%REPO_ROOT:~0,-1%"
cd /d "%REPO_ROOT%" || exit /b 1

set "PROFILE=release"
set "CARGO_PROFILE_ARGS=--release"
set "AMDPIT_SECURE_BUILD=1"
set "AMDPIT_OBFUSCATE_STRICT=1"
set "AMDPIT_BUILD_CHANNEL=release"
set "SKIP_FRONTEND=0"
set "SKIP_VERIFY=0"
set "SKIP_SIGN=0"
set "SKIP_PROTECT=0"
set "SKIP_PUBLISH=0"
set "REQUIRE_SIGNED=0"
set "REQUIRE_PROTECT=0"
set "AUTO_RUN=0"
set "NO_PAUSE=0"
set "KEEP_TEMP=0"
set "APP_VERSION=2.0.0"
for /f "usebackq delims=" %%V in (`node -p "require('./package.json').version" 2^>nul`) do set "APP_VERSION=%%V"
set "RELEASE_DIR=%REPO_ROOT%\app_v%APP_VERSION%"

:parse_args
if "%~1"=="" goto :args_done
if /I "%~1"=="--help" goto :show_help
if /I "%~1"=="-h" goto :show_help
if /I "%~1"=="--release" (
    set "PROFILE=release"
    set "CARGO_PROFILE_ARGS=--release"
    set "AMDPIT_SECURE_BUILD=1"
    set "AMDPIT_OBFUSCATE_STRICT=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--rust-only" (
    set "SKIP_FRONTEND=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--skip-verify" (
    set "SKIP_VERIFY=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--skip-sign" (
    set "SKIP_SIGN=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--require-signed" (
    set "REQUIRE_SIGNED=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--skip-protect" (
    set "SKIP_PROTECT=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--require-protect" (
    set "REQUIRE_PROTECT=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--skip-publish" (
    set "SKIP_PUBLISH=1"
    shift
    goto :parse_args
)
if /I "%~1"=="--run" (
    set "AUTO_RUN=1"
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
echo [CANH BAO] Bo qua tham so khong ho tro: %~1
shift
goto :parse_args

:show_help
echo.
echo Su dung: build.bat [tuy chon]
echo   (mac dinh)    Build PHAT HANH CHINH THUC AMD+ V2.0.0 (don tep duy nhat app_v2.0.0\AMD+.exe)
echo                 Gom: O3 + LTO + strip + /DEBUG:NONE + /GUARD:CF + JS Hardening + WebView2 Verify
echo   --rust-only       Bo qua build Frontend (dung lai dist\ hien co)
echo   --skip-verify     Bo qua buoc kiem dinh WebView2 sau khi build
echo   --skip-sign       Bo qua ky so Authenticode (signtool.exe)
echo   --require-signed  Bat buoc phai ky so thanh cong moi hoan tat phat hanh
echo   --skip-protect    Bo qua boc VMProtect/Themida (ke ca khi da cau hinh)
echo   --require-protect Bat buoc phai boc VMProtect/Themida moi hoan tat
echo   --skip-publish    Bo qua buoc tao manifest / day ban phat hanh GitHub Releases
echo   --run             Tu dong mo app_v%APP_VERSION%\AMD+.exe ngay sau khi build xong
echo   --no-pause        Khong dung cho nhan phim khi ket thuc
echo   --keep-temp       Giu lai tep tam/tep kiem dinh (khong don rac truoc/sau build)
echo.
echo   De build NHANH hang ngay khi test: chay build_test.bat
echo.
exit /b 0

:args_done
set "START_TIME=%TIME%"
echo ====================================================================
echo   AMD+ V%APP_VERSION% Official Production Release Builder
echo   Che do   : Single-File Standalone (100%% Embedded Assets + Anti-Crack)
echo   Kenh     : release (ho tro Update Online khi da gan kho GitHub)
echo   Thu muc  : %REPO_ROOT%
echo   Dau ra   : %RELEASE_DIR%\AMD+.exe
echo   Profile  : release (-O3 + LTO + strip + /DEBUG:NONE + /GUARD:CF)
echo ====================================================================
echo.

rem 1. Bo sung Cargo/Rust vao PATH neu chua co
where cargo.exe >nul 2>&1
if errorlevel 1 (
    if exist "%USERPROFILE%\.cargo\bin" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
)
where cargo.exe >nul 2>&1
if errorlevel 1 (
    echo [LOI] Khong tim thay cargo.exe trong PATH!
    goto :fail
)
where node.exe >nul 2>&1
if errorlevel 1 (
    echo [LOI] Khong tim thay node.exe trong PATH!
    goto :fail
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

rem 3. Dung cache target-amd-build va xoa duong dan may dev khoi binary phat hanh (ho tro duong dan co khoang trang qua CARGO_ENCODED_RUSTFLAGS)
set "CARGO_TARGET_DIR=%REPO_ROOT%\target-amd-build"
set "RUSTFLAGS="
set "CARGO_ENCODED_RUSTFLAGS="
for /f "usebackq delims=" %%F in (`node -e "const r=process.env.REPO_ROOT||process.cwd(); const u=process.env.USERPROFILE||''; const list=['--remap-path-prefix='+r+'=/amd','--remap-path-prefix='+r.toLowerCase()+'=/amd']; if(u){list.push('--remap-path-prefix='+u+'\\.cargo=/cargo','--remap-path-prefix='+u.toLowerCase()+'\\.cargo=/cargo','--remap-path-prefix='+u+'=/user');} process.stdout.write(list.join('\x1f'));"`) do set "CARGO_ENCODED_RUSTFLAGS=%%F"

rem 3b. Don tep test/rac tu lan build truoc (verify-*, manifest cu, *.log, *.tmp...)
if "%KEEP_TEMP%"=="0" node "%REPO_ROOT%\scripts\clean-build-artifacts.cjs" --stage pre --profile %PROFILE%

rem 4. Buoc 0: Dong bo va chuan bi 100% tai nguyen nhung (V2.0.0 + Antigravity Engine + Skills + Mihomo)
echo [0/6] Dang dong bo V2.0.0 va chuan bi toan bo tai nguyen nhung...
node "%REPO_ROOT%\scripts\prepare-embedded-assets.cjs" --stage pre-cli
if errorlevel 1 (
    echo [LOI] Chuan bi tai nguyen nhung that bai!
    goto :fail
)
node "%REPO_ROOT%\scripts\sync-version.js" --verify
if errorlevel 1 (
    echo [LOI] Kiem dinh phien ban AMD+ V2.0.0 that bai!
    goto :fail
)
echo.

rem 5. Buoc 1: Build Frontend bao mat (AMDPIT_SECURE_BUILD=1)
if "%SKIP_FRONTEND%"=="1" (
    if not exist "%REPO_ROOT%\dist\index.html" (
        echo [LOI] Khong tim thay dist\index.html. Hay chay bo --rust-only de build Frontend.
        goto :fail
    )
    echo [1/6] Bo qua build Frontend ^(--rust-only^), dung dist\ hien co.
) else (
    echo [1/6] Dang build Frontend bao mat ^(sync-version + tsc + vite + obfuscate^)...
    call npm.cmd run build
    if errorlevel 1 (
        echo [LOI] Build Frontend that bai!
        goto :fail
    )
)
echo.

rem 6. Buoc 2: Build amdpit-cli (release) va nen nhung vao AMD+.exe
echo [2/6] Dang build amdpit-cli ^(release^) va nen nhung vao tai nguyen...
cargo build %CARGO_PROFILE_ARGS% --package amdpit-cli --bin amdpit-cli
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
    echo [2b/6] Dang build amdpit-native ^(GPUI release^) va nen nhung vao tai nguyen...
    if not defined GPUI_FXC_PATH (
        for /f "delims=" %%F in ('dir /b /s "C:\Program Files (x86)\Windows Kits\10\bin\*\x64\fxc.exe" 2^>nul') do set "GPUI_FXC_PATH=%%F"
    )
    cargo build %CARGO_PROFILE_ARGS% --manifest-path "%REPO_ROOT%\crates\amdpit-native\Cargo.toml" --bin amdpit-native
    if errorlevel 1 (
        echo [LOI] Build amdpit-native that bai!
        goto :fail
    )
    node "%REPO_ROOT%\scripts\prepare-embedded-assets.cjs" --stage pack-native --profile %PROFILE%
    if errorlevel 1 (
        echo [LOI] Nen nhung amdpit-native that bai!
        goto :fail
    )
)
echo.

rem 7. Buoc 3: Build amdpit-tools (release + LTO + hardening + 100% embedded assets)
echo [3/6] Dang build amdpit-tools ^(release + LTO + hardening + full embedded^)...
cargo build %CARGO_PROFILE_ARGS% --package amdpit-tools --bin amdpit-tools --features tauri/custom-protocol
if errorlevel 1 (
    echo [LOI] Build amdpit-tools that bai!
    goto :fail
)
echo.

rem 8. Buoc 4: Dong AMD+.exe neu dang chay va xuat tep duy nhat vao app_v2.0.0\AMD+.exe
echo [4/6] Dang xuat tep phat hanh duy nhat vao app_v2.0.0\AMD+.exe...
taskkill /F /IM "AMD+.exe" >nul 2>&1
taskkill /F /IM "amdpit-tools.exe" >nul 2>&1
powershell -NoProfile -Command "Start-Sleep -Seconds 1" >nul 2>&1

set "SRC_APP=%CARGO_TARGET_DIR%\%PROFILE%\amdpit-tools.exe"
set "DST_RELEASE=%RELEASE_DIR%\AMD+.exe"
set "DST_ROOT=%REPO_ROOT%\AMD+.exe"

if not exist "%SRC_APP%" (
    echo [LOI] Khong tim thay file build dau ra: "%SRC_APP%"
    goto :fail
)

if exist "%RELEASE_DIR%" (
    del /F /Q "%RELEASE_DIR%\*" >nul 2>&1
) else (
    mkdir "%RELEASE_DIR%" || goto :fail
)

copy /Y "%SRC_APP%" "%DST_RELEASE%" >nul
if errorlevel 1 (
    echo [THU LAI] Tep dich dang bi khoa, cho 2 giay va thu ghi de lai...
    powershell -NoProfile -Command "Start-Sleep -Seconds 2" >nul 2>&1
    copy /Y "%SRC_APP%" "%DST_RELEASE%" >nul
    if errorlevel 1 (
        echo [LOI] Khong the ghi de "%DST_RELEASE%". Hay dong han AMD+.exe roi chay lai!
        goto :fail
    )
)

rem 8b. Buoc 4b: Boc bao ve native (VMProtect/Themida neu co) & Ky so Authenticode (signtool.exe)
echo [4b/6] Dang chay quy trinh bao ve tep .exe ^& ky so Authenticode...
set "PS_PROTECT_FLAGS="
if "%SKIP_PROTECT%"=="1" set "PS_PROTECT_FLAGS=%PS_PROTECT_FLAGS% -SkipProtect"
if "%REQUIRE_PROTECT%"=="1" set "PS_PROTECT_FLAGS=%PS_PROTECT_FLAGS% -RequireProtect"
if "%SKIP_SIGN%"=="1" set "PS_PROTECT_FLAGS=%PS_PROTECT_FLAGS% -SkipSign"
if "%REQUIRE_SIGNED%"=="1" set "PS_PROTECT_FLAGS=%PS_PROTECT_FLAGS% -RequireSigned"
powershell -NoProfile -ExecutionPolicy Bypass -File "%REPO_ROOT%\scripts\windows\protect-and-sign.ps1" -TargetExe "%DST_RELEASE%" %PS_PROTECT_FLAGS%
if errorlevel 1 (
    echo [LOI] Buoc bao ve tep .exe hoac ky so Authenticode that bai!
    goto :fail
)

rem Cap nhat ban sao o thu muc goc (sau khi boc/ky) va don dep amdpit-cli-bundled.exe roi
copy /Y "%DST_RELEASE%" "%DST_ROOT%" >nul 2>&1
if exist "%REPO_ROOT%\amdpit-cli-bundled.exe" (
    del /F /Q "%REPO_ROOT%\amdpit-cli-bundled.exe" >nul 2>&1
)
echo.

rem 9. Buoc 5: Kiem dinh WebView2 thuc te tren app_v2.0.0\AMD+.exe
if "%SKIP_VERIFY%"=="1" (
    echo [5/6] Bo qua kiem dinh WebView2 ^(--skip-verify^).
) else (
    echo [5/6] Dang kiem dinh thuc thi WebView2 doc lap tren app_v2.0.0\AMD+.exe...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$exe = (Resolve-Path '%DST_RELEASE%').Path; $sha = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash; $ev = Join-Path '%CARGO_TARGET_DIR%' 'tmp\verify-release'; New-Item -ItemType Directory -Force -Path $ev | Out-Null; & '%REPO_ROOT%\scripts\release\verify-embedded-frontend.ps1' -Executable $exe -ExpectedSha256 $sha -EvidenceRoot $ev"
    if errorlevel 1 (
        echo [LOI] Kiem dinh WebView2 tren ban phat hanh that bai!
        goto :fail
    )
)
echo.

rem 10. Buoc 6: Tao manifest Update Online & day GitHub Releases (neu da cau hinh kho)
if "%SKIP_PUBLISH%"=="1" (
    echo [6/7] Bo qua buoc phat hanh Update Online ^(--skip-publish^).
) else (
    echo [6/7] Dang tao manifest latest.json ^& kiem tra phat hanh GitHub Releases...
    node "%REPO_ROOT%\scripts\release\publish-github-release.cjs" --exe "%DST_RELEASE%"
    if errorlevel 1 (
        echo [LOI] Buoc phat hanh GitHub Releases that bai!
        goto :fail
    )
)
echo.

rem 10b. Don tep trung gian/rac sau build (bundled CLI, *.pdb, *.map, *.log...)
if "%KEEP_TEMP%"=="0" node "%REPO_ROOT%\scripts\clean-build-artifacts.cjs" --stage post --profile %PROFILE%
rem Xoa ban bien dich cu cua Cargo (giu ban moi nhat -> lan build sau van nhanh)
if "%KEEP_TEMP%"=="0" node "%REPO_ROOT%\scripts\prune-cargo-target.cjs" --profile %PROFILE%

rem 11. Buoc 7: Tong ket & xac nhan thu muc app_v%APP_VERSION% chi chua duy nhat AMD+.exe
echo [7/7] Hoan tat dong goi phat hanh!
echo.
echo ====================================================================
echo   BUILD PHAT HANH CHINH THUC AMD+ V%APP_VERSION% THANH CONG!
echo   Bat dau  : %START_TIME%
echo   Ket thuc : %TIME%
echo   Thu muc  : %RELEASE_DIR%
echo   Tep gui  : %DST_RELEASE%
powershell -NoProfile -Command "$i = Get-Item '%DST_RELEASE%'; $h = (Get-FileHash -LiteralPath $i.FullName -Algorithm SHA256).Hash; $files = @(Get-ChildItem '%RELEASE_DIR%' -Force); Write-Host ('  Size     : ' + [math]::Round($i.Length/1MB, 2) + ' MB (' + $i.Length + ' bytes)'); Write-Host ('  SHA-256  : ' + $h); Write-Host ('  So tep trong app_v%APP_VERSION%: ' + $files.Count + ' (' + (($files | ForEach-Object Name) -join ', ') + ')')"
echo ====================================================================
echo.

if "%AUTO_RUN%"=="1" (
    echo [INFO] Dang khoi dong %DST_RELEASE%...
    start "" "%DST_RELEASE%"
)

if "%NO_PAUSE%"=="0" pause
exit /b 0

:fail
echo.
echo ====================================================================
echo   BUILD PHAT HANH THAT BAI! Vui long kiem tra dong loi phia tren.
echo ====================================================================
echo.
if "%NO_PAUSE%"=="0" pause
exit /b 1
