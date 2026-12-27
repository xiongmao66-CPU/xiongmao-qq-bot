// 分层记忆 L1「识海」+ L2 日记检索（四层记忆框架，2026-10-29 按小黑盒文章实现）。
//
// 数据全部落本地 JSON，不用第三方服务：
//   L0 人设  roles/<名>.md        —— 永远注入，不参与压缩
//   L1 识海  data\记忆\mind_graph.json —— 事实节点 + 权重/衰减/强化 + 图扩散
//   L2 日记  data\日记\日记.jsonl   —— 她自己写，按天存
//   L3 会话  DSH 内部历史           —— 可丢，丢了 L0/L1/L2 还在
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// 2026-11-12：遗忘曲线（移植自上游 qq-bridge 0.5.2 的 src/memory-decay.js，FSRS-5）。
// 纯 node 内置依赖、自带 try/catch，坏了也不会拦住桥接启动。
import { blendScore } from './embeddings.js';
import { createMemoryDecay, ltmUnitMeta } from './memory-decay.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const LEVELS = {
  core: { base: 10, halfLifeDays: 3650, cap: 12 },
  important: { base: 3, halfLifeDays: 30, cap: 5 },
  normal: { base: 1, halfLifeDays: 7, cap: 2.2 }
};
const MAX_NODES = 5000;
const EVICT_BELOW = 0.06;
const MERGE_SIM = 0.78;
const MAX_TEXT = 200;
const MAX_RAW = 80;

const STOPWORDS = new Set('的了是我你他她它在和与就都也吗呢啊吧哦哈这那有没不很太要会能说个些把被给对从到而且还但只又再已经什么怎么为什么可以没有不是'.split(''));

function loadConfig() {
  try {
    // 测试用 QQ_BRIDGE_DATA 指到临时目录时，优先读那里的 config.json
    // （和 relations.js 等模块的约定保持一致），这样「关掉遗忘曲线」这类开关也能被测到。
    const override = process.env.QQ_BRIDGE_DATA;
    const file = override ? path.join(override, 'config.json') : path.join(ROOT, 'config.json');
    let t;
    try { t = fs.readFileSync(file, 'utf8'); }
    catch { t = fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'); }
    if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
    return JSON.parse(t);
  } catch { return {}; }
}

export function memoryDir() {
  // 测试可以指到临时目录；生产不设就是 config / data/记忆。
  const override = process.env.QQ_BRIDGE_DATA;
  if (override) return path.join(override, '记忆');
  const cfg = loadConfig().memory ?? {};
  return typeof cfg.dir === 'string' && cfg.dir.trim() ? path.resolve(cfg.dir) : path.join(ROOT, 'data', '记忆');
}
export function graphFile() { return path.join(memoryDir(), 'mind_graph.json'); }

// ── 遗忘曲线（2026-11-12，移植自上游 memory-decay.js）───────────────────────
// 每条记忆按 FSRS-5 算「牢固度 S / 难度 D / 可提取度 R」：久不提就淡，
// 淡到 R < 0.5 就冻结——不再主动冒出来，但**原文永不删除**，被查到一次就解冻回鲜。
// 状态落在 data/记忆/decay.json，只存 id 和数字，不含任何原文。
let _decay = false;
function decay() {
  if (_decay !== false) return _decay;
  try {
    // 开关：config.json → memory.decay.enabled=false 可以整个关掉遗忘曲线（回到纯权重衰减）。
    const cfg = loadConfig();
    if (cfg?.memory?.decay?.enabled === false) { _decay = null; return _decay; }
    _decay = createMemoryDecay({
      statePath: path.join(memoryDir(), 'decay.json'),
      log: () => {},
      options: {
        ...(Number.isFinite(cfg?.memory?.decay?.freezeBelow) ? { freezeBelow: cfg.memory.decay.freezeBelow } : {}),
      },
    });
  } catch {
    _decay = null; // 加载失败就当没有，识海照常用
  }
  return _decay;
}

/**
 * 识海节点 → 遗忘曲线的 meta（只喂分类/时间/亲密度，不带正文）。
 *
 * `created` 会被抬到「记忆纪元」之后：遗忘曲线是本机 2026-11-12 才接上的，
 * 老节点（三年来写的那些）如果按真实 created 算，接上的当天就会集体跌破冻结线、
 * 一次性从召回里消失——那不是“会忘”，那是把记忆库清空。所以纪元之前的一律从纪元算起。
 */
const DECAY_ERA = Math.floor(Date.parse('2026-11-12T00:00:00+08:00') / 1000);
function decayMeta(node) {
  const created = Number(node?.created) || 0;
  const since = Math.max(created, DECAY_ERA);
  return ltmUnitMeta(
    {
      at: new Date(since * 1000).toISOString(),
      cat: String(node?.kind || 'note'),
      core: node?.level === 'core' || node?.kind === 'knowledge',
    },
    { intimacy: 80 }
  );
}

/** 某条记忆当前的牢固度；拿不到就返回 null（不影响召回）。 */
export function strengthOf(node) {
  const d = decay();
  if (!d || !node?.id) return null;
  return d.state('ltm:' + node.id, decayMeta(node));
}

// ── 约定到期提醒（2026-11-12，配合 kind=pending + dueAt）────────────────────
// 只做「找出来 + 记账」，叫不叫她、怎么说是桥接的事（see maybePromiseDueWake）。
const ymdLocal = (d = new Date()) => d.toLocaleDateString('sv-SE');

/** 还没被提醒过的、今天或已到期的约定（按到期日、等级排序）。 */
export function duePromises(now = new Date()) {
  const today = ymdLocal(now);
  const g = loadGraph();
  const out = [];
  for (const n of g.nodes) {
    if (n.kind !== 'pending' || !n.dueAt) continue;
    if (!isUsable(n)) continue;                  // 已取代/已纠正的不提醒
    if (n.status === 'candidate') continue;       // 她自己推断的约定先不提醒
    const due = String(n.dueAt).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) continue;
    if (due > today) continue;                    // 还没到
    // 这次到期已经提醒过就不再重复（dueRemindedFor 记下当时到期日）
    if (n.dueRemindedFor && n.dueRemindedFor >= due) continue;
    out.push({ id: n.id, text: n.text, dueAt: due, level: n.level, overdueDays: Math.round((Date.parse(today) - Date.parse(due)) / 86400000) });
  }
  out.sort((a, b) => (a.dueAt < b.dueAt ? -1 : a.dueAt > b.dueAt ? 1 : 0));
  return out;
}

