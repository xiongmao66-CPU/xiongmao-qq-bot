// 2026-11-16：运行参数集中定义（借鉴肥鱼：默认值 / 推荐值 / 允许范围 + 预览 + 显式保存）。
//
// 只收「真正会改行为」的参数，不做大而全。每项：
//   key: 配置路径（点号分隔，指向 config.json）
//   label/unit/desc
//   def: 默认值   rec: 推荐值   min/max: 允许范围   kind: number|boolean|choice
// 面板读它渲染页面，写它做校验——**同一份定义**，不会再出现"页面和代码不一致"。
export const PARAM_GROUPS = [
  {
    id: 'wake',
    title: '唤醒与节奏',
    desc: '决定她什么时候会被叫醒、多容易插话。',
    items: [
      { key: 'socialV2.wake.maxWakePerHour', label: '每小时唤醒上限', def: 40, rec: 20, min: 1, max: 500, unit: '次', desc: '只限"自发唤醒"；@/引用/叫名字不受限' },
      { key: 'socialV2.wake.maxWakePerMinute', label: '每分钟唤醒上限', def: 3, rec: 2, min: 1, max: 60, unit: '次' },
      { key: 'socialV2.wake.floodPerMinute', label: '刷屏阈值', def: 8, rec: 8, min: 0, max: 200, unit: '条/分', desc: '60 秒内超过这个条数，只回 @/引用；0=关闭限流' },
      { key: 'socialV2.wake.speakerMinGapMs', label: '你发言唤醒最短间隔', def: 180000, rec: 180000, min: 0, max: 3600000, unit: '毫秒' },
      { key: 'socialV2.wake.noActionLimit', label: '连续无行动重置阈值', def: 3, rec: 3, min: 1, max: 20, unit: '次' },
    ],
  },
  {
    id: 'context',
    title: '上下文与重置',
    desc: '决定会话什么时候换新、什么时候压缩。',
    items: [
      { key: 'socialV2.sessionResetHour', label: '每日重置时点', def: 5, rec: 5, min: 0, max: 23, unit: '点', desc: '与每日备份一致；跨过这个点算新的一天' },
      { key: 'socialV2.sessionRotateTokens', label: 'token 安全网', def: 150000, rec: 0, min: 0, max: 2000000, unit: 'token', desc: '0=关闭（推荐）；非 0 时上下文涨到该值且超过地基 1.6 倍才重建' },
      { key: 'socialV2.sessionRotateMinGapMs', label: '安全网最小间隔', def: 21600000, rec: 21600000, min: 0, max: 86400000, unit: '毫秒' },
    ],
  },
  {
    id: 'memory',
    title: '记忆与召回',
    desc: '决定她能想起多少、想起多准。',
    items: [
      { key: 'memory.recallLimit', label: '召回条数上限', def: 4, rec: 6, min: 1, max: 20, unit: '条' },
      { key: 'memory.recallMinScore', label: '召回最低相关度', def: 0.25, rec: 0.2, min: 0.05, max: 0.95, unit: '', desc: '越低越容易想起不相干的事' },
      { key: 'memory.injectChars', label: '注入字数预算', def: 900, rec: 1200, min: 200, max: 6000, unit: '字', desc: '按分数打包，证据优先；超预算就少塞几条' },
      { key: 'memory.embedding.enabled', label: '语义召回（向量）', def: true, rec: true, kind: 'boolean', desc: '关掉只用关键词+图扩散；开着能召回"意思相近但用词不同"的旧事' },
      { key: 'memory.embedding.dims', label: '向量维度', def: 512, rec: 512, min: 64, max: 2048, unit: '维', desc: '改了会重建索引' },
    ],
  },
  {
    id: 'cost',
    title: '用量与费用',
    desc: '到上限只停自发活动，不打断正常回信。',
    items: [
      { key: 'socialV2.dailyTokenLimit', label: '每日 token 软上限', def: 0, rec: 0, min: 0, max: 50000000, unit: 'token', desc: '0=关闭。超限后概率接话/主动机会暂停，@/引用/私聊照常' },
      { key: 'socialV2.send.maxSendPerMinute', label: '每分钟发送上限', def: 8, rec: 8, min: 1, max: 60, unit: '条' },
      { key: 'socialV2.send.maxSendPerHour', label: '每小时发送上限', def: 60, rec: 60, min: 1, max: 1000, unit: '条' },
    ],
  },
  {
    id: 'memoryModel',
    title: '模型与预设',
    desc: '群聊/私聊用的模型与唤醒预设。',
    items: [
      { key: 'socialV2.agentPreset', label: '私聊预设', def: 'qq-chat-v2', rec: 'qq-chat-v2', kind: 'text' },
      { key: 'socialV2.agentPresetGroup', label: '群聊预设', def: 'qq-chat-v2-group', rec: 'qq-chat-v2-group', kind: 'text' },
    ],
  },
];

