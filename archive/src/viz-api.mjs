// ─── 三面板只读数据聚合层（Lysmor 移植）──────────────────────────────────
// 生命面板 / 3D 大平层 / 全量画像。2026-11-26，t2。
//
// 设计边界（对齐 docs/移植方案-Lysmor三面板.md 的契约）：
//   1. 只读。不写她的任何状态，也不产生「被观察」事件。绝不调用
//      saveHomeState / saveRoomState / saveGraph / appendDigest / searchDigest /
//      searchTranscript / remember / correctMemory / bumpRelation / markPromiseReminded。
//      会话摘要与日记一律自己 readFileSync + split（searchDigest / searchTranscript 会写 hits）。
//   2. fail-open。任何异常都不抛给 HTTP 层：调用方永远拿到 JSON + 200，
//      读不到主数据时给 ok:false（同时附安全默认值），绝不影响聊天主路径。
//   3. 不编数据。鲲澜没有的模型（情绪 valence / 激素 / 周期 / 生病 / 3D 平面图细节）
//      返回 null + available:false，并在 missing[] 里列出来，由前端显式标「无数据」。
//      不照抄 Lysmor 的 mood.get(x, 0.45) 假兜底。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = path.dirname(fileURLToPath(import.meta.url));
export const VIZ_VERSION = 1;

// 识海里算「人」的标签（派生 brainviz 的 type=person → 颞叶脑区）。
const PERSON_TAGS = ['熊猫', '老爸', '主人', '老婆', '家人', '妈妈'];
// level → importance 基值（0-1）；再和 weight 归一值混合，见 importanceOf。
const LEVEL_IMPORTANCE = { core: 1, important: 0.62, normal: 0.4 };
// brainviz 的八个脑区（颜色/角色照抄 Lysmor BRAIN_REGIONS，语义不变）。
const REGIONS = [
  { key: 'brainstem', name: '脑干', role: '世界之魂', color: '#8ab4ff', hint: '她的身份、承诺、最核心的设定' },
  { key: 'amygdala', name: '杏仁核', role: '情绪核心', color: '#fb7185', hint: '带喜怒哀乐的记忆，记得最久' },
  { key: 'hippocampus', name: '海马体', role: '编码索引', color: '#67e8f9', hint: '三天内刚形成、还在编码' },
  { key: 'prefrontal', name: '前额叶', role: '检索决策', color: '#a78bfa', hint: '被反复想起、路径已经固化' },
  { key: 'scn', name: '视交叉上核', role: '静默节律', color: '#fbbf24', hint: '很久没被碰过，正在安静淡出' },
  { key: 'temporal', name: '颞叶', role: '社会关系', color: '#34d399', hint: '人物与关系' },
  { key: 'parietal', name: '顶叶', role: '因果线索', color: '#f472b6', hint: '事实与话题' },
  { key: 'association', name: '联合皮层', role: '扩展联想', color: '#94a3b8', hint: '边角料，靠联想才捞得回来' }
];

