@echo off
setlocal EnableDelayedExpansion
REM ============================================================
REM  kl profile launcher (bot DSH, 0.2.2-rc.3, pinned port 53687)
REM  NOTE: this file must stay ASCII + CRLF. cmd.exe cannot parse
REM        LF-only line endings, and non-ASCII text breaks the
REM        if/else blocks when the console codepage is not UTF-8.
REM  The control panel no longer calls this script (it spawns
REM  DSH.exe directly, see launcher/server.mjs startKl()); keep it
REM  only for manual use.
REM  PORT: authoritative value is config.json -> dsh.baseUrl
REM        (the bot now runs on the desktop-app kl instance, pinned to 53687).
REM ============================================================

set KL_PROFILE=kl
set KL_PORT=53687
set ROAM=%APPDATA%\DSH
set DSH_EXE=C:\DSH\DSH.exe
set BIN=%ROAM%\data\versions\0.2.2-rc.3\node_modules\@deepseek-ai\dsh\lib\bin.js
set LOG=%ROAM%\launch-logs\kl.log

if not exist "%DSH_EXE%" ( echo [kl] missing %DSH_EXE% & exit /b 1 )
if not exist "%BIN%" ( echo [kl] missing %BIN% & exit /b 1 )

powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort %KL_PORT% -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if %ERRORLEVEL%==0 (
  echo [kl] already listening on %KL_PORT%
  exit /b 0
)

echo [kl] starting profile=%KL_PROFILE% port=%KL_PORT%
if /I "%~1"=="--fg" (
  "%DSH_EXE%" --use-system-ca --max-http-header-size=131072 --import file:///C:/Users/Public/AppData/Roaming/DSH/core/current/perf/register.mjs --import file:///C:/Users/Public/AppData/Roaming/DSH/core/current/compat/register.mjs "%BIN%" %KL_PROFILE% --host 127.0.0.1 --port %KL_PORT% --no-open
) else (
  start "" /b "%DSH_EXE%" --use-system-ca --max-http-header-size=131072 --import file:///C:/Users/Public/AppData/Roaming/DSH/core/current/perf/register.mjs --import file:///C:/Users/Public/AppData/Roaming/DSH/core/current/compat/register.mjs "%BIN%" %KL_PROFILE% --host 127.0.0.1 --port %KL_PORT% --no-open >> "%LOG%" 2>&1
  echo [kl] started in background, log: %LOG%
)
endlocal
