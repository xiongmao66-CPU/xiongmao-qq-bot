// 鲲澜控制面板 · 本地服务（只监听 127.0.0.1）
// 职责：① 静态页面 ② 状态探测 ③ 启停外部进程 ④ 转发桥接控制台 API ⑤ 体检 / 日志
// 无第三方依赖，只用 Node 内置模块。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { spawn, execFile } from 'node:child_process';
import { paramsView, applyParams, PARAM_GROUPS } from './params-schema.mjs';
import { handleSetupRoute } from './setup-routes.mjs';
import { fetchLatestRelease, installLatest, readProjectVersion, checkNodeVersion, isNewerVersion, ensureLocalEmbedDeps } from './install-core.mjs';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE = path.resolve(ROOT, '..');
// 公开版不随仓携带 tools/node.exe：优先用仓库自带 Node，没有就用启动面板的这个 Node。
const NODE = fs.existsSync(path.join(BRIDGE, 'tools', 'node.exe')) ? path.join(BRIDGE, 'tools', 'node.exe') : process.execPath;

// 2026-11-13：交接用配置。面板可以单独拷走，路径写在这里，不用改代码。
// 文件不存在就用下面的默认值（和原来的硬编码完全一致，不影响现有安装）。
const PANEL_DEFAULTS = {
  snowlumaDir: 'C:/OneBot/gateway',
  qqExe: 'C:/OneBot/QQ.exe',
  panelPort: Number(process.env.PANEL_PORT || 3210),
  ttsStartScript: '',
  snowlumaWebuiPort: 5099,
  botQQ: ''
};
function loadPanelCfg() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'panel.config.json'), 'utf8').replace(/^\uFEFF/, ''));
    return {
      snowlumaDir: String(j.snowlumaDir || PANEL_DEFAULTS.snowlumaDir).replace(/\\\\/g, '/'),
      qqExe: String(j.qqExe || PANEL_DEFAULTS.qqExe).replace(/\\\\/g, '/'),
      panelPort: Number(j.panelPort || PANEL_DEFAULTS.panelPort) || PANEL_DEFAULTS.panelPort,
      ttsStartScript: String(j.ttsStartScript || PANEL_DEFAULTS.ttsStartScript).replace(/\\\\/g, '/'),
      snowlumaWebuiPort: Number(j.snowlumaWebuiPort || PANEL_DEFAULTS.snowlumaWebuiPort) || PANEL_DEFAULTS.snowlumaWebuiPort,
      botQQ: /^\d{5,15}$/.test(String(j.botQQ || '').trim()) ? String(j.botQQ).trim() : ''
    };
  } catch {
    return { ...PANEL_DEFAULTS };
  }
}
let PANEL_CFG = loadPanelCfg();
let SNOWLUMA_DIR = PANEL_CFG.snowlumaDir;
let QQ_EXE = PANEL_CFG.qqExe;
let SNOWLUMA_WEBUI_PORT = PANEL_CFG.snowlumaWebuiPort;
let BOT_QQ = PANEL_CFG.botQQ || '';
/** 向导保存 panel.config.json 后热更新（端口/PANEL_PORT 仍需重启面板才变）。 */
function reloadPanelConfig() {
  PANEL_CFG = loadPanelCfg();
  SNOWLUMA_DIR = PANEL_CFG.snowlumaDir;
  QQ_EXE = PANEL_CFG.qqExe;
  SNOWLUMA_WEBUI_PORT = PANEL_CFG.snowlumaWebuiPort;
  BOT_QQ = PANEL_CFG.botQQ || '';
  try { TTS_START_SCRIPT = String(PANEL_CFG.ttsStartScript || '').replace(/\\\\/g, '/'); } catch {}
  return PANEL_CFG;
}

/** 机器人自己的 QQ 号：用桥接配置里的 accessToken 去匹配 SnowLuma 的 onebot_<uin>.json。 */
function botUin() {
  // 用户手动选择的机器人 QQ 号优先（面板 / 首次向导可配置，存在 launcher/panel.config.json 的 botQQ）。
  if (BOT_QQ && /^\d{5,15}$/.test(BOT_QQ)) return BOT_QQ;
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(BRIDGE, 'config.json'), 'utf8'));
    const token = String(cfg.snowluma?.accessToken || '');
    const dir = path.join(SNOWLUMA_DIR, 'config');
    for (const f of fs.readdirSync(dir)) {
      const m = /^onebot_(\d+)\.json$/.exec(f);
      if (!m) continue;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        const nets = j?.networks || {};
        const tokens = [
          ...(nets.httpServers || []), ...(nets.wsServers || []), ...(nets.httpClients || []),
        ].map((x) => String(x?.accessToken || ''));
        if (token && tokens.includes(token)) return m[1];
      } catch {}
    }
  } catch {}
  return '';
}
/** 网关配置目录里的候选机器人 QQ 号（onebot_<uin>.json；附 token 匹配标记）。 */
function botQqOptions() {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(BRIDGE, 'config.json'), 'utf8').replace(/^\uFEFF/, '')); } catch {}
  const token = String(cfg.snowluma?.accessToken || '');
  const out = [];
  try {
    for (const f of fs.readdirSync(path.join(SNOWLUMA_DIR, 'config'))) {
      const m = /^onebot_(\d+)\.json$/.exec(f);
      if (!m) continue;
      let tokenMatches = false;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(SNOWLUMA_DIR, 'config', f), 'utf8'));
        const nets = j?.networks || {};
        const tokens = [...(nets.httpServers || []), ...(nets.wsServers || []), ...(nets.httpClients || [])].map((x) => String(x?.accessToken || ''));
        tokenMatches = !!token && tokens.includes(token);
      } catch {}
      out.push({ uin: m[1], tokenMatches });
    }
  } catch {}
  out.sort((a, b) => Number(b.tokenMatches) - Number(a.tokenMatches) || a.uin.localeCompare(b.uin));
  return out;
}

const PORT = PANEL_CFG.panelPort;

const LOGS = [
  { id: 'bridge', file: path.join(BRIDGE, 'state', 'bridge.log'), label: '连接、唤醒、发送、报错（最常用）' },
  { id: 'qq', file: path.join(BRIDGE, 'state', 'qq-activity.log'), label: '谁说了什么、发送成功没' },
  { id: 'tools', file: path.join(BRIDGE, 'state', 'tool-calls.jsonl'), label: '每轮调用了哪些工具' },
  { id: 'tokens', file: path.join(BRIDGE, 'state', 'token-usage.jsonl'), label: '每轮 token 账' },
  { id: 'dsh', file: 'C:/Users/Public/AppData/Roaming/DSH/manager.log', label: 'DSH 启动/崩溃/端口' },
  { id: 'snowluma', file: snowlumaLogTemplate(), label: 'OneBot 网关（连接记录）' },
];

// ── 防自动待机（SetThreadExecutionState 守护）────────────────────────────
// 原理：守护进程活着时调用 ES_CONTINUOUS|ES_SYSTEM_REQUIRED，系统就不会因空闲超时入睡。
// 挡不住的：手动点睡眠、合盖、Windows 更新强制重启；S3 待机期间任何程序都跑不了。
const AWAKE_PS1 = path.join(ROOT, 'awake-guard.ps1');
const AWAKE_STATUS = path.join(ROOT, '.awake-guard.status');
const AWAKE_PREF = path.join(ROOT, '.awake.json');

function awakePrefOn() {
  try { return JSON.parse(fs.readFileSync(AWAKE_PREF, 'utf8')).on === true; } catch { return false; }
}
function saveAwakePref(on) {
  try { fs.writeFileSync(AWAKE_PREF, JSON.stringify({ on: !!on }, null, 1) + '\n'); } catch {}
}
/** 守护 30 秒写一次心跳；超过 90 秒没更新、或 PID 已经不在，就当没在管事。 */
function awakeStatus() {
  let st;
  try {
    st = JSON.parse(fs.readFileSync(AWAKE_STATUS, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return { on: false, pid: 0, state: 0, ageMs: -1 };
  }
  const pid = Number(st.pid) || 0;
  const age = Date.now() - Number(st.ts || 0);
  let alive = false;
  if (pid > 0) {
    try { process.kill(pid, 0); alive = true; } catch { alive = false; }
  }
  const on = st.ok === true && alive && age >= 0 && age < 90000;
  return { on, pid: alive ? pid : 0, state: Number(st.state) || 0, ageMs: age };
}
/**
 * 启停守护。停止**只按状态文件里的 PID** 精确杀，且先核对那根进程的命令行确实是我们的脚本
 * ——按名字/命令行模糊匹配会误杀"正在执行这条命令的 powershell 自己"（这个坑踩过一次）。
 */
function psAwake(action, pid) {
  return new Promise((resolve) => {
    const startCmd = `Start-Process powershell.exe -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File','${AWAKE_PS1}' -WindowStyle Hidden`;
    const killCmd = pid
      ? `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}"; if ($p -and $p.CommandLine -like "*awake-guard.ps1*") { Stop-Process -Id ${Number(pid)} -Force }`
      : 'exit 0';
    const cmd = action === 'start' ? startCmd : killCmd;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd],
      { windowsHide: true, timeout: 15000 },
      (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

/** 保证只有一个守护：已经在管事了就不重复起（守护是独立进程，重开面板不会自动带走它）。 */
async function ensureAwake() {
  const cur = awakeStatus();
  if (cur.on) return cur;
  await psAwake('start');
  await new Promise((res) => setTimeout(res, 1800));
  return awakeStatus();
}

// ── 虚拟小屋（3D 房间 + 2D 立绘，来自 feiyu-room-template，MIT）─────────────
// 页面：/room/ 静态；状态：data/home/state.json 落盘（刷新不重置）。
const ROOM_DIR = path.join(BRIDGE, 'public', 'room');
const ROOM_STATE_FILE = path.join(BRIDGE, 'data', 'home', 'state.json');
const ROOM_MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.webm': 'video/webm', '.mp4': 'video/mp4', '.wav': 'audio/wav', '.glb': 'model/gltf-binary',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml'
};

let homeStateMod = null;
async function homeMod() {
  if (!homeStateMod) homeStateMod = await import(pathToFileURL(path.join(BRIDGE, 'src', 'home-state.js')).href);
  return homeStateMod;
}

// 记忆模块（遗忘曲线/约定到期）：只有打开「识海」那页才 import，不拖慢面板启动
let memGraphMod = null;
let memGraphFailedAt = 0;
async function ensureMemGraph() {
  if (memGraphMod) return memGraphMod;
  // 2026-11-12：失败后别永久放弃——桥接重启/文件刚写好时第一次 import 可能失败，
  // 隔 60 秒再试，否则面板的牢固度/到期会一直空着直到重启面板。
  if (memGraphFailedAt && Date.now() - memGraphFailedAt < 60000) return null;
  try {
    memGraphMod = await import(pathToFileURL(path.join(BRIDGE, 'src', 'memory-graph.js')).href);
    memGraphFailedAt = 0;
  } catch (e) {
    memGraphFailedAt = Date.now();
    console.log('[数据] 记忆模块加载失败（60 秒后重试）：', e?.message ?? e);
    memGraphMod = null;
  }
  return memGraphMod;
}

let roomStateMod = null;
const ROOM_FILE = path.join(BRIDGE, 'data', 'home', 'room.json');
const GARDEN_FILE = path.join(BRIDGE, 'data', 'home', 'garden.json');
let gardenStateMod = null;
async function gardenMod() {
  if (!gardenStateMod) gardenStateMod = await import(pathToFileURL(path.join(BRIDGE, 'src', 'garden-store.js')).href);
  return gardenStateMod;
}
async function roomViewSafe(now = Date.now()) {
  try {
    if (!roomStateMod) roomStateMod = await import(pathToFileURL(path.join(BRIDGE, 'src', 'room-state.js')).href);
    const st = roomStateMod.loadRoomState(ROOM_FILE, now);
    return roomStateMod.roomView(st, now);
  } catch {
    return null;
  }
}

/** 静态文件：只允许 room 目录内，basename 之外一律按相对路径拼接后做前缀校验。 */
function serveRoomFile(res, relPath) {
  const clean = decodeURIComponent(String(relPath || '')).replace(/\\/g, '/');
  if (clean.includes('..')) return json(res, 400, { ok: false });
  const file = path.join(ROOM_DIR, clean);
  if (!file.startsWith(ROOM_DIR + path.sep) && file !== ROOM_DIR) return json(res, 403, { ok: false });
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return json(res, 404, { ok: false, error: 'not found' });
  const type = ROOM_MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache', 'content-length': fs.statSync(file).size });
  return fs.createReadStream(file).pipe(res);
}

// ── 房间私聊：走 DSH 真实会话（同一个角色卡/记忆）────────────────────────
// 一个常驻会话，串行处理；每句话开一条 WS 订阅 session/follow，等 turn/end 取回复。
// 2026-11-12：回复同时投到 QQ 私聊（bridgeApi send-message），所以她"在 QQ 里也能回"。
/**
 * 合并模式（2026-11-12）：网页私聊不再开独立会话，而是把话**注入 QQ 私聊那条会话**，
 * 让她在同一个上下文里回——网页里说的、QQ 里说的，是同一段记忆。
 * 做法：POST /api/console/notify-ai 唤醒 QQ 会话，再去 tool-calls.jsonl 里捞她这次
 * 用 qq_send_message 发出去的原话（那条同时已经发到 QQ 了）。
 * 关掉用 config.json → room.chatMergePrivate = false（退回独立会话 + 转投）。
 */
function roomChatMergedEnabled() {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(BRIDGE, 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
    return c?.room?.chatMergePrivate !== false;
  } catch { return true; }
}

async function roomChatViaQQ(text) {
  const key = 'private:' + cfgOwnerQQ();
  const file = TOOL_CALLS_FILE;
  let startSize = 0;
  try { startSize = fs.statSync(file).size; } catch {}
  const startedAt = Date.now();
  const message = [
    '【他在小屋网页里跟你说话，不是群聊、也不是后台任务】',
    '他刚在小屋的网页私聊里说：「' + text + '」',
    '请当成他就坐在你面前，正常回他；当前是二代模式，你的文本不会自动发出去，',
    '要用 qq_send_message 发到 ' + key + '（一两句就行，别复述这条说明）。',
  ].join('\n');
  const r = await fetch(bridgeBase() + '/api/console/notify-ai', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-console-token': readToken() },
    body: JSON.stringify({ key, message }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + r.status));

  const seen = new Set();
  const collected = [];
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    await new Promise((res) => setTimeout(res, 1200));
    let chunk = '';
    try {
      const size = fs.statSync(file).size;
      const from = size < startSize ? 0 : startSize;
      const len = size - from;
      if (len > 0) {
        const fd = fs.openSync(file, 'r');
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, from);
        fs.closeSync(fd);
        chunk = buf.toString('utf8');
      }
    } catch {}
    if (!chunk) continue;
    for (const line of chunk.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (e.type !== 'call' || e.key !== key) continue;
      if (!/qq_send_message|qq_reply|qq_send_burst/.test(String(e.tool || ''))) continue;
      const t = Date.parse(e.time) || 0;
      if (t && t < startedAt - 5000) continue;
      let args; try { args = JSON.parse(e.args); } catch { continue; }
      const raw = args?.messages ?? args?.message;
      const arr = Array.isArray(raw) ? raw : (typeof raw === 'string' ? [raw] : []);
      for (const m of arr) {
        const s = String(m ?? '').trim();
        if (!s || seen.has(s)) continue;
        seen.add(s);
        collected.push(s);
      }
    }
    if (collected.length) break;
  }
  if (!collected.length) throw new Error('她 90 秒内没在 QQ 里回出来');
  return collected.join('\n');
}

function cfgOwnerQQ() {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(BRIDGE, 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
    return String(c?.ownerQQ || '1000000002');
  } catch { return '1000000002'; }
}
let roomChatClient = null;
let roomChatSessionId = '';
let roomChatBusy = false;

async function roomChatClientReady() {
  const dc = await import(pathToFileURL(path.join(BRIDGE, 'src', 'dsh-client.js')).href);
  const cfgRaw = (() => {
    try { return JSON.parse(fs.readFileSync(path.join(BRIDGE, 'config.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; }
  })();
  const baseUrl = String(cfgRaw?.dsh?.baseUrl || 'http://127.0.0.1:61590');
  if (!roomChatClient) roomChatClient = new dc.NodeApiClient(baseUrl, undefined, {});
  await roomChatClient.ensureAuth();
  if (!roomChatSessionId) {
    const created = dc.unwrap(await roomChatClient.sessions.create({
      cwd: path.join(BRIDGE, 'data', 'home'),
      agentPreset: 'qq-chat-v2',
    }), 'session.create(room)');
    roomChatSessionId = created.sessionId;
    try {
      await roomChatClient.sessions.selectModel({
        sessionId: roomChatSessionId,
        provider: String(cfgRaw?.dsh?.provider || 'deepseek-account'),
        model: String(cfgRaw?.dsh?.model || 'deepseek-flash'),
        reasoningEffort: 'high',
      });
    } catch {}
  }
  return { dc, baseUrl };
}

async function roomChatReply(text) {
  const { dc, baseUrl } = await roomChatClientReady();
  const api = roomChatClient;
  // DSH 的事件流在 /api/remote.mux（不是 /ws），协议随 http→ws
  const muxUrl = new URL('/api/remote.mux', baseUrl);
  muxUrl.protocol = muxUrl.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = muxUrl.toString();
  const prompt = [
    '【网页私聊】他现在是在小屋的网页里跟你说话，不是 QQ。',
    '规则：① 绝对不要调用任何 qq_ 开头的工具（qq_send_message / qq_reply / qq_post_zone 都不许），',
    '也不要把话发到 QQ；② 正常以你的口吻回他，一两句就行；③ 不要解释这些规则。',
    '',
    '他：' + text,
  ].join('\n');
  return await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, v) => { if (settled) return; settled = true; clearTimeout(timer); try { socket.close(); } catch {} fn(v); };
    let socket;
    try { socket = new WebSocket(wsUrl, { headers: { cookie: api.cookie } }); } catch (e) { return reject(e); }
    const streamId = crypto.randomUUID();
    let reply = '';
    const timer = setTimeout(() => finish(reject, new Error('她没在 90 秒内回完')), 90000);
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({
        type: 'open', streamId, endpoint: 'session/follow',
        payload: { args: { request: { address: { kind: 'session', sessionId: roomChatSessionId } } } },
      }));
      setTimeout(() => {
        api.sessions.prompt({ sessionId: roomChatSessionId, mode: 'queue', content: [{ type: 'text', text: prompt }] }).catch(() => {});
      }, 600);
    });
    socket.addEventListener('message', (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.streamId !== streamId || m.type !== 'item') return;
      const e = m.value?.type === 'event' ? m.value.event : null;
      if (!e) return;
      if (e.type === 'assistant/message') {
        for (const b of e.data?.message?.content ?? []) if (b?.type === 'text' && typeof b.text === 'string') reply += b.text;
      }
      if (e.type === 'turn/end') finish(resolve, reply.trim() || '（她这次没说话）');
    });
    socket.addEventListener('error', () => finish(reject, new Error('连不上 DSH 事件流')));
  });
}