/** 读/写点号路径。 */
export function getPath(obj, dotted) {
  return String(dotted).split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
}
export function setPath(obj, dotted, value) {
  const keys = String(dotted).split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const k = keys[i];
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k];
  }
  cur[keys[keys.length - 1]] = value;
  return obj;
}

/** 校验单个值：返回 {ok, value, error}。 */
export function validateParam(item, raw) {
  const kind = item.kind || 'number';
  if (kind === 'boolean') {
    if (typeof raw === 'boolean') return { ok: true, value: raw };
    const s = String(raw).toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(s)) return { ok: true, value: true };
    if (['0', 'false', 'no', 'off'].includes(s)) return { ok: true, value: false };
    return { ok: false, error: '应为 true/false' };
  }
  if (kind === 'text') {
    const v = String(raw ?? '').trim();
    if (!v) return { ok: false, error: '不能为空' };
    return { ok: true, value: v.slice(0, 120) };
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) return { ok: false, error: '应为数字' };
  const min = item.min ?? -Infinity;
  const max = item.max ?? Infinity;
  if (n < min || n > max) return { ok: false, error: `应在 ${min} ~ ${max}` };
  return { ok: true, value: n };
}

/** 生成面板用的完整视图：当前值 + 默认 + 推荐 + 范围。 */
export function paramsView(cfg) {
  return PARAM_GROUPS.map((g) => ({
    id: g.id,
    title: g.title,
    desc: g.desc,
    items: g.items.map((it) => {
      const cur = getPath(cfg, it.key);
      return {
        key: it.key,
        label: it.label,
        unit: it.unit || '',
        desc: it.desc || '',
        kind: it.kind || 'number',
        def: it.def,
        rec: it.rec !== undefined ? it.rec : it.def,
        min: it.min ?? null,
        max: it.max ?? null,
        value: cur === undefined ? it.def : cur,
        isDefault: JSON.stringify(cur === undefined ? it.def : cur) === JSON.stringify(it.def),
        isRecommended: JSON.stringify(cur === undefined ? it.def : cur) === JSON.stringify(it.rec !== undefined ? it.rec : it.def),
      };
    }),
  }));
}

/** 应用一批修改：全部校验通过才写，返回 {ok, changed, errors}。 */
export function applyParams(cfg, patch) {
  const flat = new Map();
  for (const g of PARAM_GROUPS) for (const it of g.items) flat.set(it.key, it);
  const errors = [];
  const staged = [];
  for (const [key, raw] of Object.entries(patch || {})) {
    const item = flat.get(key);
    if (!item) { errors.push(`${key}: 未知参数`); continue; }
    const v = validateParam(item, raw);
    if (!v.ok) { errors.push(`${item.label}（${key}）：${v.error}`); continue; }
    staged.push([key, v.value]);
  }
  if (errors.length) return { ok: false, errors, changed: [] };
  const changed = [];
  for (const [key, value] of staged) {
    const before = getPath(cfg, key);
    if (JSON.stringify(before) === JSON.stringify(value)) continue;
    setPath(cfg, key, value);
    changed.push({ key, before: before === undefined ? null : before, after: value });
  }
  return { ok: true, errors: [], changed };
}