// ── 小工具 ────────────────────────────────────────────────────────────────
function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
function num(v, d = 0) {
  const x = Number(v);
  return Number.isFinite(x) ? x : d;
}
function round(n, p = 3) {
  const f = Math.pow(10, p);
  return Math.round(num(n) * f) / f;
}
function round01(n, p = 3) {
  const f = Math.pow(10, p);
  return Math.round(clamp01(n) * f) / f;
}
function pad2(n) {
  return String(n).padStart(2, '0');
}
function hhmm(ms) {
  const t = Number(ms);
  if (!Number.isFinite(t) || t <= 0) return null;
  const d = new Date(t);
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
function isoOfMs(ms) {
  const t = Number(ms);
  if (!Number.isFinite(t) || t <= 0) return null;
  try { return new Date(t).toISOString(); } catch { return null; }
}
function isoOfSec(sec) {
  const t = Number(sec);
  if (!Number.isFinite(t) || t <= 0) return null;
  try { return new Date(t * 1000).toISOString(); } catch { return null; }
}
function oneLine(s, max) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max);
}
function intOr(params, key, def, min, max) {
  let raw = null;
  try { raw = params && params.get ? params.get(key) : null; } catch { raw = null; }
  // 注意：Number(null) === 0、Number('') === 0，都「有限」，会用错默认值（曾让 /api/viz/portrait
  // 不带参数时只返回 1 条）。这里必须先挡掉缺省/空串。
  if (raw === null || raw === undefined || raw === '') return def;
  const v = Number(raw);
  if (!Number.isFinite(v)) return def;
  const i = Math.trunc(v);
  if (i < min) return min;
  if (i > max) return max;
  return i;
}
function readJsonSafe(file) {
  try {
    let t = fs.readFileSync(file, 'utf8');
    if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
    return JSON.parse(t);
  } catch { return null; }
}
function readJsonlSafe(file) {
  try {
    let t = fs.readFileSync(file, 'utf8');
    if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
    const out = [];
    for (const line of t.split(/\r?\n/)) {
      if (!line) continue;
      try { out.push(JSON.parse(line)); } catch { /* 坏行丢掉，不拦整份 */ }
    }
    return out;
  } catch { return []; }
}
// 六个窗（和 Lysmor houseviz window_key 完全一致）。
function windowKey(hour) {
  const h = Number(hour) || 0;
  if (h >= 5 && h < 7) return 'dawn';
  if (h >= 7 && h < 11) return 'morning';
  if (h >= 11 && h < 14) return 'noon';
  if (h >= 14 && h < 17) return 'afternoon';
  if (h >= 17 && h < 20) return 'evening';
  return 'night';
}
// 最近一次聊天活动（毫秒）。只读 token 账本末 400 行，不写任何东西。
function lastActivityMs(bridgeRoot) {
  const file = path.join(bridgeRoot, 'state', 'token-usage.jsonl');
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const lines = text.split(/\r?\n/).filter(Boolean).slice(-400);
  let last = null;
  for (const line of lines) {
    try {
      const e = JSON.parse(line);
      const t = num(e.t);
      if (t > 0 && (last === null || t > last)) last = t;
    } catch { /* 坏行忽略 */ }
  }
  return last;
}

// ── 端点实现 ──────────────────────────────────────────────────────────────

