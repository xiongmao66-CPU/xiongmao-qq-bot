// 体检：只读检查，不改任何状态。用法：
//   C:\qq-bridge\tools\node.exe C:\qq-bridge\scripts\health-check.mjs
// 也可以双击 C:\qq-bridge\体检.bat。
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { effectiveProfileDir, describeProfile } from './lib/dsh-profile.mjs';
import { inspectBackup } from './lib/backup-window.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = [];
let _lastT = Date.now();
function _push(level, name, detail) {
  const t = Date.now();
  results.push({ level, name, detail, ms: t - _lastT });
  _lastT = t;
}
function ok(name, detail = '') { _push('ok', name, detail); }
function warn(name, detail = '') { _push('warn', name, detail); }
function bad(name, detail = '') { _push('bad', name, detail); }

function readJson(p) {
  let t = fs.readFileSync(p, 'utf8');
  if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
  return JSON.parse(t);
}
function readJsonl(p) {
  return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
function sizeOf(p) { try { return fs.statSync(p).size; } catch { return 0; } }
function mtime(p) { try { return fs.statSync(p).mtimeMs; } catch { return 0; } }

function tcpOpen(host, port, timeoutMs = 1200) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    let done = false;
    const finish = (v) => { if (!done) { done = true; s.destroy(); resolve(v); } };
    s.setTimeout(timeoutMs);
    s.once('connect', () => finish(true));
    s.once('timeout', () => finish(false));
    s.once('error', () => finish(false));
  });
}

