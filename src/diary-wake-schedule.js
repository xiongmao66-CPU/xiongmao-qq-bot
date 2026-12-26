// 日记独立调度（2026-12-26）：日记与自由时间分开独立计算。
// 这里只放纯判断/状态推进；真正的通知发送、未读与忙碌读取仍由 bridge.js 负责。
// 每日上限直接沿用 config.diary.maxPerDay；日记写入与空时段规则在 mcp-diary.js。

export const DIARY_WAKE_PROMPT = '【日记时间】没人找你。写一条今天真正在意的小事，多写当时的念头和没说出口的话，不写总结；有做法变化就写进「变」。写完不用汇报。';
export const DIARY_WAKE_QUIET_HOURS = { start: 1, end: 8 };
export const PROACTIVE_WAKE_SHARED_COOLDOWN_MS = 60000;

export function diaryLogicalDay(now = new Date()) {
  const d = new Date(now);
  if (d.getHours() < 5) d.setDate(d.getDate() - 1);
  return d.toLocaleDateString('sv-SE');
}

export function diaryTimeSlot(now = new Date()) {
  const h = new Date(now).getHours();
  if (h >= 5 && h < 12) return '早';
  if (h >= 12 && h < 18) return '中';
  return '晚';
}

export function diarySlotTarget(now = new Date(), perDay = 5) {
  const cap = Math.max(1, Math.trunc(Number(perDay) || 5));
  const h = new Date(now).getHours();
  if (h >= 5 && h < 12) return Math.min(1, cap);
  if (h >= 12 && h < 18) return Math.min(2, cap);
  return cap;
}

export function diaryWakeMessage() {
  return DIARY_WAKE_PROMPT + '\n\n【先看现在适不适合】如果这会儿正在和他聊天（有未读消息，或刚聊完没冷下来），就跳过这次日记时间，别硬插进来；即使写了，也别把正在聊的内容岔开。';
}

/**
 * 判断此刻是否该发独立日记唤醒。
 * 返回 { wake: true, day, slot, count, target, perDay, message } 或 { wake: false, reason, ... }。
 * 不消耗自由时间 quota；只在真正发唤醒并成功后才由 recordDiaryWake 推进 rec。
 */
export function planDiaryWake({ now = new Date(), cfg = {}, rec = null, sessionReady = true, busy = false, lastChatAt = 0, unreadCount = 0, lastProactiveAt = 0 } = {}) {
  const at = now instanceof Date ? now : new Date(now);
  const dcfg = cfg.diary || {};
  const wcfg = dcfg.wake || {};
  const perDay = Math.max(1, Math.trunc(Number(dcfg.maxPerDay) || 5));
  const day = diaryLogicalDay(at);
  const slot = diaryTimeSlot(at);
  const h = at.getHours();
  const base = { day, slot, perDay };
  if (wcfg.enabled === false) return { wake: false, reason: 'disabled', ...base };
  if (h >= DIARY_WAKE_QUIET_HOURS.start && h < DIARY_WAKE_QUIET_HOURS.end) return { wake: false, reason: 'quiet-hours', ...base };
  if (!sessionReady) return { wake: false, reason: 'session-missing', ...base };
  if (busy) return { wake: false, reason: 'busy', ...base };
  const unread = Array.isArray(unreadCount) ? unreadCount.length : Number(unreadCount || 0);
  if (unread > 0) return { wake: false, reason: 'unread', ...base };
  const quietMinutes = Math.max(1, Number(wcfg.activityQuietMinutes) || 15);
  const lastChat = Number(lastChatAt) || 0;
  if (lastChat && at.getTime() - lastChat < quietMinutes * 60000) return { wake: false, reason: 'active-chat', ...base };

  const old = rec && rec.day === day ? rec : { day, count: 0, lastAt: 0 };
  const count = Math.max(0, Number(old.count) || 0);
  const target = diarySlotTarget(at, perDay);
  if (target - count <= 0) return { wake: false, reason: 'quota', ...base, count, target };
  const gapMs = Math.max(10, Number(wcfg.minGapMinutes) || 120) * 60000;
  const lastAt = Number(old.lastAt) || 0;
  if (lastAt && at.getTime() - lastAt < gapMs) return { wake: false, reason: 'gap', ...base, count, target, nextAt: lastAt + gapMs };
  const lastPro = Number(lastProactiveAt) || 0;
  if (lastPro && at.getTime() - lastPro < PROACTIVE_WAKE_SHARED_COOLDOWN_MS) return { wake: false, reason: 'shared-recent', ...base, count, target };
  return { wake: true, ...base, count, target, message: diaryWakeMessage() };
}

/** 只在成功发送一次日记唤醒后调用。 */
export function recordDiaryWake(rec = {}, now = new Date(), plan = {}) {
  const at = now instanceof Date ? now : new Date(now);
  const day = plan.day || diaryLogicalDay(at);
  const slot = plan.slot || diaryTimeSlot(at);
  const old = rec && rec.day === day ? rec : { day, count: 0, lastAt: 0 };
  const count = Number(old.count || 0) + 1;
  const slots = { ...(old.slots || {}), [slot]: true };
  const slotCounts = { 早: 0, 中: 0, 晚: 0, ...(old.slotCounts || {}) };
  slotCounts[slot] = Number(slotCounts[slot] || 0) + 1;
  return { ...old, day, count, lastAt: at.getTime(), slots, slotCounts };
}