// 2026-11-27：生命面板已按用户指令移除，lifeInner 保留但不再挂到路由（createVizApi 不导出 life）。
// 情绪/激素/周期/生病这些鲲澜真没有，一律 null + available:false（不给 0.45 假值）。
async function lifeInner(ctx, params, at) {
  const mods = await ctx.mods();
  const hm = mods.home;
  const now = Date.now();
  const warnings = [];
  const stateFile = path.join(ctx.bridgeRoot, 'data', 'home', 'state.json');
  const parsed = readJsonSafe(stateFile);
  const primaryOk = !!parsed;
  if (!primaryOk) warnings.push('data/home/state.json 读不到或不是合法 JSON，已用空状态兜底');

  const base = primaryOk ? hm.normalizeHomeState(parsed, now) : hm.emptyHomeState(now);
  const stepped = hm.advanceHomeState(base, now, {});
  const state = stepped.state;
  const view = hm.homeView(state, now, {});
  const needs = state.needs || {};
  const words = (view.body && view.body.words) || {};

  let relation = null;
  try {
    const rel = mods.relations;
    const r = rel.getRelation('owner');
    relation = {
      person: 'owner',
      stage: r.stage || null,
      closeness: num(r.closeness, 0),
      trust: num(r.trust, 0),
      possessiveness: num(r.possessiveness, 0),
      note: oneLine(r.note, 120),
      narrative: rel.relationNarrative(r),
      updated_at: num(r.updatedAt) || null
    };
  } catch (e) {
    warnings.push('relations 读不出来：' + oneLine(e && e.message ? e.message : e, 160));
  }

  // 最近吃到/喝到：她自己的 eventLog，真实数据（不是猜的）。
  const intake = { last_meal_name: null, last_meal_at: null, last_drink_name: null, last_drink_at: null };
  const log = Array.isArray(state.eventLog) ? state.eventLog : [];
  for (let i = log.length - 1; i >= 0; i -= 1) {
    const e = log[i] || {};
    const type = String(e.type || '');
    if (!intake.last_meal_name && (type === 'eat' || type === 'feed' || type === 'snack')) {
      intake.last_meal_name = oneLine(e.text, 60) || type;
      intake.last_meal_at = num(e.at) || null;
    }
    if (!intake.last_drink_name && (type === 'drink' || type === 'water')) {
      intake.last_drink_name = oneLine(e.text, 60) || type;
      intake.last_drink_at = num(e.at) || null;
    }
    if (intake.last_meal_name && intake.last_drink_name) break;
  }

  const asleep = view.her.asleep === true;
  const sleepKind = asleep ? (state.kind === 'nap' || state.kind === 'doze' ? 'nap' : 'sleep') : null;
  const pain = round(state.needs.pain, 4);

  const payload = {
    ok: primaryOk,
    api: 'life',
    now,
    clock: view.clock,
    hour: view.hour,
    daypart: view.daypart,
    sky: view.sky,
    night: view.night,
    asleep,
    sleep_kind: sleepKind,
    kind: view.her.kind,
    activity: view.her.activity,
    room: view.her.room,
    room_name: view.her.roomName,
    spot: view.her.spot,
    spot_label: view.her.spotLabel,
    pose: view.her.pose,
    needs: {
      hunger: round(needs.hunger, 4),
      thirst: round(needs.thirst, 4),
      energy: round(needs.energy, 4),
      bladder: round(needs.bladder, 4),
      pain
    },
    // 平铺一份，方便前端照抄 lifeviz 的 s.hunger 读法
    hunger: round(needs.hunger, 4),
    thirst: round(needs.thirst, 4),
    energy: round(needs.energy, 4),
    bladder: round(needs.bladder, 4),
    pain,
    words,
    hunger_text: words.hunger || '',
    thirst_text: words.thirst || '',
    energy_text: words.energy || '',
    pain_text: words.pain || '',
    discomfort: pain >= 0.45,
    relation,
    intake,
    // 下面是鲲澜真的没有的东西：显式不可用，不要拿 0.45 之类的默认值糊上去。
    emotion: {
      available: false,
      valence: null,
      energy: null,
      clinginess: null,
      loneliness: null,
      level: null,
      reason: '鲲澜没有情绪模型（homeView().emotion 恒为 null，情绪由 DSH 侧插件负责）'
    },
    sick: { available: false, value: null, cause: null, severity: null, reason: '鲲澜只有 pain，没有病原/发烧/恢复模型' },
    cycle: { available: false, phase: null, day: null, reason: '鲲澜没有周期模型' },
    hormones: {
      available: false,
      fields: {},
      reason: 'lifeviz 的 126 个生理/激素字段来自 AstrBot companion_mood 插件，鲲澜无等价模型'
    },
    missing: [
      'emotion.valence', 'emotion.energy', 'emotion.clinginess', 'emotion.loneliness', 'emotion.level',
      'hormones.*', 'cycle.phase', 'cycle.day', 'sick.cause', 'sick.severity', 'sick.recovery',
      'taste', 'token_balance', 'dominance', 'anger', 'sadness'
    ],
    warnings,
    source: { state: 'data/home/state.json', relations: 'data/关系/relations.json' },
    meta: {
      state_file: stateFile,
      state_updated_at: num(parsed && parsed.updatedAt) || null,
      tick_at: num(state.lastTickAt) || null,
      elapsed_ms_capped: !!primaryOk && num(state.lastTickAt) > 0 && now - num(state.lastTickAt) > 8 * 3600000,
      needs_precision: 4
    }
  };
  return payload;
}

