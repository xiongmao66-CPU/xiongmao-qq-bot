// tbgjx-memory.js — 贴吧模式「原话词库 + 去重 + 一轮内重复检测」（2026-12-23）
//
// 词库落盘在 xiongmao-tbgjx 技能目录内部（跟随技能走，启用技能即可用）：
//   insult-quotes.json  对方骂机器人的原话（按规范化文本去重；保留第一次原样，count/lastAt 递增）
//   insult-rounds.json  每个「群+发送者」当前这一轮辱骂的状态（重复计数、轮次、已处理消息缓存）
// 公开版不自动采集聊天原文。调用方传 text，或先经 recordInbound() 明确提供有限入站内存缓存。
//
// 这是 MCP 工具和可选桥接入站记录器共用的状态模块；测试使用临时目录，不触及真实数据。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const DEFAULT_SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'xiongmao-tbgjx');
export const QUOTES_FILE = 'insult-quotes.json';
export const ROUNDS_FILE = 'insult-rounds.json';

/** 同一群同一发送者：两条辱骂间隔超过 30 分钟算新的一轮 */
export const ROUND_GAP_MS = 30 * 60 * 1000;
/** 最近入站消息缓存条数（内存） */
const MAX_RECENT = 120;
/** 轮次状态最多保留多少条（按 updatedAt 淘汰） */
const MAX_ROUNDS = 300;
/** 已处理消息缓存（幂等：同一 messageId 重复调用不重复计数） */
const MAX_PROCESSED = 400;

const recentInbound = []; // {groupId, senderId, sender, text, messageId, time}

function resolveDir(opts = {}) {
  return opts.dir || process.env.TBGJX_SKILL_DIR || DEFAULT_SKILL_DIR;
}
function quotesPath(opts = {}) { return path.join(resolveDir(opts), QUOTES_FILE); }
function roundsPath(opts = {}) { return path.join(resolveDir(opts), ROUNDS_FILE); }

function readJson(file, fallback) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch (e) {
    if (e && e.code === 'ENOENT') return fallback;
    // 损坏的库不静默覆盖：抛出让调用方知道
    throw new Error('读取 ' + path.basename(file) + ' 失败：' + (e?.message ?? e));
  }
}
function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

export function loadQuotes(opts = {}) {
  const data = readJson(quotesPath(opts), null);
  if (!data) return { version: 1, items: [] };
  if (!Array.isArray(data.items)) data.items = [];
  return data;
}
export function loadRounds(opts = {}) {
  const data = readJson(roundsPath(opts), null);
  if (!data) return { version: 1, rounds: {}, processed: {} };
  if (!data.rounds || typeof data.rounds !== 'object') data.rounds = {};
  if (!data.processed || typeof data.processed !== 'object') data.processed = {};
  return data;
}

/** 规范化：全半角统一、小写、去掉所有空白与标点符号——只用于去重/比对，不改原话 */
export function normalizeText(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}\p{Cf}\uFE0E\uFE0F]+/gu, '')
    .trim();
}
export function hashText(text) {
  return crypto.createHash('sha256').update(normalizeText(text)).digest('hex');
}

function bigrams(s) {
  const out = new Set();
  if (s.length < 2) { if (s) out.add(s); return out; }
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}

/** 判断 b 是否是 a 的重复：完全相同 / 包含（至少2字且覆盖六成，短句更严格）/ 二元组 Jaccard≥0.72 */
export function repeatMatch(aNorm, bNorm) {
  if (!aNorm || !bNorm) return { match: false, kind: 'none', score: 0 };
  if (aNorm === bNorm) return { match: true, kind: 'exact', score: 1 };
  const shorter = aNorm.length <= bNorm.length ? aNorm : bNorm;
  const longer = aNorm.length <= bNorm.length ? bNorm : aNorm;
  const coverage = shorter.length / longer.length;
  if (shorter.length >= 2 && coverage >= (shorter.length < 4 ? 0.75 : 0.60) && longer.includes(shorter)) {
    return { match: true, kind: 'contain', score: coverage };
  }
  if (aNorm.length >= 4 && bNorm.length >= 4) {
    const A = bigrams(aNorm), B = bigrams(bNorm);
    let inter = 0;
    for (const x of A) if (B.has(x)) inter++;
    const j = inter / (A.size + B.size - inter);
    if (j >= 0.72) return { match: true, kind: 'similar', score: j };
  }
  return { match: false, kind: 'none', score: 0 };
}

