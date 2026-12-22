#!/usr/bin/env node
// 2026-11-16：DSH 启动优化 —— bundle 管理器。
//
// 背景：实测 DSH 启动 10.8~21.5 秒，**99% 都在"子进程就绪"**（= 加载 profile 里的 bundle）。
// profile 里现在挂了 22 个 bundle，其中不少是这个 QQ 机器人用不上的（桌宠/挂件/壁纸/插件市场/UI 皮肤）。
//
// 用法（默认只看不动）：
//   node scripts/dsh-bundles.mjs                 # 列表 + 建议
//   node scripts/dsh-bundles.mjs --disable dsh-pet dsh-whale-widget
//   node scripts/dsh-bundles.mjs --enable dsh-pet
//
// 改的是 profile 的 package.json → dsh.profile.bundles；每次都先备份。
// 生效需要重启 DSH。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { profileDir as _profileDir } from './lib/dsh-profile.mjs';

const PROFILE = _profileDir();   // 2026-11-17：跟随 DSH_PROFILE
const PKG = path.join(PROFILE, 'package.json');

// 机器人用不上 / 只是观感类的 bundle（可安全关，关掉不影响聊天与工具）
const OPTIONAL = new Map([
  ['dsh-pet', '桌宠（启动时会读 2.3MB 图片）'],
  ['dsh-whale-widget', '鲸鱼挂件（纯装饰）'],
  ['dsh-plugin-wallpaper-engine', '壁纸引擎联动（纯装饰）'],
  ['dshmarket', '插件市场 UI'],
  ['@linxin666/dsh-client-ui-skill-explorer', '技能浏览器 UI'],
  ['dsh-better-sidebar', '侧边栏增强（纯 UI）'],
]);

// 关掉会影响能力的（列出来提醒，不建议动）
const RISKY = new Map([
  ['dsh-junimo', '星露谷 37 个工具'],
  ['dsh-ego-browser', '浏览器自动化'],
  ['dsh-free-search', '联网搜索'],
  ['dsh-univer-office', 'Office 文档能力'],
  ['dsh-codemode', '命令执行'],
  ['dsh-bili-eyes', 'B站相关'],
  ['dsh-context', '上下文管理界面'],
  ['dsh-tool-vision', '识图（机器人要用来群聊看图）'],
  ['@ebony-vinyl/dsh-our-free-model', '免费模型车道（群聊模型链靠它）'],
  ['qq-mode-console', 'QQ 模式控制台'],
  ['qq-agent-presets', 'QQ 会话预设（群聊工具裁剪靠它）'],
]);

const argv = process.argv.slice(2);
const wantDisable = argv.includes('--disable') ? argv.slice(argv.indexOf('--disable') + 1).filter((x) => !x.startsWith('--')) : [];
const wantEnable = argv.includes('--enable') ? argv.slice(argv.indexOf('--enable') + 1).filter((x) => !x.startsWith('--')) : [];

function readPkg() {
  const pkg = JSON.parse(fs.readFileSync(PKG, 'utf8'));
  const bundles = pkg?.dsh?.profile?.bundles;
  if (!Array.isArray(bundles)) throw new Error('package.json 里没有 dsh.profile.bundles');
  return { pkg, bundles };
}

if (!wantDisable.length && !wantEnable.length) {
  const { bundles } = readPkg();
  console.log(`profile: ${PROFILE}`);
  console.log(`当前 ${bundles.length} 个 bundle：\n`);
  for (const b of bundles) {
    const tag = OPTIONAL.has(b) ? '【可关】' : RISKY.has(b) ? '【别关】' : '【框架】';
    const why = OPTIONAL.get(b) || RISKY.get(b) || '';
    console.log(`  ${tag.padEnd(8)} ${b}${why ? '  — ' + why : ''}`);
  }
  console.log('\n可关掉（纯观感，不影响聊天/工具）：');
  for (const [b, why] of OPTIONAL) if (bundles.includes(b)) console.log(`  · ${b}  — ${why}`);
  console.log('\n命令示例：');
  console.log('  node scripts/dsh-bundles.mjs --disable dsh-pet dsh-whale-widget');
  console.log('\n注意：改完要重启 DSH 才生效；重启会中断当前会话。');
  process.exit(0);
}

const { pkg, bundles } = readPkg();
let next = [...bundles];
for (const b of wantDisable) {
  if (!next.includes(b)) { console.log(`跳过（本来就没有）: ${b}`); continue; }
  next = next.filter((x) => x !== b);
  console.log(`已移除: ${b}`);
}
for (const b of wantEnable) {
  if (next.includes(b)) { console.log(`跳过（已启用）: ${b}`); continue; }
  next.push(b);
  console.log(`已加入: ${b}`);
}
if (JSON.stringify(next) === JSON.stringify(bundles)) { console.log('没有变化'); process.exit(0); }

const backup = PKG + '.bak-bundles-' + Date.now();
fs.copyFileSync(PKG, backup);
pkg.dsh.profile.bundles = next;
fs.writeFileSync(PKG, JSON.stringify(pkg, null, 2), 'utf8');
console.log(`\n已写回 ${PKG}（备份 ${path.basename(backup)}）`);
console.log(`bundle 数：${bundles.length} → ${next.length}`);
console.log('重启 DSH 后生效。');