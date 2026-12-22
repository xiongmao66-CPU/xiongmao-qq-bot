// 会话摘要清理（跟识海同一套）：7 天没被用到/跟谁都不相关 → 变弱；30 天 → 删。
// 用法：node scripts/prune-digest.mjs [--apply] [--days=7]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.join(import.meta.dirname, '..');
const MEM = path.join(ROOT, 'data', '记忆');
const DIGEST = path.join(MEM, '会话摘要.jsonl');
const GRAPH = path.join(MEM, 'mind_graph.json');
const DIARY = path.join(ROOT, 'data', '日记', '日记.jsonl');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const daysArg = args.find((a) => a.startsWith('--days='));
const MAX_AGE_DAYS = daysArg ? Number(daysArg.split('=')[1]) || 7 : 7;

const STOP = new Set(['就是', '这个', '那个', '什么', '怎么', '可以', '现在', '然后', '还是', '因为', '所以', '已经', '没有', '一个', '一下', '我们', '你们', '他们', '自己', '时候', '这样', '那样', '东西', '事情', '问题', '感觉', '觉得', '应该', '可能', '真的', '其实', '不过', '而且', '如果', '但是', '就是', '不是', '还有', '一点', '看看', '知道', '想要', '出来', '回来', '起来', '过去', '下去', '进来', '一样']);

const seg = new Intl.Segmenter('zh', { granularity: 'word' });
function words(text) {
  const out = new Set();
  const clean = String(text ?? '').replace(/https?:\/\/\S+/g, ' ').replace(/[0-9a-zA-Z]{6,}/g, ' ');
  for (const part of seg.segment(clean)) {
    const w = part.segment.trim();
    if (!part.isWordLike || w.length < 2 || /^\d+$/.test(w) || STOP.has(w)) continue;
    out.add(w);
  }
  return out;
}

function loadJsonl(file) {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}

const digest = loadJsonl(DIGEST);
const nodes = (() => { try { return JSON.parse(fs.readFileSync(GRAPH, 'utf8')).nodes ?? []; } catch { return []; } })();
const diary = loadJsonl(DIARY);

const anchors = [];
for (const n of nodes) anchors.push(words(`${n.text ?? ''} ${(n.tags ?? []).join(' ')}`));
for (const d of diary) anchors.push(words(`${d.标题 ?? ''} ${d.内容 ?? ''} ${(d.标签 ?? []).join(' ')} ${d.变 ?? ''}`));

const now = Date.now();
const kept = [];
let dropped = 0;
for (const r of digest) {
  const t = Number(r.at) || Date.parse(r.time ?? '') || 0;
  const ageDays = t ? (now - t) / 86400000 : 999;
  const kw = words(r.text);
  let best = 0;
  for (const a of anchors) {
    let inter = 0;
    for (const w of kw) if (a.has(w)) inter++;
    if (inter > best) best = inter;
    if (best >= 3) break;
  }
  // 和识海同一套：7 天没被用到/跟谁都不相关 → 变弱；30 天 → 删。
  const lastUsed = Number(r.lastUsedAt) || 0;
  const usedRecently = lastUsed > 0 && now - lastUsed < 7 * 86400000;
  const weak = best < 2 || !usedRecently;
  if (ageDays > 30 || (ageDays > MAX_AGE_DAYS && weak)) { dropped++; continue; }
  kept.push(r);
}

console.log(`摘要 ${digest.length} 条；关联弱/过旧 ${dropped} 条；保留 ${kept.length} 条${apply ? '（已写回）' : '（dry-run）'}`);
if (apply) {
  const bak = `${DIGEST}.bak-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`;
  fs.copyFileSync(DIGEST, bak);
  fs.writeFileSync(DIGEST, kept.map((r) => JSON.stringify(r)).join('\n') + (kept.length ? '\n' : ''));
  console.log('备份', bak);
}
