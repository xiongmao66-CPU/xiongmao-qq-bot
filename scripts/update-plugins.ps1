# 插件更新（重启窗口版 · 保险档 v2）
# 2026-11-12：DSH 运行时无法改 node_modules（Windows 文件锁 → EPERM），
# 所以这个脚本自己完成「停 DSH → 更新 → 启 DSH → 自检」。
#
# 保险档升级内容：
#   A. pnpm update —— 只升 semver 范围内的
#   B. 显式升两个低风险包：dsh-context 0.83.1（上下文面板，纯展示）、dsh-thinking-levels 4.4.14（补丁）
#   C. **不动 dsh-better-sidebar**（0.28→0.32 跨 4 个次版本，留着单独安排）
#
# v2 修的问题：每次运行写**自己的日志文件**（原来多进程抢同一个文件会卡住），
# 并且每一步"做之前"先落日志，卡住时能看出停在哪。
#
# 用法：双击 C:\qq-bridge\scripts\update-plugins.cmd
# 注意：执行期间 DSH 会退出（当前对话会断开），更新完会自动重新打开。

$ErrorActionPreference = 'Continue'
$stamp  = Get-Date -Format 'yyyyMMdd-HHmmss'
$log    = "C:\qq-bridge\state\update-plugins-$stamp.log"
$profileDir = 'C:\Users\Public\.dsh\profiles\web'
$pnpm   = 'C:\Users\Public\AppData\Roaming\DSH\core\current\node\pnpm.cmd'
$node   = 'C:\qq-bridge\tools\node.exe'

function W($m) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m
  Add-Content -Path $log -Value $line -Encoding UTF8
  Write-Host $line
}

if ($env:UPDATE_DELAY_SEC) { Start-Sleep -Seconds ([int]$env:UPDATE_DELAY_SEC) }

W '===== 插件更新开始（保险档 v2）====='
W "日志：$log"

# 0) 版本快照
W '--- 更新前版本 ---'
Push-Location $profileDir
& $pnpm list --depth 0 2>&1 | ForEach-Object { W $_ }
Pop-Location

# 1) 备份
$bk = "C:\qq-bridge\_archive\profile-update-$stamp"
W '--- 备份 ---'
New-Item -ItemType Directory -Force -Path $bk | Out-Null
Copy-Item "$profileDir\package.json"     $bk -Force -ErrorAction SilentlyContinue
Copy-Item "$profileDir\pnpm-lock.yaml"   $bk -Force -ErrorAction SilentlyContinue
Copy-Item "$profileDir\cordis.patch.yml" $bk -Force -ErrorAction SilentlyContinue
Copy-Item "$profileDir\node_modules\qq-agent-presets" "$bk\qq-agent-presets" -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item "$profileDir\node_modules\qq-mode-console"  "$bk\qq-mode-console"  -Recurse -Force -ErrorAction SilentlyContinue
W "备份完成 → $bk"
W "回滚方法：把该目录里的 package.json / pnpm-lock.yaml 覆盖回 $profileDir，再 pnpm install --frozen-lockfile"

# 2) 停 DSH（taskkill 比 Stop-Process 稳，带重试）
W '--- 停止 DSH ---'
for ($try = 1; $try -le 3; $try++) {
  W "  第 $try 次 taskkill"
  & taskkill /F /T /IM DSH.exe 2>&1 | ForEach-Object { W "  $_" }
  Start-Sleep -Seconds 4
  $left = @(Get-Process DSH -ErrorAction SilentlyContinue).Count
  W "  剩余 DSH 进程 = $left"
  if ($left -eq 0) { break }
}
if ($left -gt 0) {
  W '!! 仍有 DSH 进程没结束，更新很可能再次 EPERM；建议手动结束后重跑本脚本'
  W '!! 已中止，DSH 未受影响。可稍后重试。'
  exit 1
}
W 'DSH 已全部停止'

# 3) 更新
Push-Location $profileDir
W '--- A. pnpm update（semver 范围内）---'
& $pnpm update --config.confirmModulesPurge=false 2>&1 | ForEach-Object { W $_ }
$code = $LASTEXITCODE
W "pnpm update 退出码 = $code"

if ($code -eq 0) {
  W '--- B. 显式升级 dsh-context / dsh-thinking-levels ---'
  & $pnpm add "dsh-context@^0.83.1" "dsh-thinking-levels@4.4.14" 2>&1 | ForEach-Object { W $_ }
  W "pnpm add 退出码 = $LASTEXITCODE"
} else {
  W '!! pnpm update 失败 → 回滚 lockfile 做干净安装'
  Copy-Item "$bk\pnpm-lock.yaml" "$profileDir\pnpm-lock.yaml" -Force -ErrorAction SilentlyContinue
  & $pnpm install --frozen-lockfile 2>&1 | ForEach-Object { W $_ }
  W "回滚安装退出码 = $LASTEXITCODE"
}

W '--- 更新后版本 ---'
& $pnpm list --depth 0 2>&1 | ForEach-Object { W $_ }
Pop-Location

# 4) 启动 DSH
W '--- 启动 DSH ---'
Start-Process 'C:\DSH\DSH.exe'
$up = $false
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 2
  try {
    $r = Invoke-WebRequest -Uri 'http://127.0.0.1:61590/' -TimeoutSec 3 -UseBasicParsing
    if ($r.StatusCode -eq 401 -or $r.StatusCode -eq 200) { W 'DSH 已就绪'; $up = $true; break }
  } catch {
    if ($_.Exception.Response -and $_.Exception.Response.StatusCode.value__ -eq 401) { W 'DSH 已就绪（401 属正常）'; $up = $true; break }
  }
}
if (-not $up) { W '!! DSH 120 秒内没起来：请手动运行 C:\DSH\DSH.exe，并按上面的回滚方法恢复' }

# 5) 自检
Start-Sleep -Seconds 3
W '--- 插件更新后自检 ---'
& $node 'C:\qq-bridge\scripts\check-after-update.mjs' 2>&1 | ForEach-Object { W $_ }
W '--- 体检 ---'
& $node 'C:\qq-bridge\scripts\health-check.mjs' 2>&1 | ForEach-Object { W $_ }
W '===== 插件更新结束 ====='
Write-Host ''
Write-Host '日志：' $log
if (-not $env:UPDATE_NO_PAUSE) { Write-Host '按回车关闭…'; Read-Host | Out-Null }