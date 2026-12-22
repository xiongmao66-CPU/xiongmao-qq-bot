// 2026-11-12：按会话类型选模型（群聊 / 私聊各一套，可分别配置）。
//
// 背景：DSH 的 selectModel 是**会话级**的，而桥接本来就按「私聊:QQ号」「群:群号」各自一个会话，
// 所以群聊用一个模型、私聊用另一个模型是完全可行的——只要在建会话/发消息前按 key 决定用哪套。
//
// 配置形状（config.json → dsh）：
//   { provider, model, reasoningEffort,                ← 默认（兜底）
//     byKind: { private: {provider, model, reasoningEffort}, group: {...} } }
// byKind 里缺字段就回落到默认值；整段缺失就是"都用默认"。

export const CHAT_KINDS = Object.freeze(['private', 'group']);

/** 从会话 key 判断类型：group:123 → group，其余（private:123）→ private。 */
export function kindOfKey(key) {
  return String(key ?? '').startsWith('group:') ? 'group' : 'private';
}

function pickString(value, fallback) {
  const s = typeof value === 'string' ? value.trim() : '';
  return s || fallback;
}

/**
 * 解析某个会话该用哪套模型。
 * 返回 { provider, model, reasoningEffort, kind, source }，source 是 'default' 或 'byKind'。
 */
export function resolveChatModel(cfg, key) {
  const dsh = cfg?.dsh && typeof cfg.dsh === 'object' ? cfg.dsh : {};
  const base = {
    provider: pickString(dsh.provider, 'deepseek-official'),
    model: pickString(dsh.model, 'deepseek-flash'),
    reasoningEffort: pickString(dsh.reasoningEffort, 'high'),
  };
  const kind = kindOfKey(key);
  const byKind = dsh.byKind && typeof dsh.byKind === 'object' ? dsh.byKind : null;
  const override = byKind && byKind[kind] && typeof byKind[kind] === 'object' ? byKind[kind] : null;
  if (!override) return { ...base, kind, source: 'default' };
  const merged = {
    provider: pickString(override.provider, base.provider),
    model: pickString(override.model, base.model),
    reasoningEffort: pickString(override.reasoningEffort, base.reasoningEffort),
  };
  // 三个字段都和默认一样就当成"没单独配"，方便日志和界面显示
  const same = merged.provider === base.provider && merged.model === base.model && merged.reasoningEffort === base.reasoningEffort;
  return { ...merged, kind, source: same ? 'default' : 'byKind' };
}

/** 两套配置的一览（给控制台用）。 */
export function describeChatModels(cfg) {
  const out = {};
  for (const kind of CHAT_KINDS) {
    out[kind] = resolveChatModel(cfg, kind === 'group' ? 'group:0' : 'private:0');
  }
  return out;
}

/**
 * 校验要写入的 provider/model 是否在 DSH 公布的清单里。
 * catalog: [{ id, models: [{ id }] }]；返回 { ok, error }
 */
export function validateModelChoice(catalog, provider, model) {
  const groups = Array.isArray(catalog) ? catalog : [];
  if (!groups.length) return { ok: true }; // 拿不到目录就不拦，交给 DSH 自己拒绝
  const group = groups.find((g) => String(g?.id ?? '') === String(provider));
  if (!group) return { ok: false, error: `没有这个提供方：${provider}` };
  const models = Array.isArray(group.models) ? group.models : [];
  if (!models.some((m) => String(m?.id ?? '') === String(model))) {
    return { ok: false, error: `${provider} 下没有模型 ${model}` };
  }
  return { ok: true };
}