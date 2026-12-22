// 2026-11-13：群聊模型的「自动降级链」（按 C:\OurFreeModel\handover\MODELS.md 的实测排序）。
//
// 设计原则（用户要求）：
//   · **粘性**：当前模型能跑就一直用它，不是每轮都挑最快的；
//   · **只在失败时前进**：用不了才切下一个，切过去好了就停在那儿；
//   · **冷却**：失败过的模型进黑名单一段时间，避免"下一个也不行就来回跳"；
//   · **环回**：链尾之后回到链首（全挂时也不至于卡死）。
//
// 首选顺序来自 MODELS.md §2.1「情景交互候选表」，按两轮闭环耗时排序，去掉输出上限过小的
// liquid/lfm-3（8k，聊不了几句就截断）和已知不可用的 EAC 车道。

export const CHAIN_PROVIDER = 'our-free-model';

/**
 * 情景交互首选序列（逐个兜底）。
 *
 * 2026-11-22：按插件 2.8.5 的实际模型集重排。旧表里的 apodex / cohere / dots-studio
 * 已经不在 Kilo 车道上了（实测插件 catalog 里查不到），留着它们等于让链空转三跳；
 * 换成车道里真实存在、且视觉 + 长上下文都够的那批，顺序与
 * `scripts/refresh-free-models.mjs` 排出来的前 12 项、以及 config.json 的
 * dsh.byKind.group.chain 完全一致 —— 三处任一漂移都说明有一边没跟着改。
 *
 * 注意：这条只是**兜底**（config 里 chain 缺省/写成 auto 且清单也读不到时才用）。
 * 2026-11-24：chain 写成 'off' 表示**彻底关闭降级链**（返回空数组，不回落本表）。
 * 真正生效的是 config 的显式链，或 chain='auto' 时由 state/free-models.json 覆盖。
 */
export const DEFAULT_CHAIN = Object.freeze([
  'particle-ai/particle-1:free',                          // 链首：1M 上下文 + 视觉，两轮闭环最快
  'nvidia/nemotron-3.5-super-vl:free',                    // 视觉 + 1M，通用首选
  'inclusionai/ling-3.2-flash:free',                      // 视觉 + 1M + 输出 262k
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',   // 视觉，256k
  'openrouter/free',                                      // 视觉路由
  'reflection/beam-free',                                 // 1M 上下文（无视觉）
  'recursive/flint-v1.0:free',                            // 输出 236k
  'stealth/glyph-cluster',                                // 输出 256k
  'nvidia/nemotron-3.5-lightning:free',                   // 1M 上下文
  'kilo-auto/free',                                       // 自动路由
  'combo:recommended-free',                               // 内置三跳兜底（最后一道）
  'baidu/ernie-5.5-flash-preview:free',                   // 输出 921k，慢但能写长
]);

export const DEFAULT_COOLDOWN_MS = 10 * 60 * 1000;   // 失败模型冷却 10 分钟
export const DEFAULT_STICKY_MS = 6 * 60 * 60 * 1000; // 连续成功即可一直用

/** 从配置里取链：dsh.byKind.group.chain 优先，否则用内置默认。 */
export function chainFromConfig(cfg) {
  const raw = cfg?.dsh?.byKind?.group?.chain;
  // 2026-11-24：显式关闭链（'off' / false / 0 / 'none'）时返回空数组。
  // 空数组 = 不用链：bridge.js 的 useChain 判 length > 0，于是群聊直接走
  // dsh.byKind.group 的 provider/model 单模型（当前是 workbuddy）。
  // 注意别用空数组来表达"关"——空数组在本函数里是"没配"，会回落 DEFAULT_CHAIN。
  if (raw === 'off' || raw === 'none' || raw === false || raw === 0) return [];
  const list = Array.isArray(raw) && raw.length ? raw : DEFAULT_CHAIN;
  const out = [];
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) out.push({ provider: CHAIN_PROVIDER, model: item.trim() });
    else if (item && typeof item === 'object' && item.model) {
      out.push({ provider: String(item.provider || CHAIN_PROVIDER), model: String(item.model) });
    }
  }
  return out.length ? out : DEFAULT_CHAIN.map((m) => ({ provider: CHAIN_PROVIDER, model: m }));
}