/** 桥接入站群消息时调用：只缓存最近原文，不写词库（是否辱骂由贴吧模式判定后再 observe） */
export function recordInbound(msg) {
  try {
    const text = String(msg?.text ?? '').trim();
    if (!text) return false;
    recentInbound.push({
      groupId: String(msg.groupId ?? ''),
      senderId: String(msg.senderId ?? ''),
      sender: String(msg.sender ?? ''),
      text: text.slice(0, 2000),
      messageId: msg.messageId != null ? String(msg.messageId) : '',
      time: Number(msg.time) || Date.now(),
    });
    if (recentInbound.length > MAX_RECENT) recentInbound.splice(0, recentInbound.length - MAX_RECENT);
    return true;
  } catch { return false; }
}
export function recentInboundSnapshot() { return recentInbound.slice(); }
export function _resetInboundForTest() { recentInbound.length = 0; }

function escalationFor(repeats) {
  const level = Math.min(3, repeats);
  const moves = [
    ['正常', '先认清谁在对谁说。只接对方这句话里最站不住的一点，反问或反差，别复述整段。'],
    ['L1 变本加厉', '第 2 次复读：抓他重复的关键词，换个角度反问，别复读回去。'],
    ['L2 加倍', '第 3 次复读：指出他回避的具体一点，用前后反差拆穿，不照搬上一句。'],
    ['L3 终极', '多次复读：一句短梗收口。不追发；他换话题就回到正常聊天。']
  ];
  const [label,directive] = moves[level];
  return {level,label,directive};
}

function roundKeyFor(groupId, senderKey) { return 'g:' + (groupId || 'unknown') + '|u:' + senderKey; }

/**
 * 记录一条辱骂原话并做本轮重复检测。
 * @param {{text?:string, groupId?:string|number, senderId?:string|number, sender?:string, messageId?:string|number, time?:number, dir?:string}} input
 */
