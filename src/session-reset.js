// 2026-11-13：私聊/群聊会话「每日重置」——跟备份一样以凌晨 5 点为界。
//
// 用户要求：
//   ① 不要随时因为 token 超阈值就换会话（那样她会"聊到一半突然失忆"）；
//   ② 跟每日备份一样，过凌晨 5 点算新的一天，到那时候再重置一次；
//   ③ 第二天要能自动判断"今天该重置的重置过没有"。
//
// 实现要点：
//   · 「逻辑日」= 把现在减去 resetHour 小时后的日期。04:59 仍算前一天，05:00 才算新的一天。
//   · 每个会话记住上次重置的「逻辑日」；发现不一致 → 该重置了。
//   · 重置只做一次（同一天幂等），记录持久化到 state/session-reset.json，重启不会重复重置。

/** 逻辑日（YYYY-MM-DD）。hour 默认 5：即 00:00~04:59 归前一天。 */
export function logicalDay(now = new Date(), hour = 5) {
  const d = new Date(now.getTime());
  const h = Number(hour);
  if (Number.isFinite(h) && h > 0) d.setHours(d.getHours() - h);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * 今天是否该给这个会话做重置。
 * @param {object} p
 * @param {string} p.key         会话 key
 * @param {number} p.lastResetDay 上次重置的逻辑日（YYYY-MM-DD），没重置过传 ''
 * @param {Date}   [p.now]
 * @param {number} [p.hour]      分界小时，默认 5
 * @returns {{reset:boolean, day:string, reason:string}}
 */
export function shouldDailyReset({ key, lastResetDay = '', now = new Date(), hour = 5 } = {}) {
  const day = logicalDay(now, hour);
  if (!lastResetDay) return { reset: true, day, reason: 'never-reset' };
  if (lastResetDay !== day) return { reset: true, day, reason: 'new-day' };
  return { reset: false, day, reason: 'already-reset-today' };
}

/** 距离下一次分界点还有多久（毫秒），用于日志/调试。 */
export function msUntilBoundary(now = new Date(), hour = 5) {
  const h = Number(hour);
  const next = new Date(now.getTime());
  next.setHours(h, 0, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}
/**
 * 2026-11-14：按会话类型取 token 轮换阈值。
 * 0 = 关闭（该会话永不因 token 重建）。
 * 群聊默认更省（60K），私聊默认关闭（0），可用 sessionRotateTokensByKind 覆盖。
 */
export function resolveRotateThreshold(cfg, key) {
  const kind = String(key || '').startsWith('group:') ? 'group' : 'private';
  const byKind = cfg?.socialV2?.sessionRotateTokensByKind;
  if (byKind && typeof byKind === 'object' && byKind[kind] !== undefined) {
    const n = Number(byKind[kind]);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  const fallback = Number(cfg?.socialV2?.sessionRotateTokens ?? 35000);
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
}

/**
 * 2026-11-16：每日 token 软上限解析（0 = 关闭）。可按会话类型覆盖。
 */
export function resolveDailyTokenLimit(cfg, key) {
  const kind = String(key || '').startsWith('group:') ? 'group' : 'private';
  const byKind = cfg?.socialV2?.dailyTokenLimitByKind;
  if (byKind && typeof byKind === 'object' && byKind[kind] !== undefined) {
    const n = Number(byKind[kind]);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  const n = Number(cfg?.socialV2?.dailyTokenLimit ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 今天是否已超软上限（0 = 关闭）。 */
export function isDailyTokenExceeded(usedTokens, limit) {
  const lim = Number(limit) || 0;
  const used = Number(usedTokens) || 0;
  if (lim <= 0) return { exceeded: false, ratio: 0 };
  return { exceeded: used >= lim, ratio: Math.min(9.99, used / lim) };
}

/**
 * 2026-11-16：该会话是否启用「空闲退休」。
 * 支持按类型覆盖：memory.retireEnabledByKind = { private:false, group:true }
 * 没配就回落到 memory.retireEnabled（缺省视为开）。
 */
export function resolveRetireEnabled(memoryCfg, key) {
  const kind = String(key || '').startsWith('group:') ? 'group' : 'private';
  const byKind = memoryCfg?.retireEnabledByKind;
  if (byKind && typeof byKind === 'object' && byKind[kind] !== undefined) return byKind[kind] !== false;
  return memoryCfg?.retireEnabled !== false;
}
