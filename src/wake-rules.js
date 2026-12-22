// 唤醒判定（纯函数，无 IO）：一条消息要不要叫醒她、以什么理由醒。
//
// 规则来源（熊猫 2026-11-12）：
//   · 管理员（owner）说话：@ / 叫名字 / 唤醒词 / 提问 / 概率，照旧；
//   · 别人（群友）说话：只有「直接叫她名字」和「直接叫管理员的名字」两个自然语言入口，
//     其余（唤醒词、提问、概率）一律不唤醒；
//   · 例外一：活跃模式（triggers.anyMessage，面板「群恢复正常」）对**所有人**生效，
//     谁说话都算有机会叫醒她；但对"别人"要过两道限流（概率 + 最小间隔），
//     否则群里每句话都开一轮付费回合，接话频率会高得离谱。
//     主人说话不受限：他找她一次就该醒一次。
//   · 例外二：`triggers.speakerIds` 是主人点名"这几个人说话要叫醒我"，别人也放行；
//   · 引用回复她 / @ 她不受限流影响，一律立即（reason=atMention → 桥接 0.8s 投递 + 免限频 + 可抢占）；
//   · 拍一拍不在这里判：它走桥接的 handlePokeNotice → 看 triggers.poke 单独唤醒。
//   · 私聊恒定唤醒，不受这条规则影响；
//   · `triggers.speakerIds` 是主人自己点名"这几个人说话要叫醒我"的显式设置，
//     属于明确配置，不算"别人随便说"，所以别人也能触发。
//
// 开关：config.socialV2.wake.othersOnlyWhenNamed（默认 true）
//   设成 false 就退回旧行为——群友也能用唤醒词/提问/概率叫醒她。

/** 短英文/数字关键词（如 DS、R1）用词边界，避免 ADS / BDSM / DSL 误触发。 */
function hitKeyword(lowerText, keywords) {
  if (!Array.isArray(keywords) || !keywords.length) return null;
  for (const kw of keywords) {
    const kwStr = String(kw ?? '').toLowerCase();
    if (!kwStr) continue;
    if (/^[a-z0-9]+$/.test(kwStr) && kwStr.length <= 4) {
      if (new RegExp(`\\b${kwStr}\\b`, 'i').test(lowerText)) return `keyword:${kw}`;
    } else if (lowerText.includes(kwStr)) {
      return `keyword:${kw}`;
    }
  }
  return null;
}

/**
 * @param {object} o
 * @param {string} o.kind                'private' / 'group' / 其他
 * @param {object} o.triggers            该会话的唤醒配置（atMention/nameMention/keywords/...）
 * @param {string} o.plain               本条消息自己的文字（不含引用原文）
 * @param {string} o.selfNickname        机器人自己的昵称
 * @param {string[]} o.ownerNames        管理员的名字（如 ['熊猫']）
 * @param {boolean} o.isOwner            发言人是不是管理员
 * @param {boolean} o.isAtSelf           这条消息是否 @ 了机器人
 * @param {boolean} o.quoteTargetIsSelf  这条消息是否引用了机器人
 * @param {string} o.speakerId           发言人 QQ 号
 * @param {string} o.speakerLabel        发言人显示名（用于唤醒原因）
 * @param {(text:string)=>boolean} o.isDirectedAtAi  提问判定（沿用桥接里的实现）
 * @param {()=>number} o.random          概率用（测试可注入）
 * @param {boolean} o.othersOnlyWhenNamed 新规则开关
 * @param {number} o.activeProbability  活跃模式下"别人"被唤醒的概率（0 = 每条都醒，旧行为）
 * @param {number} o.activeMinGapMs     活跃模式下"别人"两次唤醒的最小间隔
 * @param {number} o.lastWakeAt         该会话上次唤醒时间戳（算间隔用）
 * @param {number} o.now                当前时间（测试可注入）
 * @returns {string|null} 唤醒原因；null = 不唤醒
 */