/** 记下「这些约定已经提醒过」（按各自到期日），避免同一个到期日反复提醒。 */
export function markPromiseReminded(ids, now = Date.now()) {
  const want = new Set((ids ?? []).map(String));
  if (!want.size) return 0;
  const g = loadGraph();
  let n = 0;
  for (const node of g.nodes) {
    if (!want.has(String(node.id))) continue;
    const due = String(node.dueAt || '').slice(0, 10);
    node.dueRemindedFor = due;
    node.dueRemindedAt = Math.floor(now / 1000);
    node.updated = Math.floor(now / 1000);
    n += 1;
  }
  if (n) { saveGraph(g); }
  return n;
}
function diaryFile() {
  const cfg = loadConfig().memory ?? {};
  const dir = typeof cfg.diaryDir === 'string' && cfg.diaryDir.trim() ? path.resolve(cfg.diaryDir) : path.join(ROOT, 'data', '日记');
  return path.join(dir, '日记.jsonl');
}

export function loadGraph() {
  try {
    const g = JSON.parse(fs.readFileSync(graphFile(), 'utf8'));
    return { version: 1, nodes: Array.isArray(g.nodes) ? g.nodes : [], edges: Array.isArray(g.edges) ? g.edges : [] };
  } catch { return { version: 1, nodes: [], edges: [] }; }
}

function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}
export function saveGraph(g) {
  atomicWrite(graphFile(), JSON.stringify(g, null, 1));
  try { writeGraphMarkdown(g); } catch {}
}

/** 给人看的识海视图：每次保存时重建（机器人读的仍是 mind_graph.json）。 */
export function writeGraphMarkdown(g = loadGraph()) {
  const nodes = [...(g.nodes ?? [])].sort((a, b) => (LEVELS[b.level]?.cap ?? 0) - (LEVELS[a.level]?.cap ?? 0) || (Number(b.weight) || 0) - (Number(a.weight) || 0));
  const lines = ['# 小鲸鱼的识海（只读，自动生成）', '', '> 机器人读的是 mind_graph.json；这份只是给人看的排版。', ''];
  const byLevel = { core: [], important: [], normal: [] };
  for (const n of nodes) (byLevel[n.level] ?? byLevel.normal).push(n);
  const label = { core: '核心', important: '重要', normal: '普通' };
  for (const lv of ['core', 'important', 'normal']) {
    const list = byLevel[lv] ?? [];
    if (!list.length) continue;
    lines.push(`## ${label[lv]}（${list.length} 条）`, '');
    for (const n of list) {
      const w = Number(n.weight || 0).toFixed(1);
      const tags = (n.tags ?? []).join(' · ');
      const st = nodeState(n);
      const mark = st === 'active' ? '' : st === 'candidate' ? ' 〔候选·未确认〕' : st === 'superseded' ? ' 〔已被取代〕' : ' 〔已判错〕';
      lines.push(`- **${n.text}**${mark}`);
      lines.push(`  - 权重 ${w}${tags ? ' · ' + tags : ''}${n['变'] ? ' · 变：' + n['变'] : ''}`);
    }
    lines.push('');
  }
  lines.push(`> 共 ${nodes.length} 条节点，${(g.edges ?? []).length} 条连线；最后更新 ${new Date().toLocaleString('zh-CN', { hour12: false })}`);
  fs.writeFileSync(path.join(memoryDir(), '识海.md'), lines.join('\n') + '\n', 'utf8');
  return path.join(memoryDir(), '识海.md');
}

function nowSec() { return Math.floor(Date.now() / 1000); }
function rand() { return Math.random().toString(36).slice(2, 8); }

/** 中文按 2 字滑窗 + 单字；英文按单词；过滤虚词。 */
export function tokenize(text) {
  const s = String(text ?? '').toLowerCase();
  const out = new Set();
  for (const m of s.matchAll(/[a-z0-9_]+/g)) if (m[0].length > 1) out.add(m[0]);
  const cjk = (s.match(/[\u4e00-\u9fff]+/g) ?? []).join('');
  for (const ch of cjk) if (!STOPWORDS.has(ch)) out.add(ch);
  for (let i = 0; i + 1 < cjk.length; i++) {
    const bigram = cjk.slice(i, i + 2);
    if (!STOPWORDS.has(bigram[0]) && !STOPWORDS.has(bigram[1])) out.add(bigram);
  }
  return [...out];
}

export function effectiveWeight(node, now = nowSec()) {
  const lv = LEVELS[node.level] ?? LEVELS.normal;
  const days = Math.max(0, (now - (Number(node.updated) || Number(node.created) || now)) / 86400);
  const base = Number.isFinite(Number(node.weight)) ? Number(node.weight) : lv.base;
  const srcMul = node.source === 'owner' ? 1.8 : 1;
  return base * srcMul * Math.exp(-days / lv.halfLifeDays);
}

function nodeText(n) { return `${n.text ?? ''}`; }

// ── 记忆状态（借鉴 dsh-mnemosyne 的证据/状态机，2026-11-12）──────────────
// 为什么要加：原来节点只有权重，没有「这条还算不算数」的维度——
//   事实变了只能再写一条，旧的照样被召回，于是识海里长期并存互斥断言。
// 状态：active（默认，缺省即 active，向后兼容）/ candidate（推断，待确认）
//       / superseded（已被新版取代）/ invalidated（被纠正为错）。
// 召回只取 active；candidate 只在晋升后才进上下文。
const NODE_STATES = new Set(['active', 'candidate', 'superseded', 'invalidated']);
export function nodeState(n) {
  const s = String(n?.status ?? 'active');
  return NODE_STATES.has(s) ? s : 'active';
}
export function isUsable(n) { return nodeState(n) === 'active'; }
/** 还能不能参与「写入合并」：候选可以（再写一次就是晋升证据），已取代/已判错的不行。 */
export function isLive(n) { const s = nodeState(n); return s === 'active' || s === 'candidate'; }