// ── 私聊联动：她正在 QQ 里跟他说话时，屋里的小鱼也在"打电话"状态 ──────────
// 数据源是桥接的 token 账本（每条带 key + 毫秒时间戳），比解析活动日志靠谱。
const TOKEN_LEDGER_FILE = path.join(BRIDGE, 'state', 'token-usage.jsonl');
function privateChatActiveMs(windowMs = 120000) {
  let text = '';
  try { text = fs.readFileSync(TOKEN_LEDGER_FILE, 'utf8'); } catch { return 0; }
  const lines = text.split(/\r?\n/).filter(Boolean).slice(-400);
  let last = 0;
  const now = Date.now();
  for (const line of lines) {
    try {
      const e = JSON.parse(line);
      if (String(e.key || '') !== 'private:' + '1000000002') continue;
      const t = Number(e.t) || 0;
      if (t > last) last = t;
    } catch {}
  }
  return last && now - last < windowMs ? last : 0;
}

// ── 星露谷联动：她最近有没有在玩那个游戏 ─────────────────────────────────
// 桥接每调一次工具都会写 state/tool-calls.jsonl；看最近有没有 mcp__junimo__ 的调用。
// 有 → 房间那边让她自动往屋后入口走（"要玩游戏的时候自动往那个入口走"）。
const TOOL_CALLS_FILE = path.join(BRIDGE, 'state', 'tool-calls.jsonl');
const STARDEW_WINDOW_MS = 10 * 60 * 1000;
function stardewActiveMs() {
  let text = '';
  try { text = fs.readFileSync(TOOL_CALLS_FILE, 'utf8'); } catch { return 0; }
  const lines = text.split(/\r?\n/).filter(Boolean).slice(-400);
  let last = 0;
  for (const line of lines) {
    try {
      const e = JSON.parse(line);
      if (e?.type !== 'call') continue;
      if (!String(e.tool || '').startsWith('mcp__junimo__')) continue;
      const t = Date.parse(e.time) || 0;
      if (t > last) last = t;
    } catch {}
  }
  return last && Date.now() - last < STARDEW_WINDOW_MS ? last : 0;
}

// ── 机器人数据（只读查看）：关系 / 识海 / 日记 / 图库 / 知识 ───────────────
// 面板只读，不写任何数据；路径都落在桥接的 data 目录下。
const DATA_DIR = path.join(BRIDGE, 'data');
const GALLERY_DIR = path.join(DATA_DIR, '图库');

function readJsonFile(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function readJsonlFile(file) {
  try {
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    }).filter(Boolean);
  } catch { return []; }
}
function unixToText(v) {
  const n = Number(v);
  if (!(n > 0)) return '';
  // 各处的时戳单位不统一：关系用毫秒，识海/知识用秒。按量级判断，别写死。
  const ms = n > 1e12 ? n : n * 1000;
  return new Date(ms).toLocaleString('zh-CN', { hour12: false });
}

/** 关系：data/关系/relations.json（机器人读的原文件，不是 .md 视图）。 */
function dataRelations() {
  const d = readJsonFile(path.join(DATA_DIR, '关系', 'relations.json')) || { people: {} };
  const NAMES = { owner: '熊猫（主人）', group: '群友' };
  const people = Object.entries(d.people || {}).map(([key, v]) => ({
    key,
    name: NAMES[key] || key,
    stage: v.stage || '',
    closeness: Number(v.closeness) || 0,
    possessiveness: Number(v.possessiveness) || 0,
    trust: Number(v.trust) || 0,
    note: v.note || '',
    lastSeen: unixToText(v.lastSeen),
    updatedAt: unixToText(v.updatedAt)
  }));
  return { updatedAt: unixToText(d.updatedAt), people };
}

/** 识海：data/记忆/mind_graph.json，节点 + 边，按分级/权重排序。 */
function dataMemory() {
  const g = readJsonFile(path.join(DATA_DIR, '记忆', 'mind_graph.json')) || { nodes: [], edges: [] };
  const edges = Array.isArray(g.edges) ? g.edges : [];
  const degree = new Map();
  for (const e of edges) {
    if (!Array.isArray(e)) continue;
    degree.set(e[0], (degree.get(e[0]) || 0) + 1);
    degree.set(e[1], (degree.get(e[1]) || 0) + 1);
  }
  const ORDER = { core: 0, important: 1, normal: 2 };
  const KIND = { trait: '性格/喜好', fact: '事实', event: '经历', pending: '约定', note: '其它' };
  const stats = { total: 0, edges: edges.length, core: 0, important: 0, normal: 0, candidate: 0, superseded: 0, invalidated: 0, frozen: 0, pending: 0, due: 0 };
  const today = new Date().toLocaleDateString('sv-SE');
  const nodes = (Array.isArray(g.nodes) ? g.nodes : []).map((n) => {
    const level = n.level || 'normal';
    const status = n.status || 'active';
    stats.total += 1;
    if (stats[level] !== undefined) stats[level] += 1;
    if (stats[status] !== undefined) stats[status] += 1;
    // 2026-11-12：把遗忘曲线（牢固度/冻结）和账本分类、约定到期一起带到面板
    let strength = null;
    try { strength = memGraphMod?.strengthOf ? memGraphMod.strengthOf(n) : null; } catch { strength = null; }
    const kind = n.kind && KIND[n.kind] ? n.kind : 'note';
    if (kind === 'pending') stats.pending += 1;
    let dueLabel = '';
    if (kind === 'pending' && n.dueAt) {
      const due = String(n.dueAt).slice(0, 10);
      const diff = Math.round((Date.parse(today) - Date.parse(due)) / 86400000);
      if (Number.isFinite(diff)) {
        if (diff > 0) dueLabel = `逾期 ${diff} 天`;
        else if (diff === 0) dueLabel = '今天到期';
        else dueLabel = `${-diff} 天后`;
        if (n.dueRemindedFor && n.dueRemindedFor >= due) dueLabel += '（已提醒）';
        if (diff >= 0) stats.due += 1;
      }
    }
    if (strength?.frozen) stats.frozen += 1;
    return {
      id: n.id,
      text: n.text || '',
      level,
      status,
      supersedes: n.supersedes || '',
      supersededBy: n.supersededBy || '',
      tags: Array.isArray(n.tags) ? n.tags : [],
      source: n.source || '',
      weight: Number(n.weight) || 0,
      hits: Number(n.hits) || 0,
      degree: degree.get(n.id) || 0,
      kind,
      kindLabel: KIND[kind],
      dueAt: n.dueAt ? String(n.dueAt).slice(0, 10) : '',
      dueLabel,
      retrievability: strength && Number.isFinite(strength.R) ? Number(strength.R.toFixed(3)) : null,
      frozen: !!strength?.frozen,
      updated: unixToText(n.updated)
    };
  }).sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1)
    || (ORDER[a.level] ?? 3) - (ORDER[b.level] ?? 3)
    || b.weight - a.weight);
  // 到期/逾期的约定单独拎出来，面板上置顶显示
  let due = [];
  try { due = memGraphMod?.duePromises ? memGraphMod.duePromises() : []; } catch { due = []; }
  return { stats, nodes, due };
}

/** 日记：data/日记/日记.jsonl，新的在前。 */
function dataDiary() {
  const items = readJsonlFile(path.join(DATA_DIR, '日记', '日记.jsonl')).map((r) => ({
    time: r['时间'] || '',
    title: r['标题'] || '',
    mood: r['心情'] || '',
    text: r['内容'] || '',
    tags: Array.isArray(r['标签']) ? r['标签'] : []
  })).sort((a, b) => String(b.time).localeCompare(String(a.time)));
  return { total: items.length, items };
}

/** 图库：data/图库/图库.jsonl + 同目录图片（走 /api/image 读）。 */
function dataGallery() {
  const items = readJsonlFile(path.join(GALLERY_DIR, '图库.jsonl')).map((r) => {
    const file = path.basename(String(r['文件'] || ''));
    return {
      time: r['时间'] || '',
      file,
      reason: r['理由'] || '',
      source: r['来源'] || '',
      bytes: Number(r['字节']) || 0,
      exists: !!file && fs.existsSync(path.join(GALLERY_DIR, file)),
      url: file ? '/api/image?f=' + encodeURIComponent(file) : ''
    };
  }).sort((a, b) => String(b.time).localeCompare(String(a.time)));
  return { total: items.length, items };
}

// 2026-12-16：知识库并入识海（kind=knowledge）。读 mind_graph 里的知识节点；若旧 knowledge.jsonl 还有历史数据也一起读（按 id 去重）。
function dataKnowledge() {
  const out = [];
  try {
    const g = readJsonFile(path.join(DATA_DIR, '记忆', 'mind_graph.json')) || {};
    for (const n of (g.nodes || [])) {
      if (!n || n.kind !== 'knowledge') continue;
      if (n.status === 'invalidated' || n.status === 'superseded') continue;
      const created = unixToText(n.created);
      out.push({ id: n.id || '', title: '', text: n.text || '', source: n.source || '', url: n.url || '', tags: Array.isArray(n.tags) ? n.tags : [], created });
    }
  } catch {}
  try {
    const legacy = readJsonlFile(path.join(DATA_DIR, '知识', 'knowledge.jsonl'));
    const seen = new Set(out.map((x) => x.id));
    for (const r of legacy) {
      if (seen.has(r.id)) continue;
      out.push({
        id: r.id || '',
        title: r.title || '',
        text: r.text || '',
        source: r.source || '',
        url: r.url || '',
        tags: Array.isArray(r.tags) ? r.tags : [],
        created: unixToText(r.time ?? r.created)
      });
    }
  } catch {}
  out.sort((a, b) => String(b.created).localeCompare(String(a.created)));
  return { total: out.length, items: out };
}

function panelData(id) {
  if (id === 'relations') return dataRelations();
  if (id === 'memory') return dataMemory();
  if (id === 'diary') return dataDiary();
  if (id === 'gallery') return dataGallery();
  if (id === 'knowledge') return dataKnowledge();
  return null;
}

// ── 实时同步：每类数据的「指纹」 ─────────────────────────────────────
// 文件 mtime+size 一变指纹就变，页面据此只重读变了的那个，别整包重刷。
// gallery 连目录一起看：新图入库时 jsonl 会变，但换图不动 jsonl 也能发现。
const DATA_FILES = {
  relations: [path.join(DATA_DIR, '关系', 'relations.json')],
  memory: [path.join(DATA_DIR, '记忆', 'mind_graph.json')],
  diary: [path.join(DATA_DIR, '日记', '日记.jsonl')],
  gallery: [path.join(GALLERY_DIR, '图库.jsonl'), GALLERY_DIR],
  knowledge: [path.join(DATA_DIR, '知识', 'knowledge.jsonl'), path.join(DATA_DIR, '记忆', 'mind_graph.json')]
};
function dataFingerprint(kind) {
  const parts = [];
  for (const f of DATA_FILES[kind] || []) {
    try {
      const st = fs.statSync(f);
      parts.push(`${Math.trunc(st.mtimeMs)}-${st.size}`);
    } catch { parts.push('0-0'); }
  }
  return parts.join('|');
}
function dataFingerprints() {
  const v = {};
  for (const kind of Object.keys(DATA_FILES)) v[kind] = dataFingerprint(kind);
  return v;
}
/** 指纹没变就直接回缓存，别每次解析 json。 */
const panelDataCache = new Map();
// 2026-11-13：/api/state 的短时缓存（面板轮询很密，重复计算纯属浪费）
const PANEL_STATE_TTL = 2500;   // 2026-11-13：1.2s → 2.5s（前端 5s 轮询，没必要算这么勤）
const panelStateCache = { t: 0, data: null };
// 2026-11-13：index.html 的内存缓存（mtime/size 变化即失效）
const INDEX_CACHE = { data: null, mtime: 0, size: 0, gzip: null };   // gzip = 压缩后的同一份（2026-11-13）

// ── 局域网访问 + 账号密码（2026-11-12）────────────────────────────────────
// 面板现在监听 0.0.0.0（手机能进），但**非本机请求一律先过 Basic 认证**，
// 否则同一 Wi-Fi 下任何设备打开 http://ip:3210/ 都能拿到 panel_token、起停服务。
// 本机（127.0.0.1 / ::1）不受影响，面板窗口照旧直接可用。
// 密码只存 scrypt 哈希（`.room-auth.json`，ACL 收紧），源码里没有明文。
const ROOM_AUTH_FILE = path.join(ROOT, '.room-auth.json');
function loadAuth() {
  try {
    const j = JSON.parse(fs.readFileSync(ROOM_AUTH_FILE, 'utf8').replace(/^\uFEFF/, ''));
    if (j && j.user && j.salt && j.hash) return j;
  } catch {}
  return null;
}
function isLoopback(req) {
  const a = String(req.socket?.remoteAddress || '');
  return a === '::1' || a === '::ffff:127.0.0.1' || a.startsWith('127.');
}
function checkBasicAuth(req) {
  const auth = loadAuth();
  if (!auth) return false;
  const hdr = String(req.headers.authorization || '');
  if (!hdr.startsWith('Basic ')) return false;
  let decoded = '';
  try { decoded = Buffer.from(hdr.slice(6), 'base64').toString('utf8'); } catch { return false; }
  const idx = decoded.indexOf(':');
  if (idx < 0) return false;
  if (decoded.slice(0, idx) !== auth.user) return false;
  try {
    const got = crypto.scryptSync(decoded.slice(idx + 1), auth.salt, 64);
    const want = Buffer.from(String(auth.hash), 'hex');
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  } catch { return false; }
}

// 面板内置安装/更新的运行状态（单飞：同时只允许一次安装）
const installState = { running: false, log: [], last: null };
let releaseInfoCache = { at: 0, data: null };

// 2026-11-13：记录最近一次请求时刻（空闲回收用），声明必须在 json 之前
let panelLastReqAt = Date.now();
const json = (res, code, body) => {
  panelLastReqAt = Date.now();
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

function ps(script, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8; ' + script],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || err?.message || '') }));
  });
}

const PROBE_CACHE = new Map();
function probePort(port, host = '127.0.0.1', timeoutMs = 400, fresh = false) {
  // 2026-11-18：1.5 秒内同一端口的重复探测直接复用结果（页面每 5 秒拉一次状态，5 个端口 × 多调用方）
  // 2026-12-26：等启动的轮询必须传 fresh=true，否则 500ms 一轮的探测会被 1.5s 缓存吞掉，白等。
  const key = `${host}:${port}`;
  const hit = PROBE_CACHE.get(key);
  if (!fresh && hit && Date.now() - hit.t < 1500) return Promise.resolve(hit.v);
  return new Promise((resolve) => {
    const sock = net.connect({ port, host });
    const done = (v) => {
      try { sock.destroy(); } catch {}
      if (!fresh) PROBE_CACHE.set(key, { t: Date.now(), v });
      resolve(v);
    };
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => done(true));
    sock.once('timeout', () => done(false));
    sock.once('error', () => done(false));
  });
}

/** 等端口可连的通用轮询（fresh 探测绕过缓存；cancelled 返回 true 时提前结束）。 */
async function waitPortOpen(port, ms, step = 250, cancelled = null) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cancelled && cancelled()) return false;
    if (await probePort(port, '127.0.0.1', 400, true)) return true;
    await new Promise((r) => setTimeout(r, step));
  }
  return false;
}

const CFG_CACHE = { mtime: -1, data: null };
/** config.json 带 mtime 缓存：状态轮询每 5 秒会读好几次，避免重复解析。 */
function readConfigCached() {
  const p = path.join(BRIDGE, 'config.json');
  try {
    const st = fs.statSync(p);
    if (CFG_CACHE.data && st.mtimeMs === CFG_CACHE.mtime) return CFG_CACHE.data;
    CFG_CACHE.data = JSON.parse(fs.readFileSync(p, 'utf8'));
    CFG_CACHE.mtime = st.mtimeMs;
    return CFG_CACHE.data;
  } catch {
    return CFG_CACHE.data || {};
  }
}

/** 轻量数 QQ 进程：tasklist 比每次起一个 PowerShell 便宜得多（PowerShell 单次峰值 ~70MB）。 */
function qqProcessCount() {
  return new Promise((resolve) => {
    execFile('tasklist.exe', ['/FI', 'IMAGENAME eq QQ.exe', '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
        if (err) return resolve(-1);
        const n = String(stdout || '').split(/\r?\n/).filter((l) => /"QQ\.exe"/i.test(l)).length;
        resolve(n);
      });
  });
}

function readToken() {
  try { return fs.readFileSync(path.join(BRIDGE, 'state', 'console-token'), 'utf8').trim(); } catch { return ''; }
}

function bridgeBase() {
  try {
    const cfg = readConfigCached();
    return `http://127.0.0.1:${Number(cfg.consolePort) || 3100}`;
  } catch { return 'http://127.0.0.1:3100'; }
}

function dshBase() {
  try {
    const cfg = readConfigCached();
    return String(cfg.dsh?.baseUrl || 'http://127.0.0.1:61590');
  } catch { return 'http://127.0.0.1:61590'; }
}

/** 会话仓库所在的 DSH_HOME：config.dsh.home → 环境变量 → ~/.dsh。 */
function dshHome() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(BRIDGE, 'config.json'), 'utf8'));
    if (cfg.dsh?.home) return String(cfg.dsh.home);
  } catch {}
  return process.env.DSH_HOME || path.join(process.env.USERPROFILE || 'C:/Users/Public', '.dsh');
}

// ── 面板内置的运维核对任务（2026-11-18：把散落的命令收进面板）────────────
// 每个任务都是子进程；面板只保留最近一次的结果，供页面轮询展示。
const JOBS = new Map();
let lastJob = null;
let lastMcpTools = 0;
function runJob(name, args, cwd = BRIDGE) {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const job = { id, name, status: 'running', startedAt: Date.now(), endedAt: null, code: null, output: '' };
  JOBS.set(id, job);
  lastJob = job;
  try {
    execFile(NODE, args, { cwd, timeout: 20 * 60 * 1000, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      job.output = String(stdout || '') + (stderr ? '\n[stderr]\n' + String(stderr) : '');
      job.code = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
      job.status = job.code === 0 ? 'ok' : 'fail';
      job.endedAt = Date.now();
      if (name === 'MCP 检查') {
        const m = /合计 (\d+) 个工具/.exec(job.output);
        if (m) lastMcpTools = Number(m[1]);
      }
      STATS_CACHE.t = 0;   // 任务结束立刻失效快照缓存，页面下一轮就能看到新数字
    });
  } catch (e) {
    job.status = 'fail';
    job.code = -1;
    job.output = '启动失败：' + (e?.message ?? e);
    job.endedAt = Date.now();
  }
  return job;
}