// GET /api/viz/house —— 3D 大平层：她此刻在哪个房间、哪一格、正在做什么、最近 15 分钟发生了什么。
// 复用 src/home-state.js 的 homeView / advanceHomeState（纯逻辑，不落盘）与 room-state.js 的 roomView。
async function houseInner(ctx, params, at) {
  const mods = await ctx.mods();
  const hm = mods.home;
  const now = Date.now();
  const warnings = [];
  const stateFile = path.join(ctx.bridgeRoot, 'data', 'home', 'state.json');
  const parsed = readJsonSafe(stateFile);
  const primaryOk = !!parsed;
  if (!primaryOk) warnings.push('data/home/state.json 读不到，已用空状态兜底（房间会显示初始位置）');

  const base = primaryOk ? hm.normalizeHomeState(parsed, now) : hm.emptyHomeState(now);
  const stepped = hm.advanceHomeState(base, now, {});
  const state = stepped.state;
  const view = hm.homeView(state, now, {});

  // 房间自己的数据（好感度/来访/留言）：读不到就是空房间，不算失败。
  const roomFile = path.join(ctx.bridgeRoot, 'data', 'home', 'room.json');
  let room = null;
  try {
    const rm = mods.room;
    const roomState = rm.loadRoomState(roomFile, now);
    room = rm.roomView(roomState, now);
    if (!fs.existsSync(roomFile)) warnings.push('data/home/room.json 还不存在（她第一次被摸之前不会有），好感度按 0 起算');
  } catch (e) {
    warnings.push('room-state 读不出来：' + oneLine(e && e.message ? e.message : e, 160));
  }

  const routePts = Array.isArray(view.her.route) ? view.her.route : [];
  const route = routePts.map(function (p) { return [round(p[0], 3), round(p[1], 3)]; });
  const lastAct = lastActivityMs(ctx.bridgeRoot);
  const silenceMin = lastAct ? Math.max(0, Math.round(((now - lastAct) / 60000) * 10) / 10) : null;
  const body = view.body || {};
  const words = body.words || {};

  const payload = {
    ok: primaryOk,
    api: 'house',
    now,
    now_s: round(now / 1000, 3),
    time_unit: 'ms',
    // 前端路线插值注意：Lysmor 原版 routePos 是 (t - route_at) * speed，t/route_at 都是「秒」。
    // 这里同时给 ms 与 s 两份，前端任选一种（推荐 route_at_s + now_s，可照抄原版函数）。
    route_at_s: state.route ? round(num(state.route.departAt) / 1000, 3) : null,
    speed_unit: 'm/s',
    clock: view.clock,
    hour: view.hour,
    daypart: view.daypart,
    sky: view.sky,
    night: view.night,
    window: windowKey(view.hour),
    her: {
      name: ctx.botName,
      room: view.her.room,
      room_name: view.her.roomName,
      spot: view.her.spot,
      spot_label: view.her.spotLabel,
      activity: view.her.activity,
      kind: view.her.kind,
      pose: view.her.pose,
      pos: view.her.pos,
      facing: view.her.facing,
      elev: view.her.elev,
      walking: view.her.walking,
      run_style: view.her.runStyle,
      speed: view.her.speed,
      route,
      route_at: state.route ? num(state.route.departAt) || null : null,
      route_at_s: state.route ? round(num(state.route.departAt) / 1000, 3) : null,
      eta_ms: view.her.etaMs,
      since: num(state.arrivedAt) || null,
      asleep: view.her.asleep,
      nap: view.her.asleep === true && (state.kind === 'nap' || state.kind === 'doze'),
      immobile: view.her.immobile,
      busy: view.her.busy,
      garden_work: view.her.gardenWork,
      bedside_water: view.her.bedsideWater,
      manual: oneLine(state.command && state.command.note, 80) || null,
      avatar: null
    },
    // 只用真实有的：body 五个 needs；情绪/消化/周期一律 null 并进 missing。
    mood: {
      energy: body.energy,
      hunger: body.hunger,
      thirst: body.thirst,
      bladder: body.bladder,
      pain: body.pain,
      words,
      emotion: null,
      level: null,
      valence: null,
      bowel: null,
      toilet: '',
      lonely: null,
      sad: null,
      anger: null,
      cycle: '',
      cramps: null,
      fridge: null,
      period_pain: null
    },
    body,
    env: {
      lamp: view.env.lamp,
      night: view.env.night,
      sky: view.env.sky,
      tv: view.her.kind === 'tv',
      video: null,
      unanswered: null,
      unread: null,
      silence_min: silenceMin,
      dad_talking: silenceMin !== null && silenceMin * 60 < 150,
      last_activity_at: lastAct,
      mode: view.env.mode,
      gateway: view.env.gateway,
      visits: view.env.visits,
      counts: view.env.counts
    },
    plan: {
      size: view.layout.size,
      rooms: view.layout.rooms,
      spots: view.layout.spots
    },
    plan_missing: ['slab', 'zones', 'windows', 'doors', 'furniture'],
    room,
    events: (view.events || []).map(function (e) {
      return {
        at: e.at,
        at_s: round(num(e.at) / 1000, 3),
        time: hhmm(e.at),
        ago: e.ago,
        type: e.type,
        text: e.text,
        room: e.room,
        room_name: e.roomName
      };
    }),
    event_ttl_ms: 15 * 60 * 1000,
    missing: [
      'mood.emotion', 'mood.level', 'mood.valence', 'mood.bowel', 'mood.toilet', 'mood.lonely',
      'mood.sad', 'mood.anger', 'mood.cycle', 'mood.cramps', 'mood.fridge', 'mood.period_pain',
      'env.video', 'env.unanswered', 'env.unread', 'her.avatar', 'plan.slab', 'plan.windows',
      'plan.doors', 'plan.furniture', 'plan.zones'
    ],
    warnings,
    source: { state: 'data/home/state.json', room: 'data/home/room.json', layout: 'src/home-state.js:HOME_LAYOUT' },
    meta: {
      state_file: stateFile,
      state_updated_at: num(parsed && parsed.updatedAt) || null,
      tick_at: num(state.lastTickAt) || null,
      route_points: route.length,
      pos_source: 'home-state.currentPosition(state, now)'
    }
  };
  return payload;
}

