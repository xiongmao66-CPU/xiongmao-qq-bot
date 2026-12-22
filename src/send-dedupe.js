// 2026-11-14：发送去重（抽成纯函数，便于单测）。
// 2026-11-14 晚：第一版阈值太松——21:16 把她「换个说法重述」的一条也拦了（similar 判定）。
//   聊天里近义重述很正常，所以只保留「近乎逐字相同(0.92)」和「整段/半段包含」两种真重复。
//
// 背景：她有时「整段发完之后，又拆一半发第二遍」。桥接本来有去重，但用的是
// bigram 相似度阈值 0.72 —— 整段(100字) vs 半段(45字) 的相似度只有约 0.63，
// 恰好漏过去。这里补一条「包含关系」判断：
//   如果新消息是最近发过的某条的子串（或反之），且较短那条 ≥ 12 字、占比 ≥ 40%，
//   就当成同一句的重发，拦掉。

export function normSentText(t) {
  return String(t ?? '')
    .replace(/\s+/g, '')
    .replace(/[，。！？、；：…—~～“”‘’"'（）()【】\[\]{}<>《》·,.!?;:]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .toLowerCase();
}

export function bigramSim(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const grams = (x) => { const m = new Map(); for (let i = 0; i < x.length - 1; i++) { const g = x.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
  const A = grams(a), Bm = grams(b);
  let inter = 0, total = 0;
  for (const [g, n] of A) { total += n; const m = Bm.get(g) || 0; if (m) inter += Math.min(n, m); }
  for (const [, n] of Bm) total += n;
  return total ? (2 * inter) / total : 0;
}

/** 短的整段被长的包含（或反之），且占比够大 → 视为同一句重发。 */
export function isContainedRepeat(a, b, { minChars = 12, minRatio = 0.4 } = {}) {
  if (!a || !b || a === b) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < minChars) return false;
  if (!long.includes(short)) return false;
  return short.length / long.length >= minRatio;
}

/**
 * 判断 text 是否是最近发过的重复。
 * @param {Array<{norm:string, at:number}>} history 最近发过的（新→旧或旧→新都行）
 * @param {string} text 待发内容
 */
export function isDuplicateSend(history, text, { now = Date.now(), windowMs = 120000, simThreshold = 0.92 } = {}) {
  const norm = normSentText(text);
  if (!norm) return { dup: false };
  // 短句（<8 字）允许重复："晚安""好""爱你"这类真人本来就会反复说
  if (norm.length < 8) return { dup: false };
  for (const x of history || []) {
    if (!x || typeof x.norm !== 'string') continue;
    if (now - Number(x.at || 0) > windowMs) continue;
    if (bigramSim(norm, x.norm) >= simThreshold) return { dup: true, reason: 'similar', prev: x.norm };
    if (isContainedRepeat(norm, x.norm)) return { dup: true, reason: 'contained', prev: x.norm };
  }
  return { dup: false };
}

export function rememberSentText(history, text, { now = Date.now(), keep = 16 } = {}) {
  const list = Array.isArray(history) ? history : [];
  list.push({ norm: normSentText(text), at: now });
  while (list.length > keep) list.shift();
  return list;
}