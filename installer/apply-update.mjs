// 一键安装器共用逻辑：受保护路径、源码覆盖、安装路径记忆、桌面快捷方式脚本。
// 纯 Node，无第三方依赖；安装器 exe 启动时调用（node installer/apply-update.mjs ...），
// 面板的手动更新也复用同一份保护清单，避免两边漂移。
import fs from 'node:fs';
import path from 'node:path';

// 安装/更新时绝不覆盖的路径（相对安装根目录，/ 分隔）。
export const PROTECTED_PREFIXES = [
  'node_modules', '.git', '.github', 'data', 'state', 'roles', 'audio',
  'launcher/.panel-token', 'launcher/.snowluma-auth.json', 'launcher/.room-auth.json',
  'launcher/panel.config.json', 'launcher/.panel-boot.log', 'launcher/tts-model.json',
  'launcher/tts-warmup.json', 'launcher/.webview2', 'launcher/.panel-serve.log',
  'launcher/.awake.json', 'launcher/.awake-guard.status', 'launcher/.cleanup-last.json',
  'installer/bin', 'installer/obj', 'local-embed/models', 'local-embed/node_modules',
  'skills/xiongmao-tbgjx/insult-quotes.json', 'skills/xiongmao-tbgjx/insult-rounds.json',
];

export const PROTECTED_FILES = ['config.json', 'scripts/privacy-rules.json', 'package-lock.json'];

/** 相对路径是否属于受保护的用户数据（安装/更新时跳过）。 */
export function isProtected(rel) {
  const s = String(rel || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!s) return true;
  for (const f of PROTECTED_FILES) if (s === f) return true;
  for (const p of PROTECTED_PREFIXES) if (s === p || s.startsWith(p + '/')) return true;
  return false;
}

/** 递归列出目录下所有文件（相对路径，/ 分隔）。 */
export function listFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      const r = rel ? rel + '/' + ent.name : ent.name;
      if (ent.isDirectory()) walk(full, r);
      else if (ent.isFile()) out.push(r);
    }
  };
  walk(root, '');
  return out;
}

/** 把发布源码目录覆盖到安装目录：只写非受保护文件，返回写入/跳过数量。 */
export function installFromDir(srcRoot, targetDir, { log = () => {} } = {}) {
  const files = listFiles(srcRoot);
  let copied = 0, skipped = 0;
  for (const rel of files) {
    if (isProtected(rel)) { skipped++; continue; }
    const from = path.join(srcRoot, ...rel.split('/'));
    const to = path.join(targetDir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    copied++;
  }
  log('已写入 ' + copied + ' 个文件，跳过 ' + skipped + ' 个受保护文件');
  return { copied, skipped, total: files.length };
}

export function defaultStateDir(userHome = process.env.LOCALAPPDATA || process.env.HOME || '') {
  return path.join(userHome || '', 'xiongmao-qq-bot');
}

export function stateFilePath(userHome) {
  return path.join(defaultStateDir(userHome), 'installer-state.json');
}

/** 读取上次安装状态（安装目录 + 版本）；读不到或损坏返回 null。 */
export function readState(userHome) {
  try {
    const j = JSON.parse(fs.readFileSync(stateFilePath(userHome), 'utf8').replace(/^\uFEFF/, ''));
    const installDir = String(j?.installDir || '').trim();
    if (!installDir) return null;
    return { installDir, version: String(j?.version || ''), updatedAt: String(j?.updatedAt || '') };
  } catch { return null; }
}

/** 写入安装状态（安装目录 + 版本），返回写入路径。 */
export function writeState(installDir, version, userHome) {
  const file = stateFilePath(userHome);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ installDir, version, updatedAt: new Date().toISOString() }, null, 2) + '\n', 'utf8');
  return file;
}

/** 上次安装目录，没有就返回默认目录（供安装器界面预填）。 */
export function rememberInstallDir(userHome, fallbackDir) {
  const st = readState(userHome);
  return st ? st.installDir : fallbackDir;
}