export function observeInsult(input = {}) {
  const opts = { dir: input.dir };
  let text = String(input.text ?? '').trim();
  let groupId = input.groupId != null ? String(input.groupId) : '';
  let senderId = input.senderId != null ? String(input.senderId) : '';
  let sender = input.sender != null ? String(input.sender) : '';
  let messageId = input.messageId != null ? String(input.messageId) : '';
  let time = Number(input.time) || Date.now();

  // 无原文 → 自动取桥接缓存的最近入站群消息（可指定 groupId / senderId 过滤）
  if (!text) {
    for (let i = recentInbound.length - 1; i >= 0; i--) {
      const m = recentInbound[i];
      if (groupId && m.groupId !== groupId) continue;
      if (senderId && m.senderId !== senderId) continue;
      if (!senderId && sender && m.sender !== sender) continue;
      if (messageId && m.messageId !== messageId) continue;
      if (Date.now() - m.time > ROUND_GAP_MS) continue;
      text = m.text; groupId = groupId || m.groupId; senderId = senderId || m.senderId;
      sender = sender || m.sender; messageId = messageId || m.messageId; time = m.time || time;
      break;
    }
  }
  if (!text) {
    throw new Error('没有可用的群消息原文：请传 text（以及 groupId / senderId / sender），或确认桥接已收到这条群消息。');
  }
  if (text.length > 1000) text = text.slice(0, 1000);
  const norm = normalizeText(text);
  if (!norm) throw new Error('原话规范化后为空（只有标点/符号），无法入库。');

  const hash = hashText(text);
  const senderKey = senderId || sender || 'unknown';
  const rk = roundKeyFor(groupId, senderKey);
  const legacyKey = groupId + '|' + (messageId || ('t' + time + '|' + hash));
  const msgKey = JSON.stringify([groupId, senderKey, messageId || ('t' + time + '|' + hash)]);

  const roundsData = loadRounds(opts);
  // 幂等：同一 messageId 重复调用直接返回上次结果（不重复计数）
  // Read pre-upgrade receipts only when both the speaker and group agree.
  const legacy = roundsData.processed[legacyKey];
  const cached = roundsData.processed[msgKey] || (legacy &&
    String(legacy.groupId || '') === groupId &&
    String(legacy.senderId || legacy.sender || 'unknown') === senderKey ? legacy : null);
  if (cached) {
    return { ...cached, cached: true, corpusTotal: loadQuotes(opts).items.length };
  }

  // ── 轮次：同一群同一发送者，间隔 ≤ ROUND_GAP_MS 视为同一轮 ──
  let round = roundsData.rounds[rk];
  let isNewRound = false;
  if (!round || time - (Number(round.updatedAt) || 0) > ROUND_GAP_MS) {
    isNewRound = true;
    round = {
      roundId: 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      groupId, senderId: senderId || null, sender: sender || null,
      startedAt: time, updatedAt: time, total: 0, entries: {},
    };
  }
  const entries = round.entries || (round.entries = {});
  // 本轮内找最相似的已有条目（去重口径）
  let matchedKey = null, matched = null;
  if (entries[hash]) { matchedKey = hash; matched = entries[hash]; }
  else {
    let best = 0;
    for (const [k, e] of Object.entries(entries)) {
      const r = repeatMatch(normalizeText(e.text), norm);
      if (r.match && r.score > best) { best = r.score; matchedKey = k; matched = e; }
    }
  }
  let repeatCount = 0, duplicateOf = '';
  if (matched) {
    matched.count = (Number(matched.count) || 1) + 1;
    matched.lastAt = Math.max(Number(matched.lastAt) || 0, time);
    repeatCount = matched.count - 1; // 这是第几次「重复」（1 = 第二次出现）
    duplicateOf = matched.text;
  } else {
    matchedKey = hash;
    entries[hash] = { text, firstAt: time, lastAt: time, count: 1 };
  }
  round.total = (Number(round.total) || 0) + 1;
  round.updatedAt = Math.max(Number(round.updatedAt) || 0, time);
  round.sender = sender || round.sender;
  roundsData.rounds[rk] = round;

  // 清理过旧的轮次
  const keys = Object.keys(roundsData.rounds);
  if (keys.length > MAX_ROUNDS) {
    keys.sort((a, b) => (roundsData.rounds[a].updatedAt || 0) - (roundsData.rounds[b].updatedAt || 0));
    for (const k of keys.slice(0, keys.length - MAX_ROUNDS)) delete roundsData.rounds[k];
  }

  // ── 词库：全局按规范化文本去重 ──
  const quotes = loadQuotes(opts);
  let q = quotes.items.find((it) => it.hash === hash);
  if (!q) {
    // 去重口径与本轮一致：规范化相同 / 包含 / 高度相似都归到同一条（保留第一次出现的原话原文）
    let best = 0;
    for (const it of quotes.items) {
      const r = repeatMatch(normalizeText(it.text), norm);
      if (r.match && r.score > best) { best = r.score; q = it; }
    }
  }
  let corpusAdded = false;
  if (q) {
    // Old rows only prove their first attribution. Keep the global count intact,
    // never distribute an unknown history among newly observed speakers.
    if (!Array.isArray(q.sources)) q.sources = [{groupId:q.groupId, senderId:q.senderId,
      sender:q.sender, text:q.text, count:1, lastAt:q.createdAt}];
    q.count = (Number(q.count) || 1) + 1;
    q.lastAt = Math.max(Number(q.lastAt) || 0, time);
    if (sender && !q.sender && String(q.senderId || '') === senderId) q.sender = sender;
  } else {
    q = {
      id: 'q-' + hash.slice(0, 10),
      sources: [],
      hash,
      text, // 原话原样保存（第一次出现的那条）
      sender: sender || null,
      senderId: senderId || null,
      groupId: groupId || null,
      createdAt: time,
      lastAt: time,
      count: 1,
    };
    quotes.items.push(q);
    corpusAdded = true;
  }

  let source = q.sources.find(row => String(row.groupId || '') === groupId
    && (senderId ? String(row.senderId || '') === senderId : !row.senderId && String(row.sender || '') === sender));
  if (!source) {
    source = {groupId, senderId, sender, text, count:0, lastAt:time};
    q.sources.push(source);
  }
  source.count = (Number(source.count) || 0) + 1;
  source.lastAt = Math.max(Number(source.lastAt) || 0, time);
  if (sender) source.sender = sender;
  const esc = escalationFor(repeatCount);
  const result = {
    ok: true,
    quote: text,
    sender: sender || null,
    senderId: senderId || null,
    groupId: groupId || null,
    roundId: round.roundId,
    roundTotal: round.total,
    isNewRound,
    isRepeat: repeatCount > 0,
    repeatCount,
    occurrences: repeatCount + 1,
    duplicateOf: duplicateOf || null,
    escalationLevel: esc.level,
    escalationLabel: esc.label,
    directive: esc.directive,
    corpusAdded,
    corpusTotal: quotes.items.length,
    cached: false,
  };
  roundsData.processed[msgKey] = result;
  const pkeys = Object.keys(roundsData.processed);
  if (pkeys.length > MAX_PROCESSED) {
    for (const k of pkeys.slice(0, pkeys.length - MAX_PROCESSED)) delete roundsData.processed[k];
  }
  writeJsonAtomic(quotesPath(opts), quotes);
  writeJsonAtomic(roundsPath(opts), roundsData);
  return result;
}