export function keyOf(entry) { return `${entry.provider}/${entry.model}`; }

/** 建一个空状态（首次使用 / 状态文件损坏时）。 */
export function emptyState() {
  return { index: 0, model: '', cooldowns: {}, lastSwitchAt: 0, lastReason: '', successCount: 0 };
}

/** 规范化从磁盘读到的状态，坏字段一律清掉（绝不因脏数据卡死）。 */
export function normalizeState(raw) {
  const st = emptyState();
  if (!raw || typeof raw !== 'object') return st;
  const idx = Number(raw.index);
  if (Number.isInteger(idx) && idx >= 0) st.index = idx;
  if (typeof raw.model === 'string') st.model = raw.model;
  if (raw.cooldowns && typeof raw.cooldowns === 'object') {
    const now = Date.now();
    for (const [k, v] of Object.entries(raw.cooldowns)) {
      const until = Number(v);
      if (Number.isFinite(until) && until > now) st.cooldowns[k] = until;
    }
  }
  if (Number.isFinite(Number(raw.lastSwitchAt))) st.lastSwitchAt = Number(raw.lastSwitchAt);
  if (typeof raw.lastReason === 'string') st.lastReason = raw.lastReason;
  if (Number.isFinite(Number(raw.successCount))) st.successCount = Number(raw.successCount);
  return st;
}

/**
 * 选当前该用的模型：从 state.index 起找第一个不在冷却期的；全都在冷却就取 index。
 * 返回 { index, entry, skipped }（skipped = 被跳过的冷却模型数，便于日志说明）。
 */
export function pickModel(chain, state, now = Date.now()) {
  if (!chain.length) return null;
  const start = ((Number(state.index) || 0) % chain.length + chain.length) % chain.length;
  let skipped = 0;
  for (let i = 0; i < chain.length; i += 1) {
    const idx = (start + i) % chain.length;
    const entry = chain[idx];
    const until = Number(state.cooldowns?.[keyOf(entry)] || 0);
    if (until > now) { skipped += 1; continue; }
    return { index: idx, entry, skipped };
  }
  // 全部冷却中：仍然用当前 index（宁可试一次也别完全不动）
  const idx = start;
  return { index: idx, entry: chain[idx], skipped };
}

/**
 * 记录一次失败：把该模型放进冷却，并把 index 移到下一个。
 * 返回下一个候选（可能等于原模型，表示链上没有别的可用）。
 */
export function noteFailure(chain, state, reason = '', cooldownMs = DEFAULT_COOLDOWN_MS, now = Date.now()) {
  if (!chain.length) return null;
  const cur = chain[((Number(state.index) || 0) % chain.length + chain.length) % chain.length];
  state.cooldowns[keyOf(cur)] = now + cooldownMs;
  state.index = (((Number(state.index) || 0) + 1) % chain.length);
  state.lastSwitchAt = now;
  state.lastReason = String(reason || '').slice(0, 160);
  state.successCount = 0;
  const next = pickModel(chain, state, now);
  return next ? { from: cur, next: next.entry, index: next.index } : null;
}

/** 记录一次成功：清掉自己的冷却、累计成功数（用于"粘性"判断）。 */
export function noteSuccess(chain, state, now = Date.now()) {
  if (!chain.length) return;
  const idx = ((Number(state.index) || 0) % chain.length + chain.length) % chain.length;
  const cur = chain[idx];
  if (!cur) return;
  delete state.cooldowns[keyOf(cur)];
  state.successCount = Number(state.successCount || 0) + 1;
  state.model = keyOf(cur);
}

/** 判断一条错误信息是否属于「模型侧不可用」，值得换模型。 */
export function isModelFailure(message) {
  const m = String(message || '');
  if (!m) return false;
  // 明确是模型/配额/超时类；不含"用户取消""会话不存在"这种非模型问题
  if (/not[- ]?found|会话.*不存在|user cancel|cancelled by user/i.test(m)) return false;
  return /(?:^|\D)(429|500|502|503|504)(?:\D|$)|does not support|model-unavailable|rate[- ]?limit(?:ed)?|temporarily rate[- ]limited|usage limit|sign up|quota|timeout|timed out|transport failed|fetch failed|no-response|overloaded|capacity/i.test(m);
}