/** 生成桌面快捷方式 PowerShell 脚本（直接写 .lnk，指向安装目录的 launcher\launch-panel.vbs）。 */
export function makeShortcutPs1(installDir, opts = {}) {
  const shortcutName = opts.shortcutName || '鲲澜控制面板.lnk';
  const vbsName = opts.vbsName || 'launch-panel.vbs';
  const dirWin = String(installDir).replace(/\//g, '\\');
  const argv = '"' + dirWin + '\\launcher\\' + vbsName + '"';
  const icon = opts.iconPath || (dirWin + '\\launcher\\assets\\icon.ico');
  const q = (s) => String(s).replace(/'/g, "''");
  const ps = [
    "$ErrorActionPreference = 'Stop'",
    "$sh = New-Object -ComObject WScript.Shell",
    "$desk = [Environment]::GetFolderPath('Desktop')",
    "$lnk = $sh.CreateShortcut((Join-Path $desk ('" + q(shortcutName) + "')))",
    "$lnk.TargetPath = Join-Path $env:SystemRoot 'System32\\wscript.exe'",
    "$lnk.Arguments = '" + q(argv) + "'",
    "$lnk.WorkingDirectory = '" + q(dirWin + '\\launcher') + "'",
    "$lnk.Description = 'xiongmao-qq-bot 控制面板'",
    "$lnk.IconLocation = '" + q(icon) + ",0'",
    "$lnk.Save()",
    "Write-Output ('shortcut: ' + (Join-Path $desk ('" + q(shortcutName) + "')))",
  ];
  return ps.join('\r\n') + '\r\n';
}

/** 生成 launcher/launch-panel.vbs：面板未运行则先起 node launcher/server.mjs，再打开面板地址。 */
export function makeLauncherVbs(installDir) {
  const dirWin = String(installDir).replace(/\//g, '\\').replace(/"/g, '""');
  const lines = [
    'Option Explicit',
    'Dim dir, sh, url, http, ok',
    'dir = "' + dirWin + '"',
    'Set sh = CreateObject("WScript.Shell")',
    'url = "http://127.0.0.1:3210/"',
    'ok = False',
    'On Error Resume Next',
    'Set http = CreateObject("WinHttp.WinHttpRequest.5.1")',
    'http.SetTimeouts 1000, 1000, 1000, 1000',
    'http.Open "GET", url, False',
    'http.Send',
    'If Err.Number = 0 Then ok = True',
    'Err.Clear',
    'If Not ok Then',
    '  sh.CurrentDirectory = dir',
    '  sh.Run "node """ & dir & "\\launcher\\server.mjs""", 0, False',
    '  WScript.Sleep 2500',
    'End If',
    'On Error GoTo 0',
    'sh.Run url, 1, False',
    'WScript.Quit 0'
  ];
  return lines.join('\r\n') + '\r\n';
}
const isMain = process.argv[1] && (process.argv[1].replace(/\\/g, '/').endsWith('apply-update.mjs'));
if (isMain) {
  const cmd = process.argv[2] || '';
  if (cmd === 'remember' || cmd === 'last-dir') {
    const st = readState(process.env.LOCALAPPDATA || process.env.HOME || '');
    console.log(JSON.stringify(st || {}));
  } else if (cmd === 'install-from') {
    const src = process.argv[3], dst = process.argv[4];
    if (!src || !dst) { console.error('usage: apply-update.mjs install-from <srcRoot> <targetDir>'); process.exit(2); }
    const res = installFromDir(src, dst);
    console.log(JSON.stringify(res));
  } else if (cmd === 'shortcut') {
    process.stdout.write(makeShortcutPs1(process.argv[3] || ''));
  } else {
    console.error('usage: apply-update.mjs remember|install-from <src> <dst>|shortcut <dir>');
    process.exit(2);
  }
}