const STATS_CACHE = { t: 0, data: null };
/** 状态快照（会话/工作区/磁盘/日志错误/备份日/MCP 工具数），30 秒缓存。 */
async function quickStats() {
  if (Date.now() - STATS_CACHE.t < 60000 && STATS_CACHE.data) return STATS_CACHE.data;
  const HOME = dshHome();
  const data = {
    sessions: { total: 0, bot: 0, ungrouped: 0 },
    workspaces: 0,
    disk: { c: 0, d: 0 },
    logErrors24h: 0,
    backupDay: '',
    mcpTools: 0,
    home: HOME,
  };
  const countSessions = (dir) => {
    try {
      return fs.readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name.startsWith('session-')).length;
    } catch { return 0; }
  };
  try {
    const j = JSON.parse(fs.readFileSync(path.join(HOME, 'storages', 'workspace.json'), 'utf8'));
    data.workspaces = (j.global?.workspaceIds || []).length;
    const known = new Set();
    for (const w of Object.values(j.tables?.workspaces || {})) for (const s of w.sessionIds || []) known.add(s);
    const root = path.join(HOME, 'sessions');
    for (const e of fs.readdirSync(root, { withFileTypes: true })) {
      if (e.isDirectory()) data.sessions.total += countSessions(path.join(root, e.name));
    }
    const botDir = path.join(root, '--D-qq-bridge-state-agents--');
    data.sessions.bot = countSessions(botDir);
    try {
      data.sessions.ungrouped = fs.readdirSync(botDir, { withFileTypes: true })
        .filter((x) => x.isDirectory() && x.name.startsWith('session-') && !known.has(x.name)).length;
    } catch {}
  } catch {}
  try {
    const b = JSON.parse(fs.readFileSync(path.join(BRIDGE, 'state', 'backup-last.json'), 'utf8'));
    data.backupDay = String(b.day || '');
  } catch {}
  try { const a = fs.statfsSync('C:\\'); data.disk.c = Math.round((a.bfree * a.bsize) / 1024 ** 3); } catch {}
  try { const a = fs.statfsSync('C:\\'); data.disk.d = Math.round((a.bfree * a.bsize) / 1024 ** 3); } catch {}
  try {
    const lines = fs.readFileSync(path.join(BRIDGE, 'state', 'bridge.log'), 'utf8').split(/\r?\n/).slice(-3000);
    data.logErrors24h = lines.filter((l) => /❌|失败|错误|异常|ECONN/.test(l) && !/静默|忽略/.test(l)).length;
  } catch {}
  if (lastJob && lastJob.name === 'MCP 检查') {
    const m = /合计 (\d+) 个工具/.exec(lastJob.output || '');
    if (m) lastMcpTools = Number(m[1]);
  }
  data.mcpTools = lastMcpTools;
  STATS_CACHE.t = Date.now();
  STATS_CACHE.data = data;
  return data;
}

/** SnowLuma 的 OneBot HTTP/WS 端口：以桥接 config 为准（默认 3010/3011，不是 3000/3001）。 */
function snowlumaPorts() {
  const out = { http: 3010, ws: 3011 };
  try {
    const cfg = readConfigCached();
    const h = Number(new URL(String(cfg.snowluma?.httpUrl || '')).port);
    const w = Number(new URL(String(cfg.snowluma?.wsUrl || '')).port);
    if (h) out.http = h;
    if (w) out.ws = w;
  } catch {}
  return out;
}

