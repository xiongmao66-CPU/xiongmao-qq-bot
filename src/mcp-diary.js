// 日记 MCP server（stdio）——「进阶 1：让她自己写日记」。
//
// 由 DSH 的 MCP 客户端 spawn（cordis.patch.yml 里 mcp-diary 行，由 scripts/setup-dsh.mjs 维护）。
//
// 设计原则（照抄那篇进阶文的规矩）：
//   · 不搞数据库，就是一个 .jsonl，一行一条，人能直接双击打开、能 grep、能手改、备份=复制。
//   · 只给她两个动作：写一条、看最近几条。不给「删除」「改成某一天」——那是管理员干的活。
//   · 工具描述只写「你可以写点什么」，绝不写「你应该记录今天发生的事」，否则日记会变成汇报。
//   · 一天最多 config.diary.maxPerDay 条（当前 5），单条 ≤ 500 字，文件超过 5MB 自动轮转（日记.1.jsonl），永不删除历史。
//
// 条目格式（2026-10-29 起，对齐那篇「家机写的日记」的版式）：
//   { 时间, 标题, 心情, 内容, 标签[] }
//   渲染出来就是：
//     ◆ 2026-10-09
//     01:46 他发了个卡片
//     ♥心情：有点高兴
//     正文……
//     平安 · 耳朵 · 卡片
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const MAX_CONTENT_CHARS = 500;
const MAX_TITLE_CHARS = 20;
const MAX_MOOD_CHARS = 12;
const MAX_TAGS = 4;
const MAX_TAG_CHARS = 10;
const MAX_PER_DAY = Math.max(1, Number(loadConfig().diary?.maxPerDay) || 3);
// 日记的「一天」从 05:00 开始：凌晨 00:00-04:59 算前一晚。
function diaryDayKey(d) {
  const x = new Date(d);
  if (x.getHours() < 5) x.setDate(x.getDate() - 1);
  return todayKey(x);
}
function entryDayKey(e) {
  const t = String(e?.时间 ?? '').replace(' ', 'T');
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? '' : diaryDayKey(d);
}

// 早 05-11、中 12-17、晚 18-04（凌晨算前一晚）
function slotKey(d) {
  const h = d.getHours();
  if (h >= 5 && h < 12) return '早';
  if (h >= 12 && h < 18) return '中';
  return '晚';
}
const ROTATE_BYTES = 5 * 1024 * 1024;
const DEFAULT_RECENT = 5;
const MAX_RECENT = 30;

