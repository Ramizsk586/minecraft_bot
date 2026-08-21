@echo off
echo ===================================================
echo Minecraft Bot Manager - Starting Tauri Desktop Preview
echo ===================================================
echo.
echo Make sure the dashboard server is running on port 3000
echo (run: npm start) before using tauri:dev
echo.

cd /d "%~dp0.."
call npx tauri dev
