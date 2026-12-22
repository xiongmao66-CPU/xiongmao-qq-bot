@echo off
REM plugin update (stops DSH, updates, restarts)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update-plugins.ps1"
