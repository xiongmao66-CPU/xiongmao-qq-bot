# 防自动待机守护（Windows SetThreadExecutionState，不装任何东西）
#
# 作用：本进程活着的时候，系统不会因为"空闲超时"自动进睡眠/待机。
#      只挡 ES_SYSTEM_REQUIRED（系统不睡），不加 ES_DISPLAY_REQUIRED——屏幕该关还是关，省电。
# 不挡的：手动「开始→睡眠」、合盖、Windows 更新强制重启。那些是用户/系统主动行为。
# 注意：S3 待机期间 CPU 是停的，任何用户态程序都跑不了；这里做的是"别让它睡着"，不是"睡着也能跑"。
#
# 自检：每次调用后把 SetThreadExecutionState 的**返回值**写进状态文件。
#   返回值 = 调用前的线程执行状态，第一次必然是 0，第二次起应含 0x80000001。
#   所以状态文件里出现 state=2147483649（0x80000001）就证明请求真的挂上了。
#   这样不用管理员权限也能验证（powercfg /requests 要提权）。

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$status = Join-Path $here '.awake-guard.status'

Add-Type -Name Power -Namespace Win32 -MemberDefinition @'
[DllImport("kernel32.dll", SetLastError = true)]
public static extern uint SetThreadExecutionState(uint esFlags);
'@

$ES_CONTINUOUS = [uint32]2147483648
$ES_SYSTEM_REQUIRED = [uint32]1
$FLAGS = [uint32]([uint64]$ES_CONTINUOUS -bor [uint64]$ES_SYSTEM_REQUIRED)   # 0x80000001

function Write-Status([uint32]$state, [bool]$ok) {
  $obj = [ordered]@{ ok = $ok; state = $state; pid = $PID; ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
  try { ($obj | ConvertTo-Json -Compress) | Set-Content -LiteralPath $status -Encoding ASCII } catch {}
}

try {
  [void][Win32.Power]::SetThreadExecutionState($FLAGS)  # 第一次返回 0，属正常
  while ($true) {
    $prev = [Win32.Power]::SetThreadExecutionState($FLAGS)
    Write-Status $prev ($prev -ne 0)
    Start-Sleep -Seconds 30
  }
} finally {
  # 退出时清掉请求，别让系统因为我们而永远不睡
  try { [void][Win32.Power]::SetThreadExecutionState($ES_CONTINUOUS) } catch {}
  try { Remove-Item -LiteralPath $status -Force -ErrorAction SilentlyContinue } catch {}
}