async function httpJson(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(4000) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

const configPath = path.join(ROOT, 'config.json');
let cfg = null;
try {
  cfg = readJson(configPath);
  ok('配置文件', 'config.json 可解析');
} catch (e) {
  bad('配置文件', `读不出来：${e.message}`);
}

if (cfg) {
  const consolePort = Number(cfg.consolePort) || 3100;
  const base = String(cfg.dsh?.baseUrl ?? '');
  const dshPort = Number(new URL(base).port || 80);
  const httpPort = Number(new URL(String(cfg.snowluma?.httpUrl ?? 'http://127.0.0.1:3000')).port || 3000);
  const wsPort = Number(new URL(String(cfg.snowluma?.wsUrl ?? 'ws://127.0.0.1:3001')).port || 3001);

  (await tcpOpen('127.0.0.1', consolePort)) ? ok('桥接控制台', `127.0.0.1:${consolePort} 在听`) : bad('桥接控制台', `127.0.0.1:${consolePort} 连不上`);
  (await tcpOpen('127.0.0.1', dshPort)) ? ok('DSH', `127.0.0.1:${dshPort} 在听（${base}）`) : bad('DSH', `127.0.0.1:${dshPort} 连不上：DSH 可能没开，或配置里的 baseUrl 过期`);
  (await tcpOpen('127.0.0.1', httpPort)) ? ok('SnowLuma HTTP', `:${httpPort} 在听`) : bad('SnowLuma HTTP', `:${httpPort} 连不上：SnowLuma 没启动`);
  (await tcpOpen('127.0.0.1', wsPort)) ? ok('SnowLuma WS', `:${wsPort} 在听`) : bad('SnowLuma WS', `:${wsPort} 连不上`);

  let token = '';
  try { token = fs.readFileSync(path.join(ROOT, 'state', 'console-token'), 'utf8').trim(); } catch {}
  const headers = token ? { 'x-console-token': token } : {};

  try {
    const { status, json } = await httpJson(`http://127.0.0.1:${consolePort}/api/status`, headers);
    if (status === 200 && json) {
      json.dshReady ? ok('大脑就绪', '桥接已连上 DSH') : bad('大脑就绪', 'DSH 未就绪：消息会排队');
      json.snowluma?.connected ? ok('QQ 链路', `已连 ${json.snowluma.accountOnline ? '且账号在线' : '但账号离线'}`) : bad('QQ 链路', 'SnowLuma 未连接');
      ok('当前状态', `角色 ${json.role}｜模式 ${json.roleMode}｜暂停 ${json.socialV2Paused ? '是' : '否'}`);
      if (json.socialV2Paused) warn('暂停开关', '主动/回复被暂停中（不是故障）');
    } else {
      bad('桥接状态', `/api/status 返回 ${status}`);
    }
  } catch (e) {
    bad('桥接状态', `取不到 /api/status：${e.message}`);
  }

  try {
    const { json } = await httpJson(`http://127.0.0.1:${consolePort}/api/roles`, headers);
    let roleName = '';
    try { roleName = readJson(path.join(ROOT, 'state', 'current-role.json')).role || ''; } catch {}
    const summary = (json?.summaries ?? []).find((r) => r.name === roleName);
    if (summary && summary.injectedV2 > 0) ok('人格卡', `${roleName}｜注入 ${summary.injectedV2} 字${summary.truncated ? '（被截断！）' : ''}`);
    else if (roleName) warn('人格卡', `${roleName} 注入长度 0（可能文件名对不上）`);
    else bad('人格卡', 'state/current-role.json 里没有角色名');
  } catch (e) {
    warn('人格卡', `查不到：${e.message}`);
  }
}

// ── 记忆 / 日记 / 关系 / 知识库 ─────────────────────────────
try {
  const graphPath = path.join(ROOT, 'data', '记忆', 'mind_graph.json');
  const g = readJson(graphPath);
  ok('识海', `${(g.nodes ?? []).length} 节点 / ${(g.edges ?? []).length} 边`);
} catch (e) { bad('识海', `读不出来：${e.message}`); }

try {
  const diary = readJsonl(path.join(ROOT, 'data', '日记', '日记.jsonl'));
  ok('日记', `${diary.length} 条`);
} catch (e) { warn('日记', `还没有日记或读不出来：${e.message}`); }

try {
  const rel = readJson(path.join(ROOT, 'data', '关系', 'relations.json'));
  const owner = rel.people?.owner ?? {};
  ok('关系档位', `${owner.stage ?? '未知'}（亲密度 ${owner.closeness ?? '?'} / 占有欲 ${owner.possessiveness ?? '?'}）`);
} catch (e) { warn('关系档位', `读不出来：${e.message}`); }

try {
  const g2 = readJson(path.join(ROOT, 'data', '记忆', 'mind_graph.json')) || {};
  const kNodes = (g2.nodes ?? []).filter((n) => n && n.kind === 'knowledge').length;
  const kLegacy = readJsonl(path.join(ROOT, 'data', '知识', 'knowledge.jsonl'));
  ok('知识库', `${kNodes + kLegacy.length} 条（识海 knowledge ${kNodes}${kLegacy.length ? '，旧文件 ' + kLegacy.length : ''}）`);
} catch (e) { warn('知识库', `还没有知识或读不出来：${e.message}`); }

try {
  const d = readJsonl(path.join(ROOT, 'data', '记忆', '会话摘要.jsonl'));
  ok('会话摘要', `${d.length} 条`);
} catch { warn('会话摘要', '还没有摘要'); }

// ── 新能力：遗忘曲线 / 约定提醒 / 实时脑图 / 面板 ─────────────
{
  const decPath = path.join(ROOT, 'data', '记忆', 'decay.json');
  const decayCfg = cfg?.memory?.decay ?? {};
  if (decayCfg.enabled === false) {
    warn('遗忘曲线', 'config 里关掉了（memory.decay.enabled=false），记忆不会自然淡忘');
  } else {
    // decay.json 是「第一次被想起」才创建的：不存在就是正常状态，不是故障
    if (!fs.existsSync(decPath)) {
      ok('遗忘曲线', '还没有复习记录（文件按需创建，正常）');
    } else {
      try {
        const dec = readJson(decPath);
        const units = dec?.units && typeof dec.units === 'object' ? Object.keys(dec.units).length : 0;
        ok('遗忘曲线', `${units} 条复习记录`);
      } catch (e) { warn('遗忘曲线', `state 读不出来：${e.message}`); }
    }
  }
}

try {
  const mod = await import('../src/memory-graph.js');
  const due = mod.duePromises ? mod.duePromises() : [];
  if (due.length) {
    const names = due.slice(0, 2).map((d) => `${String(d.text).slice(0, 12)}（${d.dueAt}${d.overdueDays > 0 ? ` 逾期${d.overdueDays}天` : ''}）`);
    ok('约定到期', `${due.length} 条待提醒：${names.join('；')}`);
  } else {
    ok('约定到期', '当前没有到期的约定');
  }
  const st = mod.strengthOf ? mod.strengthOf({ id: 'healthcheck-probe', created: Math.floor(Date.now() / 1000), kind: 'fact', level: 'normal' }) : null;
  st && Number.isFinite(st.R) ? ok('遗忘算法', `可算牢固度（抽样 R=${st.R.toFixed(2)}）`) : warn('遗忘算法', '算不出牢固度');
} catch (e) { warn('约定到期', `记忆模块加载失败：${e.message}`); }

// 实时脑图（只探本机，不建立 SSE）
try {
  const consolePort = Number(cfg?.consolePort) || 3100;
  let token = '';
  try { token = fs.readFileSync(path.join(ROOT, 'state', 'console-token'), 'utf8').trim(); } catch {}
  const hh = token ? { 'x-console-token': token } : {};
  const ctl = await httpJson(`http://127.0.0.1:${consolePort}/api/brain/control`, hh);
  if (ctl.status === 200 && ctl.json) {
    ctl.json.enabled === false ? warn('脑图开关', '实时脑图关着（config brain.enabled=false）') : ok('脑图开关', '已打开');
    const snap = await httpJson(`http://127.0.0.1:${consolePort}/api/brain/snapshot`, hh);
    if (snap.status === 200 && snap.json) {
      const nodes = Array.isArray(snap.json.nodes) ? snap.json.nodes : [];
      const kinds = {};
      for (const n of nodes) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1;
      const brief = Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(' / ');
      if (nodes.length === 0) warn('脑图快照', '能取到但是空的（识海/摘要/日记都没有内容？）');
      else ok('脑图快照', `${nodes.length} 个光点（${brief}），连线 ${(snap.json.links ?? []).length}`);
    } else {
      bad('脑图快照', `/api/brain/snapshot 返回 ${snap.status}（带令牌应为 200）`);
    }
    const page = await fetch(`http://127.0.0.1:${consolePort}/brain`, { headers: hh });
    page.status === 200 ? ok('脑图页面', '/brain 200') : bad('脑图页面', `/brain 返回 ${page.status}`);
    // 鉴权：不带令牌必须被挡（回归：路由曾被插进"令牌不匹配"分支，导致无令牌反而能读）
    const noTok = await fetch(`http://127.0.0.1:${consolePort}/api/brain/snapshot`);
    noTok.status === 401 || noTok.status === 403 ? ok('脑图鉴权', `无令牌被挡（${noTok.status}）`) : bad('脑图鉴权', `无令牌竟然能读（${noTok.status}）`);
  } else {
    warn('脑图开关', `/api/brain/control 返回 ${ctl.status}`);
  }
} catch (e) { warn('实时脑图', `探测失败：${e.message}`); }

// 面板（3210）
try {
  const panelPort = 3210;
  const up = await tcpOpen('127.0.0.1', panelPort, 800);
  if (up) {
    ok('面板', `127.0.0.1:${panelPort} 在听`);
    let ptok = '';
    try { ptok = fs.readFileSync(path.join(ROOT, 'launcher', '.panel-token'), 'utf8').trim(); } catch {}
    const mem = await httpJson(`http://127.0.0.1:${panelPort}/api/data?id=memory`, ptok ? { 'x-panel-token': ptok } : {});
    if (mem.status === 200 && mem.json?.nodes) {
      const n0 = mem.json.nodes[0] ?? {};
      const hasStrength = mem.json.nodes.some((n) => n.retrievability !== null && n.retrievability !== undefined);
      const hasKind = mem.json.nodes.some((n) => n.kind);
      hasStrength && hasKind ? ok('面板记忆页', `${mem.json.nodes.length} 条，带牢固度/分类`) : warn('面板记忆页', `字段缺失（牢固度 ${hasStrength} / 分类 ${hasKind}）`);
      if (n0 && mem.json.stats) ok('面板统计', `约定 ${mem.json.stats.pending ?? 0} / 已到期 ${mem.json.stats.due ?? 0} / 已淡忘 ${mem.json.stats.frozen ?? 0}`);
    } else {
      warn('面板记忆页', `/api/data?id=memory 返回 ${mem.status}`);
    }
  } else {
    warn('面板', `127.0.0.1:${panelPort} 没在听（面板窗口没开时正常）`);
  }
} catch (e) { warn('面板', `探测失败：${e.message}`); }

// 插件完整性（2026-11-12 踩过：更新中断会留下没有 package.json 的半截目录）
// 2026-11-17：改成**按当前 profile 自己声明的东西**检查——kl 这类精简环境不该被误报缺 dsh-ops
try {
  const prof = effectiveProfileDir().dir;
  const profPkgPath = path.join(prof, 'package.json');
  const profPkg = JSON.parse(fs.readFileSync(profPkgPath, 'utf8'));
  const declared = new Set([
    ...Object.keys(profPkg.dependencies || {}),
    ...((profPkg.dsh && profPkg.dsh.profile && profPkg.dsh.profile.bundles) || []),
  ]);
  // 机器人必需的四个（任何跑机器人的 profile 都得有）
  const mustHave = ['qq-agent-presets', 'qq-mode-console'];
  const broken = [];
  let checked = 0;
  for (const name of declared) {
    if (name.startsWith('@deepseek-ai/')) continue;   // 框架包由版本目录提供，不在 profile node_modules
    const dir = path.join(prof, 'node_modules', name);
    if (!fs.existsSync(dir)) { broken.push(`${name} 声明了但没装`); continue; }
    checked += 1;
    if (!fs.existsSync(path.join(dir, 'package.json'))) broken.push(`${name} 没有 package.json`);
  }
  for (const name of mustHave) {
    if (!declared.has(name)) broken.push(`缺机器人必需插件 ${name}`);
  }
  const label = effectiveProfileDir().name;
  broken.length ? bad('插件完整性', broken.join('；')) : ok('插件完整性', `${label}：声明 ${checked} 个包全部完整`);

} catch (e) { warn('插件完整性', `检查失败：${e.message}`); }


// ── 图库 / 自形象 ───────────────────────────────────────────
try {
  const idx = readJsonl(path.join(ROOT, 'data', '图库', '图库.jsonl'));
  ok('图库', `${idx.length} 条记录`);
} catch (e) { warn('图库', `读不出来：${e.message}`); }
try {
  const self = path.join(ROOT, 'assets', 'self-image', '鲲澜-浪纹旗袍-全身.jpg');
  if (!fs.existsSync(self)) {
    warn('形象参考', '没有 assets/self-image/鲲澜-浪纹旗袍-全身.jpg（旧图 assets/deepseek娘.png 只是历史备份，不再是自形象）');
  } else {
    const sbuf = fs.readFileSync(self);
    const sha = crypto.createHash('sha256').update(sbuf).digest('hex');
    const flagOn = cfg?.socialV2?.tools?.getSelfImage !== false;
    if (!flagOn) {
      bad('自形象', 'config.socialV2.tools.getSelfImage=false：qq_get_self_image 未启用，机器人看不到自己');
    } else {
      const cport = Number(cfg?.consolePort) || 3100;
      let ctoken = '';
      try { ctoken = fs.readFileSync(path.join(ROOT, 'state', 'console-token'), 'utf8').trim(); } catch {}
      const ch = ctoken ? { 'x-console-token': ctoken } : {};
      let apiOk = null, apiBytes = 0;
      try {
        const r = await httpJson(`http://127.0.0.1:${cport}/api/socialV2/self-image?key=private:${cfg?.ownerQQ ?? (cfg?.allow?.private?.[0] ?? '')}`, ch);
        if (r.status === 200 && r.json?.image?.data) {
          const b = Buffer.from(r.json.image.data, 'base64');
          apiBytes = b.length;
          apiOk = b.equals(sbuf);
        } else if (r.status === 200) apiOk = false;
      } catch {}
      if (apiOk === true) ok('自形象', `${Math.round(sbuf.length / 1024)}KB，接口返回与文件一致（sha ${sha.slice(0, 12)}）`);
      else bad('自形象', `接口未返回与文件一致的图片（${apiOk === false ? '字节不一致' : '取不到'}，文件 ${sbuf.length} B / 接口 ${apiBytes} B）`);
      let mcpHas = null;
      try {
        const r = await fetch(`http://127.0.0.1:${cport}/mcp/snowluma`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }), signal: AbortSignal.timeout(4000) });
        const txt = await r.text();
        const body = JSON.parse(txt);
        mcpHas = Array.isArray(body?.result?.tools) && body.result.tools.some((t) => t.name === 'qq_get_self_image');
      } catch {}
      mcpHas === true ? ok('自形象工具', 'qq_get_self_image 已注册在 /mcp/snowluma') : warn('自形象工具', '未在 /mcp/snowluma 工具清单里看到 qq_get_self_image（或 MCP 端点不可达）');
    }
  }
} catch (e) { warn('自形象', `检查失败：${e.message}`); }

