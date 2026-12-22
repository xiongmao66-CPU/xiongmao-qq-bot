#!/usr/bin/env node
// 2026-11-17：迁移/环境自检——切换 profile 前先跑一遍，确认脚本与配置都跟得上。
//
// 用法：
//   node scripts/check-profile-switch.mjs            # 检查当前环境（默认 web）
//   DSH_PROFILE=kl node scripts/check-profile-switch.mjs
//
// 检查项：
//   ① 当前 profile 是否存在、声明了哪些包
//   ② 机器人必需的插件是否在
//   ③ 现役脚本里是否还有硬编码 profiles/web（迁移后会读错文件）
//   ④ DSH 固定端口（instancePorts）是否与 config.json 的 baseUrl 对得上
//   ⑤ 桥接的 baseUrl 是否指向当前 profile 的端口
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describeProfile, effectiveProfileDir, profileDir, profileName, dshHome } from './lib/dsh-profile.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const rows = [];
const ok = (n, d) => rows.push(['✅', n, d]);
const bad = (n, d) => rows.push(['❌', n, d]);
const warn = (n, d) => rows.push(['⚠️', n, d]);

// ① profile
const eff = effectiveProfileDir();
if (!fs.existsSync(path.join(profileDir(), 'package.json'))) bad('profile 存在', `${profileName()} 没有 package.json`);
else ok('profile 存在', describeProfile());

// ② 机器人必需插件
const profPkgPath = path.join(eff.dir, 'package.json');
let profPkg = {};
try { profPkg = JSON.parse(fs.readFileSync(profPkgPath, 'utf8')); } catch {}
const deps = Object.keys(profPkg.dependencies || {});
const bundles = (profPkg.dsh?.profile?.bundles) || [];
const must = ['qq-agent-presets', 'qq-mode-console'];
const missingMust = must.filter((m) => !deps.includes(m) && !bundles.includes(m));
const missingReal = must.filter((m) => !fs.existsSync(path.join(eff.dir, 'node_modules', m)));
if (missingMust.length) bad('机器人必需插件', `未声明: ${missingMust.join(', ')}`);
else if (missingReal.length) bad('机器人必需插件', `声明了但没装: ${missingReal.join(', ')}`);
else ok('机器人必需插件', `${must.join(' + ')} 就位`);

const nice = ['dsh-tool-vision', '@ebony-vinyl/dsh-our-free-model', 'dsh-junimo', 'dsh-bili-eyes'];
const missingNice = nice.filter((m) => !fs.existsSync(path.join(eff.dir, 'node_modules', m)));
missingNice.length ? warn('机器人增强插件', '缺: ' + missingNice.join(', ')) : ok('机器人增强插件', `${nice.length} 个都在`);

// ③ 硬编码 profiles/web
const offenders = [];
const scanDirs = ['scripts', 'src', 'launcher'];
for (const d of scanDirs) {
  const dir = path.join(ROOT, d);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    if (!/\.(mjs|js)$/.test(f)) continue;
    if (/^test-|_archive/.test(f) || f === 'check-profile-switch.mjs') continue;
    const p = path.join(dir, f);
    const txt = fs.readFileSync(p, 'utf8');
    if (/profiles[\/\\]web|profiles['"]\s*,\s*['"]web/.test(txt)) offenders.push(d + '/' + f);
  }
}
offenders.length ? bad('硬编码 profile', offenders.join(', ')) : ok('硬编码 profile', '现役脚本里 0 处');

// ④ 固定端口
let instancePorts = {};
try { instancePorts = JSON.parse(fs.readFileSync(path.join(os.homedir(), 'AppData', 'Roaming', 'DSH', 'settings.json'), 'utf8')).instancePorts || {}; } catch {}
// 版本：优先用启动预设里该 profile 实际使用的版本
let ver = '?';
try {
  const st = JSON.parse(fs.readFileSync(path.join(os.homedir(), 'AppData', 'Roaming', 'DSH', 'settings.json'), 'utf8'));
  const preset = (st.launchPresets || []).find((x) => x.profile === profileName());
  if (preset) ver = preset.usedVersion || preset.version || '?';
  else {
    const vers = fs.readdirSync(path.join(os.homedir(), 'AppData', 'Roaming', 'DSH', 'data', 'versions'));
    ver = vers.sort().pop();
  }
} catch {}
const key = `${ver}@${profileName()}`;
const pinned = instancePorts[key];
if (pinned) ok('固定端口', `${key} → ${pinned}`);
else warn('固定端口', `${key} 未固定（会分到随机端口）`);

// ⑤ 桥接 baseUrl 对应端口
let cfgApi = null;
try { cfgApi = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')).dsh?.baseUrl || null; } catch {}
const cfgPort = (() => { try { return new URL(cfgApi).port; } catch { return null; } })();
if (cfgApi) ok('桥接 baseUrl', cfgApi + (pinned && cfgPort === String(pinned) ? '（与固定端口一致）' : (pinned ? `（⚠️ 与固定端口 ${pinned} 不一致）` : '')));
else warn('桥接 baseUrl', 'config.json 里没有 dsh.baseUrl');

// 打印
console.log('===== profile 切换自检 =====');
console.log('DSH_HOME   : ' + dshHome());
console.log('当前 profile: ' + describeProfile());
console.log('');
for (const [m, n, d] of rows) console.log(`${m} ${n}：${d}`);
const f = rows.filter((r) => r[0] === '❌').length;
const w = rows.filter((r) => r[0] === '⚠️').length;
console.log(`\n通过 ${rows.length - f - w}｜警告 ${w}｜失败 ${f}`);
if (f > 0) process.exitCode = 1;