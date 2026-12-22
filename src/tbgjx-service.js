// tbgjx-service.js — 贴吧怼人语料检索服务：本地精选优先，查不到再贴吧实时兜底。
//
// 被两处复用：
//   1) src/mcp-tbgjx.js（群聊 MCP 工具 mcp__tbgjx__tbgjx_search）
//   2) src/bridge.js 的网页 /tbgjx 与 /api/tbgjx/*（人看的网页版）
//
// 省 token 约定：返回的是短条目（每条 ≤ 80 字），默认 3 条，最多 8 条。

import path from 'node:path';
import { searchLocal, listScenes, formatCompact, CORPUS, CORPUS_VERSION } from './tbgjx-corpus.js';
import { webSearch } from './web-search.js';

export { listScenes, CORPUS, CORPUS_VERSION };

const LIVE_TTL_MS = 10 * 60 * 1000;
const liveCache = new Map();

export function sanitizeQuery(q) {
  return String(q ?? '')
    .replace(/\[CQ:[^\]]*\]/gi, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function clampLimit(n, def = 3, max = 8) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return def;
  return Math.max(1, Math.min(max, Math.floor(v)));
}

/** 贴吧实时兜底：用桥接已有的 webSearch（anysearch）搜 site:tieba.baidu.com。 */
export async function liveTiebaSearch(query, { limit = 3, root } = {}) {
  const q = sanitizeQuery(query);
  if (!q) return { provider: 'tieba-live', results: [], note: '查询词为空' };
  const cacheKey = q + '|' + limit;
  const hit = liveCache.get(cacheKey);
  if (hit && Date.now() - hit.at < LIVE_TTL_MS) return hit.value;

  const r = await webSearch('site:tieba.baidu.com ' + q, { root: root || process.cwd() });
  const all = Array.isArray(r?.results) ? r.results : [];
  // 只留贴吧域名、且不是贴吧首页/吧目录这种泛结果（「皮尤脖子长…」那种聚合页没用）。
  const isGenericTieba = (x) => {
    const u = String(x.url || '');
    if (/tieba\.baidu\.com\/(?:index|mo_wowap|f\?)/i.test(u) && !/\/p\//i.test(u)) return true;
    const t = String(x.title || '');
    if (/全球最大的中文社区/.test(t)) return true;
    const s = String(x.snippet || '');
    if (/(?:吧|热议).{0,20}12-\d{1,2}|在宿舍床架背面画了/.test(s)) return true;
    return false;
  };
  const tieba = all.filter((x) => /tieba\.baidu\.com/i.test(String(x.url || '')) && !isGenericTieba(x));
  const picked = (tieba.length ? tieba : all.filter((x) => !isGenericTieba(x))).slice(0, limit).map((x) => ({
    title: String(x.title || '').slice(0, 60),
    snippet: String(x.snippet || '').slice(0, 120),
    url: String(x.url || ''),
  }));
  const value = { provider: 'tieba-live', via: r?.provider || 'webSearch', results: picked };
  liveCache.set(cacheKey, { at: Date.now(), value });
  if (liveCache.size > 50) liveCache.delete(liveCache.keys().next().value);
  return value;
}

/**
 * 主检索：本地优先 → 贴吧实时兜底。
 * @param {string} query
 * @param {{limit?:number, live?:boolean, root?:string, scene?:string, level?:string}} opts
 */
export async function tbgjxSearch(query, opts = {}) {
  const q = sanitizeQuery(query);
  const limit = clampLimit(opts.limit, 3, 8);
  if (!q) return { query: '', source: 'none', items: [], text: '查询词为空。' };

  const local = searchLocal(q, { limit, scene: opts.scene, level: opts.level });
  if (local.length) {
    const items = local.map((it) => ({ id: it.id, scene: it.scene, level: it.level, reply: it.reply, note: it.note }));
    return {
      query: q,
      source: 'local',
      items,
      text: formatCompact(local),
    };
  }
  if (opts.live === false) {
    return { query: q, source: 'local-empty', items: [], text: '本地没有匹配的条目。' };
  }
  try {
    const live = await liveTiebaSearch(q, { limit, root: opts.root });
    if (live.results.length) {
      return {
        query: q,
        source: 'tieba-live',
        via: live.via,
        items: live.results.map((r, i) => ({ i: i + 1, title: r.title, snippet: r.snippet, url: r.url })),
        text: live.results.map((r, i) => (i + 1) + '. ' + r.title + '：' + r.snippet).join('\n'),
      };
    }
    return { query: q, source: 'none', items: [], text: '本地和贴吧实时都没查到，换个词试试。' };
  } catch (e) {
    return { query: q, source: 'none', items: [], text: '贴吧实时兜底失败：' + (e?.message ?? e) + '。可改用本地场景词（阴阳/被骂/强制成人/命令/装懂/伸手/emo/理中客/感谢/低俗/套话）。' };
  }
}