// ── 星露谷 ────────────────────────────────────────────────
try {
  const gameDir = process.env.STARDEW_GAME_DIR || 'C:\\xlgwyv1.6.15';
  const smapi = path.join(gameDir, 'StardewModdingAPI.exe');
  const nagi = path.join(gameDir, 'Mods', 'NagiBridge', 'NagiBridge.dll');
  fs.existsSync(smapi) && fs.existsSync(nagi) ? ok('星露谷', 'SMAPI + NagiBridge 就位') : warn('星露谷', 'SMAPI 或 NagiBridge 缺失');
  const junimoExe = path.join(effectiveProfileDir().dir, 'node_modules', 'dsh-junimo', 'bin', 'junimo-mcp.exe');
  fs.existsSync(junimoExe) ? ok('junimo-mcp', '内置 exe 存在') : warn('junimo-mcp', '没找到内置 exe');
  const port7842 = await tcpOpen('127.0.0.1', 7842, 800);
  if (port7842) ok('星露谷桥', '7842 在听（游戏已启动）');
  else ok('星露谷桥', '7842 未监听（游戏没开，正常）');
} catch (e) { warn('星露谷', `检查失败：${e.message}`); }

// ── B站 ──────────────────────────────────────────────────
try {
  const b = readJson(path.join(process.env.USERPROFILE || 'C:/Users/Public', '.dsh', 'bili-eyes.json'));
  ok('B站', `收件箱 ${b.inboxOn ? '开' : '关'}｜私信 ${b.dmMode || '?'}｜赞 ${b.likeMode || '?'}｜评 ${b.commentMode || '?'}｜动态 ${b.postMode || '?'}`);
} catch (e) { warn('B站', `读不到配置：${e.message}`); }

