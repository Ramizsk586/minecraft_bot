@echo off
title Minecraft Bot Manager - Tauri Build
cd /d "%~dp0.."

echo ===================================================
echo   Minecraft Bot Manager - Building Tauri Desktop App
echo ===================================================
echo.

REM ── Add MSYS2 ucrt64 to PATH so gcc.exe and dlltool.exe are found ──
set PATH=D:\msys64\ucrt64\bin;%PATH%

REM ── Force GNU toolchain (uses gcc, no Visual Studio needed) ──
set RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-gnu

REM ── Verify gcc is available ──
where gcc >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo [ERROR] gcc.exe not found. Expected at D:\msys64\ucrt64\bin\gcc.exe
    pause
    exit /b 1
)

REM ── Verify dlltool is available ──
where dlltool >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo [ERROR] dlltool.exe not found. Expected at D:\msys64\ucrt64\bin\dlltool.exe
    pause
    exit /b 1
)

REM ── Check node is available ──
where node >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Node.js not found in PATH.
    pause
    exit /b 1
)

echo Toolchain : stable-x86_64-pc-windows-gnu
echo GCC       : OK  (D:\msys64\ucrt64\bin)
echo dlltool   : OK  (D:\msys64\ucrt64\bin)
echo Node      : OK
echo.
echo Building release installer (NSIS)...
echo This will take several minutes on first run.
echo.

call npx tauri build

if %ERRORLEVEL% neq 0 (
    echo.
    echo [ERROR] Tauri build failed with exit code %ERRORLEVEL%
    echo Check the output above for details.
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo [SUCCESS] Build complete!
echo Installer is in: src-tauri\target\release\bundle\nsis\
echo.
pause
