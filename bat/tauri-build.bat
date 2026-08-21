@echo off
echo ===================================================
echo Minecraft Bot Manager - Building Tauri Desktop App
echo ===================================================
echo.

cd /d "%~dp0.."
call npx tauri build
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Tauri build failed with exit code %ERRORLEVEL%
    exit /b %ERRORLEVEL%
)
echo [SUCCESS] Tauri build completed successfully.