// ── 插件 / 预设 / 白名单 ──────────────────────────────────
try {
  const preset = fs.readFileSync(path.join(effectiveProfileDir().dir, 'node_modules', 'qq-agent-presets', 'presets', 'qq-chat-v2.patch.yml'), 'utf8');
  // 2026-12-18：判据跟随 12/17 用户定稿的预设（私聊不设固定条数/最多 8 条、群聊默认 1~2 条、亲密场景放宽）。
  const mark = preset.includes('群聊默认 1~2 条') && preset.includes('亲密/成人场景不受此限') && preset.includes('thresholdChars: 50000');
  mark ? ok('预设', '消息节奏/剪枝配置正常') : warn('预设', '自定义规则可能被覆盖');
} catch (e) { warn('预设', `读不到：${e.message}`); }
try {
  const wl = fs.readFileSync(path.join(effectiveProfileDir().dir, 'node_modules', 'qq-agent-presets', 'qq-tool-restrict.mjs'), 'utf8');
  const need = ['mcp__diary__', 'mcp__gallery__', 'mcp__memory__', 'mcp__phone__', 'mcp__junimo__get_state', 'junimo_game_launch'];
  const miss = need.filter((x) => !wl.includes(x));
  miss.length ? warn('工具白名单', `缺 ${miss.join(', ')}`) : ok('工具白名单', '关键前缀齐全');
} catch (e) { warn('工具白名单', `读不到：${e.message}`); }

