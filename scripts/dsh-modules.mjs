// 定位「DSH 安装目录下的 node_modules」—— 供仓库脚本加载 DSH 自身的模块做校验。
//
// 解析顺序：
//   1. 环境变量 DSH_INSTALL_MODULES / DSH_MODULES（应指向 <DSH>/node_modules）
//   2. 从 $DSH_HOME/profiles/<profile>/package.json 用 Node 模块解析反查真实安装位置
//      （profile 依次尝试 DSH_PROFILE、web、default，再兜底扫 profiles 下的其它目录）
//   3. 兜底扫「DSH 本体按版本解包」的目录：%APPDATA%/DSH/data/versions/<ver>/node_modules
//      （2026-11-10 起本机就是这种布局：profile 的 node_modules 只有 2 个 @deepseek-ai 包，
//       336 个自带包全在 versions/<ver>/node_modules 里。只看 profile 会只认到 7 个工具名，
//       把 read/bash/write 这些真名字全判成假名。）
// 每一步都用 looksLikeInstall() 校验：命中不到 <node_modules>/@deepseek-ai/dsh-bash-local
// 这类自带工具包，就继续找下一个，绝不把「插件目录」当成「安装目录」返回。
// 全部失败时抛出带指引的错误，不做任何写死路径的回退 —— 宁可显式报错，也不要静默用错版本。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { configuredProfileName } from './lib/dsh-profile.mjs';

export function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

// 这些脚本需要加载的包，任意一个能解析成功即可反推出 node_modules 位置。
const PROBE_SPECIFIERS = ['@deepseek-ai/dsh-persona', 'js-yaml'];

function findNodeModules(resolvedFile) {
  let dir = path.dirname(resolvedFile);
  for (;;) {
    if (path.basename(dir) === 'node_modules') return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

function candidateProfiles(home) {
  const names = [];
  const add = (n) => { if (n && !names.includes(n)) names.push(n); };
  add(configuredProfileName());       // config.json 的 dsh.profile 才是机器人真正在跑的环境
  add(process.env.DSH_PROFILE);       // 临时覆盖
  add('default');
  try {
    for (const e of fs.readdirSync(path.join(home, 'profiles'), { withFileTypes: true })) {
      if (e.isDirectory()) add(e.name);
    }
  } catch { /* profiles 目录不存在时忽略 */ }
  return names;
}

/** 自带工具包：只有「DSH 本体安装目录」才有，插件目录不会有。 */
const INSTALL_MARKERS = [
  '@deepseek-ai/dsh-bash-local',
  '@deepseek-ai/dsh-tool-bash',
  '@deepseek-ai/dsh-agent-loop',
];

/**
 * 这个 node_modules 是不是「DSH 本体安装目录」。
 * @param {string} dir
 */
export function looksLikeInstall(dir) {
  if (!dir) return false;
  return INSTALL_MARKERS.some((rel) => fs.existsSync(path.join(dir, rel)));
}

/**
 * 2026-11-17：当前 profile **实际使用**的 DSH 版本（来自 DSH 的 launchPresets）。
 * 为什么要这个：`versionedModulesDirs` 原来按目录 mtime 排序，装了新版本就会把它排到前面，
 * 于是"扫工具名"扫的是**没在跑的那个版本**——实测把 web(rc.1) 的 spawn_teammate 判成假名。
 */
function preferredVersionForProfile(home) {
  try {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    const settingsPath = path.join(appData, 'DSH', 'settings.json');
    const st = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    const profile = configuredProfileName() || process.env.DSH_PROFILE || 'kl';
    const preset = (st.launchPresets || []).find((x) => x.profile === profile);
    if (!preset) return '';
    return String(preset.usedVersion || preset.version || '');
  } catch { return ''; }
}

/** %APPDATA%/DSH/data/versions/<ver>/node_modules —— 当前 profile 用的版本优先，其余新的先试。 */
function versionedModulesDirs(home) {
  const roots = [];
  const add = (p) => { if (p && !roots.includes(p)) roots.push(p); };
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  add(path.join(appData, 'DSH', 'data', 'versions'));
  add(path.join(home, 'data', 'versions'));
  const out = [];
  for (const root of roots) {
    let entries = [];
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { continue; }
    const dirs = entries.filter((e) => e.isDirectory()).map((e) => {
      const full = path.join(root, e.name);
      let mtime = 0;
      try { mtime = fs.statSync(full).mtimeMs; } catch { /* 忽略 */ }
      return { full, name: e.name, mtime };
    });
    // 2026-11-17：当前 profile 实际用的版本排最前，其余按 mtime 新到旧
    const preferred = preferredVersionForProfile(home);
    dirs.sort((a, b) => {
      const aPref = preferred && a.name === preferred ? 1 : 0;
      const bPref = preferred && b.name === preferred ? 1 : 0;
      if (aPref !== bPref) return bPref - aPref;
      return b.mtime - a.mtime;
    });
    for (const d of dirs) {
      const nm = path.join(d.full, 'node_modules');
      if (!out.includes(nm)) out.push(nm);
    }
  }
  return out.filter((p) => fs.existsSync(p));
}

export function dshModulesDir() {
  const override = process.env.DSH_INSTALL_MODULES || process.env.DSH_MODULES;
  if (override) return override;

  const home = dshHome();
  const rejected = [];
  for (const profile of candidateProfiles(home)) {
    const anchor = path.join(home, 'profiles', profile, 'package.json');
    if (!fs.existsSync(anchor)) continue;
    const req = createRequire(anchor);
    for (const spec of PROBE_SPECIFIERS) {
      try {
        const dir = findNodeModules(req.resolve(spec));
        if (!dir) continue;
        if (looksLikeInstall(dir)) return dir;
        if (!rejected.includes(dir)) rejected.push(dir);
      } catch { /* 换下一个 specifier，再换下一个 profile */ }
    }
  }
  // profile 里只解析到插件目录（本机现状）：继续找按版本解包的安装目录。
  for (const dir of versionedModulesDirs(home)) {
    if (looksLikeInstall(dir)) return dir;
  }

  throw new Error(
    '无法定位 DSH 安装目录下的 node_modules。\n'
    + '  请设置 DSH_INSTALL_MODULES=<DSH 安装目录>/node_modules 后重试；\n'
    + `  或设置 DSH_HOME 指向 DSH 根目录（当前解析为 ${home}）。`
    + (rejected.length ? `\n  已排除（只有插件、没有自带工具包）：${rejected.join('、')}` : '')
  );
}
