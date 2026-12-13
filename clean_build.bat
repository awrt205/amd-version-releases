@echo off
setlocal EnableExtensions
chcp 65001 >nul
set "REPO_ROOT=%~dp0"
if "%REPO_ROOT:~-1%"=="\" set "REPO_ROOT=%REPO_ROOT:~0,-1%"
cd /d "%REPO_ROOT%" || exit /b 1

echo ====================================================================
echo   AMD+ - Don thu muc build
echo   - Xoa ban bien dich cu trong target-amd-build (giu ban moi nhat)
echo   - Xoa target\ (cache cargo check/test) va target-amd-build\debug\
echo   Lan build test ke tiep van nhanh vi ban moi nhat duoc giu lai.
echo ====================================================================
echo.
node "%REPO_ROOT%\scripts\prune-cargo-target.cjs" --deep %*
echo.
if /I not "%~1"=="--no-pause" pause
exit /b 0