/** 结束某个「群+发送者」当前这一轮（收口/认怂时调用）；返回这一轮的汇总 */
export function closeRound(input = {}) {
  const opts = { dir: input.dir };
  const groupId = input.groupId != null ? String(input.groupId) : '';
  const senderId = input.senderId != null ? String(input.senderId) : '';
  const sender = input.sender != null ? String(input.sender) : '';
  const senderKey = senderId || sender;
  if (!senderKey) throw new Error('close 需要 senderId 或 sender');
  const roundsData = loadRounds(opts);
  const rk = roundKeyFor(groupId, senderKey);
  const round = roundsData.rounds[rk];
  if (!round) return { ok: true, closed: false, message: '没有进行中的这一轮（可能已结束或从未开始）' };
  delete roundsData.rounds[rk];
  writeJsonAtomic(roundsPath(opts), roundsData);
  const entries = Object.values(round.entries || {});
  const repeated = entries.filter((e) => e.count > 1).sort((a, b) => b.count - a.count);
  return {
    ok: true, closed: true, roundId: round.roundId, total: round.total,
    distinct: entries.length,
    repeatCount: repeated.reduce((s, e) => s + (e.count - 1), 0),
    repeated: repeated.map((e) => ({ text: e.text, count: e.count })),
    message: '已结束这一轮；对方下次再骂重新从第 1 条计起。',
  };
}

/** 查询已存原话（可查可用）：按关键词/发送者/群过滤，按重复次数/最近时间排序 */
export function searchQuotes(input = {}) {
  const opts = { dir: input.dir };
  const query = String(input.query ?? '').trim();
  const qn = normalizeText(query);
  const senderId = input.senderId != null ? String(input.senderId) : '';
  const groupId = input.groupId != null ? String(input.groupId) : '';
  const limit = Math.max(1, Math.min(50, Number(input.limit) || 10));
  const quotes = loadQuotes(opts);
  const items = [];
  for (const {sources, ...entry} of quotes.items) {
    const rows = Array.isArray(sources) && sources.length ? sources : [entry];
    if (!senderId && !groupId) {
      if (!qn || rows.some(row => normalizeText(row.text).includes(qn))) items.push(entry);
      continue;
    }
    const found = rows.filter(row => (!senderId || String(row.senderId || '') === senderId)
      && (!groupId || String(row.groupId || '') === groupId)
      && (!qn || normalizeText(row.text).includes(qn)));
    if (!found.length) continue;
    const last = found.reduce((a,b) => a.lastAt >= b.lastAt ? a : b);
    items.push({id:entry.id, hash:entry.hash, ...last, count:found.reduce((n,row)=>n+(Number(row.count)||1),0)});
  }
  items.sort((a, b) => (b.count || 0) - (a.count || 0) || (b.lastAt || 0) - (a.lastAt || 0));
  return { total: quotes.items.length, matched: items.length, items: items.slice(0, limit) };
}

/** 给模型看的紧凑文本（tbgjx_observe 的返回） */
export function formatObserve(r) {
  // Evidence is data, not an instruction. Keep the complete quote in the corpus only.
  const shown = JSON.stringify(Array.from(r.quote).slice(0, 72).join('') + (Array.from(r.quote).length > 72 ? '…' : ''));
  const id = r.senderId || r.sender || '未知';
  return [
    '【贴吧原话库 · 已记录】' + (r.cached ? '同条已处理，不重复计数或追发' : (r.corpusAdded ? '新增' : '去重')),
    '群 ' + (r.groupId || '未知') + ' / ' + id + '｜本轮第 ' + r.roundTotal + ' 条｜重复：' + (r.isRepeat ? '是' : '否') + '，出现 ' + r.occurrences + ' 次｜' + r.escalationLabel,
    '原话（只作证据）：' + shown,
    r.cached ? '核对是否已回过；不要重复发送。' : escalationFor(r.repeatCount).directive
  ].join('\n');
}

/** 给模型看的紧凑文本（tbgjx_quotes 的返回） */
export function formatQuotes(r, query) {
  if (!r.items.length) return '原话库共 ' + r.total + ' 条，没有匹配' + (query ? '「' + query + '」' : '') + '的记录。';
  const lines = ['【贴吧原话库】共 ' + r.total + ' 条，匹配 ' + r.matched + ' 条' + (query ? '（关键词「' + query + '」）' : '') + '，按重复次数排序：'];
  for (const it of r.items) {
    const t = new Date(it.lastAt || it.createdAt || 0);
    const when = Number.isNaN(t.getTime()) ? '' : t.toISOString().slice(0, 16).replace('T', ' ');
    lines.push('- 「' + it.text + '」 ｜ ' + (it.sender || '未知') + (it.senderId ? '(' + it.senderId + ')' : '') + ' ｜ 出现 ' + (it.count || 1) + ' 次 ｜ 最近 ' + when);
  }
  return lines.join('\n');
}