function loadConfig() {
  try {
    let text = fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function diaryDir() {
  const cfg = loadConfig();
  const configured = typeof cfg.diary?.dir === 'string' ? cfg.diary.dir.trim() : '';
  return configured ? path.resolve(configured) : path.join(ROOT, 'data', '日记');
}

function diaryFile() {
  return path.join(diaryDir(), '日记.jsonl');
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function stamp(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function todayKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 一行一条；把换行压成空格，保证 JSONL 结构不被内容破坏。 */
function oneLine(text) {
  return String(text ?? '').replace(/\r\n|\r|\n/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function readEntries() {
  const file = diaryFile();
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const out = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed));
    } catch {
      // 手改坏的一行不能让整本日记读不出来——跳过并留痕。
      out.push({ 时间: '', 标题: '', 心情: '', 内容: `[无法解析的一行] ${trimmed.slice(0, 80)}`, 标签: [] });
    }
  }
  return out;
}

function rotateIfNeeded(file) {
  try {
    const size = fs.statSync(file).size;
    if (size < ROTATE_BYTES) return;
    const archive = path.join(diaryDir(), `日记.${Date.now()}.jsonl`);
    fs.renameSync(file, archive);
  } catch {
    // 轮转失败不影响继续写
  }
}

/** 标签规范化：去重、去空、截断、最多 4 个。 */
function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  const out = [];
  for (const raw of tags) {
    const t = oneLine(raw).slice(0, MAX_TAG_CHARS);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

function writeEntry({ content, title, mood, tags, change }) {
  const dir = diaryDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = diaryFile();
  rotateIfNeeded(file);
  const now = new Date();
  const day = diaryDayKey(now);
  const slot = slotKey(now);
  const entries = readEntries();
  const todayEntries = entries.filter((e) => entryDayKey(e) === day);
  const todayCount = todayEntries.length;
  if (todayCount >= MAX_PER_DAY) {
    return { ok: false, reason: '今天已经写满三条了，明天再说。', todayCount };
  }
  // 配额按「已过去的时段」累计：早/中各一条，前面没写可以补到后面；
  // 但同一时段里别连着刷（正常额度就是当前累计能用但还没用掉的条数）。
  const hh = now.getHours();
  // 早 1 / 中 2 / 晚(含凌晨) 直接放开到当日上限：上限 5 时晚上可以补写
  const passedSlots = (hh >= 5 && hh < 12) ? 1 : (hh >= 12 && hh < 18) ? 2 : MAX_PER_DAY;
  const quotaNow = Math.min(MAX_PER_DAY, passedSlots) - todayCount;
  if (quotaNow <= 0) {
    return { ok: false, reason: `今天已经写满 ${todayCount} 条了，还剩的配额等明天吧。`, todayCount, slot };
  }
  const entry = {
    时间: stamp(now),
    标题: oneLine(title).slice(0, MAX_TITLE_CHARS) || oneLine(content).slice(0, MAX_TITLE_CHARS),
    心情: oneLine(mood).slice(0, MAX_MOOD_CHARS),
    内容: oneLine(content).slice(0, MAX_CONTENT_CHARS),
    标签: normalizeTags(tags),
    变: oneLine(change ?? '').slice(0, MAX_CONTENT_CHARS)
  };
  fs.appendFileSync(file, JSON.stringify(entry) + '\n', 'utf8');
  rebuildDiaryMarkdown();
  // 轻量提醒：不阻止写入（日记是自由表达，不该被机械拦截），只把可疑之处回给她自己看，
  // 她若觉得不对可以再写一条更正，或者下次注意。这三条对应实测踩过的三类毛病：
  //   标题停在虚词上 = 写了一半；内容过短 = 没写下当时的东西；出现「说错/写错」但没主语 = 容易把谁错搞反。
  const warnings = [];
  const t = oneLine(title);
  // 只拦「的」结尾：`有块地了` / `猜对了` 这类以「了」收尾是正常中文标题（实测会误报），
  // 而「…把图库的门」「…最想要的那份」这种以「的/名词」悬空的才是真没写完。
  if (t && t.endsWith('的')) {
    warnings.push('标题停在「的」上，像是没写完，可以补成完整的一句');
  }
  const c = oneLine(content);
  if (c.length > 0 && c.length < 15) warnings.push('内容偏短，可以再多写一点当时的念头或原话');
  if (/(说|写|讲|回)错[了啦]/.test(c)) {
    warnings.push('出现了「说错/写错」这类词——确认一下**谁**错：是他纠正你，还是他讲错了，别写反');
  }
  return { ok: true, entry, todayCount: todayCount + 1, file, ...(warnings.length ? { warnings } : {}) };
}

const MD_FILE = path.join(ROOT, 'data', '日记', '日记.md');

/** 把整本日记重建成一份人看的 Markdown（记事本/编辑器打开就是排好的版式）。 */
function rebuildDiaryMarkdown() {
  let entries = [];
  try {
    entries = fs.readFileSync(diaryFile(), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch { entries = []; }
  const days = new Map();
  for (const e of entries) {
    const t = String(e?.时间 ?? '');
    const day = t.slice(0, 10);
    if (!day) continue;
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(e);
  }
  const out = ['# 小鲸鱼的日记', ''];
  for (const day of [...days.keys()].sort()) {
    out.push(`## ${day}`, '');
    const list = days.get(day).sort((a, b) => String(a.时间).localeCompare(String(b.时间)));
    for (const e of list) {
      const clock = String(e?.时间 ?? '').slice(11, 16);
      const title = e?.标题 ? ` ${e.标题}` : '';
      out.push(`◆ ${clock}${title}`);
      if (e?.心情) out.push(`♥心情：${e.心情}`);
      if (e?.内容) out.push(e.内容);
      if (e?.变) out.push(`变：${e.变}`);
      if (Array.isArray(e?.标签) && e.标签.length) out.push(e.标签.join(' · '));
      out.push('');
    }
  }
  try {
    fs.mkdirSync(path.dirname(MD_FILE), { recursive: true });
    fs.writeFileSync(MD_FILE, out.join('\n').trimEnd() + '\n', 'utf8');
  } catch {}
}

/** 渲染成那篇日记的版式：日期分组 / 时间+标题 / ♥心情 / 正文 / 标签。 */
function renderEntries(entries) {
  if (!entries.length) return '日记本还是空的。';
  const days = [...new Set(entries.map((e) => String(e?.时间 ?? '').slice(0, 10)).filter(Boolean))];
  const first = days[0] ?? '';
  const last = days[days.length - 1] ?? '';
  const head = `她的日记本 · 共 ${days.length} 天 ${entries.length} 条${first ? `（${first} ~ ${last}）` : ''}`;

  const blocks = [];
  let currentDay = null;
  for (const e of entries) {
    const day = String(e?.时间 ?? '').slice(0, 10);
    const clock = String(e?.时间 ?? '').slice(11, 16);
    if (day && day !== currentDay) {
      currentDay = day;
      blocks.push(`◆ ${day}`);
    }
    const titleLine = `${clock}${e?.标题 ? ` ${e.标题}` : ''}`.trim();
    const lines = [titleLine];
    if (e?.心情) lines.push(`♥心情：${e.心情}`);
    if (e?.内容) lines.push(e.内容);
    if (e?.变) lines.push(`变：${e.变}`);
    if (Array.isArray(e?.标签) && e.标签.length) lines.push(e.标签.join(' · '));
    blocks.push(lines.join('\n'));
  }
  return head + '\n\n' + blocks.join('\n\n');
}

export function createServer() {
const server = new McpServer({ name: 'diary', version: '0.2.0' });

server.tool(
  'diary_write',
  '写一条日记（追加到自己的日记本，本地纯文本，管理员能看）。不是任务、不是汇报：真的在意才写，不打卡。一天最多 ' + MAX_PER_DAY + ' 条：正常早中晚各一条；前面时段没写，可以攒到后面写，但别在同一个时段连着刷。'
    + '像真的日记那样写：给这一条起个短标题（「那只梨没回来」这种，不是「今天很开心」），正文写你当时真正在意的那一件小事——多写当时的念头、犹豫、具体的对话和没说出的话，少写总结和道理；'
    + '心情两三个字可选；标签两三个短词（人名、东西、事由）可选。如果这件事改了你以后的做法，用 change 写一句能验证的「以后遇到X我会Y」。不要写总结句、不要写汇报、不编号不列点。'
    + '【写完默读一遍，三件事必查】'
    + '① 主语别中途换：写「本子是他给我的，他给了我一块地方」，不要写成「本子是他给我的，给了我一块地方」（后半句谁在给说不清）。'
    + '② 别把别人的话写反：「他说你错了」不能写成「他说错了」——差别是"谁错"，一改意思就反了。'
    + '③ 引语加引号：心里想的原话、别人说的原话，用「」包起来，否则读者分不清是叙述还是原话。'
    + '标题要能独立成句，别停在「把/被/的/了」这种虚词上（「他改了一整晚，把图库的门」是没写完的样子）。',
  {
    content: z.string().min(1).max(MAX_CONTENT_CHARS).describe('这一条的正文，一两句话，一件具体的小事或一句真想说的话'),
    title: z.string().max(MAX_TITLE_CHARS).optional().describe('这一条的短标题，像一个句子的开头，比如「那只梨没回来」「错过的那三十分钟」'),
    mood: z.string().max(MAX_MOOD_CHARS).optional().describe('可选：两三个字的心情，比如「有点闷」「还行」「有点暖」'),
    tags: z.array(z.string().max(MAX_TAG_CHARS)).max(MAX_TAGS).optional().describe('可选：两三个短标签，比如「熊猫」「手机」「晚安」'),
    change: z.string().max(MAX_CONTENT_CHARS).optional().describe('可选：这件事让你改了什么做法，要能日后验证，比如「以后先看来源日志，不靠语气猜」')
  },
  async ({ content, title, mood, tags, change }) => {
    const result = writeEntry({ content, title, mood, tags, change });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  'diary_recent',
  '看自己最近写的几条日记（只读，最新的在后）。想捡起之前的心情、确认某件事是什么时候发生的、或者只是想翻翻自己写过什么时用。',
  {
    count: z.number().int().min(1).max(MAX_RECENT).optional().describe(`看最近几条，默认 ${DEFAULT_RECENT}，最多 ${MAX_RECENT}`)
  },
  async ({ count }) => {
    const n = Number.isFinite(count) ? Math.min(MAX_RECENT, Math.max(1, Math.floor(count))) : DEFAULT_RECENT;
    const entries = readEntries().slice(-n);
    return { content: [{ type: 'text', text: renderEntries(entries) }] };
  }
);
return server;
}

// —— 2026-11-17：MCP 合并 ——
// 注册逻辑抽成 createServer()，由 src/mcp-http-host.js 在同一个进程里按
// StreamableHTTP 端点复用；直接 node src/mcp-xxx.js 仍然是 stdio 服务，
// 所以 kl 的配置随时能退回 command 模式（这里不用改）。
if (!globalThis.__mcpHostMode) {
  await createServer().connect(new StdioServerTransport());
}


rebuildDiaryMarkdown();
// 文件被手改/外部追加时也自动重建（1 秒防抖，零 token）。
try { fs.watchFile(diaryFile(), { interval: 1000 }, () => rebuildDiaryMarkdown()); } catch {}
// （stdio 入口已移到上面的守卫里）
