// 2026-11-16：语义召回（借鉴肥鱼 Feiyu Life 的"按情境召回"+"向量+词法双路径"）。
//
// 设计要点：
//   · recall() 是**同步**的（在唤醒组装里被同步调用），所以向量不能现场算。
//   · 做法：桥接在后台把「记忆节点」和「最近消息」都算成向量缓存起来，
//     recall() 时只用缓存做余弦比对——纯内存扫描，毫秒级。
//   · 拿不到向量（没 key / 离线 / 索引没建完）时**自动退化为词法+图**，绝不影响召回。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const EMB_DEFAULTS = Object.freeze({
  model: 'text-embedding-v4',
  baseURL: 'https://ws-nxykehoy85dlz9co.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
  dims: 512,
  batch: 8,   // 2026-11-16：text-embedding-v4 单批上限 10，留余量用 8
  timeoutMs: 20000,
});

export function hashText(text) {
  return crypto.createHash('sha1').update(String(text ?? '')).digest('hex').slice(0, 16);
}

export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i], y = b[i];
    dot += x * y; na += x * x; nb += y * y;
  }
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

/** 索引文件结构：{ model, dims, items: { [id]: { h, v } } } */
export function loadIndex(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (j && typeof j === 'object' && j.items && typeof j.items === 'object') return j;
  } catch {}
  return { model: '', dims: 0, items: {} };
}

export function saveIndex(file, index) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(index), 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch { return false; }
}

/** 调远端 embedding；失败返回 null（调用方退化）。 */
export async function embedTexts(texts, opts = {}) {
  const cfg = { ...EMB_DEFAULTS, ...(opts || {}) };
  const raw = (Array.isArray(texts) ? texts : []).map((t) => String(t ?? '').trim()).filter(Boolean);
  // 2026-11-16：这个模型的单批上限是 10，超过直接 400。这里硬切，不靠调用方自觉。
  const list = raw.slice(0, 10);
  if (!list.length) return [];
  if (!cfg.apiKey) throw new Error('没有 embedding apiKey');
  const res = await fetch(`${String(cfg.baseURL).replace(/\/+$/, '')}/embeddings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({ model: cfg.model, input: list, dimensions: Number(cfg.dims) || 512 }),
    signal: AbortSignal.timeout(Number(cfg.timeoutMs) || 20000),
  });
  if (!res.ok) throw new Error(`embedding HTTP ${res.status}`);
  const j = await res.json();
  const data = Array.isArray(j?.data) ? j.data : [];
  return data.sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((d) => d.embedding).filter(Array.isArray);
}

/**
 * 索引增量：给定节点列表，返回需要新建向量的（文本变了或没有）。
 * @param {Array<{id:string,text:string}>} nodes
 */
export function indexDelta(nodes, index, { max = EMB_DEFAULTS.batch } = {}) {
  const out = [];
  for (const n of nodes || []) {
    if (!n || !n.id) continue;
    const h = hashText(n.text);
    const cur = index?.items?.[n.id];
    if (cur && cur.h === h) continue;
    out.push({ id: n.id, text: String(n.text ?? ''), h });
    if (out.length >= max) break;
  }
  return out;
}

/**
 * 用缓存的查询向量给节点打分：返回 Map<nodeId, cosine>。
 * queryVecs 是最近几条消息的向量（多条取最大）。
 */
export function vectorScores(nodes, index, queryVecs) {
  const out = new Map();
  const qs = (Array.isArray(queryVecs) ? queryVecs : []).filter((v) => Array.isArray(v) && v.length);
  if (!qs.length) return out;
  for (const n of nodes || []) {
    const rec = index?.items?.[n.id];
    if (!rec || !Array.isArray(rec.v)) continue;
    let best = 0;
    for (const q of qs) {
      const c = cosine(q, rec.v);
      if (c > best) best = c;
    }
    if (best > 0) out.set(n.id, best);
  }
  return out;
}

/** 把向量通道和词法通道合并（词法为主，向量补"意思相近但用词不同"）。
 *
 *  2026-12-14 修：原式 `Math.max(l, l*(1-w) + v*w)` 在 l=0（词法完全没命中）时只剩 v*w，
 *  而 recall 之后还要乘权重系数 (0.5 + weight/24)（约 0.5~1.0），于是「只有向量能招到」的记忆
 *  最终分最高 0.22，永远过不了私聊阈值 0.25 —— 向量通道等于白算。
 *  实测：55 节点 / 12 条语义改写提问，纯向量命中 0 条通过；目标节点在向量里明明排第 1~3
 *  （cos 0.42~0.65），却卡在这一步。
 *  改为「noisy-or 融合」：l 与 v 各自作为独立证据合成，任一路强就能单独把分抬起来，
 *  两路都强则更高（上界 1）；词法仍是主证据（l=1 时结果仍为 1），向量不再被二次打折。
 *  gate 保留：v < vectorGate 视为不相关，不掺和。 */
export function blendScore(lexical, vector, { vectorWeight = 0.55, vectorGate = 0.35 } = {}) {
  const l = Math.max(0, Math.min(1, Number(lexical) || 0));
  const v = Math.max(0, Math.min(1, Number(vector) || 0));
  if (v < vectorGate) return l;              // 太不像就别掺和
  // 用 vectorWeight 控制向量证据的强度：w=0 退化为纯词法，w=1 时向量与词法等权。
  const w = Math.max(0, Math.min(1, Number(vectorWeight) || 0));
  const ev = 1 - (1 - l) * (1 - v * w);
  return Math.max(l, ev);
}