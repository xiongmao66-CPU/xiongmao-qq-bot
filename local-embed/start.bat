@echo off
chcp 65001 >nul
cd /d "%~dp0"
set HF_ENDPOINT=https://hf-mirror.com
set LOCAL_EMBED_PORT=9310
:loop
"C:\New Folder\node.exe" server.mjs
echo [%date% %time%] local-embed exited (code %errorlevel%), restarting in 3 seconds...
timeout /t 3 /nobreak >nul
goto loop