// GET /api/viz/portrait —— 全量画像（识海 + 遗忘曲线 + 会话摘要 + 日记）。
// 派生三个字段：importance(0-1)、links[].type（统一 related）、sentiment（恒 null）。
async function portraitInner(ctx, params, at) {
  const mods = await ctx.mods();
  const graph = mods.graph;
  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  const warnings = [];

  const graphFile = graph.graphFile();
  const exists = fs.existsSync(graphFile);

  const g = graph.loadGraph() || {};
  const rawNodes = Array.isArray(g.nodes) ? g.nodes : [];
  const rawEdges = Array.isArray(g.edges) ? g.edges : [];

  // 2026-11-27：ok 必须代表「真读到东西」，不能只看文件在不在。
  // 文件存在但 JSON 坏了/是空图谱时，loadGraph 会回落成 {}，此时给 ok:true + nodes 0 自相矛盾。
  const primaryOk = exists && rawNodes.length > 0;
  if (!exists) warnings.push('mind_graph.json 读不到，识海按空图谱返回');
  else if (!primaryOk) warnings.push('mind_graph.json 存在但解析后没有节点（可能损坏），识海按空图谱返回');

  const limit = intOr(params, 'limit', 500, 1, 2000);
  const offset = intOr(params, 'offset', 0, 0, 100000);
  const digestLimit = intOr(params, 'digests', 12, 0, 200);
  const diaryLimit = intOr(params, 'diary', 12, 0, 200);

  // 图本身的规模指标
  const wmax = rawNodes.reduce(function (m, n) { return Math.max(m, num(n.weight)); }, 0) || 10.58;
  const idSet = new Set(rawNodes.map(function (n) { return String(n.id); }));
  const degree = new Map();
  const edges = [];
  for (const e of rawEdges) {
    const a = String((e && e[0]) || '');
    const b = String((e && e[1]) || '');
    if (!a || !b || a === b) continue;
    if (!idSet.has(a) || !idSet.has(b)) continue;
    const w = num(e && e[2], 1);
    edges.push({ source: a, target: b, type: 'related', weight: round(w, 3) });
    degree.set(a, (degree.get(a) || 0) + 1);
    degree.set(b, (degree.get(b) || 0) + 1);
  }

  const levelCount = { core: 0, important: 0, normal: 0 };
  const nodes = [];
  for (const n of rawNodes) {
    const id = String(n.id);
    const level = String(n.level || 'normal');
    if (levelCount[level] === undefined) levelCount[level] = 0;
    levelCount[level] += 1;

    const tags = Array.isArray(n.tags) ? n.tags.map(String) : [];
    const kind = String(n.kind || '');
    const type = deriveType(tags, kind, level);
    const deg = degree.get(id) || 0;
    const weight = num(n.weight);
    const importance = importanceOf(level, weight, wmax);
    const created = num(n.created);
    const lastHitAt = num(n.lastHitAt);
    const ageDays = created ? Math.max(0, (now - created * 1000) / 86400000) : 0;
    const silentDays = lastHitAt ? Math.max(0, (now - lastHitAt * 1000) / 86400000) : ageDays;

    let strength = null;
    try { strength = graph.strengthOf(n); } catch { strength = null; }
    const R = strength && Number.isFinite(strength.R) ? round01(strength.R, 4) : null;
    const S = strength && Number.isFinite(strength.S) ? round(strength.S, 1) : null;
    const frozen = !!(strength && strength.frozen);
    const exempt = !!(strength && strength.exempt);
    const protectedNode = level === 'core' || exempt;
    const region = regionOf(type, kind, importance, ageDays, num(n.hits), silentDays);
    const phase = phaseOf(importance, ageDays);

    nodes.push({
      id,
      type,
      label: oneLine(n.text, 46),
      value: oneLine(n.text, 400),
      meta: {
        level,
        kind: kind || null,
        prov: n.prov || null,
        source: n.source || null,
        tags,
        weight: round(weight, 3),
        hits: num(n.hits),
        created,
        updated: num(n.updated) || null,
        lastHitAt: lastHitAt || null,
        raw: n.raw ? oneLine(n.raw, 200) : '',
        evidence: n.evidence === undefined ? null : n.evidence,
        dueAt: n.dueAt || null,
        status: n.status || null
      },
      degree: deg,
      importance,
      level,
      kind: kind || null,
      prov: n.prov || null,
      source: n.source || null,
      tags,
      weight: round(weight, 3),
      hits: num(n.hits),
      created,
      created_at: isoOfSec(created),
      updated: num(n.updated) || null,
      last_hit_at: lastHitAt || null,
      age_days: round(ageDays, 2),
      silent_days: round(silentDays, 1),
      retrievability: R,
      stability: S,
      frozen,
      exempt,
      protected: protectedNode,
      region,
      phase,
      sentiment: null
    });
  }

  nodes.sort(function (a, b) {
    if (b.importance !== a.importance) return b.importance - a.importance;
    if (b.weight !== a.weight) return b.weight - a.weight;
    return String(a.id).localeCompare(String(b.id));
  });

  const total = nodes.length;
  const pageNodes = nodes.slice(offset, offset + limit);
  const kept = new Set(pageNodes.map(function (n) { return n.id; }));
  const pageEdges = edges.filter(function (e) { return kept.has(e.source) && kept.has(e.target); });

  // 遗忘曲线 items（轻量版，避免整份 node 重复两遍）
  const items = pageNodes.map(function (n) {
    return {
      id: n.id,
      summary: oneLine(n.value, 160),
      importance: n.importance,
      age_days: n.age_days,
      accesses: n.hits,
      silent_days: n.silent_days,
      sentiment: null,
      stability: n.stability,
      clarity: n.retrievability,
      protected: n.protected,
      phase: n.phase,
      region: n.region,
      regions: [n.region],
      frozen: n.frozen,
      drop_today: null
    };
  });

  const regionRows = [];
  for (const r of REGIONS) {
    const group = items.filter(function (i) { return i.region === r.key; });
    if (!group.length) continue;
    const sum = group.reduce(function (a, i) { return a + num(i.clarity); }, 0);
    regionRows.push({
      key: r.key,
      name: r.name,
      role: r.role,
      color: r.color,
      hint: r.hint,
      count: group.length,
      avg_clarity: round(sum / group.length, 3)
    });
  }

  const phases = {};
  for (const i of items) phases[i.phase] = (phases[i.phase] || 0) + 1;

  const avgClarity = items.length
    ? round(items.reduce(function (a, i) { return a + num(i.clarity); }, 0) / items.length, 3)
    : 0;

  // 参考曲线：鲲澜是 FSRS-5（R=(1+F*t/S)^-0.5），不是 exp(-t/S)。
  // 给前端 stability(=S，单位天) + curve.kind='fsrs' + F，画图时换成 FSRS 公式。
  const F = 19 / 81;
  const S_NOTE = 3;
  const S_FACT = 7;
  const S_EVENT = 14;
  const profiles = [
    { name: '没被想起的小事', stability: S_NOTE, S: S_NOTE, importance: null, accesses: null, sentiment: null, note: 'note 类初始 S=3 天' },
    { name: '想起过几次', stability: S_FACT, S: S_FACT, importance: null, accesses: null, sentiment: null, note: 'fact/trait 初始 S=7 天' },
    { name: '带情绪的', stability: S_EVENT, S: S_EVENT, importance: null, accesses: null, sentiment: null, note: 'event/pending 初始 S=14 天' },
    { name: '常被想起的重要事', stability: round(S_FACT * 1.5, 1), S: round(S_FACT * 1.5, 1), importance: null, accesses: null, sentiment: null, note: 'owner 条目 S=7×1.5=10.5 天' }
  ];

  // 会话摘要 / 日记：自己读文件，不碰 searchDigest / searchTranscript（它们会写 hits）。
  const digestRows = [];
  let digestTotal = 0;
  try {
    const file = graph.digestFile();
    const rows = readJsonlSafe(file);
    digestTotal = rows.length;
    for (let i = rows.length - 1; i >= 0 && digestRows.length < digestLimit; i -= 1) {
      const r = rows[i] || {};
      digestRows.push({
        at: num(r.at) || null,
        time: isoOfMs(num(r.at)),
        kind: r.kind || null,
        key: r.key || null,
        text: oneLine(r.text, 160),
        hits: num(r.hits)
      });
    }
    if (!rows.length) warnings.push('会话摘要.jsonl 不存在或为空');
  } catch (e) {
    warnings.push('会话摘要读不出来：' + oneLine(e && e.message ? e.message : e, 160));
  }

  const diaryRows = [];
  let diaryTotal = 0;
  try {
    const rows = readJsonlSafe(diaryPath(ctx));
    diaryTotal = rows.length;
    for (let i = rows.length - 1; i >= 0 && diaryRows.length < diaryLimit; i -= 1) {
      const r = rows[i] || {};
      diaryRows.push({
        time: r['时间'] || null,
        title: r['标题'] || null,
        mood: r['心情'] || null,
        text: String(r['内容'] || ''),
        tags: Array.isArray(r['标签']) ? r['标签'].map(String) : [],
        change: r['变'] || null
      });
    }
    if (!rows.length) warnings.push('日记.jsonl 不存在或为空');
  } catch (e) {
    warnings.push('日记读不出来：' + oneLine(e && e.message ? e.message : e, 160));
  }

  let due = [];
  try { due = graph.duePromises(new Date(now)) || []; } catch { due = []; }

  const recent = nodes
    .slice()
    .sort(function (a, b) { return num(b.created) - num(a.created); })
    .slice(0, 6)
    .map(function (n) {
      return { id: n.id, text: oneLine(n.value, 140), created_at: n.created_at, importance: n.importance };
    });

  const latestDigest = digestRows.length ? digestRows[0] : null;
  const frozenCount = nodes.filter(function (n) { return n.frozen; }).length;

  const stats = {
    nodes: rawNodes.length,
    edges: edges.length,
    atoms: null,
    memories: digestTotal,
    latest: latestDigest ? latestDigest.text : (recent.length ? recent[0].text : ''),
    latest_time: latestDigest ? latestDigest.time : (recent.length ? recent[0].created_at : null),
    core: levelCount.core || 0,
    important: levelCount.important || 0,
    normal: levelCount.normal || 0,
    frozen: frozenCount,
    pending: nodes.filter(function (n) { return n.kind === 'pending'; }).length,
    due: due.length
  };

  const payload = {
    ok: primaryOk,
    api: 'portrait',
    now,
    graph: { nodes_total: rawNodes.length, edges_total: edges.length },
    stats,
    nodes: pageNodes,
    links: pageEdges,
    recent,
    decay: {
      model: {
        name: 'FSRS-5 (qq-bridge memory-decay)',
        curve: 'fsrs',
        F: round(F, 6),
        F_note: 'R(t) = (1 + F*t/S) ^ -0.5，t=S 时 R=0.9',
        S_MIN: 0.5,
        S_MAX: 3650,
        freeze_below: ctx.freezeBelow,
        protect_line: 0.7,
        decay_era: '2026-11-12T00:00:00+08:00',
        initial_stability: { note: 3, fact: 7, trait: 7, event: 14, pending: 14, owner_multiplier: 1.5 },
        initial_difficulty: 'ltm: clamp(8 - intimacy/15, 2, 8)',
        unsupported: ['base_rate', 'floor', 'cleanup_days', 'cleanup_importance', 'max_daily_drop', 'protected(importance>=0.7)']
      },
      items,
      regions: regionRows,
      phases,
      profiles,
      count: total,
      avg_clarity: avgClarity,
      today_drop: null,
      generated_at: now,
      source: 'src/memory-graph.js strengthOf() + src/memory-decay.js'
    },
    importance_model: {
      formula: '0.7 * level_base + 0.3 * min(1, weight / weight_max)',
      level_base: LEVEL_IMPORTANCE,
      weight_max: round(wmax, 3)
    },
    digests: digestRows,
    digest_total: digestTotal,
    diary: diaryRows,
    diary_total: diaryTotal,
    due,
    page: {
      limit,
      offset,
      total,
      returned: pageNodes.length,
      truncated: offset + pageNodes.length < total
    },
    missing: ['sentiment', 'stats.atoms', 'links[].type(真实关系类型)', 'node.type(原始类型)', 'decay.today_drop'],
    warnings,
    source: { graph: 'data/记忆/mind_graph.json', decay: 'data/记忆/decay.json', digests: 'data/记忆/会话摘要.jsonl', diary: 'data/日记/日记.jsonl' }
  };
  return payload;
}

