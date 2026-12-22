// 2026-11-13：群聊识图门控（纯函数，便于单测）。
//
// 规则（用户要求）：群聊里只有「@她」或「引用她」的图片才允许给她看；
// 私聊不受限（对方发的图一直允许看）。
// 额外放行一种自然行为：@ 完她之后 2 分钟内补发的图（很多人是"@一下然后发图"）。
export const ADDRESS_WINDOW_MS = 120 * 1000;

/**
 * @param {object} p
 * @param {string} p.key            会话 key
 * @param {string|number} p.messageId 目标消息
 * @param {boolean} p.allowAll      配置显式放开（socialV2.images.groupRequiresMention === false）
 * @param {Set<string>|null} p.addressedIds 已记录为"@她/引用她"的消息 id 集合
 * @param {number} p.lastAddressedAt        最近一次被点名的时间戳
 * @param {number} [p.now]
 * @param {number} [p.windowMs]
 * @returns {{allow:boolean, reason:string}}
 */
export function shouldAllowImage({ key, messageId, allowAll = false, addressedIds = null, lastAddressedAt = 0, now = Date.now(), windowMs = ADDRESS_WINDOW_MS, mentionedName = false } = {}) {
  const k = String(key || '');
  if (!k.startsWith('group:')) return { allow: true, reason: 'private' };
  if (allowAll) return { allow: true, reason: 'config' };
  const mid = messageId === null || messageId === undefined || messageId === '' ? null : String(messageId);
  if (mid && addressedIds && typeof addressedIds.has === 'function' && addressedIds.has(mid)) {
    return { allow: true, reason: 'same-message' };
  }
  // 2026-11-13（借鉴"图先看字"）：消息文字里喊了她的名字，也算冲她说的
  if (mentionedName === true) return { allow: true, reason: 'mentioned-name' };
  const last = Number(lastAddressedAt || 0);
  if (last > 0 && now - last < windowMs) return { allow: true, reason: 'recently-addressed' };
  return { allow: false, reason: 'not-addressed' };
}