async function bridgeApi(method, p, body) {
  const token = readToken();
  const res = await fetch(bridgeBase() + p, {
    method,
    headers: { 'x-console-token': token, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  return { ok: res.ok, status: res.status, data };
}

// 一次 PowerShell 拿全部进程快照（原来要起 3 个 powershell，每次 1~2 秒，面板因此很慢）
let procCache = { t: 0, data: null };
async function procSnapshot(force = false) {
  const now = Date.now();
  // 2026-11-13：1.5s → 6s。进程数不需要秒级精度，而 Get-CimInstance 是最贵的一次调用。
  // 2026-11-13：6s → 12s。Get-CimInstance 是面板最贵的一次调用（要起一个 PowerShell 进程）。
  if (!force && procCache.data && now - procCache.t < 30000) return procCache.data;
  // 2026-11-13：原来用 Get-CimInstance Win32_Process 枚举全表（每次一个 ~40MB 的 PowerShell 进程），
  // 现在是面板最重的一次调用。改成只数 QQ 进程（Get-Process 很轻），
  // bridge / snowluma 的存活由端口探测决定，进程数用端口推出来即可。
  const [qqCount, bridgePort, slHttp, slWs] = await Promise.all([
    qqProcessCount().then((n) => (n >= 0 ? n : ps("@(Get-Process QQ -ErrorAction SilentlyContinue).Count", 8000).then((r) => Number(String(r.out || '').trim()) || 0).catch(() => 0))), 
    probePort(Number(new URL(bridgeBase()).port)),
    probePort(snowlumaPorts().http),
    probePort(snowlumaPorts().ws),
  ]);
  const data = {
    qq: qqCount,
    bridge: bridgePort ? 1 : 0,          // 端口在 = 桥接进程在（数量对展示无意义）
    snowluma: slHttp || slWs ? 1 : 0,
  };
  procCache = { t: now, data };
  return data;
}

function summarizeKills(raw) {
  const lines = String(raw || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  return lines.filter((x) => /^killed/.test(x)).length;
}

function killByPattern(pattern) {
  const esc = pattern.replace(/'/g, "''");
  // 必须限定 Name='node.exe'：否则这条 PowerShell 自己的命令行里也含 pattern，
  // Where-Object 会把执行它的 powershell/niu 一起匹配上并杀掉（实测会让面板服务整个消失）。
  return ps(`Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*${esc}*' -and $_.CommandLine -notlike '*mcp-*' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; "killed $($_.ProcessId)" } catch { "skip $($_.ProcessId)" } }`, 15000);
}

// 停桥接：node(bridge.js) + 守护它的 cmd /c start.bat 一起收掉。
// 只杀 node 不行——start.bat 是守护循环，5 秒后会把桥接重新拉起来（实测会“停不掉”）。
function stopBridge() {
  const script = [
    "$pids = @()",
    "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*bridge.js*' -and $_.CommandLine -notlike '*mcp-*' } | ForEach-Object { $pids += $_.ProcessId }",
    "Get-CimInstance Win32_Process -Filter \"Name='cmd.exe'\" | Where-Object { $_.CommandLine -like '*start.bat*' } | ForEach-Object { $pids += $_.ProcessId }",
    "$pids | Sort-Object -Unique | ForEach-Object { try { Stop-Process -Id $_ -Force -ErrorAction Stop; \"killed $_\" } catch { \"skip $_\" } }",
  ].join(';\n');
  return ps(script, 15000);
}

// ── kl 环境（机器人专用 DSH，0.2.2-rc.3，端口 61591）──────────────
// 2026-11-17 迁移：机器人从 web 环境搬到 kl 环境（磁盘 −1.46GB，启动 12.1s → 7.7s）。
// 迁移的代价是「机器人自己的 DSH 不再是用户随手打开的那个」：面板不接管的话，
// 机器重启后 QQ / SnowLuma / 桥接都起来了，唯独机器人离线，症状就是「她不回我」。
// 端口以 config.json 的 dsh.baseUrl 为准（唯一真相）：机器人跑在哪个实例上，
// 面板的「启动 / 停止 / 守护」就盯哪个端口，不会各说各话。
const KL_PORT = (() => {
  const env = Number(process.env.DSH_KL_PORT);
  if (env) return env;
  try {
    const c = JSON.parse(fs.readFileSync(path.join(BRIDGE, 'config.json'), 'utf8'));
    const n = Number(new URL(String(c?.dsh?.baseUrl || '')).port);
    if (n) return n;
  } catch {}
  return 61591;
})();
const KL_VERSION = process.env.DSH_KL_VERSION || '0.2.2-rc.3';
// DSH 安装根：优先显式环境变量，其次按用户目录探测（公开版不写死维护者机器路径）。
const DSH_HOME_DIR = (() => {
  if (process.env.DSH_HOME_DIR) return process.env.DSH_HOME_DIR;
  const cands = [
    path.join(process.env.APPDATA || '', 'DSH'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH'),
    path.join(os.homedir(), '.dsh'),
  ].filter((p) => p && fs.existsSync(p));
  return cands[0] || path.join(process.env.APPDATA || 'C:/Users/Public/AppData/Roaming', 'DSH');
})();
const KL_EXE = process.env.DSH_EXE || (() => {
  const cands = [
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH', 'DSH.exe'),
    path.join(process.env.APPDATA || '', 'DSH', 'DSH.exe'),
    'C:\\DSH\\DSH.exe',
  ];
  return cands.find((p) => p && fs.existsSync(p)) || cands[2];
})();
const KL_BIN = path.join(DSH_HOME_DIR, 'data', 'versions', KL_VERSION, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
const KL_LOG = path.join(DSH_HOME_DIR, 'launch-logs', 'kl.log');
// 「想让它跑」的意愿标记：有这个文件，守护才补拉；stop:kl 会删掉。
// 没有它的话守护会和用户「我就是要停」互相拉扯。
const KL_WANT = path.join(ROOT, '.kl-want-running');
// 2026-12-14（G4）：kl 的 Web 界面需要启动 token（首次 GET / 要带 ?token= 才会签 cookie，
// 裸访问 53687 是 401）。kl 启动时把带 token 的地址打在 launch-logs/kl.log，这里只读最后一条。
function klWebUrl() {
  try {
    const log = fs.readFileSync(KL_LOG, 'utf8');
    const re = new RegExp('dsh web:\\s*(https?://(?:127\\.0\\.0\\.1|localhost):' + KL_PORT + '/?(?:\\?token=[^\\s]+))', 'g');
    let m, last = '';
    while ((m = re.exec(log))) last = m[1];
    return last;
  } catch { return ''; }
}

function klWantRunning() {
  try { return fs.existsSync(KL_WANT); } catch { return false; }
}
function setKlWantRunning(on) {
  try {
    if (on) fs.writeFileSync(KL_WANT, JSON.stringify({ at: Date.now(), on: true }) + '\n');
    else fs.rmSync(KL_WANT, { force: true });
  } catch {}
}

/**
 * 停 kl：按**端口**找监听进程再清整棵进程树。
 * 不能用命令行关键字匹配：`*bin.js* kl *` 会连执行查询的 powershell 自己、
 * 以及碰巧带这些字的其它进程一起匹配上（实测一次匹配到 5 个，含 web 的子进程）。
 * web（61590）永远不在这个端口上，所以按端口杀天然不会误伤用户正在用的窗口。
 */
function stopKl() {
  const script = [
    `$conn = @(Get-NetTCPConnection -LocalPort ${KL_PORT} -State Listen -ErrorAction SilentlyContinue)`,
    "if (-not $conn.Count) { exit 0 }",
    "$root = @($conn | ForEach-Object { $_.OwningProcess } | Sort-Object -Unique)",
    "$all = [System.Collections.Generic.List[int]]::new()",
    "$queue = [System.Collections.Generic.Queue[int]]::new()",
    "foreach ($p in $root) { $queue.Enqueue($p) }",
    "while ($queue.Count -gt 0) { $cur = $queue.Dequeue(); if ($all.Contains($cur)) { continue }; $all.Add($cur); Get-CimInstance Win32_Process -Filter \"ParentProcessId=$cur\" | ForEach-Object { $queue.Enqueue($_.ProcessId) } }",
    "$all | ForEach-Object { try { Stop-Process -Id $_ -Force -ErrorAction Stop; \"killed $_\" } catch { \"skip $_\" } }",
  ].join(';\n');
  return ps(script, 25000);
}

let klStarting = false;

/**
 * 起 kl：**面板直接 spawn DSH.exe**，不走 .cmd。
 * 2026-11-17 实测：`scripts/start-kl.cmd` 是 UTF-8 中文脚本，cmd 默认按 GBK 解析，
 * 中文行被拆成 `'端口已用' is not recognized` 之类的碎片，`start /b` 那行也没执行——
 * 面板点「启动」等 60 秒起不来。直接 spawn 没有编码/引号这一层。
 * detached + unref：面板退出后它继续跑（机器人不该被面板窗口绑住）。
 */
async function startKl({ waitMs = 90000, watch = false } = {}) {
  // 2026-11-18：默认不再自动开守护。标记存在时面板会在 53687 掉线后补一个 headless 实例，
  // 但那样会和「桌面端 kl 窗口」抢端口。要守护就显式传 watch=true / 手动建标记文件。
  if (watch) setKlWantRunning(true);
  if (await probePort(KL_PORT)) return { ok: true, detail: `kl 已经在跑（${KL_PORT} 在听）` };
  if (!fs.existsSync(KL_EXE)) return { ok: false, detail: '找不到 ' + KL_EXE };
  if (!fs.existsSync(KL_BIN)) return { ok: false, detail: `找不到 ${KL_VERSION} 的 bin.js（${KL_BIN}）` };
  const coreDir = path.join(DSH_HOME_DIR, 'core', 'current');
  const perf = 'file:///' + path.join(coreDir, 'perf', 'register.mjs').replace(/\\/g, '/');
  const compat = 'file:///' + path.join(coreDir, 'compat', 'register.mjs').replace(/\\/g, '/');
  // 2026-11-24：启动加速（narb-fast.mjs 预加载 shim）。
  // --expose-internals 必须在 spawn args 里（不能进 NODE_OPTIONS，实测报 not allowed）；
  // --import narb-fast.mjs 必须排在 perf/register.mjs 之前，否则采样窗口漏掉这段收益。
  const args = ['--expose-internals',
    '--import', pathToFileURL(path.join(ROOT, 'narb-fast.mjs')).href,
    '--use-system-ca', '--max-http-header-size=131072',
    '--import', perf, '--import', compat,
    KL_BIN, 'kl', '--host', '127.0.0.1', '--port', String(KL_PORT), '--no-open'];
  let fd = 'ignore';
  try { fs.mkdirSync(path.dirname(KL_LOG), { recursive: true }); fd = fs.openSync(KL_LOG, 'a'); } catch {}
  // 2026-11-21：DSH.exe 是 Electron 壳；不带 ELECTRON_RUN_AS_NODE=1 时它当 GUI 启动、
  // 从 WMI/面板这种无交互上下文里会立刻退出（日志 0 字节，exit -1）。显式带上才按 node 跑。
  const child = spawn(KL_EXE, args, { cwd: BRIDGE, detached: true, windowsHide: true, stdio: ['ignore', fd, fd], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  child.on('error', () => {});
  await new Promise((resolve) => { child.once('spawn', resolve); child.once('error', resolve); setTimeout(resolve, 3000); });
  child.unref();
  if (fd !== 'ignore') { try { fs.closeSync(fd); } catch {} }   // 子进程已持有自己那份句柄
  const end = Date.now() + waitMs;
  while (Date.now() < end) {
    if (await probePort(KL_PORT)) { bootLog(`kl 已就绪（${KL_PORT}）`); return { ok: true, detail: `kl 已就绪（${KL_PORT}）` }; }
    await new Promise((r2) => setTimeout(r2, 500));
  }
  return { ok: false, detail: `kl 等了 ${Math.round(waitMs / 1000)} 秒还没起来（日志：${KL_LOG}）` };
}

/**
 * kl 守护（每 30 秒）：只要「想让它跑」的标记在、端口却没听 → 补拉。
 * 这是「机器人不再依赖那个开着的 DSH 实例」的兜底：DSH 桌面端重启、崩溃、
 * 或者谁手滑关了窗口，机器人自己会回来。
 */
async function klWatchdog() {
  if (klStarting || !klWantRunning()) return;
  try {
    if (await probePort(KL_PORT)) return;
    klStarting = true;
    bootLog(`kl 不在（${KL_PORT} 没听），自动拉起…`);
    const r = await startKl({ waitMs: 90000 });
    bootLog('kl 自动拉起：' + r.detail);
  } catch (e) {
    bootLog('kl 自动拉起失败：' + (e?.message ?? e));
  } finally {
    klStarting = false;
  }
}

// ── SnowLuma WebUI 控制（登录后精确注入指定 QQ 号）──────────────
// 为什么需要：hookAutoLoad 是“发现就注入”，没有 UIN 白名单；
// 只有 WebUI 的 /api/processes/:pid/load 才能只注入机器人那一个进程。
function snowlumaWebui() { return 'http://127.0.0.1:' + SNOWLUMA_WEBUI_PORT; }
const AUTH_FILE = path.join(ROOT, '.snowluma-auth.json');
let slToken = { token: '', at: 0 };

async function snowlumaLogin(force = false) {
  if (!force && slToken.token && Date.now() - slToken.at < 12 * 3600 * 1000) return slToken.token;
  let password = '';
  try { password = String(JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')).password || ''); } catch { return ''; }
  if (!password) return '';
  const r = await fetch(snowlumaWebui() + '/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j?.token) return '';
  slToken = { token: String(j.token), at: Date.now() };
  return slToken.token;
}

async function snowlumaCall(method, apiPath, body) {
  let token = await snowlumaLogin();
  if (!token) return { ok: false, error: '没有可用的 SnowLuma 登录凭据（launcher/.snowluma-auth.json）' };
  const doFetch = async (tk) => {
    const r = await fetch(snowlumaWebui() + apiPath, {
      method,
      headers: { 'x-snowluma-token': tk, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { status: r.status, data };
  };
  let res = await doFetch(token);
  if (res.status === 401) {
    token = await snowlumaLogin(true);
    if (!token) return { ok: false, error: 'SnowLuma 登录失败（密码可能改了）' };
    res = await doFetch(token);
  }
  return { ok: res.status < 400, status: res.status, data: res.data };
}

/**
 * 用 wscript + window style 0 启动 .bat，
 * 这样连 Windows Terminal / conhost 都不会弹窗。
 * （Node 的 windowsHide 在 Win11 的默认终端下不可靠：实测桥接窗口仍会露出来。）
 */
function startHiddenBat(batPath, workDir) {
  const vbs = path.join(ROOT, 'launch-hidden.vbs');
  if (fs.existsSync(vbs)) return startDetached('wscript.exe', [vbs, batPath, workDir], ROOT, { hidden: true });
  // 没有 launch-hidden.vbs 时退回 cmd（会短暂出现一个窗口，但功能不变）。
  return startDetached('cmd.exe', ['/c', batPath], workDir, { hidden: true });
}

// ── 本地 embedding 服务（local-embed，端口 9310）────────────────────
// 2026-12-14：记忆向量检索从阿里云 text-embedding-v4 换成本机 bge-small-zh。
// 桥接的 memory.embedding.baseURL 指向 http://127.0.0.1:9310/v1，服务没起就等于向量索引停摆
// （日志会出现「[向量] 索引暂停」，召回退化成纯词法，且不报警）。
// 之前没有任何地方拉起它，只能手工开窗口 —— 现在并入面板一键启动/一键停止。
const LOCAL_EMBED_DIR = path.join(BRIDGE, 'local-embed');
const LOCAL_EMBED_PORT = Number(process.env.LOCAL_EMBED_PORT) || 9310;

// ── 本地 GPT-SoVITS 语音合成服务（3211）：面板状态卡 / 开关 / 恢复 ───────────
// 只读探 /health（1.5 秒超时）；服务离线时返回 online:false，不拖慢面板。
// 语音栈是可选组件：路径在 panel.config.json 的 ttsStartScript 里配置（默认空 = 没装）；
// 不随「启动全部」拉起，只有用户单独点「启用语音模型」才会启动。
const TTS_PORT = Number(process.env.TTS_PORT) || 3211;
const TTS_BASE = 'http://127.0.0.1:' + TTS_PORT;
let TTS_START_SCRIPT = String(PANEL_CFG.ttsStartScript || '').replace(/\\\\/g, '/');
// 语音模型启用开关（面板持久化）：只在用户显式点「启用语音模型」时拉起，不随「启动全部」自动启动。
// 单独关闭 = enabled=false + 立即停进程；启用 = enabled=true + 立即拉起；停止全部不改变启用开关。
const TTS_TOGGLE_FILE = path.join(ROOT, 'tts-model.json');
let ttsHealthCache = { at: 0, data: null };
// 面板「启用语音模型」把语音模型放后台加载时，这里存着那次加载的 Promise（/api/state 用它区分「加载中」与「离线」）。
let ttsWarmup = null;
let ttsWarmupEpoch = 0;
let ttsWarmupError = null;   // { at, note } 最近一次后台加载失败的原因（成功后清空）
// 桥接/调用方读这个文件：只要标记还在且没过期，语音合成前就先等 TTS 就绪，别在加载窗口里降级成文字。
// （2026-12-26：TTS 是先加载模型+预热、后监听端口，所以端口能连 = 可以合成）
const TTS_WARMUP_FILE = path.join(ROOT, 'tts-warmup.json');
const TTS_WARMUP_TTL_MS = 90000;

function ttsWarmupRecord() {
  try {
    const j = JSON.parse(fs.readFileSync(TTS_WARMUP_FILE, 'utf8'));
    if (j && Number(j.expiresAt) > Date.now()) return j;
  } catch {}
  return null;
}

/** 停止语音/关闭语音时调用：让还在等待的旧循环尽快退出，别让旧循环清掉新一次加载的状态。 */
function resetTtsWarmup() {
  ttsWarmupEpoch++;
  ttsWarmup = null;
  ttsWarmupError = null;
  try { fs.rmSync(TTS_WARMUP_FILE, { force: true }); } catch {}
}

/**
 * 语音模型后台加载（只由面板「启用语音模型」调用；不随「启动全部」自动启动）。
 * 不阻塞调用方：立即返回同一个 Promise，重复调用不会重复拉进程；就绪/失败/超时写 boot 日志，
 * 并且 /api/state.tts.warming、tts.warmupError 同步反映状态。
 */
function ensureTtsWarmup(src = 'tts:enable') {
  if (ttsWarmup) return ttsWarmup;
  const myEpoch = ++ttsWarmupEpoch;
  const startedAt = Date.now();
  ttsWarmupError = null;
  try { fs.writeFileSync(TTS_WARMUP_FILE, JSON.stringify({ startedAt, expiresAt: startedAt + TTS_WARMUP_TTL_MS, src }) + '\n'); } catch {}
  const p = (async () => {
    let note = '';
    try {
      if (!TTS_START_SCRIPT) note = '语音模型：未配置（panel.config.json 的 ttsStartScript）';
      else if (!ttsModelEnabled()) note = '语音模型：已关闭（不启动）';
      else if (await probePort(TTS_PORT, '127.0.0.1', 400, true)) note = '语音模型：已在跑';
      else if (!fs.existsSync(TTS_START_SCRIPT)) note = '语音模型：找不到 ' + TTS_START_SCRIPT;
      else {
        try { await startHiddenBat(TTS_START_SCRIPT, path.dirname(TTS_START_SCRIPT)); }
        catch (e) { note = '语音模型：启动失败 ' + (e?.message ?? e); }
        if (!note) {
          const up = await waitPortOpen(TTS_PORT, 60000, 250, () => ttsWarmupEpoch !== myEpoch);
          if (ttsWarmupEpoch !== myEpoch) note = '语音模型：已取消（被停止）';
          else note = up ? '语音模型：已就绪' : '语音模型：等了 60 秒还没起来（看 say_server.log）';
        }
      }
    } catch (e) { note = '语音模型：启动失败 ' + (e?.message ?? e); }
    return note;
  })();
  ttsWarmup = p;
  // 清理必须挂在赋值之后的 then 里：同步完成的路径（比如未配置/脚本缺失）会在赋值前就跑完 IIFE，
  // 若在 IIFE 内清 ttsWarmup 会被随后的赋值覆盖成永远 pending 的状态。
  p.then((note) => {
    if (ttsWarmupEpoch !== myEpoch) {   // 已被新的启动/停止取代：不碰当前状态
      bootLog('语音模型（后台 ' + src + '）：' + note + '（已被取代，不更新状态）');
      return note;
    }
    if (ttsWarmup === p) ttsWarmup = null;
    try { fs.rmSync(TTS_WARMUP_FILE, { force: true }); } catch {}
    ttsWarmupError = /失败|还没起来|找不到/.test(note) ? { at: Date.now(), note } : null;
    ttsHealthCache = { at: 0, data: null };
    bootLog('语音模型（后台 ' + src + '）：' + note + '（用时 ' + ((Date.now() - startedAt) / 1000).toFixed(1) + 's）');
    return note;
  }).catch(() => {});
  return p;
}

function ttsModelEnabled() {
  try {
    const j = JSON.parse(fs.readFileSync(TTS_TOGGLE_FILE, 'utf8').replace(/^\uFEFF/, ''));
    return j.enabled !== false;
  } catch { return true; }   // 文件不存在 = 默认启用
}
function setTtsModelEnabled(on) {
  try {
    fs.writeFileSync(TTS_TOGGLE_FILE, JSON.stringify({ enabled: on === true, at: Date.now() }, null, 2) + '\n', 'utf8');
  } catch (e) { /* 写失败不应让动作崩溃；下面状态读回仍是旧值 */ }
}

async function ttsHealth(force = false) {
  if (!force && ttsHealthCache.data && Date.now() - ttsHealthCache.at < 1500) return ttsHealthCache.data;
  let data;
  try {
    const r = await fetch(TTS_BASE + '/health', { signal: AbortSignal.timeout(1500) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j && j.guard) data = { online: true, ...j };
    else data = { online: r.ok, error: j?.detail || j?.error || ('HTTP ' + r.status) };
  } catch (e) {
    data = { online: false, error: String(e?.message || e) };
  }
  data.at = Date.now();
  ttsHealthCache = { at: Date.now(), data };
  return data;
}

// 实际合成请求参数来自桥接 config.json 的 socialV2.voice.say（只读展示）
function ttsRequestConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(BRIDGE, 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
    const v = c?.socialV2?.voice || {}; const s = v.say || {};
    return {
      bridgeVoiceEnabled: v.enabled === true && s.enabled === true,
      ownerPrivateOnly: s.ownerPrivateOnly !== false,
      temperature: Number(s.temperature) || null,
      speed: Number(s.speed) || null,
      maxChars: Number(s.maxChars) || null,
      timeoutMs: Number(s.timeoutMs) || null,
    };
  } catch { return null; }
}

async function ttsState() {
  const h = await ttsHealth();
  // 公开版只透出面板要用的状态字段：参考音频绝对路径、参考文本、输出目录都只留在本机，
  // 不随 /api/state 发给页面（面板的语音模型卡只用 online / guard / 开关这些）。
  const { ref_audio, ref_text, output_dir, gpu, ...safe } = h;
  return { ...safe, voiceModelEnabled: ttsModelEnabled(), warming: !!ttsWarmup || !!ttsWarmupRecord(), warmupError: ttsWarmupError, request: ttsRequestConfig() };
}

/** 停语音合成：只按端口的监听者与命令行带 say_server.py 的 python 定位，不碰别的 python。 */
function stopTts() {
  const script = [
    "$pids = @()",
    "Get-NetTCPConnection -State Listen -LocalPort " + TTS_PORT + " -ErrorAction SilentlyContinue | ForEach-Object { $pids += $_.OwningProcess }",
    "Get-CimInstance Win32_Process -Filter \"Name='python.exe' OR Name='pythonw.exe'\" | Where-Object { $_.CommandLine -like '*say_server.py*' } | ForEach-Object { $pids += $_.ProcessId }",
    "$pids | Sort-Object -Unique | Where-Object { $_ -and $_ -ne $PID } | ForEach-Object { try { Stop-Process -Id $_ -Force -ErrorAction Stop; \"killed $_\" } catch { \"skip $_\" } }",
  ].join(';\n');
  return ps(script, 15000);
}

/** 停本地 embedding：占着端口的 node(server.mjs) + 守护它的 cmd(local-embed\start.bat) 一起收掉。
 *  只杀 node 不行 —— start.bat 是 :loop 守护，3 秒后会把服务重新拉起来。
 *  2026-12-14 实测坑：那个 node 的命令行只有 "server.mjs"（cwd 才是 local-embed），
 *  按命令行匹配 '*local-embed*' 一个都匹配不上，必须按**端口占用者**定位。 */
function stopLocalEmbed() {
  const script = [
    "$pids = @()",
    // 1) 按端口找真正的监听者（唯一可靠的定位方式）
    "Get-NetTCPConnection -State Listen -LocalPort " + LOCAL_EMBED_PORT + " -ErrorAction SilentlyContinue | ForEach-Object { $pids += $_.OwningProcess }",
    // 2) 兜底：命令行里明确带 local-embed 的 node / cmd（守护循环）
    "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*local-embed*' -and $_.CommandLine -notlike '*mcp-*' } | ForEach-Object { $pids += $_.ProcessId }",
    "Get-CimInstance Win32_Process -Filter \"Name='cmd.exe'\" | Where-Object { $_.CommandLine -like '*local-embed*' } | ForEach-Object { $pids += $_.ProcessId }",
    "$pids | Sort-Object -Unique | Where-Object { $_ -and $_ -ne $PID } | ForEach-Object { try { Stop-Process -Id $_ -Force -ErrorAction Stop; \"killed $_\" } catch { \"skip $_\" } }",
  ].join(';\n');
  return ps(script, 15000);
}

/** 一键启动（2026-12-26 并行化）：只拉起机器人运行需要的服务。
 *  QQ + SnowLuma → 连接机器人；kl + 向量服务（记忆召回的一部分）→ 桥接。
 *  kl / 向量服务 与 QQ / SnowLuma 同时起：kl 的 8 个 MCP 配了自动重连
 *  （reconnect.enabled，500ms 起），桥接后到也会自己连上。
 *  语音模型（GPT-SoVITS）是可选组件，不在这里启动：只有用户手动点「启用语音模型」才加载，
 *  避免把大模型一次性塞进用户电脑。注入失败（如 QQ 还没登录要扫码）转后台看守，不阻塞桥接。 */
let startAllRun = null;
function startAll() {
  if (startAllRun) { bootLog('start:all 已在运行中，复用本次启动结果'); return startAllRun; }
  startAllRun = startAllParallel().finally(() => { startAllRun = null; });
  return startAllRun;
}

async function startAllParallel() {
  const t0 = Date.now();
  const doneAt = {};
  const stamp = (k) => { doneAt[k] = Date.now() - t0; };
  const waitPort = (port, ms) => waitPortOpen(port, ms, 250);
  const brPort = Number(new URL(bridgeBase()).port) || 3100;

  // 一次并行快照：已经在跑的不重复拉起（语音模型是可选组件，这里不探测也不启动）
  const [snap0, slUp0, klUp0, embedUp0] = await Promise.all([
    procSnapshot(true).catch(() => ({ qq: 0 })),
    probePort(SNOWLUMA_WEBUI_PORT), probePort(KL_PORT), probePort(LOCAL_EMBED_PORT),
  ]);

  // ── 相互独立的服务并行起 ──────────────────────────────────────
  const qqJob = (async () => {
    if (snap0.qq) { stamp('qq'); return 'QQ：已在跑'; }
    if (!fs.existsSync(QQ_EXE)) { stamp('qq'); return 'QQ：找不到 ' + QQ_EXE; }
    try { await startDetached(QQ_EXE, [], path.dirname(QQ_EXE)); }
    catch (e) { stamp('qq'); return 'QQ：启动失败 ' + e.message; }
    // 只等 QQ 进程出现（登录/注入交给后面的 hookBotOnly）；tasklist 比 procSnapshot 轻
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (await qqProcessCount().catch(() => -1) > 0) break;
    }
    stamp('qq');
    return 'QQ：已启动（首次可能要扫码登录）';
  })();

  const snowJob = (async () => {
    if (slUp0) { stamp('snow'); return 'SnowLuma：已在跑'; }
    injectConfirmed = false;  // SnowLuma 是新起的 → 允许再确认一次注入
    // 残留的 snowluma.lock（上次被强杀/崩溃留下）会让 launcher.bat 120 秒内误判「已在运行」直接退出。
    // 三个端口都空着、且锁写入超过 10 秒 → 必是残留（刚写入的可能是别的启动流程正在拉），清掉再起。
    try {
      const lockFile = path.join(SNOWLUMA_DIR, 'snowluma.lock');
      if (fs.existsSync(lockFile)) {
        const ageMs = Date.now() - fs.statSync(lockFile).mtimeMs;
        const busy = slUp0 || (await probePort(3000, '127.0.0.1', 300, true)) || (await probePort(3001, '127.0.0.1', 300, true));
        if (!busy && ageMs > 10000) {
          fs.rmSync(lockFile, { force: true });
          bootLog('清掉残留的 snowluma.lock（' + Math.round(ageMs / 1000) + 's 前留下，端口都空着）');
        }
      }
    } catch {}
    try { await startHiddenBat(path.join(SNOWLUMA_DIR, 'launcher.bat'), SNOWLUMA_DIR); }
    catch (e) { stamp('snow'); return 'SnowLuma：启动失败 ' + e.message; }
    const up = await waitPort(SNOWLUMA_WEBUI_PORT, 20000);
    stamp('snow');
    return up ? 'SnowLuma：已就绪' : 'SnowLuma：等了 20 秒还没起来';
  })();

  const klJob = (async () => {
    if (klUp0) { stamp('kl'); return 'kl：已在跑'; }
    const kr = await startKl();
    stamp('kl');
    return kr.ok ? 'kl：已就绪' : 'kl：启动失败（' + kr.detail + '）';
  })();

  const embedJob = (async () => {
    if (embedUp0) { stamp('embed'); return '向量服务：已在跑'; }
    const bat = path.join(LOCAL_EMBED_DIR, 'start.bat');
    if (!fs.existsSync(bat)) { stamp('embed'); return '向量服务：找不到 ' + bat; }
    // 向量服务是记忆召回的一部分（必要组件）：先检测依赖是否齐全，缺了就补装，再启动。
    try {
      const depResult = ensureLocalEmbedDeps(BRIDGE, { log: (m) => bootLog(m) });
      if (depResult && depResult.ok === false) { stamp('embed'); return '向量服务：依赖安装失败（' + String(depResult.error || '').split('\n').slice(-1)[0].slice(0, 160) + '）'; }
    } catch (e) { stamp('embed'); return '向量服务：依赖检测失败 ' + (e?.message ?? e); }
    try { await startHiddenBat(bat, LOCAL_EMBED_DIR); }
    catch (e) { stamp('embed'); return '向量服务：启动失败 ' + e.message; }
    // 首次要加载 onnx 模型，给足 60 秒（实测冷启动约 3~10 秒）
    const up = await waitPort(LOCAL_EMBED_PORT, 60000);
    stamp('embed');
    return up ? '向量服务：已就绪' : '向量服务：等了 60 秒还没起来（看 local-embed/service.log）';
  })();

  // 每条链各自兜底：单条异常不把整次启动打崩
  const settle = (label, p) => Promise.resolve(p).catch((e) => label + '：启动失败 ' + (e?.message ?? e));
  const qqP = settle('QQ', qqJob), snowP = settle('SnowLuma', snowJob), klP = settle('kl', klJob);
  const embedP = settle('向量服务', embedJob);

  // 语音模型是可选组件：不随「启动全部」自动拉起（不能一上来就把大模型塞进用户电脑）。
  // 需要时由用户在面板单独点「启用语音模型」(tts:enable) 才会启动。
  // ── 注入：只快速试一次；QQ 还没登录（要扫码）时不阻塞桥接，交给后台看守继续补注入 ──
  let injectNoteFinal = null;
  const injectJob = (async () => {
    await Promise.all([qqP, snowP]);
    if (injectConfirmed) { stamp('inject'); return '网关：此前已确认连上机器人'; }
    const h = await hookBotOnly();
    if (h.ok) { injectConfirmed = true; stamp('inject'); return '网关：' + h.detail; }
    stamp('inject');
    ensureInjectWatch('start:all');
    return '网关：暂未连上（后台会继续重试，QQ 登录后自动连接）｜' + h.detail;
  })();
  settle('网关', injectJob).then((note) => { injectNoteFinal = note; }).catch(() => {});

  // ── 桥接：等 kl + 向量服务（不等注入/QQ 扫码） ──
  const bridgeJob = (async () => {
    await Promise.all([klP, embedP]);
    if (await probePort(brPort, '127.0.0.1', 400, true)) { stamp('bridge'); return '桥接：已在跑'; }
    try { await startHiddenBat(path.join(BRIDGE, 'start.bat'), BRIDGE); }
    catch (e) { stamp('bridge'); return '桥接：启动失败 ' + e.message; }
    const up = await waitPort(brPort, 25000);
    stamp('bridge');
    return up ? '桥接：已就绪' : '桥接：等了 25 秒还没起来（看 bridge.log）';
  })();

  const [qqNote, snowNote, klNote, embedNote, bridgeNote] = await Promise.all([
    qqP, snowP, klP, embedP, settle('桥接', bridgeJob),
  ]);
  const injectNote = injectNoteFinal ?? '网关：正在确认连接（QQ 登录后会自动接上）';
  const notes = [qqNote, snowNote, injectNote, klNote, embedNote, bridgeNote];
  const allOk = notes.every((n) => !/失败|未成功|还没起来/.test(n));
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  const stages = Object.entries(doneAt).map(([k, v]) => k + '=' + (v / 1000).toFixed(1) + 's').join(' ');
  bootLog('start:all 核心链路 ' + elapsed + 's 就绪｜阶段：' + stages);
  return { ok: allOk, detail: notes.join('｜') + '｜核心链路 ' + elapsed + ' 秒就绪' };
}


/**
 * 只注入机器人的 QQ。
 *
 * 难点：SnowLuma 要**注入之后**才知道进程是哪个 QQ 号；刚开机时 uin 是 "0"。
 * 所以先"探号"：对 uin=0 的进程逐个 load，等它报出 uin —— 是机器人就留，
 * 不是就记下来（不硬卸：DLL 已挂上的进程要等它自己退出才干净）。
 */
async function hookBotOnly() {
  try {
    const bot = botUin();
    if (!bot) return { ok: false, detail: '认不出机器人的 QQ 号（检查 config.json 的 snowluma.accessToken）' };

    const readList = async () => {
      const r = await snowlumaCall('GET', '/api/processes');
      return { ok: r.ok, list: r.data?.list || [], error: r.data?.message || r.error };
    };
    const unloadOthers = (list) => {
      // 不等待：卸载慢且经常失败（DLL 已挂上要等进程自己退出），
      // 不能让它拖住"注入成功"的响应。
      for (const p of list) {
        if (p.uin && String(p.uin) !== bot && p.injected) {
          void snowlumaCall('POST', `/api/processes/${p.pid}/unload`).catch(() => {});
        }
      }
    };

    const snap = await readList();
    if (!snap.ok) return { ok: false, detail: '读进程失败：' + (snap.error || '') };

    // 已经好了：立刻返回，别为了"顺手卸载"卡住
    const online = snap.list.find((p) => String(p.uin) === bot && p.status === 'online');
    if (online) {
      const extra = snap.list.filter((p) => p.uin && String(p.uin) !== bot && p.injected).map((p) => String(p.uin));
      if (extra.length) unloadOthers(snap.list);
      return { ok: true, detail: `鲲澜 ${bot}：online` + (extra.length ? `；已在后台卸载 ${extra.join('、')}` : '；没有别的号') };
    }

    // 还没注入：把 uin 未知的进程**并发** load，再轮询看谁报出机器人号
    //（串行逐个等 8 秒太慢，实测要 30 秒以上；现在并发 + 400ms 轮询，通常 1~3 秒出结果）
    const unknowns = snap.list.filter((p) => (!p.uin || String(p.uin) === '0') && !p.injected).slice(0, 3);
    if (!unknowns.length) {
      return { ok: false, detail: `没找到机器人 ${bot}（没有可连接的 QQ 进程，检查是否登录了机器人号）` };
    }
    await Promise.all(unknowns.map((c) => snowlumaCall('POST', `/api/processes/${c.pid}/load`).catch(() => {})));

    for (let i = 0; i < 10; i++) {
      await new Promise((res) => setTimeout(res, 400));
      const cur = await readList();
      const mine = (cur.list || []).find((p) => String(p.uin) === bot && p.status === 'online');
      if (mine) {
        unloadOthers(cur.list || []);
        const extra = (cur.list || []).filter((p) => p.uin && String(p.uin) !== bot && p.injected).map((p) => String(p.uin));
        return { ok: true, detail: `机器人 ${bot}：已连接（PID ${mine.pid}）` + (extra.length ? `；已在后台清理其它号码 ${extra.join('、')}` : '') };
      }
    }

    const after = await readList();
    const seen = (after.list || []).filter((p) => p.uin && String(p.uin) !== '0').map((p) => String(p.uin));
    return {
      ok: false,
      detail: `没找到机器人 ${bot}` + (seen.length ? `（当前连接的是：${seen.join('、')}）` : '（连接后仍没报出 QQ 号）'),
    };
  } catch (e) {
    return { ok: false, detail: '连接失败：' + (e?.message ?? e) };
  }
}

// 停 SnowLuma：只认 5099 的监听进程 + 它的 launcher 父链，绝不按名字乱杀
// （node 进程命令行是 `node ./index.mjs`，按 index.mjs 匹配会误伤 DSH 自己的进程）
function stopSnowluma() {
  const script = [
    "$pids = @()",
    "$conn = Get-NetTCPConnection -LocalPort " + SNOWLUMA_WEBUI_PORT + " -State Listen -ErrorAction SilentlyContinue",
    "if ($conn) { $pids += $conn.OwningProcess }",
    "foreach ($p in @($pids)) {",
    "  $proc = Get-CimInstance Win32_Process -Filter \"ProcessId=$p\" -ErrorAction SilentlyContinue",
    "  if (-not $proc) { continue }",
    "  $par = Get-CimInstance Win32_Process -Filter \"ProcessId=$($proc.ParentProcessId)\" -ErrorAction SilentlyContinue",
    "  if ($par) { $pids += $par.ProcessId",
    "    $gp = Get-CimInstance Win32_Process -Filter \"ProcessId=$($par.ParentProcessId)\" -ErrorAction SilentlyContinue",
    "    if ($gp -and $gp.Name -eq 'cmd.exe' -and $gp.CommandLine -like '*launcher.bat*') { $pids += $gp.ProcessId }",
    "  }",
    "}",
    "$pids | Sort-Object -Unique | ForEach-Object { try { Stop-Process -Id $_ -Force -ErrorAction Stop; \"killed $_\" } catch { \"skip $_\" } }",
  ].join(';\n');
  // 2026-12-26：强杀 SnowLuma 时 launcher.bat 来不及删自己的 snowluma.lock；120 秒内再启动
  // 会被 bat 误判「已在运行」直接退出 → SnowLuma 永远起不来（实测踩到）。进程已收掉，锁必然残留，删掉。
  return ps(script, 15000).then((r) => {
    try { fs.rmSync(path.join(SNOWLUMA_DIR, 'snowluma.lock'), { force: true }); } catch {}
    return r;
  });
}

function startDetached(file, args, cwd, { hidden = false } = {}) {
  return new Promise((resolve) => {
    try {
      const child = spawn(file, args, { cwd, detached: true, stdio: 'ignore', windowsHide: hidden });
      child.on('error', (e) => resolve({ ok: false, err: e.message }));
      child.once('spawn', () => { child.unref(); resolve({ ok: true }); });
    } catch (e) { resolve({ ok: false, err: e.message }); }
  });
}

function snowlumaLogTemplate() { return path.join(SNOWLUMA_DIR, 'logs', 'snowluma-<date>.log'); }

function snowlumaLogFile() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return path.join(SNOWLUMA_DIR, 'logs', `snowluma-${y}-${m}-${day}.log`);
}

/** 从 SnowLuma 日志判断 QQ 有没有被注入：看最近 40KB 里有没有 inject_completed / unloaded。 */
// SnowLuma 日志是按天追加的，DEBUG 很密（几小时就能写到几 MB）。
// 只读尾巴会随日志增长把注入记录挤出窗口，所以这里做**增量解析**：
// 记住上次读到的偏移和每个 UIN 的状态，每次只解析新增的那一段。
const hookState = { file: '', offset: 0, uins: new Map() };

function hookStatus() {
  const bot = botUin();
  const file = snowlumaLogFile();
  try {
    const stat = fs.statSync(file);
    if (hookState.file !== file || stat.size < hookState.offset) {
      hookState.file = file;
      hookState.offset = 0;
      hookState.uins.clear();
    }
    if (stat.size > hookState.offset) {
      const len = stat.size - hookState.offset;
      const fd = fs.openSync(file, 'r');
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, hookState.offset);
      fs.closeSync(fd);
      const text = buf.toString('utf8');
      // 末行可能被截断：只解析到最后一个换行
      const cut = text.lastIndexOf('\n');
      if (cut >= 0) {
        hookState.offset += Buffer.byteLength(text.slice(0, cut + 1), 'utf8');
        for (const l of text.slice(0, cut).split(/\r?\n/)) {
          if (!l) continue;
          const login = /login detected: PID=(\d+) UIN=(\d+)/.exec(l);
          if (login) {
            hookState.uins.set(login[2], { uin: login[2], pid: login[1], hooked: true });
            continue;
          }
          const conn = /\[Hook\] pipe connected: PID=(\d+)/.exec(l);
          if (conn) {
            for (const st of hookState.uins.values()) if (st.pid === conn[1]) st.hooked = true;
            continue;
          }
          const down = /\[Hook\] pipe (?:disconnected|closed|down)[^\d]*(\d+)/.exec(l);
          if (down) for (const st of hookState.uins.values()) if (st.pid === down[1]) st.hooked = false;
        }
      }
    }
  } catch (e) {
    return { botUin: bot, botHooked: false, others: [], detail: '还没有今天的 SnowLuma 日志（没启动过？）', file };
  }
  const list = [...hookState.uins.values()];
  const mine = list.find((x) => x.uin === bot);
  const others = list.filter((x) => x.uin !== bot && x.hooked);
  return {
    botUin: bot,
    botHooked: !!mine?.hooked,
    others: list.filter((x) => x.uin !== bot).map((o) => ({ uin: o.uin, hooked: o.hooked })),
    detail: mine?.hooked
      ? `机器人 ${bot} 已连接` + (others.length ? `；另有 ${others.map((o) => o.uin).join('、')} 也在连接` : '')
      : (bot ? `还没看到机器人 ${bot} 的连接记录` : '无法确定机器人 QQ 号'),
    file,
  };
}

/** 权威版：直接问 SnowLuma 的进程表（需要登录），失败才退回日志解析。 */
async function hookStatusLive() {
  const bot = botUin();
  // SnowLuma 没在跑时不要退回日志解析：日志里有历史注入记录，会误报"已注入"。
  if (!(await probePort(SNOWLUMA_WEBUI_PORT))) {
    return { source: 'none', botUin: bot, botHooked: false, others: [], detail: 'OneBot 网关没在跑（先启动它再连接）', file: '' };
  }
  const r = await snowlumaCall('GET', '/api/processes').catch(() => null);
  const procs = r?.data?.list;
  if (Array.isArray(procs) && procs.length === 0) {
    // SnowLuma 正常响应但一个 QQ 进程都没有：说明 QQ 没开/没登录。
    // 这时**不能**退回日志解析——日志里有历史注入记录，会误报"已注入"。
    return { source: 'api', botUin: bot, botHooked: false, others: [], detail: '没有 QQ 进程（QQ 没开或没登录）', file: '' };
  }
  if (Array.isArray(procs) && procs.length) {
    const live = procs.filter((p) => p.uin && String(p.uin) !== '0');
    const mine = live.find((p) => String(p.uin) === bot);
    const extra = live.filter((p) => String(p.uin) !== bot && p.injected).map((p) => String(p.uin));
    return {
      source: 'api',
      botUin: bot,
      botHooked: !!mine && mine.status === 'online',
      others: extra.map((uin) => ({ uin, hooked: true })),
      detail: mine
        ? `鲲澜 ${bot}：${mine.status}` + (extra.length ? `；另有 ${extra.join('、')}` : '；没有别的号')
        : `机器人 ${bot} 没有连接（QQ 没开？）`,
      file: '',
    };
  }
  return hookStatus();
}

function tailFile(file, lines = 120) {
  try {
    const stat = fs.statSync(file);
    const size = stat.size;
    // 2026-11-13：按需要条数估算读取量（平均每行 200 字节），不再固定 64KB。
    // 150 行的日志只需要约 30KB，固定分配 64KB 纯属浪费（每次请求都分配一次）。
    const want = Math.min(size, Math.max(16 * 1024, lines * 220));
    const start = Math.max(0, size - want);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.allocUnsafe(size - start);
    try { fs.readSync(fd, buf, 0, buf.length, start); } finally { fs.closeSync(fd); }
    const arr = buf.toString('utf8').split(/\r?\n/);
    if (arr.length > lines + 1) arr.splice(0, arr.length - lines - 1);   // 只保留尾部
    return arr.slice(-lines).join('\n');
  } catch (e) { return `（读不到：${e.message}）`; }
}

async function buildState() {
  const slp = snowlumaPorts();
  const [pSlHttp, pSlWs, pWebui, pBridge, dshUrl, procs, pKl] = await Promise.all([
    probePort(slp.http), probePort(slp.ws), probePort(SNOWLUMA_WEBUI_PORT), probePort(Number(new URL(bridgeBase()).port)),
    Promise.resolve(dshBase()), procSnapshot(), probePort(KL_PORT),
  ]);
  let dshPort = 53687;
  try { dshPort = Number(new URL(dshUrl).port) || 53687; } catch {}
  const pDsh = await probePort(dshPort);
  let bridgeStatus = null;
  if (pBridge) { try { bridgeStatus = (await bridgeApi('GET', '/api/status')).data; } catch {} }
  return {
    now: Date.now(),
    qq: { running: procs.qq > 0, count: procs.qq },
    snowluma: { http: pSlHttp, ws: pSlWs, webui: pWebui, proc: procs.snowluma > 0, dir: SNOWLUMA_DIR, httpPort: slp.http, wsPort: slp.ws, webuiPort: SNOWLUMA_WEBUI_PORT },
    bridge: {
      port: pBridge, proc: procs.bridge > 0,
      dshReady: !!bridgeStatus?.dshReady,
      qqConnected: !!bridgeStatus?.snowluma?.connected,
      accountOnline: !!bridgeStatus?.snowluma?.accountOnline,
      good: bridgeStatus?.snowluma?.good ?? null,
      mode: bridgeStatus?.roleMode ?? null,
      paused: bridgeStatus?.socialV2Paused ?? null,
      role: bridgeStatus?.role ?? null,
      // 2026-12-14（G3）：机器人最近活动摘要（桥接 /api/status 的 activity 是整段文本）
      activityTail: String(bridgeStatus?.activity || '').replace(/\r/g, '').split('\n').filter(Boolean).slice(-6),
    },
    dsh: { port: pDsh, base: dshUrl, port_num: dshPort },
    // 机器人的独立环境（2026-11-17 迁移）：桥接的 baseUrl 指向它，不是 dsh 那一栏
    kl: { port: pKl, port_num: KL_PORT, running: pKl, botUses: dshPort === KL_PORT, hasWebAuth: !!klWebUrl() },
    // 2026-11-18：状态快照 + 最近一次运维任务（面板内置核对）
    stats: await quickStats(),
    job: lastJob ? {
      id: lastJob.id,
      name: lastJob.name,
      status: lastJob.status,
      code: lastJob.code,
      startedAt: lastJob.startedAt,
      endedAt: lastJob.endedAt,
      output: String(lastJob.output || '').slice(-6000),
    } : null,
    power: { awake: awakeStatus(), pref: awakePrefOn() },
    hook: { ...(await hookStatusLive()), watch: { running: injectWatch.running, attempts: injectWatch.attempts, lastDetail: injectWatch.lastDetail, lastAt: injectWatch.lastAt, reason: injectWatch.reason } },
    // 2026-12-25：GPT-SoVITS 语音合成状态（在线 / 熔断 / 内存显存采样）
    tts: await ttsState(),
    botUin: botUin(),
    qqExe: { path: QQ_EXE, exists: fs.existsSync(QQ_EXE) },
    logs: LOGS.map((l) => ({ id: l.id, file: l.id === 'snowluma' ? snowlumaLogFile() : l.file, label: l.label, exists: fs.existsSync(l.id === 'snowluma' ? snowlumaLogFile() : l.file) })),
  };
}

// ── 免费 API（数据全取自 dsh-our-free-model 插件自己的 /summary 接口）──
// 面板不重复实现一份模型清单：可用性、隐藏状态、上下文窗口这些的唯一真相在插件里，
// 这里只做读取 + 展示。读不到（DSH 没开 / 插件没装载）就如实说读不到。
let freeApiCache = { at: 0, data: null };
let freeProvCache = { at: 0, data: null };

// ── Our Free Model 桌面壳网关（2026-11-13 接入）—— 2026-11-24 整块移除 ──
// 移除原因：主人决定卸载 our-free-model 插件与桌面壳 C:/OurFreeModel（准备重装）。
// 原来这里是 ofm-desktop.exe(18900) 的 18901 反代，以及 ensure / launch / stop / open-data 那一整套管理函数，已全部删除。
// 注意：下面的 /api/freeapi 系列走的是 DSH 插件接口 /api/our-free-model/*，与本反代无关，保留不动。
// 历史实现见 server.mjs.bak-20261124-ofm-removed；README.md 2026-11-13 章节已标注移除。

async function ofmSummary(force) {
  if (!force && freeApiCache.data && Date.now() - freeApiCache.at < 5000) return freeApiCache.data;
  const dc = await import(pathToFileURL(path.join(BRIDGE, 'src', 'dsh-client.js')).href);
  const client = new dc.NodeApiClient(dshBase(), undefined, {});
  await client.ensureAuth();
  const res = await fetch(dshBase() + '/api/our-free-model/summary', {
    headers: { cookie: client.cookie, accept: 'application/json' },
  });
  if (!res.ok) throw new Error('插件接口 HTTP ' + res.status);
  const data = await res.json();
  freeApiCache = { at: Date.now(), data };
  return data;
}

async function buildFreeApi() {
  let s;
  try { s = await ofmSummary(false); }
  catch (e) {
    return {
      ok: false,
      error: '读不到 our-free-model 插件的数据：' + (e && e.message ? e.message : String(e)),
      hint: '通常是 DSH 没开着，或插件没装载。开好 DSH 再点一次。',
    };
  }
  const st = s.settings || {};
  const fw = st.forward || {};
  const models = (s.catalog || []).map((m) => ({
    id: m.id,
    name: m.name || m.id,
    ctx: Number(m.contextWindow) || 0,
    out: Number(m.maxOutput) || 0,
    vision: m.vision === true,
    hidden: m.hiddenByUser === true || m.hiddenByGroup === true,
    availability: m.availability || 'unknown',
    budgets: (m.budgets || []).map((b) => b.name + ' ' + b.tokens).join(' / '),
  }));
  const visible = models.filter((m) => !m.hidden);
  const port = Number(fw.port) || 18899;
  const host = String(fw.host || '127.0.0.1');
  return {
    ok: true,
    at: Date.now(),
    version: s.version || '',
    lane: s.lane || {},
    laneAvailable: s.laneAvailable !== false,
    bun: s.bun === true,
    egress: s.egress || {},
    freeLane: s.freeLane || {},
    eac: s.eacAuth || {},
    channels: s.channels || {},
    probedAt: s.probedAt || 0,
    // 只给地址与开关，绝不回显 Key
    forward: {
      enabled: fw.enabled === true,
      host,
      port,
      base: 'http://' + host + ':' + port + '/v1',
      lan: fw.lan && fw.lan.enabled === true ? { enabled: true, port: Number(fw.lan.port) || 0 } : { enabled: false },
    },
    counts: { total: models.length, visible: visible.length, hidden: models.length - visible.length },
    models: visible,
    hiddenModels: models.filter((m) => m.hidden).map((m) => m.id),
  };
}

// ── 聚合渠道（76 家提供商：baseUrl + 申请 Key 的直达链接）──
// 数据同样来自插件自己的 /providers，面板不维护第二份注册表。
async function ofmProviders(force) {
  if (!force && freeProvCache.data && Date.now() - freeProvCache.at < 60000) return freeProvCache.data;
  const dc = await import(pathToFileURL(path.join(BRIDGE, 'src', 'dsh-client.js')).href);
  const client = new dc.NodeApiClient(dshBase(), undefined, {});
  await client.ensureAuth();
  const res = await fetch(dshBase() + '/api/our-free-model/providers', {
    headers: { cookie: client.cookie, accept: 'application/json' },
  });
  if (!res.ok) throw new Error('插件接口 HTTP ' + res.status);
  const data = await res.json();
  freeProvCache = { at: Date.now(), data };
  return data;
}

async function buildProviders() {
  let raw;
  try { raw = await ofmProviders(false); }
  catch (e) {
    return { ok: false, error: '读不到聚合渠道数据：' + (e && e.message ? e.message : String(e)), hint: '通常是 DSH 没开着，或插件没装载。' };
  }
  const configured = (raw.configured && raw.configured.providers) || {};
  const list = (raw.registry || []).map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category || 'apikey',
    authKind: p.authKind || '',
    baseUrl: p.baseUrl || '',
    // 直达「申请 Key / 注册」的链接：优先 credentialUrl，退回 website
    applyUrl: String(p.credentialUrl || p.website || ''),
    website: String(p.website || ''),
    local: p.local === true,
    modelCount: Number(p.modelCount) || 0,
    notes: String(p.notes || ''),
    hasKey: Object.prototype.hasOwnProperty.call(configured, p.id),
  }));
  const order = { 'free-tier': 0, 'free': 0, oauth: 1, apikey: 2, local: 3 };
  list.sort((a, b) => (order[a.category] ?? 9) - (order[b.category] ?? 9) || a.name.localeCompare(b.name));
  const counts = { total: list.length, 'free-tier': 0, apikey: 0, local: 0, oauth: 0 };
  for (const p of list) if (counts[p.category] !== undefined) counts[p.category]++;
  return { ok: true, at: Date.now(), enabled: !!(raw.configured && raw.configured.enabled), counts, providers: list };
}

// ── 面板生命周期 ────────────────────────────────────────────────
// 窗口关掉时（pagehide/信标）或心跳丢了（120s 兜底），把面板拉起的桥接/SnowLuma
// 一起收掉，并退出自己。否则用户以为关了，实际三个后台还在吃内存。
let panelSeen = false;
let lastPing = 0;
let shuttingDown = false;

async function shutdownPanel(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  // 先把面板窗口关掉（只关标题匹配的 Edge 窗口，不动别的 Edge）
  try {
    await ps(`Get-Process msedge -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like '*鲲澜*' } | ForEach-Object { $_.CloseMainWindow() | Out-Null }`, 5000);
  } catch {}
  try { await stopBridge(); } catch {}
  try { await stopSnowluma(); } catch {}
  procCache = { t: 0, data: null };
  console.log(`[panel] shutting down: ${reason}`);
  setTimeout(() => process.exit(0), 300);
}

// 托盘模式不做心跳自动关机：界面关了也要继续跑，退出由托盘「退出」显式触发。

// ── 本地访问令牌 ────────────────────────────────────────────────
// 目的：挡住同机其他程序/浏览器跨站脚本随意调用 /api/action（停服务、退出）。
// 做法：首次启动生成 `.panel-token`；页面由本服务打开时种一个 HttpOnly 同站 cookie，
// 之后页面里的 fetch 自动带上；外部脚本必须显式带 `x-panel-token` 头。
// 不改变你双击图标的体验。
const TOKEN_FILE = path.join(ROOT, '.panel-token');
function panelToken() {
  try {
    const t = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    if (t) return t;
  } catch {}
  const t = require_crypto_random();
  try { fs.writeFileSync(TOKEN_FILE, t + '\n'); } catch {}
  return t;
}
function require_crypto_random() {
  return crypto.randomBytes(24).toString('hex');
}
const PANEL_TOKEN = panelToken();

function panelAuthed(req) {
  const hdr = String(req.headers['x-panel-token'] || '').trim();
  if (hdr && hdr === PANEL_TOKEN) return true;
  const cookie = String(req.headers.cookie || '');
  const m = /(?:^|;\s*)panel_token=([^;]+)/.exec(cookie);
  return !!m && decodeURIComponent(m[1]) === PANEL_TOKEN;
}

// ── 注入看守（每 15 秒）────────────────────────────────────────
// 为什么需要：开机后 QQ 登录比 SnowLuma 慢，一次性注入窗口（25 秒）经常错过；
// 手动从 launcher.bat 起 SnowLuma 时也不会触发注入。
// 这里改成常驻看守：只要 SnowLuma 在、QQ 在跑、机器人不在线，就补一次注入。
let injectRunning = false;       // 兼容旧标记：后台看守/注入尝试是否在跑
let injectConfirmed = false;     // 第一次确认注入成功后就永久为 true，不再检查
let injectWatchGen = 0;
let injectWatch = { running: false, attempts: 0, lastDetail: '', lastAt: 0, startedAt: 0, reason: '' };

/** 显式停止（stop:all / stop:snowluma）时调用：让看守循环尽快退出。 */
function stopInjectWatch() {
  injectWatchGen++;
  injectRunning = false;
  injectWatch.running = false;
}

/**
 * 后台注入看守（2026-12-26 改）：
 * - 一键启动只快速试一次，QQ 还没登录（要扫码）时不再死等 30 秒、也不挡桥接启动；
 * - 只要 SnowLuma 在线、机器人还没确认注入，就按 1.5s→10s 退避继续补注入；
 * - 扫码登录成功后下一次循环就自动接上（bootLog 记一行），成功后停止。
 */
function ensureInjectWatch(reason = '') {
  if (injectConfirmed || injectWatch.running) return;
  const myGen = ++injectWatchGen;
  injectWatch = { running: true, attempts: 0, lastDetail: '', lastAt: 0, startedAt: Date.now(), reason };
  injectRunning = true;
  void (async () => {
    let waitMs = 1500;
    try {
      while (myGen === injectWatchGen && !injectConfirmed) {
        if (await probePort(SNOWLUMA_WEBUI_PORT, '127.0.0.1', 400, true)) {
          const h = await hookBotOnly().catch((e) => ({ ok: false, detail: String(e?.message ?? e) }));
          if (myGen !== injectWatchGen) break;
          injectWatch.attempts++;
          injectWatch.lastAt = Date.now();
          injectWatch.lastDetail = h.detail;
          if (h.ok) {
            injectConfirmed = true;
            bootLog('注入（后台看守）：' + h.detail + '（第 ' + injectWatch.attempts + ' 次尝试，用时 ' + ((Date.now() - injectWatch.startedAt) / 1000).toFixed(1) + 's）');
            break;
          }
        }
        await new Promise((r) => setTimeout(r, waitMs));
        waitMs = Math.min(Math.round(waitMs * 1.5), 10000);
      }
    } catch (e) {
      bootLog('注入看守异常：' + (e?.message ?? e));
    } finally {
      if (myGen === injectWatchGen) { injectWatch.running = false; injectRunning = false; }
    }
  })();
}

/** 兼容旧调用点（面板启动 3 秒后 / 启动 SnowLuma 时触发）：都转成后台看守，直到注入成功或被显式停止。 */
function bootstrapInject(reason = '') { ensureInjectWatch(reason || 'bootstrap'); }

// ── 开机自动就位（面板启动后按需拉起 SnowLuma / 桥接）──────────
// 场景：电脑重启 → 先开 DSH → 登录 QQ → 打开面板。
// 这时 SnowLuma 和桥接都还没起，只有面板在，注入就无从谈起。
// 这里让面板自己按顺序补齐：QQ 在 → 起 SnowLuma → 等注入 → 起桥接。
// 开关：launcher/.panel-config.json 里 "autoBoot": false 可关掉。
const PANEL_CONFIG = path.join(ROOT, '.panel-config.json');
const BOOT_LOG = path.join(ROOT, '.panel-boot.log');
function bootLog(msg) {
  const line = `[${new Date().toLocaleString('zh-CN', { hour12: false })}] ${msg}`;
  console.log('[boot] ' + msg);
  try { fs.appendFileSync(BOOT_LOG, line + '\n'); } catch {}
  try {
    const st = fs.statSync(BOOT_LOG);
    if (st.size > 512 * 1024) fs.writeFileSync(BOOT_LOG, '');
  } catch {}
}
function autoBootEnabled() {
  // 默认关闭：熊猫要求「打开面板不要自动启动 SnowLuma / 桥接」。
  // 想开就写 .panel-config.json {"autoBoot": true}。
  try { return JSON.parse(fs.readFileSync(PANEL_CONFIG, 'utf8')).autoBoot === true; } catch { return false; }
}

async function autoBootSequence() {
  if (!autoBootEnabled()) { bootLog('autoBoot 已关闭，跳过'); return; }
  const snap = await procSnapshot(true).catch(() => ({ qq: 0 }));
  if (!snap.qq) { bootLog('没有 QQ 进程，跳过（先登录 QQ 再开面板）'); return; }
  bootLog(`检测到 QQ ${snap.qq} 个进程`);

  // 1) SnowLuma
  if (!(await probePort(SNOWLUMA_WEBUI_PORT))) {
    bootLog('SnowLuma 没在跑，启动中…');
    try {
      await startHiddenBat(path.join(SNOWLUMA_DIR, 'launcher.bat'), SNOWLUMA_DIR);
    } catch (e) { bootLog('启动 SnowLuma 失败：' + e.message); }
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (await probePort(SNOWLUMA_WEBUI_PORT)) { bootLog('SnowLuma 已就绪'); break; }
    }
  } else {
    bootLog('SnowLuma 已在跑');
  }

  // 2) 注入机器人（重试到成功或 90 秒）
  for (let i = 0; i < 30; i++) {
    const h = await hookBotOnly();
    if (h.ok) { bootLog('注入完成：' + h.detail); break; }
    if (i === 29) bootLog('注入未成功：' + h.detail);
    await new Promise((r) => setTimeout(r, 3000));
  }

  // 3) 桥接
  if (!(await probePort(Number(new URL(bridgeBase()).port)))) {
    bootLog('桥接没在跑，启动中…');
    try {
      await startHiddenBat(path.join(BRIDGE, 'start.bat'), BRIDGE);
    } catch (e) { bootLog('启动桥接失败：' + e.message); }
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (await probePort(Number(new URL(bridgeBase()).port))) { bootLog('桥接已就绪'); break; }
    }
  } else {
    bootLog('桥接已在跑');
  }
  bootLog('开机自检流程结束');
}

// 托盘自愈：面板服务起来时如果 tray.exe 没在跑，就补一个，
// 否则用户点了窗口的 ✕ 会以为"最小化到托盘"，其实托盘根本没开。
function ensureTray() {
  try {
    const tray = path.join(ROOT, 'tray.exe');
    if (!fs.existsSync(tray)) return;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command',
      "(Get-Process tray -ErrorAction SilentlyContinue | Measure-Object).Count"], { timeout: 5000 }).toString();
    if (Number(String(out).trim()) > 0) return;
    const child = spawn(tray, [], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    console.log('[panel] tray.exe 没在跑，已自动拉起');
  } catch (e) { console.error('[panel] ensureTray failed:', e?.message ?? e); }
}

// ── 每天清理一次（WebView2 缓存 / 面板临时文件）──────────────────
// 只删「超过 24 小时没动过」的缓存文件，正被 WebView2 占用的会自动跳过，
// 所以窗口开着也能安全跑；不碰源码、配置、日志。
const CLEAN_STATE = path.join(ROOT, '.cleanup-last.json');
const CLEAN_TARGETS = [
  path.join(ROOT, '.webview2', 'EBWebView', 'Default', 'Cache'),
  path.join(ROOT, '.webview2', 'EBWebView', 'Default', 'Code Cache'),
  path.join(ROOT, '.webview2', 'EBWebView', 'Default', 'GPUCache'),
  path.join(ROOT, '.webview2', 'EBWebView', 'Default', 'Service Worker', 'CacheStorage'),
  path.join(ROOT, '.webview2', 'EBWebView', 'GrShaderCache'),
  path.join(ROOT, '.webview2', 'EBWebView', 'ShaderCache'),
  path.join(ROOT, '.webview2', 'EBWebView', 'component_crx_cache'),
  path.join(ROOT, '.webview2', 'EBWebView', 'BrowserMetrics-spare.pma'),
];

function cleanupOnce({ maxAgeDays = 1 } = {}) {
  const cutoff = Date.now() - maxAgeDays * 86400000;
  let files = 0;
  let bytes = 0;
  const walk = (target) => {
    let st;
    try { st = fs.statSync(target); } catch { return; }
    if (st.isFile()) {
      if (st.mtimeMs < cutoff) {
        try { fs.unlinkSync(target); files += 1; bytes += st.size; } catch { /* 被占用就跳过 */ }
      }
      return;
    }
    let entries = [];
    try { entries = fs.readdirSync(target, { withFileTypes: true }); } catch { return; }
    for (const e of entries) walk(path.join(target, e.name));
  };
  for (const t of CLEAN_TARGETS) walk(t);
  return { files, mb: Math.round((bytes / 1048576) * 10) / 10 };
}

function cleanupDaily(force = false) {
  const day = new Date().toLocaleDateString('sv-SE');
  try {
    const last = JSON.parse(fs.readFileSync(CLEAN_STATE, 'utf8')).day || '';
    if (!force && last === day) return { skipped: true, day };
  } catch {}
  const r = cleanupOnce();
  try { fs.writeFileSync(CLEAN_STATE, JSON.stringify({ day, at: Date.now(), ...r })); } catch {}
  console.log(`[cleanup] ${day} 清理缓存 ${r.files} 个文件 / ${r.mb}MB`);
  return { skipped: false, day, ...r };
}

// 面板是常驻后台进程：任何未捕获的异步异常都**只记日志、不退出**。
// （之前 auto-hook 的 void async 没 catch，SnowLuma 还没起来时 fetch 失败 → 面板整个消失）
process.on('unhandledRejection', (reason) => {
  try { console.error('[panel] unhandledRejection:', reason?.message ?? reason); } catch {}
});
process.on('uncaughtException', (err) => {
  try { console.error('[panel] uncaughtException:', err?.message ?? err); } catch {}
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  try {
    // 手机/局域网进来的请求：先过账号密码（本机免）
    if (!isLoopback(req) && !checkBasicAuth(req)) {
      res.writeHead(401, {
        'www-authenticate': 'Basic realm="kunlan-home", charset="UTF-8"',
        'content-type': 'text/plain; charset=utf-8',
      });
      return res.end('需要账号密码：请在弹窗里输入。');
    }
    if (url.pathname.startsWith('/api/') && url.pathname !== '/api/ping' && !panelAuthed(req)) {
      return json(res, 401, { ok: false, error: 'unauthorized：缺少 x-panel-token 或未从面板页面打开' });
    }
    if (url.pathname === '/setup' || url.pathname === '/setup/') {
      const onboardingHtml = path.join(ROOT, 'onboarding.html');
      let body;
      try { body = fs.readFileSync(onboardingHtml); } catch { return json(res, 500, { ok: false, error: '缺少 onboarding.html' }); }
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'set-cookie': `panel_token=${PANEL_TOKEN}; Path=/; HttpOnly; SameSite=Strict`,
      });
      return res.end(body);
    }
    if (url.pathname.startsWith('/api/setup/') || url.pathname.startsWith('/api/memory/')) {
      if (await handleSetupRoute(req, res, url, { projectRoot: BRIDGE, json, onSaved: () => { reloadPanelConfig(); procCache = { t: 0, data: null }; CFG_CACHE.mtime = -1; panelStateCache.t = 0; } })) return;
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      // 2026-11-13：按 mtime 缓存 index.html（60KB，每次请求读盘纯属浪费；
      // 改了文件 mtime 会变，所以热更新照样生效）
      const htmlPath = path.join(ROOT, 'index.html');
      let html;
      try {
        const st = fs.statSync(htmlPath);
        if (!INDEX_CACHE.data || INDEX_CACHE.mtime !== st.mtimeMs || INDEX_CACHE.size !== st.size) {
          INDEX_CACHE.data = fs.readFileSync(htmlPath);
          INDEX_CACHE.mtime = st.mtimeMs;
          INDEX_CACHE.size = st.size;
          INDEX_CACHE.gzip = null;   // 内容变了，压缩缓存作废
        }
        html = INDEX_CACHE.data;
      } catch {
        html = fs.readFileSync(htmlPath);   // 读不到就退回直读（报错更直观）
      }
      const headers = {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'vary': 'Accept-Encoding',
        'set-cookie': `panel_token=${PANEL_TOKEN}; Path=/; HttpOnly; SameSite=Strict`,
      };
      // 2026-11-13：客户端支持就发 gzip（60KB → ~15KB）。压缩结果同样缓存。
      const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
      if (acceptsGzip) {
        try {
          if (!INDEX_CACHE.gzip) INDEX_CACHE.gzip = zlib.gzipSync(INDEX_CACHE.data ?? html, { level: 6 });
          // 2026-11-13 修：这里**必须 writeHead**。之前只改 headers 就直接 end(buffer)，
          // 结果响应丢了 content-type / content-encoding —— 浏览器收到裸二进制就黑屏 + 弹下载。
          const gzHeaders = {
            ...headers,
            'content-encoding': 'gzip',
            'content-length': String(INDEX_CACHE.gzip.length),
          };
          res.writeHead(200, gzHeaders);
          return res.end(INDEX_CACHE.gzip);
        } catch { /* 压缩失败就发原文 */ }
      }
      headers['content-length'] = String((INDEX_CACHE.data ?? html).length);
      res.writeHead(200, headers);
      return res.end(html);
    }
    if (url.pathname.startsWith('/assets/')) {
      const p = path.join(ROOT, decodeURIComponent(url.pathname.slice(1)));
      if (!p.startsWith(path.join(ROOT, 'assets'))) return json(res, 403, { ok: false });
      if (!fs.existsSync(p)) return json(res, 404, { ok: false });
      const ext = path.extname(p).toLowerCase();
      const type = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.png' ? 'image/png' : ext === '.ico' ? 'image/x-icon' : 'application/octet-stream';
      res.writeHead(200, { 'content-type': type, 'cache-control': 'max-age=3600' });
      return res.end(fs.readFileSync(p));
    }
    if (url.pathname === '/api/state') {
      // 2026-11-13：1.2 秒复用。面板可能同时开多个窗口/标签，每个都轮询，
      // 每次都要 spawn PowerShell + 探 5 个端口，缓存后同样的请求只算一次。
      const now = Date.now();
      if (!panelStateCache.data || now - panelStateCache.t > PANEL_STATE_TTL) {
        panelStateCache.data = await buildState();
        panelStateCache.t = now;
      }
      return json(res, 200, panelStateCache.data);
    }

    // ── 虚拟小屋：页面 + 房间状态 ────────────────────────────────────────
    if (url.pathname === '/room') { res.writeHead(302, { location: '/room/' }); return res.end(); }
    if (url.pathname === '/room/' || url.pathname === '/room/index.html') {
      if (!fs.existsSync(path.join(ROOM_DIR, 'index.html'))) return json(res, 404, { ok: false, error: '房间还没装好' });
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        // 房间页面直接用浏览器打开时也得能调 /api/*（和首页一样种 cookie）
        'set-cookie': `panel_token=${PANEL_TOKEN}; Path=/; HttpOnly; SameSite=Strict`,
      });
      return fs.createReadStream(path.join(ROOM_DIR, 'index.html')).pipe(res);
    }
    if (url.pathname.startsWith('/room/')) return serveRoomFile(res, url.pathname.slice('/room/'.length));

    if (url.pathname === '/api/home/state') {
      try {
        const hm = await homeMod();
        const now = Date.now();
        const raw = hm.loadHomeState(ROOM_STATE_FILE, now);
        const stepped = hm.advanceHomeState(raw, now, {});
        let state = stepped.state;
        let changed = stepped.changed;
        // 她正在玩星露谷 → 自动往屋后那个入口走（入口就是原来的"菜园"位置）。
        const star = stardewActiveMs();
        if (star && state.room !== 'garden') {
          try {
            const go = hm.applyHomeAction(state, { action: 'go', room: 'garden', at: now });
            if (go?.changed) { state = hm.advanceHomeState(go.state, now, {}).state; changed = true; }
          } catch {}
        }
        if (changed) hm.saveHomeState(ROOM_STATE_FILE, state, now);
        const view = hm.homeView(state, now, {});
        // 私聊联动：正在 QQ 里跟他聊天 → 屋里的小鱼切到"打电话"动作
        const chatting = privateChatActiveMs();
        if (chatting && view.her && !view.her.asleep && !view.her.walking) {
          view.her = { ...view.her, kind: 'phone', activity: '在跟你说话' };
        }
        return json(res, 200, {
          ok: true,
          ...view,
          room: await roomViewSafe(now),
          memory: null,
          stardew: { active: !!star, since: star || null },
          chatting: !!chatting,
        });
      } catch (e) {
        return json(res, 500, { ok: false, error: '房间状态读不出来：' + (e?.message ?? e) });
      }
    }

    if (url.pathname === '/api/home/act' && req.method === 'POST') {
      try {
        let body = '';
        for await (const chunk of req) body += chunk;
        const payload = JSON.parse(body || '{}');
        const hm = await homeMod();
        const now = Date.now();
        const raw = hm.loadHomeState(ROOM_STATE_FILE, now);
        const stepped = hm.advanceHomeState(raw, now, {});
        const result = hm.applyHomeAction(stepped.state, {
          action: String(payload.action || '').trim(),
          text: String(payload.text || '').slice(0, 120),
          room: payload.room, spot: payload.spot, pos: payload.pos, free: payload.free === true,
          on: payload.on, at: now, by: '小屋访客',
        });
        const after = result.changed ? hm.advanceHomeState(result.state, now, {}).state : result.state;
        hm.saveHomeState(ROOM_STATE_FILE, after, now);
        return json(res, 200, { ok: true, changed: !!result.changed, home: { ...hm.homeView(after, now, {}), room: await roomViewSafe(now) } });
      } catch (e) {
        return json(res, 500, { ok: false, error: (e?.message ?? String(e)) });
      }
    }

    // 菜园（菜畦建模保留，只是不再当"种地玩法"）：状态存在 data/home/garden.json
    if (url.pathname === '/api/garden/state') {
      try {
        const gs = await gardenMod();
        return json(res, 200, { ok: true, garden: gs.readGarden(GARDEN_FILE) });
      } catch (e) {
        return json(res, 500, { ok: false, error: '菜园读不出来：' + (e?.message ?? e) });
      }
    }
    if ((url.pathname === '/api/garden/act' || url.pathname === '/api/garden/control') && req.method === 'POST') {
      try {
        let body = '';
        for await (const chunk of req) body += chunk;
        const payload = JSON.parse(body || '{}');
        const gs = await gardenMod();
        const action = String(payload.action || payload.type || '').trim();
        if (!action) return json(res, 400, { ok: false, error: '缺 action' });
        return json(res, 200, gs.actGarden(GARDEN_FILE, { ...payload, action }));
      } catch (e) {
        return json(res, 500, { ok: false, error: '菜园操作失败：' + (e?.message ?? e) });
      }
    }

    if (url.pathname === '/api/room/chat' && req.method === 'POST') {
      // 2026-11-12：房间里的网页私聊 → 走 DSH 真实会话（她的角色卡/记忆都在 preset 里），
      // 不经 QQ。注意：用的是 qq-chat-v2 preset，prompt 里明确要求不许调 qq_* 工具。
      let body = '';
      for await (const chunk of req) body += chunk;
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch {}
      const text = String(payload.text || '').trim().slice(0, 500);
      if (!text) return json(res, 400, { ok: false, error: '想说什么？' });
      if (roomChatBusy) return json(res, 429, { ok: false, error: '她还在回上一句，等一下' });
      roomChatBusy = true;
      try {
        // 合并模式：直接注入 QQ 私聊那条会话，同一个上下文；回复会由她自己发到 QQ。
        if (roomChatMergedEnabled()) {
          try {
            const reply = await roomChatViaQQ(text);
            return json(res, 200, { ok: true, reply, merged: true, mirrored: true });
          } catch (e) {
            console.log('[房间聊天] 合并模式失败，退回独立会话：' + (e?.message ?? e));
          }
        }
        const reply = await roomChatReply(text);
        // 2026-11-12：网页里的这句回复同时投到 QQ 私聊，让她在 QQ 那边也能回你。
        // 注意：reserved2 模式下发送要**两个令牌**——控制台令牌 + 该会话的 agentToken
        // （agentToken 由桥接为每个会话随机生成，落在 state/social-v2.json 里）。
        let mirrored = false;
        let mirrorError = '';
        try {
          const key = 'private:' + String(cfgOwnerQQ() || '1000000002');
          const agentToken = (() => {
            try {
              const st = JSON.parse(fs.readFileSync(path.join(BRIDGE, 'state', 'social-v2.json'), 'utf8').replace(/^\uFEFF/, ''));
              return String(st?.conversations?.[key]?.agentToken || '');
            } catch { return ''; }
          })();
          const res2 = await fetch(bridgeBase() + '/api/socialV2/send-message', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-console-token': readToken(),
              ...(agentToken ? { 'x-agent-token': agentToken } : {}),
            },
            body: JSON.stringify({ key, messages: [reply] }),
          });
          const data2 = await res2.json().catch(() => ({}));
          mirrored = res2.ok && data2.ok === true;
          if (!mirrored) mirrorError = data2.error || ('HTTP ' + res2.status);
        } catch (e) {
          mirrorError = e?.message ?? String(e);
        }
        if (mirrorError) console.log('[房间聊天] 转投 QQ 失败：' + mirrorError);
        return json(res, 200, { ok: true, reply, mirrored, mirrorError: mirrorError || undefined });
      } catch (e) {
        return json(res, 502, { ok: false, error: '房间聊天失败：' + (e?.message ?? e) });
      } finally {
        roomChatBusy = false;
      }
    }
    if (url.pathname === '/api/tv/opinion' && req.method === 'POST') {
      return json(res, 503, { ok: false, error: '电视观后感还没接通' });
    }

    if (url.pathname === '/api/freeapi') {
      try { return json(res, 200, await buildFreeApi()); }
      catch (e) { return json(res, 200, { ok: false, error: String((e && e.message) || e) }); }
    }
    if (url.pathname === '/api/freeapi/providers') {
      try { return json(res, 200, await buildProviders()); }
      catch (e) { return json(res, 200, { ok: false, error: String((e && e.message) || e) }); }
    }
    // 打开某家提供商的注册/申请 Key 页面。地址由服务端从注册表里取，
    // 不接受任意 URL —— 面板被跨站脚本利用也跳不到别处去。
    if (url.pathname === '/api/freeapi/open-provider' && req.method === 'POST') {
      try {
        let rawBody = '';
        for await (const chunk of req) rawBody += chunk;
        let body = {};
        try { body = JSON.parse(rawBody || '{}'); } catch {}
        const want = String((body && body.id) || '');
        const data = await ofmProviders(true);
        const hit = (data.registry || []).find((p) => p.id === want);
        if (!hit) return json(res, 404, { ok: false, error: '没有这个提供商：' + want });
        const url = String(hit.credentialUrl || hit.website || '');
        if (!/^https?:\/\//i.test(url)) return json(res, 400, { ok: false, error: '这家没有可打开的申请链接' });
        // 2026-11-13：不再 spawn cmd.exe（卡巴斯基会把「Node 服务 → cmd /c start URL」判为远程执行），
        // 改为把 URL 还给前端，前端用 window.open() 打开——没有跨进程调用链。
        return json(res, 200, { ok: true, detail: '正在打开 ' + hit.name + ' 的申请页', url });
      } catch (e) {
        return json(res, 500, { ok: false, error: String((e && e.message) || e) });
      }
    }
    if (url.pathname === '/api/freeapi/open' && req.method === 'POST') {
      try {
        const target = dshBase();
        return json(res, 200, { ok: true, detail: '正在打开 DSH：' + target, url: target });
      } catch (e) {
        return json(res, 500, { ok: false, error: String((e && e.message) || e) });
      }
    }
    // 2026-11-13：内存观察口（只本机、只读），用于验证"瘦身"效果
    // 本机程序路径（QQ / OneBot 网关 / 管理页端口）：只读回显给面板，密钥不回显。
    if (url.pathname === '/api/panel-config' && req.method === 'GET') {
      return json(res, 200, {
        ok: true, qqExe: QQ_EXE, qqExeExists: fs.existsSync(QQ_EXE), snowlumaDir: SNOWLUMA_DIR,
        snowlumaDirExists: fs.existsSync(path.join(SNOWLUMA_DIR, 'launcher.bat')), snowlumaWebuiPort: SNOWLUMA_WEBUI_PORT,
        hasSnowlumaPassword: fs.existsSync(path.join(ROOT, '.snowluma-auth.json')),
        botQQ: BOT_QQ, botQQCandidates: botQqOptions(), effectiveBotQQ: botUin(),
      });
    }
    // 面板里手动选择「机器人 QQ 号」：校验后写 panel.config.json 的 botQQ 并热更新。
    if (url.pathname === '/api/panel-config' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch {}
      const raw = String(payload.botQQ ?? '').trim();
      if (raw && !/^\d{5,15}$/.test(raw)) return json(res, 200, { ok: false, error: '机器人 QQ 号格式无效（应为 5~15 位数字）' });
      try {
        const cfgFile = path.join(ROOT, 'panel.config.json');
        let old = {};
        try { old = JSON.parse(fs.readFileSync(cfgFile, 'utf8').replace(/^\uFEFF/, '')); } catch {}
        old.botQQ = raw;
        fs.writeFileSync(cfgFile, JSON.stringify(old, null, 2) + '\n', 'utf8');
      } catch (e) { return json(res, 200, { ok: false, error: '写 panel.config.json 失败：' + (e?.message ?? e) }); }
      reloadPanelConfig();
      panelStateCache.t = 0; procCache = { t: 0, data: null };
      return json(res, 200, { ok: true, botQQ: BOT_QQ, effectiveBotQQ: botUin(), detail: raw ? '机器人 QQ 号已设为 ' + raw : '已清空，改用自动识别' });
    }
    // 2026-11-16（借鉴肥鱼）：运行参数集中视图 + 保存（默认/推荐/范围 由 params-schema 定义）
    if (url.pathname === '/api/params' && req.method === 'GET') {
      try {
        const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'config.json'), 'utf8'));
        return json(res, 200, { ok: true, groups: paramsView(cfg), schemaVersion: PARAM_GROUPS.length });
      } catch (e) { return json(res, 500, { ok: false, error: String(e?.message ?? e) }); }
    }
    if (url.pathname === '/api/params' && req.method === 'POST') {
      let bodyRaw = '';
      for await (const chunk of req) bodyRaw += chunk;
      let body = {};
      try { body = JSON.parse(bodyRaw || '{}'); } catch { body = {}; }
      if (body?.confirm !== true) return json(res, 400, { ok: false, error: '需要 confirm:true 才写入（先看预览再保存）' });
      const file = path.join(ROOT, '..', 'config.json');
      let cfg;
      try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return json(res, 500, { ok: false, error: '读不到 config.json：' + e.message }); }
      const r = applyParams(cfg, body?.patch || {});
      if (!r.ok) return json(res, 400, { ok: false, errors: r.errors });
      if (!r.changed.length) return json(res, 200, { ok: true, changed: [], note: '没有变化' });
      try {
        fs.writeFileSync(file + '.tmp-params', JSON.stringify(cfg, null, 2), 'utf8');
        fs.renameSync(file + '.tmp-params', file);
      } catch (e) { return json(res, 500, { ok: false, error: '写 config.json 失败：' + e.message }); }
      return json(res, 200, { ok: true, changed: r.changed, note: '已保存；桥接侧参数即时生效，预设类改动需重启桥接' });
    }

    if (url.pathname === '/api/mem') {
      const m = process.memoryUsage();
      return json(res, 200, {
        ok: true,
        rssMB: +(m.rss / 1048576).toFixed(1),
        heapUsedMB: +(m.heapUsed / 1048576).toFixed(1),
        heapTotalMB: +(m.heapTotal / 1048576).toFixed(1),
        externalMB: +(m.external / 1048576).toFixed(1),
        arrayBuffersMB: +(m.arrayBuffers / 1048576).toFixed(1),
        uptimeMin: +(process.uptime() / 60).toFixed(1),
        gcExposed: typeof global.gc === 'function',
        idleGcEnabled: typeof global.gc === 'function',
      });
    }
    // 2026-11-13：手动触发一次 GC（本机调试/验证瘦身效果用）
    if (url.pathname === '/api/gc' && req.method === 'POST') {
      const before = process.memoryUsage();
      let ran = false;
      if (typeof global.gc === 'function') { try { global.gc(); ran = true; } catch {} }
      const after = process.memoryUsage();
      return json(res, 200, {
        ok: true, ran,
        beforeRssMB: +(before.rss / 1048576).toFixed(1),
        afterRssMB: +(after.rss / 1048576).toFixed(1),
        beforeHeapMB: +(before.heapUsed / 1048576).toFixed(1),
        afterHeapMB: +(after.heapUsed / 1048576).toFixed(1),
      });
    }
    if (url.pathname === '/api/ping') {
      panelSeen = true;
      lastPing = Date.now();
      return json(res, 200, { ok: true });
    }
    // 托盘模式：关窗口只收界面，进程保留（真正的退出走 /api/quit）
    if (url.pathname === '/api/bye') {
      panelSeen = true;
      lastPing = Date.now();
      res.writeHead(204).end();
      console.log('[panel] window closed (tray mode, keep running)');
      return;
    }
    if (url.pathname === '/api/open') {
      const host = path.join(ROOT, 'panelhost.exe');
      const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
      try {
        if (fs.existsSync(host)) {
          await startDetached(host, [`http://127.0.0.1:${PORT}/`], ROOT);
        } else if (fs.existsSync(edge)) {
          await startDetached('cmd.exe', ['/c', 'start', '', edge, `--app=http://127.0.0.1:${PORT}/`, '--window-size=1130,780'], ROOT);
        } else {
          await startDetached('cmd.exe', ['/c', 'start', '', `http://127.0.0.1:${PORT}/`], ROOT);
        }
        return json(res, 200, { ok: true });
      } catch (e) { return json(res, 500, { ok: false, error: e.message }); }
    }
    if (url.pathname === '/api/quit') {
      res.writeHead(204).end();
      void shutdownPanel('tray exit');
      return;
    }

    if (url.pathname === '/api/logs') {
      const id = url.searchParams.get('id') || 'bridge';
      const item = LOGS.find((l) => l.id === id);
      if (!item) return json(res, 404, { ok: false });
      return json(res, 200, { ok: true, id, file: item.file, text: tailFile(item.file, Number(url.searchParams.get('lines')) || 150) });
    }

    if (url.pathname === '/api/data/version') {
      return json(res, 200, { ok: true, v: dataFingerprints() });
    }

    if (url.pathname === '/api/data') {
      const id = url.searchParams.get('id') || '';
      if (!DATA_FILES[id]) return json(res, 404, { ok: false, error: '未知数据：' + id });
      if (id === 'memory') await ensureMemGraph();
      const fp = dataFingerprint(id);
      const hit = panelDataCache.get(id);
      // 2026-11-12：识海的「牢固度」会随时间自己变淡（不写文件），
      // 所以识海那一页的缓存额外加 60 秒有效期，否则会一直显示旧的百分比。
      const stale = hit && id === 'memory' && Date.now() - Number(hit.at || 0) > 60000;
      const data = hit && hit.fp === fp && !stale ? hit.data : panelData(id);
      if (!data) return json(res, 404, { ok: false, error: '未知数据：' + id });
      panelDataCache.set(id, { fp, data, at: Date.now() });
      return json(res, 200, { ok: true, id, fp, ...data });
    }

    // 图库图片：只允许读 data/图库 下的单层文件名（basename 挡住路径穿越）。
    if (url.pathname === '/api/image') {
      const name = path.basename(String(url.searchParams.get('f') || ''));
      const file = path.join(GALLERY_DIR, name);
      if (!name || !file.startsWith(GALLERY_DIR + path.sep) || !fs.existsSync(file)) {
        return json(res, 404, { ok: false, error: '图片不存在' });
      }
      const ext = path.extname(file).toLowerCase();
      const type = ext === '.png' ? 'image/png'
        : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg'
        : ext === '.webp' ? 'image/webp'
        : ext === '.gif' ? 'image/gif' : 'application/octet-stream';
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'content-length': fs.statSync(file).size });
      return fs.createReadStream(file).pipe(res);
    }

    // ── 程序安装 / 修复 / 更新（面板内置，等价于 installer/ 的 exe，但不用重新下载 exe）──
    if (url.pathname === '/api/install/info' && req.method === 'GET') {
      const info = {
        ok: true, version: readProjectVersion(BRIDGE), repo: 'xiongmao66-CPU/xiongmao-qq-bot',
        releasesPage: 'https://github.com/xiongmao66-CPU/xiongmao-qq-bot/releases/latest',
        node: checkNodeVersion(process.versions.node), running: installState.running, last: installState.last,
      };
      try {
        if (!releaseInfoCache.data || Date.now() - releaseInfoCache.at > 10 * 60 * 1000) {
          releaseInfoCache.data = await fetchLatestRelease();
          releaseInfoCache.at = Date.now();
        }
        const rel = releaseInfoCache.data;
        info.latest = rel;
        info.updateAvailable = isNewerVersion(rel.tag, info.version);
      } catch (e) { info.latestError = String(e?.message ?? e); }
      return json(res, 200, info);
    }
    if (url.pathname === '/api/install/run' && req.method === 'POST') {
      if (installState.running) return json(res, 200, { ok: true, alreadyRunning: true, detail: '安装/更新已经在进行中' });
      if (!checkNodeVersion(process.versions.node).ok) return json(res, 200, { ok: false, detail: '当前 Node 版本过低，需要 >= 22.13.0' });
      installState.running = true;
      installState.log = [];
      installState.last = null;
      const push = (m) => { installState.log.push(new Date().toLocaleTimeString('zh-CN', { hour12: false }) + ' ' + m); if (installState.log.length > 400) installState.log.shift(); };
      installState.log.push('开始安装/更新…');
      void (async () => {
        try {
          const r = await installLatest({ projectRoot: BRIDGE, log: push });
          installState.last = { ok: true, at: Date.now(), tag: r.tag, copied: r.copied, skipped: r.skipped };
          push('完成：已更新到 ' + r.tag + '，写入 ' + r.copied + ' 个文件（跳过 ' + r.skipped + ' 个受保护文件）。重启面板与桥接后生效。');
        } catch (e) {
          installState.last = { ok: false, at: Date.now(), error: String(e?.message ?? e) };
          push('失败：' + String(e?.message ?? e));
        } finally { installState.running = false; }
      })();
      return json(res, 200, { ok: true, detail: '已开始安装/更新：下载最新源码包 → 校验 → 解压 → 写入 → npm install。进度见下方日志。' });
    }
    if (url.pathname === '/api/install/status' && req.method === 'GET') {
      return json(res, 200, { ok: true, running: installState.running, log: installState.log, last: installState.last });
    }
    if (url.pathname === '/api/action' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch {}
      const action = String(payload.action || '');
      procCache.t = 0;
      const out = { ok: true, action, detail: '' };
      switch (action) {
        case 'start:qq': {
          if (!fs.existsSync(QQ_EXE)) { out.ok = false; out.detail = '找不到 QQ：' + QQ_EXE; break; }
          const snap = await procSnapshot(true);
          if (snap.qq > 0) { out.detail = 'QQ 已经在跑'; break; }
          const r = await startDetached(QQ_EXE, [], path.dirname(QQ_EXE));
          out.ok = r.ok; out.detail = r.ok ? 'QQ 正在启动（可能要扫码登录）' : r.err;
          break;
        }
        case 'start:snowluma': {
          if (await probePort(SNOWLUMA_WEBUI_PORT)) {
            void bootstrapInject('点了启动 SnowLuma（已在跑）');
            out.detail = 'OneBot 网关已经在跑；已让后台检查并补连机器人';
            break;
          }
          const bat = path.join(SNOWLUMA_DIR, 'launcher.bat');
          if (!fs.existsSync(bat)) { out.ok = false; out.detail = '找不到 launcher.bat'; break; }
          const r = await startHiddenBat(path.join(SNOWLUMA_DIR, 'launcher.bat'), SNOWLUMA_DIR);
          if (r.ok) { injectConfirmed = false; void bootstrapInject('启动 SnowLuma'); }
          out.ok = r.ok; out.detail = r.ok ? 'OneBot 网关正在启动（约 2~5 秒），随后会自动连接机器人' : r.err;
          break;
        }
        case 'hook:botonly': {
          const r = await hookBotOnly();
          out.ok = r.ok;
          out.detail = r.detail;
          break;
        }
        case 'start:bridge': {
          if (await probePort(Number(new URL(bridgeBase()).port))) { out.detail = '桥接已经在跑（3100 在听）'; break; }
          // start.bat 自带守护循环；用 start 打开独立窗口，避免随面板退出
          const r = await startHiddenBat(path.join(BRIDGE, 'start.bat'), BRIDGE);
          out.ok = r.ok; out.detail = r.ok ? '桥接正在启动（后台运行，日志看 bridge.log）' : r.err;
          break;
        }
        case 'stop:bridge': {
          const r = await stopBridge();
          const n = summarizeKills(r.out);
          out.detail = n ? `已停止桥接（结束 ${n} 个进程）` : '桥接本来就没在跑';
          break;
        }
        case 'watch:kl:on': {
          setKlWantRunning(true);
          out.detail = 'kl 守护已开启（53687 掉线时面板会自动拉起 headless 实例）';
          break;
        }
        case 'watch:kl:off': {
          setKlWantRunning(false);
          out.detail = 'kl 守护已关闭（机器人只跟桌面端窗口一起，关窗即离线）';
          break;
        }
        case 'start:kl': {
          const r = await startKl();
          out.ok = r.ok;
          out.detail = r.detail;
          break;
        }
        case 'stop:kl': {
          setKlWantRunning(false);   // 先撤意愿，别让守护马上又把它拉起来
          if (!(await probePort(KL_PORT))) { out.detail = 'kl 本来就没在跑'; break; }
          const r = await stopKl();
          const n = summarizeKills(r.out);
          out.ok = r.ok;
          out.detail = n ? `已停止 kl 环境（结束 ${n} 个进程，web 没动）` : ('停 kl 失败：' + r.err);
          break;
        }
        case 'restart:kl': {
          const a = await stopKl();
          const na = summarizeKills(a.out);
          await new Promise((r2) => setTimeout(r2, 1500));
          const b = await startKl();
          out.ok = b.ok;
          out.detail = `kl 已重启（先结束 ${na} 个进程）｜${b.detail}`;
          break;
        }
        case 'stop:snowluma': {
          stopInjectWatch();
          const r = await stopSnowluma();
          const n = summarizeKills(r.out);
          out.detail = n ? `已停止 SnowLuma（结束 ${n} 个进程）` : 'SnowLuma 本来就没在跑';
          break;
        }
        case 'start:all': {
          const r = await startAll();
          out.ok = r.ok;
          out.detail = r.detail;
          break;
        }
        case 'stop:all': {
          stopInjectWatch();
          resetTtsWarmup();
          const a = await stopBridge();
          const b = await stopSnowluma();
          const e = await stopLocalEmbed();
          const e2 = await stopTts();
          const nb = summarizeKills(a.out);
          const ns = summarizeKills(b.out);
          const ne = summarizeKills(e.out);
          const nt = summarizeKills(e2.out);
          ttsHealthCache = { at: 0, data: null };
          const parts = [];
          if (nb) parts.push(`桥接 ${nb} 个进程`);
          if (ns) parts.push(`SnowLuma ${ns} 个进程`);
          if (ne) parts.push(`向量服务 ${ne} 个进程`);
          if (nt) parts.push(`语音模型 ${nt} 个进程`);
          out.detail = parts.length ? `已停止：${parts.join('、')}（QQ 客户端没动）` : '本来就没在跑';
          break;
        }
        case 'start:localembed': {
          if (await probePort(LOCAL_EMBED_PORT)) { out.detail = `向量服务已经在跑（${LOCAL_EMBED_PORT} 在听）`; break; }
          const bat = path.join(LOCAL_EMBED_DIR, 'start.bat');
          if (!fs.existsSync(bat)) { out.ok = false; out.detail = '找不到 ' + bat; break; }
          const r = await startHiddenBat(bat, LOCAL_EMBED_DIR);
          out.ok = r.ok;
          out.detail = r.ok ? '向量服务正在启动（后台运行，日志看 local-embed/service.log）' : r.err;
          break;
        }
        case 'stop:localembed': {
          const r = await stopLocalEmbed();
          const n = summarizeKills(r.out);
          out.detail = n ? `已停止向量服务（结束 ${n} 个进程）` : '向量服务本来就没在跑';
          break;
        }
        case 'tts:enable': {
          if (!TTS_START_SCRIPT) { out.ok = false; out.detail = '未配置语音栈：在 panel.config.json 里设置 ttsStartScript'; break; }
          setTtsModelEnabled(true);
          if (await probePort(TTS_PORT, '127.0.0.1', 400, true)) { ttsWarmupError = null; out.detail = '语音模型已启用（服务已在跑）'; break; }
          if (!fs.existsSync(TTS_START_SCRIPT)) { out.ok = false; out.detail = '已启用，但找不到 ' + TTS_START_SCRIPT; break; }
          ensureTtsWarmup('tts:enable');
          out.detail = '语音模型已启用，正在后台加载（约 10–30 秒；文字聊天不受影响）';
          break;
        }
        case 'tts:disable': {
          setTtsModelEnabled(false);
          resetTtsWarmup();
          const r = await stopTts();
          const n = summarizeKills(r.out);
          ttsHealthCache = { at: 0, data: null };
          out.ok = r.ok;
          out.detail = n ? `语音模型已关闭（结束 ${n} 个进程；一键启动不再启动它）` : '语音模型已关闭（一键启动不再启动它）';
          break;
        }
        case 'tts:reset': {
          try {
            const r = await fetch(TTS_BASE + '/guard/reset', { method: 'POST', signal: AbortSignal.timeout(3000) });
            const j = await r.json().catch(() => ({}));
            out.ok = r.ok && j.ok === true;
            out.detail = out.ok ? '已恢复语音合成（阈值已重读，下次合成按需重载模型）' : ('恢复失败：HTTP ' + r.status + ' ' + (j.detail || j.error || ''));
          } catch (e) { out.ok = false; out.detail = '恢复失败：' + (e?.message || e); }
          ttsHealthCache = { at: 0, data: null };
          break;
        }
        case 'health': {
          const out2 = await new Promise((resolve) => {
            execFile(NODE, [path.join(BRIDGE, 'scripts', 'health-check.mjs')], { cwd: BRIDGE, timeout: 120000, maxBuffer: 8 * 1024 * 1024 },
              (err, stdout) => resolve(String(stdout || err?.message || '')));
          });
          out.detail = out2;
          break;
        }
        case 'mode:active':
        case 'mode:silent': {
          const mode = action.endsWith('active') ? 'active' : 'silent';
          const r = await bridgeApi('POST', '/api/role-mode', { mode });
          out.ok = r.ok; out.detail = r.ok ? `群聊已切到 ${mode === 'active' ? '正常' : '静默'}` : JSON.stringify(r.data);
          break;
        }
        case 'pause':
        case 'resume': {
          const r = await bridgeApi('POST', '/api/socialV2/activity', { paused: action === 'pause' });
          out.ok = r.ok; out.detail = r.ok ? (action === 'pause' ? '已全部暂停' : '已恢复') : JSON.stringify(r.data);
          break;
        }
        case 'proactive:on':
        case 'proactive:off': {
          const r = await bridgeApi('POST', '/api/socialV2/config', { proactive: { enabled: action.endsWith('on') } });
          out.ok = r.ok; out.detail = r.ok ? (action.endsWith('on') ? '主动已开' : '主动已关') : JSON.stringify(r.data);
          break;
        }
        case 'cleanup': {
          const r = cleanupDaily(true);
          out.detail = `已清理缓存：${r.files} 个文件 / ${r.mb}MB`;
          break;
        }
        case 'open:console': {
          const token = readToken();
          await startDetached('cmd.exe', ['/c', 'start', '', `${bridgeBase()}/?token=${token}`], BRIDGE);
          out.detail = '已打开桥接控制台'; break;
        }
        case 'open:brain': {
          // 2026-11-12：实时脑图用面板窗口打开（同图标、同 GPU 参数）
          // 脑图接口要控制台令牌，直接把令牌放进 URL（只在本机回环上打开）
          const brainUrl = bridgeBase() + '/brain?token=' + encodeURIComponent(readToken());
          try {
            const host = path.join(ROOT, 'panelhost.exe');
            if (fs.existsSync(host)) await startDetached(host, [brainUrl], ROOT);
            else await startDetached('cmd.exe', ['/c', 'start', '', brainUrl], ROOT);
            out.detail = '已打开实时脑图：' + brainUrl;
          } catch (e) { out.ok = false; out.detail = '打不开脑图：' + (e?.message ?? e); }
          break;
        }
        case 'open:room': {
          // 2026-11-12：用小屋窗口（panelhost.exe）打开，而不是 Edge app ——
          // 这样任务栏图标跟面板一致，也复用同一套 GPU 参数与省电档。
          const roomUrl = `http://127.0.0.1:${PORT}/room/`;
          try {
            const host = path.join(ROOT, 'panelhost.exe');
            if (fs.existsSync(host)) await startDetached(host, [roomUrl], ROOT);
            else await startDetached('cmd.exe', ['/c', 'start', '', roomUrl], ROOT);
            out.detail = '已打开小屋：' + roomUrl;
          } catch (e) { out.ok = false; out.detail = '打不开小屋：' + (e?.message ?? e); }
          break;
        }
        case 'open:snowluma': {
          await startDetached('cmd.exe', ['/c', 'start', '', 'http://127.0.0.1:' + SNOWLUMA_WEBUI_PORT + '/'], BRIDGE);
          out.detail = '已打开 SnowLuma 控制台（127.0.0.1:' + SNOWLUMA_WEBUI_PORT + '）'; break;
        }
        case 'open:kl': {
          // 2026-12-14（G4）：从面板直接打开机器人 kl 实例的 Web 界面（带启动 token 的地址才不是 401）
          if (!(await probePort(KL_PORT))) { out.ok = false; out.detail = `kl 没有在运行（${KL_PORT} 没监听）`; break; }
          const klUrl = klWebUrl();
          if (!klUrl) { out.ok = false; out.detail = `找不到 kl 的登录地址（launch-logs/kl.log 没有 dsh web …?token= 行）；地址 http://127.0.0.1:${KL_PORT}/ 直接打开会 401`; break; }
          try {
            // spawn 走 libuv 参数转义，不能自己再加一层引号（会被转成 \" 导致 cmd 只开出一个标题是 URL 的窗口）。
            await startDetached('cmd.exe', ['/c', 'start', '', klUrl], BRIDGE);
            out.detail = `已打开 kl 实例（127.0.0.1:${KL_PORT}）`;
          } catch (e) { out.ok = false; out.detail = '打不开 kl 实例：' + (e?.message ?? e); }
          break;
        }
        case 'awake:on': {
          const cur = await ensureAwake();
          saveAwakePref(cur.on);
          out.ok = cur.on;
          out.detail = cur.on
            ? `防自动待机已开（pid ${cur.pid}，已向系统挂起睡眠请求 0x${Number(cur.state).toString(16)}）`
            : '守护在跑但自检没过，看 launcher\\.awake-guard.status';
          break;
        }
        case 'awake:off': {
          const pid = awakeStatus().pid || await (async () => {
            try { return Number(JSON.parse(fs.readFileSync(AWAKE_STATUS, 'utf8').replace(/^\uFEFF/, '')).pid) || 0; } catch { return 0; }
          })();
          saveAwakePref(false);
          await psAwake('kill', pid);
          try { fs.rmSync(AWAKE_STATUS, { force: true }); } catch {}
          out.detail = '防自动待机已关，系统恢复按电源设置入睡';
          break;
        }
        case 'open:logs': {
          await startDetached('cmd.exe', ['/c', 'start', '', path.join(BRIDGE, 'state')], BRIDGE);
          out.detail = '已打开日志目录'; break;
        }
        case 'check:verify':
        case 'check:verifyfull':
        case 'check:audit':
        case 'check:mcp':
        case 'check:selftest': {
          const docDir = path.join(BRIDGE, 'docs', '交接包-20261118');
          const jobs = {
            'check:verify': ['交接核对', [path.join(docDir, 'verify.mjs')]],
            'check:verifyfull': ['全量核对', [path.join(docDir, 'verify.mjs'), '--full']],
            'check:audit': ['全量审计', [path.join(BRIDGE, 'scripts', 'test-audit.mjs')]],
            'check:mcp': ['MCP 检查', [path.join(BRIDGE, 'scripts', '_mcp-smoke.mjs')]],
            'check:selftest': ['DSH 自检', [path.join(BRIDGE, 'src', 'self-test.js'), dshBase(), '只回复两个字：收到']],
          };
          const [name, argv] = jobs[action];
          const job = runJob(name, argv);
          out.detail = `已开始：${name}（结果在下方「运维与核对」里自动刷新）`;
          out.job = job.id;
          break;
        }
        default: out.ok = false; out.detail = '未知动作：' + action;
      }
      return json(res, 200, out);
    }
    json(res, 404, { ok: false, error: 'not found' });
  } catch (e) {
    json(res, 500, { ok: false, error: e?.message || String(e) });
  }
});