// 日记文件位置：memory-graph.js 的 diaryFile() 没有 export，这里按同一套规则自己解析
// （config.memory.diaryDir 优先，否则 <bridgeRoot>/data/日记/日记.jsonl）。只读，不写。
function diaryPath(ctx) {
  let dir = '';
  const raw = readJsonSafe(path.join(ctx.bridgeRoot, 'config.json')) || {};
  const cfg = raw.memory || {};
  if (typeof cfg.diaryDir === 'string' && cfg.diaryDir.trim()) {
    try { dir = path.resolve(cfg.diaryDir); } catch { dir = ''; }
  }
  if (!dir) dir = path.join(ctx.bridgeRoot, 'data', '日记');
  return path.join(dir, '日记.jsonl');
}

// ── 派生规则 ──────────────────────────────────────────────────────────────
function deriveType(tags, kind, level) {
  if (tags.some(function (t) { return PERSON_TAGS.indexOf(t) >= 0; })) return 'person';
  if (kind === 'event') return 'memory';
  if (kind === 'fact') return 'fact';
  if (kind === 'pending') return 'topic';
  if (kind === 'note') return 'topic';
  if (level === 'core') return 'fact';
  return 'topic';
}

function importanceOf(level, weight, wmax) {
  const base = LEVEL_IMPORTANCE[String(level)] === undefined ? 0.4 : LEVEL_IMPORTANCE[String(level)];
  const w = wmax > 0 ? Math.min(1, num(weight) / wmax) : 0;
  return round01(0.7 * base + 0.3 * w, 3);
}

