@echo off
rem xiongmao-qq-bot bridge launcher (public copy, no maintainer paths)
chcp 65001 >nul
cd /d "%~dp0"
rem DSH_HOME: set it in the environment if the bot DSH lives in a custom folder;
rem otherwise the bridge resolves it from config.json dsh.home or the user profile.
:loop
node src\bridge.js
set code=%errorlevel%
if "%code%"=="2" (
  echo [%date% %time%] bridge already running in another window. Exiting.
  exit /b 2
)
echo [%date% %time%] bridge exited (code %code%), restarting in 5 seconds...
timeout /t 5 /nobreak >nul
goto loop
