// 插件更新后的自检：确认 qq 相关定制没被 npm 包覆盖。
// 用法：C:\qq-bridge\tools\node.exe C:\qq-bridge\scripts\check-after-update.mjs
import fs from 'node:fs';
import { profileDir as _profileDir } from './lib/dsh-profile.mjs';
import path from 'node:path';

const HOME = 'C:/Users/Public/.dsh';
const PROFILE = _profileDir();   // 2026-11-17：跟随 DSH_PROFILE
const PLUGIN = path.join(PROFILE, 'node_modules/qq-agent-presets');
const results = [];
const ok = (n, d = '') => results.push(['✅', n, d]);
const bad = (n, d = '') => results.push(['❌', n, d]);

// 1) profile 里的 MCP 插入
try {
  const patch = fs.readFileSync(path.join(PROFILE, 'cordis.patch.yml'), 'utf8');
  const n = (patch.match(/serverName:/g) || []).length;
  // 2026-12-18：MCP 服务由 7 个增至 8 个（tbgjx 12/17 加入）；按名单核验，不再硬编码数量。
  const needServers = ['snowluma', 'snowluma-host', 'web-search-safe', 'tbgjx', 'diary', 'gallery', 'memory', 'phone'];
  const missServers = needServers.filter((s) => !new RegExp(`serverName:\\s*${s}\\s*$`, 'm').test(patch));
  missServers.length ? bad('cordis.patch.yml', `缺 ${missServers.join(', ')}（共 ${n} 个）`) : ok('cordis.patch.yml', `${n} 个 MCP 插入（${needServers.length} 个关键服务齐全）`);
} catch (e) { bad('cordis.patch.yml', e.message); }

// 2) 白名单前缀
try {
  const t = fs.readFileSync(path.join(PLUGIN, 'qq-tool-restrict.mjs'), 'utf8');
  const need = ['mcp__diary__', 'mcp__gallery__', 'mcp__memory__', 'mcp__phone__'];
  const miss = need.filter((x) => !t.includes(x));
  miss.length ? bad('工具白名单', `缺 ${miss.join(', ')}（插件更新覆盖了）`) : ok('工具白名单', '7 个前缀齐全');
} catch (e) { bad('工具白名单', e.message); }

// 3) 预设定制
try {
  const y = fs.readFileSync(path.join(PLUGIN, 'presets', 'qq-chat-v2.patch.yml'), 'utf8');
  // 2026-12-18：判据跟随 12/17 用户定稿的预设（私聊不设固定条数/最多 8 条、群聊默认 1~2 条、亲密场景放宽）。
  const a = y.includes('群聊默认 1~2 条') && y.includes('私聊不设固定条数');
  const b = y.includes('群聊单条尽量短') && y.includes('私聊单条不卡 40~80 字') && y.includes('亲密/成人场景不受此限');
  a && b ? ok('预设定制', '条数/字数上限都在') : bad('预设定制', `条数=${a} 字数=${b}（被覆盖了）`);
} catch (e) { bad('预设定制', e.message); }

// 4) 仓库源是否仍是最新（用于恢复）
try {
  const repo = fs.readFileSync('C:/qq-bridge/plugins/qq-agent-presets/qq-tool-restrict.mjs', 'utf8');
  repo.includes('mcp__phone__') ? ok('仓库源白名单', '可用于恢复') : bad('仓库源白名单', '仓库源也缺 phone');
} catch (e) { bad('仓库源白名单', e.message); }

console.log('===== 插件更新后自检 =====');
for (const [i, n, d] of results) console.log(`${i} ${n}：${d}`);
const fail = results.filter((r) => r[0] === '❌').length;
console.log(`===== ${results.length - fail}/${results.length} 通过 =====`);
if (fail) {
  console.log('恢复：把 C:\\qq-bridge\\plugins\\qq-agent-presets\\ 下的 qq-tool-restrict.mjs 与 presets\\qq-chat-v2.patch.yml 覆盖到 profile 对应位置，然后重启 DSH。');
  process.exitCode = 1;
}
