@echo off
chcp 65001 >nul
REM 2026-11-12 重启 DSH + 桥接，一次加载两样东西：
REM   1) dsh-tool-vision（识图插件）
REM   2) qq-chat-v2-group（群聊轻量预设：不含星露谷/手机工具）
REM 聊天会断开重连，这是正常的。
echo ============================================
echo  重启 DSH（加载识图插件 + 群聊轻量预设）
echo ============================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
 "$p=@(Get-Process DSH -ErrorAction SilentlyContinue); if($p){$p|Stop-Process -Force; Write-Host ('已停止 DSH 进程: ' + ($p.Id -join ','))} else { Write-Host 'DSH 未在运行' }; Start-Sleep -Seconds 6; Start-Process 'C:\DSH\DSH.exe'; Write-Host 'DSH 启动中，等待 61590 就绪…'; $ok=$false; for($i=0;$i -lt 90;$i++){ Start-Sleep -Seconds 2; try{ $r=Invoke-WebRequest -Uri 'http://127.0.0.1:61590/' -TimeoutSec 3 -UseBasicParsing; if($r.StatusCode -eq 401 -or $r.StatusCode -eq 200){ $ok=$true; break } } catch { if($_.Exception.Response -and $_.Exception.Response.StatusCode.value__ -eq 401){ $ok=$true; break } } }; if($ok){Write-Host '✔ DSH 已就绪'} else {Write-Host '✘ DSH 未就绪 —— 请手动打开 C:\DSH\DSH.exe'}"
echo.
echo 重启桥接（让群聊用上轻量预设）…
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
 "try { $t=(Get-Content 'C:\qq-bridge\launcher\.panel-token' -Raw).Trim(); $h=@{'x-panel-token'=$t}; Invoke-RestMethod -Uri 'http://127.0.0.1:3210/api/action' -Method Post -Headers $h -ContentType 'application/json' -Body '{\"action\":\"stop:bridge\"}' | Out-Null; Start-Sleep -Seconds 3; Invoke-RestMethod -Uri 'http://127.0.0.1:3210/api/action' -Method Post -Headers $h -ContentType 'application/json' -Body '{\"action\":\"start:bridge\"}' | Out-Null; Write-Host '✔ 桥接已重启' } catch { Write-Host ('✘ 桥接重启失败: ' + $_) }"
echo.
echo 自检…
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
 "Start-Sleep -Seconds 8; $log='C:\qq-bridge\state\bridge.log'; $g=(Select-String -Path $log -Pattern '群聊轻量 preset' | Select-Object -Last 1); if($g){Write-Host ('  ⚠ 预设仍未注册: ' + $g.Line)} else {Write-Host '  ✔ 群聊轻量预设已生效（没有回退告警）'}; $v=(Select-String -Path 'C:\qq-bridge\state\bridge.log' -Pattern 'tool-vision|inspect_image' | Select-Object -Last 1); if($v){Write-Host ('  识图: ' + $v.Line)} else {Write-Host '  识图: 日志里暂无记录（发张图给她就会用上）'}"
echo.
echo 完成，可以关掉这个窗口。
pause