// ── 定时任务守卫 ──────────────────────────────────────────
// 自由时间：早/中/晚 各自的命中情况（时间段 + ✅ + 同档补到第二次时 ×N）
function freeplayProgressText() {
  let rec = {};
  try { rec = readJson(path.join(ROOT, 'state', 'freeplay.json')); } catch { return 'freeplay.json 缺失或损坏'; }
  const now = new Date();
  const h = now.getHours();
  const day = (() => { const d = new Date(now); if (h < 5) d.setDate(d.getDate() - 1); return d.toLocaleDateString('sv-SE'); })();
  const same = rec.day === day;
  const slotOf = (t) => { const hh = new Date(Number(t)).getHours(); return hh >= 5 && hh < 12 ? '早' : hh >= 12 && hh < 18 ? '中' : '晚'; };
  const hits = { 早: 0, 中: 0, 晚: 0 };
  if (same) {
    for (const [k, v] of Object.entries(rec.slots ?? {})) if (v) hits[k] = 1;
    for (const [k, v] of Object.entries(rec.slotCounts ?? {})) if (Number(v) > 0) hits[k] = Number(v);
    if (Number(rec.count) > 0 && rec.lastAt) hits[slotOf(rec.lastAt)] = Math.max(hits[slotOf(rec.lastAt)], 1);
  }
  const RANGE = { 早: '05:00-12:00', 中: '12:00-18:00', 晚: '18:00-04:00' };
  const mark = (k) => (hits[k] > 0 ? (hits[k] > 1 ? `✅×${hits[k]}` : '✅') : '❌');
  const seg = (k) => `${k} ${RANGE[k]} ${mark(k)}`;
  return `${seg('早')} ｜ ${seg('中')} ｜ ${seg('晚')}（今日 ${same ? Number(rec.count || 0) : 0}/3 次）`;
}

