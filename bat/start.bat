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
echo [2] Start Bot Dashboard (GUI Mode - Electron App)
echo [3] Start Bot (Development Mode - Auto-restart)
echo [4] Exit
echo.
echo ====================================================
set /p choice="Enter your choice (1-4): "

if "%choice%"=="1" goto console
if "%choice%"=="2" goto gui
if "%choice%"=="3" goto dev
if "%choice%"=="4" goto exit
echo Invalid choice. Please try again.
pause
goto menu

:console
cls
echo Starting bot in console mode...
npm start
goto end

:gui
cls
echo Starting bot dashboard (Electron app)...
npm run app
goto end

:dev
cls
echo Starting bot in development mode (with auto-restart)...
npm run dev
goto end

:end
echo.
echo Process finished.
pause
goto menu

:exit
exit
