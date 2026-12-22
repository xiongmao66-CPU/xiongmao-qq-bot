#!/usr/bin/env node
// 2026-11-16：DSH 启动耗时报告（读 DSH 自己的日志，不需要重启）。
//
// DSH 每次启动都会写一行：
//   启动耗时 0.2.2-rc.1/web：准备 35ms，子进程就绪地址 10795ms，确认 5ms，总计 10835ms
//
// 用法：
//   node scripts/dsh-boot-report.mjs          # 最近 10 次启动
//   node scripts/dsh-boot-report.mjs --gap    # 额外列出最近一次启动里 >250ms 的间隔（找瓶颈）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LOG_DIR = path.join(os.homedir(), 'AppData', 'Roaming', 'DSH', 'launch-logs');
const FILES = fs.existsSync(LOG_DIR)
  ? fs.readdirSync(LOG_DIR).filter((f) => f.endsWith('.log')).map((f) => path.join(LOG_DIR, f))
  : [];

if (!FILES.length) { console.log('找不到 DSH 启动日志：' + LOG_DIR); process.exit(1); }

const starts = [];
for (const file of FILES) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
  for (const line of text.split('\n')) {
    const m = /启动耗时\s+([^：]+)：准备\s*(\d+)ms，子进程就绪地址\s*(\d+)ms，确认\s*(\d+)ms，总计\s*(\d+)ms/.exec(line);
    if (!m) continue;
    const t = /^\[([^\]]+)\]/.exec(line);
    starts.push({
      at: t ? t[1] : '',
      profile: m[1].trim(),
      prep: Number(m[2]), child: Number(m[3]), confirm: Number(m[4]), total: Number(m[5]),
      file,
    });
  }
}

if (!starts.length) { console.log('日志里没有"启动耗时"记录'); process.exit(1); }
starts.sort((a, b) => String(a.at).localeCompare(String(b.at)));
const recent = starts.slice(-10);

console.log('===== DSH 启动耗时（最近 ' + recent.length + ' 次）=====');
console.log('时间                         准备   子进程   确认    总计');
for (const s of recent) {
  const at = String(s.at).replace('T', ' ').replace('Z', '').slice(0, 19);
  console.log(
    at.padEnd(24)
    + String(s.prep + 'ms').padStart(7)
    + String(s.child + 'ms').padStart(9)
    + String(s.confirm + 'ms').padStart(8)
    + String(s.total + 'ms').padStart(9),
  );
}
const avg = Math.round(recent.reduce((a, s) => a + s.total, 0) / recent.length);
console.log(`\n平均 ${avg}ms（子进程占 ${Math.round(recent.reduce((a, s) => a + s.child, 0) / recent.length)}ms）`);

if (process.argv.includes('--gap')) {
  const last = recent[recent.length - 1];
  console.log('\n===== 最近一次启动的耗时间隔（>250ms）=====');
  const raw = fs.readFileSync(last.file, 'utf8').split('\n');
  let startIdx = -1;
  for (let i = raw.length - 1; i >= 0; i -= 1) if (/启动 0\.2\.2/.test(raw[i]) || /复用自动端口/.test(raw[i])) { startIdx = i; break; }
  const seg = (startIdx >= 0 ? raw.slice(startIdx) : raw).filter((l) => /^\[20/.test(l));
  const rows = [];
  for (const line of seg) {
    const m = /^\[([^\]]+)\]/.exec(line);
    const t = m ? Date.parse(m[1]) : NaN;
    if (!Number.isFinite(t)) continue;
    rows.push({ t, text: line.replace(/^\[[^\]]+\]\s*/, '').slice(0, 80) });
  }
  const gaps = [];
  for (let i = 1; i < rows.length; i += 1) {
    const d = rows[i].t - rows[i - 1].t;
    if (d > 250) gaps.push({ d, before: rows[i - 1].text, after: rows[i].text });
  }
  gaps.sort((a, b) => b.d - a.d);
  for (const g of gaps.slice(0, 8)) {
    console.log(`  ${(g.d / 1000).toFixed(2)}s  「${g.before}」 → 「${g.after}」`);
  }
}