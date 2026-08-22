@echo off
title Minecraft Bot Manager - Tauri Dev Preview
cd /d "%~dp0.."

echo ===================================================
echo   Minecraft Bot Manager - Tauri Dev Preview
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
echo NOTE: The bot server (port 3000) is started automatically
echo       by Tauri via beforeDevCommand in tauri.conf.json.
echo       You do NOT need to run npm start separately.
echo.
echo Starting Tauri dev window...
echo Press Ctrl+C to stop.
echo.

call npx tauri dev

echo.
echo Tauri dev closed.
pause
