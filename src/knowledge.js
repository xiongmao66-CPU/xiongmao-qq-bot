// 知识库：跟具体人无关的「知识」，可检索、带来源。
// 与识海(memory)分开：识海记「发生过什么/关于谁」，知识库存「普遍怎样」。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'data', '知识');
const FILE = path.join(DIR, 'knowledge.jsonl');

const SOURCES = {
  owner: '他说的',
  web: '网上查到的',
  self: '我自己想到的',
  book: '书里/资料里的'
};

export function knowledgeFile() { return FILE; }

export function loadKnowledge() {
  try {
    return fs.readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch { return []; }
}

export function saveKnowledge({ title, text, source = 'self', url = '', tags = [] }) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('知识内容不能为空');
  const rec = {
    id: `k${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || clean.slice(0, 20),
    text: clean.slice(0, 600),
    source: SOURCES[source] ? source : 'self',
    url: String(url ?? '').trim().slice(0, 300),
    tags: (Array.isArray(tags) ? tags : []).map((t) => String(t).trim()).filter(Boolean).slice(0, 6),
    time: new Date().toISOString()
  };
  fs.mkdirSync(DIR, { recursive: true });
  fs.appendFileSync(FILE, JSON.stringify(rec) + '\n', 'utf8');
  try { writeKnowledgeMarkdown(); } catch {}
  return rec;
}

/** 给人看的只读视图。 */
export function writeKnowledgeMarkdown() {
  const rows = loadKnowledge().sort((a, b) => String(b.time ?? '').localeCompare(String(a.time ?? '')));
  const lines = ['# 小鲸鱼的知识库（只读，自动生成）', '', '> 机器人读的是 knowledge.jsonl；这份只是给人看的排版。', ''];
  if (!rows.length) lines.push('（空）');
  for (const r of rows) {
    lines.push(`## ${r.title}`, '');
    lines.push(`- 来源：${sourceLabel(r.source)}${r.url ? '｜' + r.url : ''}`);
    if (r.tags?.length) lines.push(`- 标签：${r.tags.join(' · ')}`);
    if (r.time) lines.push(`- 记录时间：${new Date(r.time).toLocaleString('zh-CN', { hour12: false })}`);
    lines.push('', r.text, '');
  }
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, '知识库.md'), lines.join('\n') + '\n', 'utf8');
  return path.join(DIR, '知识库.md');
}

export function searchKnowledge(query, limit = 2) {
  const q = String(query ?? '').toLowerCase().trim();
  const terms = q.split(/[\s，。、！？:：；;,.!?]+/).filter((t) => t.length >= 2);
  if (!terms.length) return [];
  const scored = [];
  for (const rec of loadKnowledge()) {
    const body = `${rec.title ?? ''} ${rec.text ?? ''} ${(rec.tags ?? []).join(' ')}`.toLowerCase();
    let score = 0;
    for (const t of terms) if (body.includes(t)) score += 1;
    if (score > 0) scored.push({ rec, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.rec);
}

export function sourceLabel(source) { return SOURCES[source] ?? '来源不明'; }