for (const [label, file] of [['体检日', 'health-last.json'], ['备份日', 'backup-last.json']]) {
  try {
    const j = readJson(path.join(ROOT, 'state', file));
    ok(`状态·${label}`, JSON.stringify(j).slice(0, 80));
  } catch { warn(`状态·${label}`, `${file} 缺失或损坏`); }
}
try {
  ok('自由时间', freeplayProgressText());
} catch (e) { warn('自由时间', `读不出来：${e.message}`); }

// 2026-11-16：会话切换策略（用户要求"只按凌晨 5 点重置"，空闲退休必须是关的）
function sessionSwitchCheck() {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')); } catch { return { level: 'warn', text: '读不到 config.json' }; }
  const mem = cfg.memory || {};
  // 2026-11-16：按类型判断——私聊关、群聊开
  const retireBy = mem.retireEnabledByKind && typeof mem.retireEnabledByKind === "object" ? mem.retireEnabledByKind : {};
  const retirePriv = retireBy.private !== undefined ? retireBy.private !== false : mem.retireEnabled !== false;
  const retireGrp = retireBy.group !== undefined ? retireBy.group !== false : mem.retireEnabled !== false;
  const resetHour = Number(cfg.socialV2?.sessionResetHour ?? 5);
  const byKind = cfg.socialV2?.sessionRotateTokensByKind || {};
  const priv = byKind.private !== undefined ? Number(byKind.private) : Number(cfg.socialV2?.sessionRotateTokens ?? 35000);
  const grp = byKind.group !== undefined ? Number(byKind.group) : Number(cfg.socialV2?.sessionRotateTokens ?? 35000);
  const fmt = (t) => (t > 0 ? `≥${Math.round(t / 1000)}K` : '关');
  const grpMin = Math.round((Number(mem.groupRetireIdleMs) || 1200000) / 60000);
  const text = `空闲退休：私聊 ${retirePriv ? '开' : '关'}｜群聊 ${retireGrp ? grpMin + ' 分钟' : '关'}｜每日重置 ${resetHour} 点｜token 兜底：私聊 ${fmt(priv)}、群聊 ${fmt(grp)}`;
  // 预期：私聊关（要连续）、群聊开（省上下文）。不符才警告。
  const expected = !retirePriv && retireGrp;
  return { level: expected ? 'ok' : 'warn', text: expected ? text : text + '（预期：私聊关、群聊开）' };
}
// 2026-11-16：DSH 启动耗时（读 DSH 自己的日志，最近一次 + 平均）
function dshBootCheck() {
  try {
    const dir = path.join(os.homedir(), 'AppData', 'Roaming', 'DSH', 'launch-logs');
    if (!fs.existsSync(dir)) return { level: 'warn', text: '找不到 DSH 启动日志目录' };
    const starts = [];
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.log'))) {
      let text = '';
      try { text = fs.readFileSync(path.join(dir, f), 'utf8'); } catch { continue; }
      for (const line of text.split('\n')) {
        const m = /启动耗时\s+[^：]+：准备\s*(\d+)ms，子进程就绪地址\s*(\d+)ms，确认\s*(\d+)ms，总计\s*(\d+)ms/.exec(line);
        if (m) starts.push({ child: Number(m[2]), total: Number(m[4]) });
      }
    }
    if (!starts.length) return { level: 'warn', text: '日志里没有"启动耗时"记录' };
    const last = starts[starts.length - 1];
    const avg = Math.round(starts.slice(-6).reduce((a, x) => a + x.total, 0) / Math.min(6, starts.length));
    const sec = (last.total / 1000).toFixed(1);
    const childSec = (last.child / 1000).toFixed(1);
    const level = last.total > 20000 ? 'warn' : 'ok';
    return { level, text: `最近一次 ${sec}s（子进程 ${childSec}s）· 近 6 次平均 ${(avg / 1000).toFixed(1)}s${level === 'warn' ? '（偏慢：多为杀软扫描，可把 C:\DSH 与 AppData\Roaming\DSH 加排除）' : ''}` };
  } catch (e) { return { level: 'warn', text: '检查失败：' + e.message }; }
}
try {
  const r = dshBootCheck();
  if (r.level === 'ok') ok('DSH 启动耗时', r.text);
  else warn('DSH 启动耗时', r.text);
} catch (e) { warn('DSH 启动耗时', e.message); }