// 八脑区归属：顺序照抄 Lysmor _regions_for，只是 sentiment 恒为 null（这条分支永不命中）。
function regionOf(type, kind, importance, ageDays, accesses, silentDays) {
  if (importance >= 0.95) return 'brainstem';
  if (silentDays > 7) return 'scn';
  if (accesses >= 20) return 'prefrontal';
  if (ageDays < 1) return 'hippocampus';
  if (type === 'person') return 'temporal';
  if (type === 'fact' || type === 'topic') return 'parietal';
  if (importance < 0.45) return 'association';
  return 'association';
}

function phaseOf(importance, ageDays) {
  if (importance >= 0.7) return '刻在心里';
  if (ageDays < 1) return '还新鲜';
  if (importance >= 0.55) return '记得清楚';
  if (importance >= 0.45) return '有点模糊';
  if (importance >= 0.3) return '快忘了';
  return '几乎想不起';
}

// ── 工厂 ──────────────────────────────────────────────────────────────────
function guard(ctx, name, fn) {
  return async function (params) {
    const at = Date.now();
    let p = params;
    if (!p || typeof p.get !== 'function') {
      try { p = new URLSearchParams(params || ''); } catch { p = new URLSearchParams(''); }
    }
    try {
      const out = (await fn(ctx, p, at)) || {};
      const ok = out.ok === false ? false : true;
      const merged = Object.assign({ v: VIZ_VERSION, api: name, at }, out, { ok });
      // 契约要求 ok:false 时一定带 reason（调用方据此区分「没数据」和「坏了」）。
      if (!ok && !merged.reason) merged.reason = 'data_unavailable';
      return merged;
    } catch (e) {
      return {
        ok: false,
        v: VIZ_VERSION,
        api: name,
        at,
        reason: 'viz_api_failed',
        error: oneLine(e && e.message ? e.message : e, 300),
        warnings: ['聚合层内部异常，已按 fail-open 返回']
      };
    }
  };
}

