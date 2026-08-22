@echo off
title Minecraft Bot Manager - Tauri Desktop App
cd /d "%~dp0.."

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
