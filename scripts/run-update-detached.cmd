@echo off
REM start plugin update detached with 20s delay
set UPDATE_DELAY_SEC=20
set UPDATE_NO_PAUSE=1
start "" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update-plugins.ps1"