export function decideWake({
  kind,
  triggers,
  plain = '',
  selfNickname = '',
  ownerNames = [],
  isOwner = false,
  isAtSelf = false,
  quoteTargetIsSelf = false,
  speakerId = '',
  speakerLabel = '',
  isDirectedAtAi = () => false,
  random = Math.random,
  othersOnlyWhenNamed = true,
  activeProbability = 0,
  activeMinGapMs = 0,
  lastWakeAt = 0,
  now = Date.now(),
  // 2026-11-13：刷屏限流 + speaker 间隔（见文件头注释）
  floodPerMinute = 8,
  groupRatePerMinute = 0,
  speakerMinGapMs = 120000,
  lastSpeakerWakeAt = 0,
  // 这条消息是不是 @ 了别人（不是她）——是的话，概率/关键词那类"自发接话"不该触发
  atOthers = false,
  // 2026-11-16：今日用量超软上限 → 只保留"明确找她"的唤醒（@/引用/名字）
  budgetExhausted = false,
} = {}) {
  if (kind === 'private') return 'private';
  const tr = triggers || {};
  const lower = String(plain ?? '').toLowerCase();
  const othersGated = !isOwner && othersOnlyWhenNamed !== false;

  // ① 活跃模式：谁说话都醒，但"别人"要限流——否则群里每句话都开一轮付费回合。
  //    主人说话不限流；关掉新规则（othersOnlyWhenNamed=false）也保持旧行为。
  if (tr.anyMessage) {
    if (!othersGated || isOwner) return 'anyMessage';
    if (activeMinGapMs > 0 && now - Number(lastWakeAt || 0) < activeMinGapMs) return null;
    if (activeProbability > 0 && random() >= activeProbability) return null;
    return 'anyMessage';
  }

  // ② 引用回复她 / @ 她：直接找她，一律立即（reason 用 atMention → 桥接那边走 0.8s 投递、
  //    免限频、会话繁忙还能抢占）。引用不受 atMention 开关影响：引用她本身就是叫她。
  // ⚠️ 2026-11-13：这两条必须排在任何限流/间隔判断**之前**——
  // 用户要求「主动艾特她时无视任何发言上限直接回复」。
  // 下面的刷屏限流(flooded)、speaker 间隔、active 间隔都影响不到这里。
  if (quoteTargetIsSelf) return 'atMention';
  if (tr.atMention && isAtSelf) return 'atMention';

  // ②.5 刷屏限流（2026-11-13）：群里刷得太快就不接。
  // 判据是"最近 60 秒的消息数"，由桥接算好传进来。被刷屏时只保留 @她/引用她（上面已返回）。
  const flooded = Number(floodPerMinute) > 0 && Number(groupRatePerMinute) >= Number(floodPerMinute);
  if (flooded) return null;

  // ②.6 今日用量超软上限（2026-11-16，借鉴肥鱼的费用软上限）：
  // 只停自发活动；明确找她的（@/引用/名字）照常——不能让超支把她变成哑巴。
  if (budgetExhausted) {
    if (tr.nameMention && selfNickname && lower.includes(String(selfNickname).toLowerCase())) return 'nameMention';
    return null;
  }

  // ③ 叫她的名字（别人也能用——这是新规则下唯一放行的自然语言路）
  if (tr.nameMention && selfNickname) {
    const nick = String(selfNickname).toLowerCase();
    if (lower.includes('@' + nick) || lower.includes(nick)) return 'nameMention';
  }

  // ④ 点名要听的发言人（主人显式配置，别人也放行）
  if (Array.isArray(tr.speakerIds) && tr.speakerIds.length) {
    if (speakerId && tr.speakerIds.some((id) => String(id) === String(speakerId))) {
      // 2026-11-13：① 场景不对（他在跟别人说话）就不接；② 两次之间至少隔 speakerMinGapMs
      if (atOthers) return null;
      if (Number(speakerMinGapMs) > 0 && now - Number(lastSpeakerWakeAt || 0) < Number(speakerMinGapMs)) return null;
      return `speaker:${speakerLabel || speakerId}`;
    }
  }

  // ⑤ 别人：走到这里只剩「叫管理员的名字」，其余一律不醒
  if (othersGated) {
    for (const name of ownerNames) {
      const n = String(name ?? '').trim().toLowerCase();
      if (n && lower.includes(n)) return `ownerName:${name}`;
    }
    return null;
  }

  // ⑥ 其余触发（主人，或关掉新规则后的别人）
  // 2026-11-13：这条消息在 @ 别人（不是她）→ 属于"他们之间的话题"，不做自发接话
  if (atOthers) return null;
  // 2026-11-13（借鉴"只丢个问号"）：纯标点/纯语气不算提问。
  // 例子：「？」「？？？」「。。。」「在」「哦」——这类没法判断在问谁，按框架"当问别人"处理。
  const isBarePunctuation = /^[\s?？!！.。~～…、,，啊啊哦噢喔额嗯哈嘿诶]+$/.test(String(plain ?? ''));
  const kw = hitKeyword(lower, tr.keywords);
  if (kw) return kw;
  // 2026-11-13（用户要求）：主人的普通发言**不再走 question 路**，和群友一样进概率池。
  // 原因：他平时说"你在干嘛""行不行"这种话太常见，全当"在问她"，她就会一直跳出来。
  // 明确找她的方式仍然有效：@她 / 引用她 / 叫她名字 / 命中关键词（这些在上面已返回）。
  const ownerProbabilityOnly = true;
  if (tr.question && !(isOwner && ownerProbabilityOnly) && !isBarePunctuation && isDirectedAtAi(plain)) return 'question';
  if (Number(tr.probability) > 0 && random() < Number(tr.probability)) return 'probability';
  return null;
}

/**
 * 2026-11-13：解析某个会话的唤醒限频。
 * 优先用 config.socialV2.wake.perConversation[key]（按会话覆盖），否则用全局值。
 * **只从 config.json 读**：agent 自己的 wakeConfig 不允许改这个，避免她自己放开上限。
 * @returns {{maxPerMinute:number, maxPerHour:number}}
 */
export function resolveWakeLimits(cfg, key) {
  const w = cfg?.socialV2?.wake ?? {};
  const per = (w.perConversation && typeof w.perConversation === 'object')
    ? (w.perConversation[String(key)] || {})
    : {};
  const pick = (name) => {
    const v = per[name] !== undefined ? per[name] : w[name];
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  return { maxPerMinute: pick('maxWakePerMinute'), maxPerHour: pick('maxWakePerHour') };
}

/** 默认的管理员名字；config.socialV2.wake.ownerNameKeywords 可以覆盖。 */
export const DEFAULT_OWNER_NAMES = ['熊猫'];