try {
  const r = sessionSwitchCheck();
  if (r.level === 'ok') ok('会话切换', r.text);
  else warn('会话切换', r.text);
} catch (e) { warn('会话切换', `检查失败：${e.message}`); }

try {
  const {day} = readJson(path.join(ROOT,'state','backup-last.json'));
  const result = inspectBackup(ROOT,new Date(),day);
  if (result.ok) ok('今日备份',result.detail);
  else warn('今日备份',result.detail);
} catch (error) { warn('今日备份','无法确认备份完成记录：' + error.message); }

// ── 日志 / 临时目录 ───────────────────────────────────────
try {
  const log = fs.readFileSync(path.join(ROOT, 'state', 'bridge.log'), 'utf8');
  const tail = log.split('\n').slice(-2000).join('\n');
  /致命异常|进程即将退出/.test(tail) ? bad('桥接日志', '最近有致命异常') : ok('桥接日志', '最近无致命异常');
} catch { warn('桥接日志', '读不到'); }
try {
  const dir = path.join(ROOT, 'data', 'media-cache');
  const files = fs.readdirSync(dir);
  let bytes = 0;
  for (const f of files) bytes += sizeOf(path.join(dir, f));
  const mb = Math.round(bytes / 1048576);
  mb > 500 ? warn('临时缓存', `${files.length} 个 / ${mb}MB（偏大，等 24h 清理）`) : ok('临时缓存', `${files.length} 个 / ${mb}MB`);
} catch { warn('临时缓存', '目录不存在'); }

const act = path.join(ROOT, 'state', 'qq-activity.log');
try {
  const mins = Math.round((Date.now() - fs.statSync(act).mtimeMs) / 60000);
  mins <= 120 ? ok('最近活动', `${mins} 分钟前有动静`) : warn('最近活动', `${mins} 分钟没动静（可能只是没人说话）`);
} catch {
  warn('最近活动', '还没有活动日志');
}

const icon = { ok: '✅', warn: '⚠️ ', bad: '❌' };
console.log('===== 鲲澜体检 =====');
for (const r of results) console.log(`${icon[r.level]} ${r.name}：${r.detail}`);
const badCount = results.filter((r) => r.level === 'bad').length;
const warnCount = results.filter((r) => r.level === 'warn').length;
console.log(`===== 通过 ${results.length - badCount - warnCount}/${results.length}，警告 ${warnCount}，失败 ${badCount} =====`);
// 2026-11-12：每项耗时 = 距上一条记录的间隔，慢的排前面
const slow = [...results].sort((x, y) => (y.ms ?? 0) - (x.ms ?? 0)).slice(0, 5).filter((r) => (r.ms ?? 0) >= 50);
if (slow.length) console.log('最慢几步：' + slow.map((r) => `${r.name} ${r.ms}ms`).join(' ｜ '));
if (badCount) {
  console.log('失败项按从上到下的顺序修：先看 DSH/SnowLuma 端口，再看大脑就绪。');
  process.exitCode = 1;
}
// 2026-11-12：fetch 的 keep-alive 连接会让进程多挂好几秒，体检是短命脚本，直接退
process.exit(process.exitCode || 0);