setTimeout(() => { try { cleanupDaily(); } catch {} }, 5000);
// kl 守护：面板一启动就开始盯（有 .kl-want-running 才补拉）
setTimeout(() => { void klWatchdog(); }, 8000);
setInterval(() => { void klWatchdog(); }, 30000).unref?.();
setTimeout(() => { ensureTray(); }, 8000);
// 上次开着「防自动待机」就接着开（这是面板自己的偏好，不碰开机自启）。
// ensureAwake 会先看有没有还在管事的守护——重开面板不会叠出第二份。
setTimeout(() => { if (awakePrefOn()) void ensureAwake(); }, 9000);
setTimeout(() => { void autoBootSequence(); }, 6000);
setTimeout(() => { void bootstrapInject('面板启动'); }, 3000);
setInterval(() => { try { cleanupDaily(); } catch {} }, 6 * 3600 * 1000).unref?.();

// ── 2026-11-13：空闲期主动回收内存 ────────────────────────────────────────
// 面板是长命进程，V8 只在堆涨到阈值才回收，峰值之后 RSS 会一直挂着。
// 这里在「60 秒没有请求」的空闲窗口里主动 gc 一次（需要 --expose-gc）；
// 没有暴露 gc 时静默跳过，不影响功能。
let panelLastGcAt = Date.now();
const IDLE_GC_MIN_IDLE_MS = 60 * 1000;
const IDLE_GC_MIN_GAP_MS = 5 * 60 * 1000;
function maybeIdleGc() {
  if (typeof global.gc !== 'function') return false;
  const now = Date.now();
  // 2026-11-13：堆压超过阈值就回收，不管是否空闲（防止长跑后堆贴近上限）
  const HEAP_PRESSURE_MB = 24;
  if (process.memoryUsage().heapUsed > HEAP_PRESSURE_MB * 1048576) {
    if (now - panelLastGcAt >= 30 * 1000) { panelLastGcAt = now; try { global.gc(); } catch {} return true; }
  }
  if (now - panelLastReqAt < IDLE_GC_MIN_IDLE_MS) return false;
  if (now - panelLastGcAt < IDLE_GC_MIN_GAP_MS) return false;
  panelLastGcAt = now;
  try { global.gc(); } catch { return false; }
  return true;
}
setInterval(() => { try { maybeIdleGc(); } catch {} }, 60 * 1000).unref?.();

// 手动触发（面板按钮）

// 监听 0.0.0.0：手机/局域网可以进（非本机请求先过 Basic 认证，见文件顶部）。
// 想只给本机用，设环境变量 PANEL_HOST=127.0.0.1。
const PANEL_HOST = process.env.PANEL_HOST || '0.0.0.0';
server.listen(PORT, PANEL_HOST, () => {
  console.log(`鲲澜控制面板: http://127.0.0.1:${PORT}（监听 ${PANEL_HOST}）`);
});
