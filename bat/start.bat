@echo off
title Minecraft AI Bot Launcher
:menu
cls
echo ====================================================
echo             Minecraft AI Bot Launcher
echo ====================================================
echo.
echo Please choose how you want to run the bot:
echo.
echo [1] Start Bot (Console Mode - standard)
echo [2] Start Bot Desktop (GUI Mode - Tauri App)
echo [3] Start Bot (Development Mode - Auto-restart)
echo [4] Build Tauri Desktop App (Release Installer)
echo [5] Exit
echo.
echo ====================================================
set /p choice="Enter your choice (1-5): "

if "%choice%"=="1" goto console
if "%choice%"=="2" goto gui
if "%choice%"=="3" goto dev
if "%choice%"=="4" goto build
if "%choice%"=="5" goto exit
echo Invalid choice. Please try again.
pause
goto menu

:console
cls
echo Starting bot in console mode...
echo Press Ctrl+C to stop.
echo.
cd /d "%~dp0.."
node src/bot.js
goto end

:gui
cls
call "%~dp0app.bat"
goto menu

:dev
cls
echo Starting bot in development mode (with auto-restart)...
echo Press Ctrl+C to stop.
echo.
cd /d "%~dp0.."
node --watch src/bot.js
goto end

:build
cls
call "%~dp0tauri-build.bat"
goto menu

:end
echo.
echo Process finished.
pause
goto menu

:exit
exit
