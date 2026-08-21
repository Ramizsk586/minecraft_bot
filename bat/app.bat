@echo off
title Minecraft Bot Manager - Tauri Desktop App
cd /d "%~dp0.."

REM Add MSYS2 MinGW-w64 to PATH for dlltool/gcc
set "PATH=D:\msys64\ucrt64\bin;%PATH%"

echo ===================================================
echo   Minecraft Bot Manager - Tauri Desktop App
echo ===================================================
echo.
echo Starting dashboard server and Tauri dev build...
echo Press Ctrl+C to stop.
echo.

call npm run tauri:dev

echo.
echo App closed.
pause