export function createVizApi(options) {
  const opts = options || {};
  const bridgeRoot = path.resolve(opts.bridgeRoot || path.join(SRC, '..'));
  let cache = null;
  async function mods() {
    if (cache) return cache;
    const imp = function (file) { return import(pathToFileURL(path.join(SRC, file)).href); };
    const loaded = await Promise.all([
      imp('home-state.js'),
      imp('room-state.js'),
      imp('memory-graph.js'),
      imp('memory-decay.js'),
      imp('relations.js')
    ]);
    cache = { home: loaded[0], room: loaded[1], graph: loaded[2], decay: loaded[3], relations: loaded[4] };
    return cache;
  }

  // 配置只读一次（60 秒 TTL），拿 botName / freezeBelow。
  let cfgCache = null;
  let cfgAt = 0;
  function config() {
    const now = Date.now();
    if (cfgCache && now - cfgAt < 60000) return cfgCache;
    const raw = readJsonSafe(path.join(bridgeRoot, 'config.json')) || {};
    cfgCache = raw;
    cfgAt = now;
    return raw;
  }

  const ctx = {
    bridgeRoot,
    mods,
    get botName() {
      const c = config();
      return String(c.botName || '鲲澜');
    },
    get freezeBelow() {
      const c = config();
      const d = c.memory && c.memory.decay ? c.memory.decay : null;
      const v = d && Number(d.freezeBelow);
      return Number.isFinite(v) && v > 0 && v < 1 ? v : 0.5;
    }
  };

  return {
    version: VIZ_VERSION,
    bridgeRoot,
    house: guard(ctx, 'house', houseInner),
    portrait: guard(ctx, 'portrait', portraitInner)
  };
}

export default createVizApi;
