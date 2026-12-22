// 全接口体检（2026-11-12）：把面板与桥接的接口逐个打一遍，看有没有 500 / 空数据 / 鉴权漏洞。
// 只读，不发消息、不改状态（除 /api/brain/control 的 GET）。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'C:/qq-bridge';
const panelToken = fs.readFileSync(path.join(ROOT, 'launcher', '.panel-token'), 'utf8').trim();
const consoleToken = fs.readFileSync(path.join(ROOT, 'state', 'console-token'), 'utf8').trim();
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
const BRIDGE = `http://127.0.0.1:${Number(cfg.consolePort) || 3100}`;
const PANEL = 'http://127.0.0.1:3210';

const rows = [];
async function probe(label, url, headers = {}, check = null) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch {}
    const ms = Date.now() - t0;
    const verdict = check ? check(res.status, json, text) : (res.status === 200 ? 'ok' : 'bad');
    rows.push({ label, status: res.status, ms, verdict, bytes: text.length });
  } catch (e) {
    rows.push({ label, status: 0, ms: Date.now() - t0, verdict: 'ERR ' + (e?.message ?? e), bytes: 0 });
  }
}

const PH = { 'x-panel-token': panelToken };
const BH = { 'x-console-token': consoleToken };

// 面板
await probe('面板首页', PANEL + '/', PH, (s) => (s === 200 ? 'ok' : 'bad'));
await probe('面板 /api/state', PANEL + '/api/state', PH, (s, j) => (s === 200 && j?.bridge ? 'ok' : 'bad'));
await probe('面板 /api/home/state', PANEL + '/api/home/state', PH, (s, j) => (s === 200 && j?.her ? 'ok' : 'bad'));
for (const id of ['relations', 'memory', 'diary', 'gallery', 'knowledge']) {
  await probe(`数据 ${id}`, `${PANEL}/api/data?id=${id}`, PH, (s, j) => (s === 200 && j?.ok ? 'ok' : 'bad'));
}
await probe('数据·未知 id（应 404）', PANEL + '/api/data?id=nope', PH, (s) => (s === 404 ? 'ok' : 'bad'));
await probe('面板鉴权（无令牌，应 401/403）', PANEL + '/api/state', {}, (s) => (s === 401 || s === 403 ? 'ok' : 'bad'));
await probe('图库图片', PANEL + '/api/image?f=' + encodeURIComponent('浪纹旗袍全身.jpg'), PH, (s) => (s === 200 ? 'ok' : 'warn'));
await probe('菜园状态', PANEL + '/api/garden/state', PH, (s, j) => (s === 200 && j?.ok ? 'ok' : 'bad'));

// 桥接
await probe('桥接 /api/status', BRIDGE + '/api/status', BH, (s, j) => (s === 200 && j ? 'ok' : 'bad'));
await probe('桥接 /api/roles', BRIDGE + '/api/roles', BH, (s, j) => (s === 200 && j ? 'ok' : 'bad'));
await probe('脑图 control', BRIDGE + '/api/brain/control', BH, (s, j) => (s === 200 && typeof j?.enabled === 'boolean' ? 'ok' : 'bad'));
await probe('脑图 snapshot', BRIDGE + '/api/brain/snapshot', BH, (s, j) => (s === 200 && Array.isArray(j?.nodes) ? 'ok' : 'bad'));
await probe('脑图页面', BRIDGE + '/brain', BH, (s) => (s === 200 ? 'ok' : 'bad'));
await probe('脑图鉴权（无令牌，应 401）', BRIDGE + '/api/brain/snapshot', {}, (s) => (s === 401 || s === 403 ? 'ok' : 'bad'));
await probe('脑图·非法 key（应 200 且被忽略）', BRIDGE + '/api/brain/snapshot?key=bad', BH, (s, j) => (s === 200 ? 'ok' : 'bad'));
await probe('脑图·未知接口（应 404）', BRIDGE + '/api/brain/nope', BH, (s) => (s === 404 ? 'ok' : 'bad'));

// 鉴权边界：agent 头必须被拒
await probe('脑图·agent 头（应 403）', BRIDGE + '/api/brain/snapshot', { ...BH, 'x-agent-token': 'whatever' }, (s) => (s === 403 ? 'ok' : 'bad'));

const icon = (v) => (v === 'ok' ? '✅' : v === 'warn' ? '⚠️' : '❌');
console.log('===== 接口全量探测 =====');
for (const r of rows) console.log(`${icon(r.verdict)} ${String(r.label).padEnd(28)} ${r.status} ${String(r.ms).padStart(5)}ms ${r.bytes}B ${r.verdict !== 'ok' ? r.verdict : ''}`);
const bads = rows.filter((r) => r.verdict !== 'ok');
console.log(`===== ${rows.length - bads.length}/${rows.length} 正常 =====`);
if (bads.length) process.exitCode = 1;