/** 写入一条事实节点（相似则合并强化）。 */
/** 单例状态节点：按标签找一条并覆盖文本（关系状态这类「只有当前值」的记忆用它）。 */
export function upsertStatusNode({ tag, text, level = 'important', tags = [] }) {
  // 2026-11-14：写入即钉死相对时间（今天/明天/昨天/现在 → 绝对日期）
  const clean = normalizeRelativeTime(String(text ?? '').replace(/\s+/g, ' ').trim()).slice(0, MAX_TEXT);
  if (!clean) return null;
  const g = loadGraph();
  const now = nowSec();
  // 2026-11-10：先按内容找（几乎逐字相同就更新它，而不是因 tag 不同新建一个）。
  // 原来只按 tag 找，同一件事换个标签调用就会多出一个节点。
  const terms = new Set(tokenize(clean));
  let hit = null;
  for (const n of g.nodes) {
    const other = new Set(tokenize(nodeText(n)));
    let inter = 0;
    for (const t of terms) if (other.has(t)) inter++;
    if (inter / Math.max(1, Math.min(terms.size, other.size)) >= 0.95) { hit = n; break; }
  }
  if (!hit) hit = g.nodes.find((n) => (n.tags ?? []).includes(tag));
  if (hit) {
    // 把这次传进来的 tag 也并进去，避免以后又按同一个 tag 找不回来
    if (!(hit.tags ?? []).includes(tag)) (hit.tags ??= []).push(tag);
    hit.text = clean;
    hit.updated = now;
    hit.level = LEVELS[level] ? level : hit.level;
    for (const t of tags) if (!(hit.tags ?? []).includes(t)) hit.tags.push(t);
    saveGraph(g);
    return { updated: true, node: hit };
  }
  const node = {
    id: `n${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    text: clean, level: LEVELS[level] ? level : 'important',
    tags: [...new Set([tag, ...tags])], source: 'self',
    created: now, updated: now, weight: LEVELS[level] ? LEVELS[level].base : LEVELS.important.base,
    hits: 0, raw: ''
  };
  g.nodes.push(node);
  saveGraph(g);
  return { updated: false, node };
}

/**
 * 2026-11-14：把记忆里的相对时间钉成绝对日期。
 * 「今天/明天/后天/昨天/前天/现在」在写入时就换成「11月14日（周六）」这类写法，
 * 否则过几天召回，"明天"会指向错误的日子——这是她时间判断出错的根源之一。
 * 已经有绝对日期的句子不重复加（避免「11月14日（今天…」这种叠字）。
 */
export function normalizeRelativeTime(text, now = new Date()) {
  const raw = String(text ?? '');
  if (!raw.trim()) return raw;
  const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const dayStr = (offsetDays) => {
    const d = new Date(now.getTime());
    d.setDate(d.getDate() + offsetDays);
    return `${d.getMonth() + 1}月${d.getDate()}日（${WEEK[d.getDay()]}）`;
  };
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  let out = raw;
  // 顺序很重要：先长后短，避免「大后天」被「后天」截断
  const rules = [
    [/大后天/g, dayStr(3)],
    [/后天/g, dayStr(2)],
    [/明天/g, dayStr(1)],
    [/今天/g, dayStr(0)],
    [/昨天/g, dayStr(-1)],
    [/前天/g, dayStr(-2)],
    // "现在"只在句首/句中当时间状语时替换，避免"我现在叫鲲澜"被改成怪句子
    [/(现在)(?=[，,。；;\s]|在学校|在宿舍|在家|在教室|在上班|在下课)/g, dayStr(0)],
  ];
  for (const [re, rep] of rules) out = out.replace(re, rep);
  // 原文本来就带绝对日期时会叠成「11月15日（周日）（11月15号）」→ 去掉重复那份
  out = out.replace(/(\d{1,2}月\d{1,2}日（周[日一二三四五六]）)\s*（\d{1,2}月\d{1,2}[日号]）/, "$1");
  // 句尾孤立的"现在"→ 带个时刻，信息更全
  out = out.replace(/现在(?=$)/, `${dayStr(0)} ${hhmm}`);
  return out;
}

/** 2026-11-16：来源分级（借鉴肥鱼 Feiyu Life 的 provenance 模型）。 */
export const PROVENANCE_LEVELS = Object.freeze({
  observed: '亲历',    // 她自己看到/做到（工具回执、亲眼所见）
  told: '他说的',      // 他人告知、转述、网上/书里看到的
  inferred: '我推断的', // 她自己的推测总结，不是事实
  unknown: '来源不明',
});

/** 没显式给 provenance 时，按 source 推导（保守：推断归 inferred，其余归 told）。 */
export function deriveProvenance(source) {
  const s = String(source || '');
  if (s === 'self') return 'inferred';
  if (s === 'observed') return 'observed';
  if (s === 'owner' || s === 'group' || s === 'web' || s === 'book') return 'told';
  return 'unknown';
}

export function remember({ text, level = 'normal', tags = [], source = 'owner', raw = '', change = '', supersedes = '', kind = 'note', dueAt = '', provenance = '', refs = [], url = '' }) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  if (!clean) throw new Error('记忆内容不能为空');
  const lvName = LEVELS[level] ? level : 'normal';
  const tagList = (Array.isArray(tags) ? tags : []).map((t) => String(t).trim()).filter(Boolean).slice(0, 8);
  const g = loadGraph();
  const now = nowSec();
  const terms = new Set(tokenize(clean));
  for (const n of g.nodes) {
    if (!isLive(n)) continue; // 已失效/被取代的节点不参与合并，别把新事实并进废条目
    const other = new Set(tokenize(nodeText(n)));
    let inter = 0;
    for (const t of terms) if (other.has(t)) inter++;
    const sim = inter / Math.max(1, Math.min(terms.size, other.size));
    if (sim >= MERGE_SIM) {
      n.weight = Math.min((LEVELS[n.level] ?? LEVELS.normal).cap, Number(n.weight ?? 1) + 0.6);
      n.updated = now;
      n.hits = Number(n.hits ?? 0) + 1;
      n.evidence = Number(n.evidence ?? 1) + 1;
      // 同一件事被再次写入 = 第二次独立证据 → 候选升为正式记忆（Mnemosyne 的 CANDIDATE→ACTIVE）
      const wasCandidate = nodeState(n) === 'candidate';
      if (wasCandidate) {
        n.status = 'active';
        n.lastConfirmedAt = now;
        n.version = Number(n.version ?? 1) + 1;
      }
      for (const t of tagList) if (!(n.tags ?? []).includes(t)) (n.tags ??= []).push(t);
      if (change) n['变'] = String(change).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
      saveGraph(g);
      return { merged: true, node: n, promoted: wasCandidate };
    }
  }
  const node = {
    id: `n${Date.now()}_${rand()}`,
    text: clean,
    level: lvName,
    tags: tagList,
    source: ['owner', 'self', 'group', 'web'].includes(source) ? source : 'owner',
    created: now,
    updated: now,
    weight: LEVELS[lvName].base,
    hits: 0,
    raw: String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_RAW),
    变: String(change ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT),
    // 她自己推断出来的（source=self）默认只是候选：观察≠记忆、推断≠事实。
    // 他亲口说的 / 网上查到的 / 书里的，可以直接成为正式记忆。
    status: source === 'self' ? 'candidate' : 'active',
    version: 1,
    evidence: 1,
    // 2026-11-12（移植上游账本分类）：性格/事实/事件/约定/其它。
    // 约定(pending)带 dueAt 时，遗忘曲线不会让它淡掉（未了结的约定豁免），由面板/工具提醒到期。
    // 2026-11-16（借鉴肥鱼）：新增 stance——可以并存、可修正的态度/看法
    kind: ['trait', 'fact', 'event', 'pending', 'note', 'stance', 'knowledge'].includes(kind) ? kind : 'note',
    ...(dueAt ? { dueAt: String(dueAt).slice(0, 20) } : {}),
    ...(String(url ?? '').trim() ? { url: String(url).trim().slice(0, 300) } : {}),
    lastConfirmedAt: source === 'self' ? 0 : now,
    // 2026-11-16（借鉴肥鱼）：这条记忆的来源分级与证据引用。
    // prov 决定召回时怎么标注——「他说的」不能被当成她亲历；「我推断的」只是候选。
    prov: PROVENANCE_LEVELS[provenance] ? provenance : deriveProvenance(source),
    ...(Array.isArray(refs) && refs.length
      ? { refs: refs.map((r) => String(r ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3).map((r) => r.slice(0, 120)) }
      : {}),
  };
  // 声明「这条取代哪条」时：旧条目标 superseded 并留链，不再被召回，但历史可查。
  if (supersedes) {
    const old = g.nodes.find((x) => x.id === supersedes);
    if (old) {
      node.version = Number(old.version ?? 1) + 1;
      node.supersedes = old.id;
      old.status = 'superseded';
      old.supersededBy = node.id;
      old.updated = now;
    }
  }
  g.nodes.push(node);
  // 与同标签/同来源的最近节点连边
  for (const other of g.nodes.slice(-6, -1)) {
    const shared = (other.tags ?? []).filter((t) => tagList.includes(t)).length;
    if (shared > 0) g.edges.push([node.id, other.id, 0.6]);
  }
  if (g.nodes.length > MAX_NODES) {
    g.nodes.sort((a, b) => effectiveWeight(b, now) - effectiveWeight(a, now));
    g.nodes = g.nodes.slice(0, MAX_NODES);
  }
  saveGraph(g);
  return { merged: false, node };
}

/**
 * 纠正/取代/确认一条记忆（借鉴 dsh-mnemosyne §4 冲突与版本）。
 *
 * 为什么需要：原来事实变了只能再写一条，旧的那条还在被召回，于是互斥断言长期并存。
 * 现在三种动作：
 *   - supersede：用新文本取代旧条（旧条 → superseded，留 supersedes 链，version+1）；
 *   - invalidate：直接判旧条为错（→ invalidated，从此不再召回，但历史保留）；
 *   - confirm：把候选（她自己推断的）确认为正式记忆。
 * 都不删数据，只是改状态——回退只需把 status 改回 active。
 */
export function correctMemory({ action, id = '', text = '', reason = '', source = 'owner', level = 'important', tags = [] } = {}) {
  const g = loadGraph();
  const now = nowSec();
  const act = String(action || '').toLowerCase();
  if (act === 'supersede') {
    if (!id) throw new Error('supersede 需要 id');
    const old = g.nodes.find((n) => n.id === id);
    if (!old) throw new Error('找不到要取代的记忆：' + id);
    if (isUsable(old)) { old.status = 'superseded'; old.updated = now; }
    saveGraph(g);
    const r = remember({
      text: text || nodeText(old),
      level: level || old.level,
      tags: tags.length ? tags : (old.tags ?? []),
      source: source || old.source,
      raw: reason ? String(reason).slice(0, MAX_RAW) : '',
      change: reason,
      supersedes: old.id
    });
    return { ok: true, action: act, old: { id: old.id, status: nodeState(old) }, node: r.node };
  }
  const node = id ? g.nodes.find((n) => n.id === id) : null;
  if (!node) throw new Error('找不到这条记忆：' + (id || '(空)'));
  if (act === 'invalidate') {
    node.status = 'invalidated';
    node.updated = now;
    if (reason) node['变'] = String(reason).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    saveGraph(g);
    return { ok: true, action: act, node };
  }
  if (act === 'confirm') {
    node.status = 'active';
    node.lastConfirmedAt = now;
    node.updated = now;
    node.version = Number(node.version ?? 1) + 1;
    if (reason) node['变'] = String(reason).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    saveGraph(g);
    return { ok: true, action: act, node };
  }
  throw new Error('未知动作：' + action + '（只支持 supersede / invalidate / confirm）');
}

/** L2 日记检索：按查询词命中日记。 */
export function randomDiaryEntry({ now = nowSec(), minAgeDays = 7 } = {}) {
  let lines = [];
  try { lines = fs.readFileSync(diaryFile(), 'utf8').split('\n').filter(Boolean); } catch { return null; }
  const pool = [];
  for (const line of lines) {
    try {
      const e = JSON.parse(line);
      const t = String(e.时间 ?? '').replace(' ', 'T');
      const ts = Date.parse(t);
      if (!Number.isFinite(ts)) continue;
      if (now - ts / 1000 < minAgeDays * 86400) continue;
      pool.push(e);
    } catch {}
  }
  if (!pool.length) return null;
  return pool[Math.floor(Math.random() * pool.length)];
}

/** 夜间维护（不调模型）：把久未命中的节点降权，超期且轻的淘汰。dryRun 时只统计。 */
export function nightlyMaintenance({ now = nowSec(), dryRun = false } = {}) {
  // 2026-11-10：先做一次近重复合并（阈值 0.95，只吃几乎逐字相同的）。
  // 原来这里完全没有去重，同一件事换标签写两遍就会永久留两份。
  // 阈值 0.93：实测 0.95 会漏掉「关于名字 / 关于鲲澜」这对（Jaccard 0.948，165 字只差 4 字前缀），
  // 0.85 则会把「星露谷接入与开局」的两个变体也并掉（0.867）。0.93 刚好只吃确定重复。
  const dedupe = dryRun ? { merged: 0, pairs: [] } : dedupeNearIdentical({ threshold: 0.93, now });
  const g = loadGraph();
  const before = g.nodes.length;
  const keep = [];
  let pruned = 0;
  let demoted = 0;
  for (const n of g.nodes) {
    const last = Math.max(Number(n.lastHitAt) || 0, Number(n.updated) || 0, Number(n.created) || 0);
    const idleDays = last ? (now - last) / 86400 : 999;
    const level = n.level || 'normal';
    const w = Number(n.weight) || 1;
    // 2026-12-16：kind=knowledge 是普遍知识（非“关于某人的事”），不参与遗忘淘汰/降权。
    const isKnowledge = n.kind === 'knowledge';
    if (!isKnowledge && level !== 'core' && idleDays > 30 && w < 1.5) {
      pruned += 1;
      continue; // 淘汰
    }
    if (!dryRun && !isKnowledge && level !== 'core' && idleDays > 7) {
      n.weight = Math.max(0.2, w * 0.92); // 没命中就下沉
      demoted += 1;
    }
    keep.push(n);
  }
  if (!dryRun) {
    const ids = new Set(keep.map((n) => n.id));
    g.nodes = keep;
    g.edges = (g.edges ?? []).filter((e) => ids.has(e[0]) && ids.has(e[1]));
    saveGraph(g);
  }
  return { before, after: dryRun ? before - pruned : keep.length, pruned, demoted, dedupeMerged: dedupe.merged, dedupePairs: dedupe.pairs, dryRun };
}

export function searchDiary(query, limit = 2) {
  const terms = tokenize(query).filter((t) => t.length >= 2);
  if (!terms.length) return [];
  let lines = [];
  try { lines = fs.readFileSync(diaryFile(), 'utf8').split('\n').filter(Boolean); } catch { return []; }
  const hits = [];
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    const body = `${e.标题 ?? ''} ${e.内容 ?? ''} ${(e.标签 ?? []).join(' ')}`;
    let score = 0;
    for (const t of terms) if (body.includes(t)) score++;
    if (score) hits.push({ score, e });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit).map((h) => ({
    time: h.e.时间, title: h.e.标题 ?? '', content: String(h.e.内容 ?? '').slice(0, 120)
  }));
}

/** 对话流水检索：从 state\qq-activity.log 里捞最近相关的原话（入站消息有正文；出站只记了条数）。 */
export function searchTranscript(query, limit = 2) {
  const terms = tokenize(query).filter((t) => t.length >= 2);
  if (!terms.length) return [];
  const file = path.join(ROOT, 'state', 'qq-activity.log');
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split('\n'); } catch { return []; }
  const hits = [];
  for (let i = lines.length - 1; i >= 0 && hits.length < 40; i--) {
    const line = lines[i];
    if (!line.includes('消息已入未读') && !line.includes('唤醒')) continue;
    const text = line.replace(/^\[[^\]]+\]\s*/, '').replace(/^[^\]]*\]\s*/, '');
    const bare = line.replace(/^\[[^\]]+\]\s*\S+\s*(\[reserved2\])?\s*/, '').replace(/^消息已入未读：/, '').trim();
    let score = 0;
    for (const t of terms) if (bare.includes(t)) score++;
    if (score) hits.push({ score, bare, raw: line.slice(0, 120) });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit).map((h) => h.bare.slice(0, 100));
}

/** 召回：字面分 + 图扩散，按有效权重加权；命中的节点会强化。 */
export function recall(query, { limit = 4, reinforce = true, now = nowSec(), minScore = 0.25, randomChance = 0.03, includeTranscript = true, graph = null, rand = Math.random, vectorRank = null, vectorWeight = 0.55 } = {}) {
  const terms = tokenize(query);
  // 自动召回复用同一份快照；可能写回的主动检索必须以磁盘现状为准。
  const g = !reinforce && graph ? graph : loadGraph();
  if (!g.nodes.length || !terms.length) return { nodes: [], diary: searchDiary(query), transcript: includeTranscript ? searchTranscript(query) : [], digest: searchDigest(query), randomDiary: rand() < randomChance ? randomDiaryEntry({ now }) : null };
  // 直接命中和关联扩展共用有效节点集合；已纠正的节点也不能当跳板。
  const byId = new Map();
  for (const node of g.nodes) if (node && isUsable(node)) byId.set(node.id, node);
  const scores = new Map();
  const termCount = Math.max(1, Math.min(terms.length, 4));
  for (const n of byId.values()) {
    const text = nodeText(n);
    let hit = 0;
    for (const t of terms) if (text.includes(t)) hit++;
    if (hit) scores.set(n.id, Math.min(1, hit / termCount));
    // 2026-11-16：向量通道——"意思相近但用词不同"的旧事，词法永远招不到。
    const vec = vectorRank && typeof vectorRank.get === 'function' ? Number(vectorRank.get(n.id) || 0) : 0;
    if (vec > 0) {
      const prev = scores.get(n.id) ?? 0;
      const blended = blendScore(prev, vec, { vectorWeight });
      if (blended > prev) scores.set(n.id, blended);
    }
  }
  // 图扩散 2 跳，每跳 ×0.6，取最大
  let frontier = [...scores.entries()];
  for (let hop = 0; hop < 2 && frontier.length; hop++) {
    const next = [];
    for (const [id, s] of frontier) {
      for (const [a, b] of g.edges) {
        const otherId = a === id ? b : b === id ? a : null;
        if (otherId == null || !byId.has(otherId)) continue;
        const v = s * 0.6;
        if (v > (scores.get(otherId) ?? 0)) { scores.set(otherId, v); next.push([otherId, v]); }
      }
    }
    frontier = next;
  }
  const ranked = [];
  const strengthMap = new Map();
  const dec = decay();
  for (const [id, rel] of scores) {
    const n = byId.get(id);
    if (!n) continue;
    // 2026-11-12：淡忘的（R < 0.5）不再主动冒出来；core 永远记得。
    // 但**不删原文**——这里只是不参与这一轮召回，控制台/strengthOf 仍看得到。
    let strength = null;
    // 知识节点不吃遗忘曲线（和 core 一样永远记得）。
    if (dec && n.kind !== 'knowledge') {
      strength = dec.state('ltm:' + n.id, decayMeta(n));
      strengthMap.set(id, strength);
      if (strength?.frozen && n.level !== 'core') continue;
    }
    let final = rel * (0.5 + Math.min(effectiveWeight(n, now), 12) / 24);
    // 牢固度参与排序：越牢越靠前，但淡的也还能找到（不乘 0，免得彻底查不到）
    if (strength && Number.isFinite(strength.R)) final *= 0.75 + 0.25 * strength.R;
    // 冷却/轮换：最近被召回的节点降一点权重，让别的记忆有机会浮上来。
    const lastHit = Number(n.lastHitAt) || 0;
    const sinceHit = lastHit ? now - lastHit : Infinity;
    if (sinceHit < 6 * 3600) final *= 0.8;
    else if (sinceHit < 24 * 3600) final *= 0.9;
    if (final >= minScore) ranked.push({ node: n, score: Number(final.toFixed(3)) });
  }
  ranked.sort((a, b) => b.score - a.score);
  const top = ranked.slice(0, limit);
  if (reinforce && top.length) {
    for (const { node } of top) {
      const lastHit = Number(node.lastHitAt) || 0;
      const fresh = !lastHit || now - lastHit > 24 * 3600;
      node.hits = Number(node.hits ?? 0) + 1;
      const cap = (LEVELS[node.level] ?? LEVELS.normal).cap;
      // 冷却：24 小时内重复命中只加 0.02（防止越抽越重、开口就那几句）
      node.weight = Math.min(cap, Number(node.weight ?? 1) + (fresh ? 0.08 : 0.02));
      node.lastHitAt = now;
      node.updated = now;
      // 被想起 = 一次复习：牢固度回鲜、冻结的解冻（FSRS-5，内部有冷却）
      if (dec) dec.review('ltm:' + node.id, decayMeta(node), 'good');
    }
    saveGraph(g);
  }
  // 带上当前牢固度，面板和工具都能显示「这条还牢不牢」
  const nodesOut = top.map(({ node, score }) => {
    const st = strengthMap.get(node.id);
    return {
      node: {
        ...node,
        ...(st ? { retrievability: Number(st.R.toFixed(3)), frozen: !!st.frozen, stability: Number(st.S.toFixed(2)) } : {}),
      },
      score,
    };
  });
  const randomDiary = rand() < randomChance ? randomDiaryEntry({ now }) : null;
  return { nodes: nodesOut, diary: searchDiary(query), transcript: includeTranscript ? searchTranscript(query) : [], digest: searchDigest(query), randomDiary };
}

/** 养护：合并相似、淘汰低权重、限量。 */
/**
 * 近重复合并（2026-11-10 新增）。
 *
 * 为什么需要单独一个函数：`nightlyMaintenance` 原来只做「淘汰 + 降权」，**从不去重**，
 * 导致同一件事用不同标签写了两遍就永久留两个节点（实测识海里
 * 「关于星露谷」与「关于进度」相似度 0.987、「关于名字」与「关于鲲澜」0.982，
 * 三年来一直在重复喂给召回）。
 *
 * 与 `consolidate()` 的区别：
 *   · consolidate 用 MERGE_SIM(0.78) —— 那是「写入时判重」的阈值，对存量清理太激进；
 *   · 这里用更严的阈值（默认 0.95），只吃「几乎逐字相同」的，避免把
 *     「关于星露谷」和「关于约定」这种相关但不同的合并掉。
 *
 * 合并策略：保留权重高的 / 创建更早的；tags 取并集；权重取最大。
 *
 * @returns {{before:number, after:number, merged:number, pairs:Array<{keep:string,drop:string,sim:number}>}}
 */
export function dedupeNearIdentical({ threshold = 0.95, dryRun = false, now = nowSec() } = {}) {
  const g = loadGraph();
  const before = g.nodes.length;
  const keep = [];
  const frozen = []; // 已取代/已失效的条目：原样保留，不参与合并（否则会把废条目并进正式记忆）
  const pairs = [];
  let merged = 0;

  // 先按权重降序、创建升序排，让「更强的 / 更早的」优先成为保留方
  const ordered = [...g.nodes].sort((a, b) => {
    const wa = Number(a.weight ?? 1), wb = Number(b.weight ?? 1);
    if (wb !== wa) return wb - wa;
    return (Number(a.created) || 0) - (Number(b.created) || 0);
  });

  for (const n of ordered) {
    if (!isUsable(n)) { frozen.push(n); continue; }
    const a = new Set(tokenize(nodeText(n)));
    let hit = null;
    for (const k of keep) {
      const b = new Set(tokenize(nodeText(k)));
      let inter = 0;
      for (const t of a) if (b.has(t)) inter++;
      // 2026-11-10 改用 Jaccard（交集/并集）。
      // 原来用 交集/min(长度)，短节点被长节点完全包含时相似度会算成 1.0 ——
      // 实测把「主人叫熊猫，QQ 号…」和一条包含它的长聚合节点（还带着承诺、B站账号…）
      // 判成完全重复，合并会把「子集」当成「重复」。
      // Jaccard 对包含关系给低分（短/长），只有真正几乎逐字相同才接近 1。
      const sim = inter / Math.max(1, a.size + b.size - inter);
      if (sim >= threshold) { hit = { node: k, sim }; break; }
    }
    if (hit) {
      merged++;
      pairs.push({ keep: hit.node.id, drop: n.id, sim: Number(hit.sim.toFixed(3)) });
      // 保留方吸收：权重取大、tags 并集、更新时间取新
      hit.node.weight = Math.max(Number(hit.node.weight ?? 1), Number(n.weight ?? 1));
      hit.node.hits = Number(hit.node.hits ?? 0) + Number(n.hits ?? 0);
      hit.node.updated = Math.max(Number(hit.node.updated) || 0, Number(n.updated) || 0) || now;
      for (const t of (n.tags ?? [])) {
        if (!(hit.node.tags ?? []).includes(t)) (hit.node.tags ??= []).push(t);
      }
      // 保留方的正文更长时不动；被删方更长且包含额外信息时，用更长的（内容几乎相同）
      if (String(nodeText(n)).length > String(nodeText(hit.node)).length) hit.node.text = nodeText(n);
      continue;
    }
    keep.push(n);
  }

  if (!dryRun && merged > 0) {
    const all = [...keep, ...frozen];
    const ids = new Set(all.map((n) => n.id));
    g.nodes = all;
    g.edges = (g.edges ?? []).filter((e) => ids.has(e[0]) && ids.has(e[1]));
    saveGraph(g);
  }
  return { before, after: dryRun ? before : keep.length + frozen.length, merged, pairs };
}

export function consolidate({ abstract = false } = {}) {
  const now = nowSec();
  const g = loadGraph();
  let merged = 0;
  const keep = [];
  for (const n of g.nodes) {
    let target = null;
    for (const k of keep) {
      const a = new Set(tokenize(nodeText(n)));
      const b = new Set(tokenize(nodeText(k)));
      let inter = 0;
      for (const t of a) if (b.has(t)) inter++;
      if (inter / Math.max(1, Math.min(a.size, b.size)) >= MERGE_SIM) { target = k; break; }
    }
    if (target) {
      target.weight = Math.max(Number(target.weight ?? 1), Number(n.weight ?? 1));
      target.hits = Number(target.hits ?? 0) + Number(n.hits ?? 0);
      target.updated = now;
      merged++;
    } else keep.push(n);
  }
  let evicted = 0;
  const alive = keep.filter((n) => {
    if (n.level === 'core') return true;
    if (effectiveWeight(n, now) < EVICT_BELOW) { evicted++; return false; }
    return true;
  });
  if (alive.length > MAX_NODES) {
    alive.sort((a, b) => effectiveWeight(b, now) - effectiveWeight(a, now));
    alive.length = MAX_NODES;
  }
  const ids = new Set(alive.map((n) => n.id));
  const edges = g.edges.filter(([a, b]) => ids.has(a) && ids.has(b));
  const out = { version: 1, nodes: alive, edges };
  if (abstract) {
    const byTag = new Map();
    for (const n of alive) for (const t of n.tags ?? []) {
      if (!byTag.has(t)) byTag.set(t, []);
      byTag.get(t).push(n);
    }
    for (const [tag, list] of byTag) {
      if (list.length >= 3 && !list.some((n) => n.text.startsWith(`关于${tag}：`))) {
        const summary = list.map((n) => n.text).join('；').slice(0, 160);
        out.nodes.push({
          id: `n${Date.now()}_${rand()}`, text: `关于${tag}：${summary}`.slice(0, MAX_TEXT),
          level: 'important', tags: [tag], source: 'self', created: now, updated: now,
          weight: LEVELS.important.base, hits: 0, raw: ''
        });
      }
    }
  }
  saveGraph(out);
  return { nodes: out.nodes.length, merged, evicted };
}

// ── 会话摘要（独立文件，不进 L1 正图）────────────────────────────────────
// 为什么分开：摘要来自原始聊天，噪声多（引用前缀、拍一拍、系统状态），
// 混进识海会把「事实」挤掉，也会让召回老是抽到几句废话。
export function digestFile() { return path.join(memoryDir(), '会话摘要.jsonl'); }

/** 给人看的摘要视图（只读）。 */
export function writeDigestMarkdown() {
  let rows = [];
  try {
    rows = fs.readFileSync(digestFile(), 'utf8').split(String.fromCharCode(10)).filter(Boolean).map((l) => JSON.parse(l));
  } catch {}
  rows.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  const out = ['# 会话摘要（只读，自动生成）', '', '> 机器人读的是 会话摘要.jsonl；这份只是给人看的排版。', ''];
  if (!rows.length) out.push('（空）');
  for (const r of rows) {
    const t = Number(r.at) ? new Date(Number(r.at)).toLocaleString('zh-CN', { hour12: false }) : '';
    const who = String(r.key ?? '').startsWith('group:') ? '群聊' : '私聊';
    out.push('## ' + t + ' · ' + who + (r.kind === 'handoff' ? ' · 换会话留档' : ''), '', r.text, '');
  }
  fs.writeFileSync(path.join(memoryDir(), '摘要.md'), out.join(String.fromCharCode(10)) + String.fromCharCode(10), 'utf8');
  return path.join(memoryDir(), '摘要.md');
}

export function appendDigest({ key, text, kind = 'digest' }) {
  // 加时间戳：否则摘要无法按时间排序/老化。
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!clean) return null;
  const rec = { at: Date.now(), key: key ?? '', kind, text: clean };
  try {
    fs.mkdirSync(memoryDir(), { recursive: true });
    fs.appendFileSync(digestFile(), JSON.stringify(rec) + '\n', 'utf8');
    try { writeDigestMarkdown(); } catch {}
  } catch { return null; }
  return rec;
}

/** 同一会话最近一次摘要（毫秒），用于避免 handoff 与 digest 重复记账。 */
export function lastDigestAt(key) {
  let lines = [];
  try { lines = fs.readFileSync(digestFile(), 'utf8').split('\n').filter(Boolean); } catch { return 0; }
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const e = JSON.parse(lines[i]);
      if (e.key !== key) continue;
      const t = Number(e.at) || Date.parse(e.time ?? '') || 0;
      return Number.isFinite(t) ? t : 0;
    } catch {}
  }
  return 0;
}

/** 某个会话（或某类 key 前缀，如 "private:"）最近一条摘要；没有则 null。
 *  用途：把「最近一次私聊留档」带进群聊 prompt，让她跨会话知道刚才聊过什么。 */
export function latestDigestFor(keyOrPrefix) {
  const want = String(keyOrPrefix ?? '');
  if (!want) return null;
  let lines = [];
  try { lines = fs.readFileSync(digestFile(), 'utf8').split(String.fromCharCode(10)).filter(Boolean); } catch { return null; }
  for (let i = lines.length - 1; i >= 0; i--) {
    let r;
    try { r = JSON.parse(lines[i]); } catch { continue; }
    const k = String(r.key ?? '');
    if (!k) continue;
    if (k !== want && !k.startsWith(want)) continue;
    return { at: Number(r.at) || 0, key: k, text: String(r.text ?? '') };
  }
  return null;
}

/** 私密内容闸门：私聊留档带进群聊之前先过一遍，命中就整条不注入。
 *  为什么必须过滤：私聊摘要里常有亲密细节（角色扮演/撒娇），直接喂进群聊 prompt
 *  会让她在群里说漏嘴；宁可少带一条，也不能带进群。
 *  强特征命中一条即拦；弱特征命中两条才拦（单看「抱」「床」在正常聊天里太常见）。 */
const INTIMATE_STRONG_RE = /(做爱|上床|高潮|叫床|呻吟|娇喘|喘息|脱光|脱掉|脱衣|裸|乳头|私处|下体|内裤|自慰|插入|湿了|床技|情色|舌吻|深吻|亲吻|吻了|舔|压在身下|搂进怀里)/;
const INTIMATE_SOFT_RE = /(亲|吻|抱|摸|腰|腿|臀|胸|床|睡|身体|皮肤|锁骨|耳根|撒娇|温柔|舒服)/;
export function looksPrivateIntimate(text) {
  const t = String(text ?? '');
  if (!t) return false;
  if (INTIMATE_STRONG_RE.test(t)) return true;
  // 注意必须用 g 版本：非 g 的 String.match 返回 [整段, 捕获组…]，
  // 单个命中也会被算成 2 条（曾经因此把「早点睡」全判成亲密）。
  const soft = t.match(new RegExp(INTIMATE_SOFT_RE.source, 'g')) ?? [];
  return soft.length >= 2;
}

/** 去掉角色扮演的动作描写（全角/半角括号里的内容），只留台词与话题。
 *  私聊摘要里「（手搭上你的头发，慢慢顺）」这类括号是亲密内容的高发区，
 *  带进群聊前先剥掉，剩下的多半是「吃了没」「课表」「游戏」这类能公开的话。 */
export function stripRoleplayBeats(text) {
  return String(text ?? '')
    .replace(/（[^）]*）/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 摘要里「聊到：吃饭、课表、游戏」的关键词清单；没有则退回前 40 字。 */
export function digestTopicKeywords(text) {
  const t = String(text ?? '');
  const m = t.match(/聊到[:：]\s*([^。]+)/);
  const source = m ? m[1] : stripRoleplayBeats(t);
  return source.replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** 从召回到的摘要里挑出要注入 prompt 的行（纯函数，不读写文件）。
 *  - 私聊摘要允许带进群聊（sharePrivate），但要过 looksPrivateIntimate；
 *    mode 控制带进群聊的详细程度：full=原文 / sanitized=去掉动作描写（默认） / topics=只带话题词；
 *  - 群聊摘要只进群聊，不带进私聊（免得私聊里冒出群友的闲话）；
 *  - isGroup 时额外补一条「最近一次私聊留档」，让群里的她接得上私聊上下文。 */
export function pickDigestLines({ digests = [], isGroup = false, sharePrivate = true, latestPrivate = null, max = 2, mode = 'sanitized' } = {}) {
  const out = [];
  const shape = (text) => (mode === 'topics' ? digestTopicKeywords(text) : mode === 'full' ? String(text ?? '') : stripRoleplayBeats(text));
  const privateText = (text) => {
    if (looksPrivateIntimate(String(text ?? ''))) return '';
    const shaped = shape(text);
    if (!shaped || looksPrivateIntimate(shaped)) return '';
    return shaped;
  };
  let count = 0;
  for (const d of digests) {
    if (count >= max) break;
    if (!d || !d.text) continue;
    const privateDigest = !String(d.key ?? '').startsWith('group:');
    if (privateDigest && isGroup && !sharePrivate) continue;
    if (!privateDigest && !isGroup) continue;
    const text = isGroup && privateDigest ? privateText(d.text) : String(d.text ?? '');
    if (!text) continue;
    out.push('· ' + (privateDigest ? '私聊留档' : '群聊留档') + '：' + text.slice(0, 70));
    count++;
  }
  if (isGroup && sharePrivate && latestPrivate && latestPrivate.text) {
    const text = privateText(latestPrivate.text);
    const line = text ? '· 最近一次私聊留档：' + text.slice(0, 70) : '';
    if (line && !out.includes(line)) out.push(line);
  }
  return out;
}

export function searchDigest(query, limit = 2) {
  const terms = tokenize(query).filter((t) => t.length >= 2);
  if (!terms.length) return [];
  let lines = [];
  try { lines = fs.readFileSync(digestFile(), 'utf8').split('\n').filter(Boolean); } catch { return []; }
  const hits = [];
  for (const line of lines) {
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    let score = 0;
    for (const t of terms) if (String(r.text).includes(t)) score++;
    if (score) hits.push({ score, r });
  }
  hits.sort((a, b) => b.score - a.score || (b.r.at - a.r.at));
  const picked = hits.slice(0, limit);
  // 记「被用到」：摘要和识海一样，靠命中次数/时间决定什么时候删。
  if (picked.length) {
    try {
      const now = Date.now();
      const byText = new Map(picked.map((h) => [h.r.text, h.r]));
      const out = [];
      for (const line of lines) {
        let r;
        try { r = JSON.parse(line); } catch { out.push(line); continue; }
        if (byText.has(r.text)) {
          r.hits = Number(r.hits || 0) + 1;
          r.lastUsedAt = now;
          out.push(JSON.stringify(r));
        } else out.push(line);
      }
      fs.writeFileSync(digestFile(), out.join(String.fromCharCode(10)) + String.fromCharCode(10), 'utf8');
    } catch {}
  }
  return picked.map((h) => ({ at: h.r.at, key: h.r.key, text: String(h.r.text).slice(0, 140) }));
}

export function stats() {
  const g = loadGraph();
  const now = nowSec();
  const byLevel = {};
  for (const n of g.nodes) byLevel[n.level ?? 'normal'] = (byLevel[n.level ?? 'normal'] ?? 0) + 1;
  return { nodes: g.nodes.length, edges: g.edges.length, byLevel, dir: memoryDir(), top: g.nodes.slice().sort((a, b) => effectiveWeight(b, now) - effectiveWeight(a, now)).slice(0, 3).map((n) => ({ text: n.text.slice(0, 40), w: Number(effectiveWeight(n, now).toFixed(2)) })) };
}

/**
 * 2026-11-16（借鉴肥鱼）：按字符预算把候选条目打包进注入块。
 * 规则：有证据引用（refs）的优先（"证据与细节优先于主题相近的条目"），
 * 默认至少保留首项；唤醒 strict 模式按正文去重，首项、来源和换行也计入硬上限。
 */
export function packByBudget(entries, budget = 900, { strict = false } = {}) {
  const seen = new Set();
  const list = Array.isArray(entries) ? entries.filter(Boolean) : [];
  const withRef = list.filter((e) => Array.isArray(e.refs) && e.refs.length);
  const noRef = list.filter((e) => !(Array.isArray(e.refs) && e.refs.length));
  const ordered = [...withRef, ...noRef];
  const lines = [];
  let used = 0;
  let dropped = 0;
  for (const e of ordered) {
    const base = String(e.text ?? "");
    if (!base) continue;
    const line = (Array.isArray(e.refs) && e.refs.length && lines.length < 3) ? base + "（来源：" + e.refs[0] + "）" : base;
    const cost = line.length + (strict && lines.length ? 1 : 0);
    if ((strict || lines.length) && used + cost > budget) { dropped += 1; continue; }
    if (strict) {
      const key = String(e.content ?? base).trim().replace(/\s+/gu, ' ');
      if (!key || seen.has(key)) { dropped += 1; continue; }
      seen.add(key);
    }
    lines.push(line);
    used += cost;
  }
  return { lines, used, dropped };
}

/** 当前生效的"态度"（kind=stance 且未被取代）；供注入与面板使用。 */
export function activeStances(graph = null) {
  const g = graph || loadGraph();
  return (g.nodes || []).filter((node) => node && node.kind === "stance" && isLive(node));
}
