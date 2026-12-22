// 唤醒判定规则（纯函数）：谁能用什么方式叫醒她。
// 2026-11-12 熊猫定的规矩：
//   · 管理员：@/名字/唤醒词/提问/概率，照旧；
//   · 别人：只有「叫她名字」「叫管理员名字」才算，其余一律不唤醒；
//   · 私聊恒定唤醒。
import assert from 'node:assert/strict';
import { decideWake, DEFAULT_OWNER_NAMES } from '../src/wake-rules.js';

let pass = 0;
const cases = [];
function check(name, fn) {
  try {
    fn();
    pass += 1;
    cases.push(['✔', name]);
  } catch (e) {
    cases.push(['✘', name + ' —— ' + (e?.message ?? e)]);
  }
}

const NICK = '鲲澜';
const OWNER = '1000000002';
const STRANGER = '55555';

const base = {
  selfNickname: NICK,
  ownerNames: ['熊猫'],
  isDirectedAtAi: (t) => /[?？]|吗|呢/.test(String(t ?? '')),
  random: () => 0,
};

const groupTr = (extra = {}) => ({
  atMention: true, nameMention: true, question: true, poke: true,
  keywords: ['鲲澜', '澜儿', '小鲸鱼'], probability: 0.5, speakerIds: [],
  ...extra,
});
const ownerMsg = (plain, extra = {}) => decideWake({ ...base, kind: 'group', triggers: groupTr(), plain, isOwner: true, speakerId: OWNER, speakerLabel: '熊猫', ...extra });
const otherMsg = (plain, extra = {}) => decideWake({ ...base, kind: 'group', triggers: groupTr(), plain, isOwner: false, speakerId: STRANGER, speakerLabel: '路人', ...extra });

// ── 纯标点 / 纯语气（借鉴「只丢个问号」那条）──────────────
check('群友只发「？」→ 不唤醒', () => assert.equal(otherMsg('？'), null));
check('群友发「？？？」→ 不唤醒', () => assert.equal(otherMsg('？？？'), null));
check('群友发「在」→ 不唤醒', () => assert.equal(otherMsg('在'), null));
check('群友发「？」但同时 @她 → 仍然唤醒', () => assert.equal(otherMsg('？', { isAtSelf: true }), 'atMention'));

// ── 私聊 ──────────────────────────────────────────────────────────────
check('私聊恒定唤醒', () => assert.equal(decideWake({ ...base, kind: 'private', triggers: {} }), 'private'));

// ── 别人（新规则的核心）──────────────────────────────────────────────
check('别人 @ 她 → atMention', () => assert.equal(otherMsg('在吗', { isAtSelf: true }), 'atMention'));
check('别人 引用她 → atMention', () => assert.equal(otherMsg('这啥', { quoteTargetIsSelf: true }), 'atMention'));
check('别人 直接叫她名字 → nameMention', () => assert.equal(otherMsg('鲲澜你在干嘛'), 'nameMention'));
check('别人 @ 她名字 → nameMention', () => assert.equal(otherMsg('@鲲澜 出来'), 'nameMention'));
check('别人 叫管理员名字 → ownerName:熊猫', () => assert.equal(otherMsg('熊猫今天来吗'), 'ownerName:熊猫'));
check('别人 提到唤醒词但没叫名字 → 不唤醒', () => assert.equal(otherMsg('澜儿那家伙真会挑'), null));
check('别人 提问 → 不唤醒', () => assert.equal(otherMsg('你们怎么看？'), null));
check('别人 普通闲聊 → 不唤醒', () => assert.equal(otherMsg('今天好冷'), null));
check('别人 概率 0.5 + random=0 → 仍然不唤醒', () => assert.equal(otherMsg('随便说一句'), null));
check('别人 在活跃模式下随便说一句也会唤醒（群恢复正常要能用）', () =>
  assert.equal(otherMsg('随便说一句', { triggers: groupTr({ anyMessage: true }) }), 'anyMessage'));
check('别人 潜水模式下同一句话不唤醒', () =>
  assert.equal(otherMsg('随便说一句', { triggers: groupTr({ anyMessage: false }) }), null));

// 活跃模式限流：别人不能每条都开一轮付费回合
const activeCase = (extra) => otherMsg('随便说一句', { triggers: groupTr({ anyMessage: true }), ...extra });
check('活跃模式 概率未命中 → 不唤醒', () =>
  assert.equal(activeCase({ activeProbability: 0.15, random: () => 0.5 }), null));
check('活跃模式 概率命中 → 唤醒', () =>
  assert.equal(activeCase({ activeProbability: 0.15, random: () => 0.05 }), 'anyMessage'));
check('活跃模式 距上次唤醒太近 → 概率再高也不唤醒', () =>
  assert.equal(activeCase({ activeProbability: 1, activeMinGapMs: 90000, lastWakeAt: 1000000, now: 1030000, random: () => 0 }), null));
check('活跃模式 间隔够了才放行', () =>
  assert.equal(activeCase({ activeProbability: 1, activeMinGapMs: 90000, lastWakeAt: 1000000, now: 1100000, random: () => 0 }), 'anyMessage'));
check('活跃模式下主人不受概率/间隔限制', () =>
  assert.equal(decideWake({ ...base, kind: 'group', triggers: groupTr({ anyMessage: true }), plain: '嗯', isOwner: true, speakerId: OWNER, activeProbability: 0.01, activeMinGapMs: 90000, lastWakeAt: 1000000, now: 1000001, random: () => 0.99 }), 'anyMessage'));

// @ / 引用她：一律立即，不受概率和开关影响
check('引用她 → atMention（即使 atMention 开关关着）', () =>
  assert.equal(otherMsg('这条你回一下', { quoteTargetIsSelf: true, triggers: groupTr({ atMention: false }) }), 'atMention'));
check('@ 她 → atMention', () =>
  assert.equal(otherMsg('在吗', { isAtSelf: true, triggers: groupTr({ atMention: true }) }), 'atMention'));
check('别人 名字大小写不敏感', () =>
  assert.equal(decideWake({ ...base, kind: 'group', triggers: groupTr(), plain: 'KUNLAN 你好', isOwner: false, speakerId: STRANGER, selfNickname: 'Kunlan' }), 'nameMention'));

// ── 管理员 ────────────────────────────────────────────────────────────
check('管理员 提唤醒词 → keyword', () => assert.equal(ownerMsg('澜儿过来'), 'keyword:澜儿'));
check('管理员 短英文关键词按词边界', () =>
  assert.equal(ownerMsg('DS 怎么样', { triggers: groupTr({ keywords: ['DS'] }) }), 'keyword:DS'));
check('管理员 BDSM 不该被 DS 关键词误触发', () =>
  assert.equal(ownerMsg('聊聊 BDSM', { triggers: groupTr({ keywords: ['DS'], probability: 0 }) }), null));
// 2026-11-13 改：主人的普通发言不再走 question（用户要求"我的发言也算到概率里"）。
// 明确找她的方式（@/引用/叫她名字）不受影响。
// 2026-11-13 改：主人的普通发言不再走 question，而是和群友一样进概率池：
// 概率不中就不醒（random 给个大值模拟"没抽中"），抽中才以 probability 唤醒。
check('管理员 普通提问 → 概率不中就安静', () => assert.equal(ownerMsg('你在干嘛？', { random: () => 0.99 }), null));
check('管理员 普通提问 → 概率抽中才唤醒', () => assert.equal(ownerMsg('你在干嘛？', { random: () => 0 }), 'probability'));
check('管理员 说出来她的名字 → 仍然唤醒', () => assert.equal(ownerMsg('鲲澜你咋看'), 'nameMention'));
check('管理员 活跃模式 → anyMessage', () =>
  assert.equal(ownerMsg('随便一句', { triggers: groupTr({ anyMessage: true }) }), 'anyMessage'));
check('管理员 概率命中 → probability', () => assert.equal(ownerMsg('嗯', { triggers: groupTr({ probability: 0.9 }) }), 'probability'));

// ── 显式配置的例外 ───────────────────────────────────────────────────
check('点名要听的发言人（speakerIds）别人也能触发', () =>
  assert.equal(otherMsg('我来了', { triggers: groupTr({ speakerIds: [STRANGER] }) }), 'speaker:路人'));

// ── 开关退回旧行为 ───────────────────────────────────────────────────
check('关掉 othersOnlyWhenNamed → 别人提唤醒词也能唤醒', () =>
  assert.equal(otherMsg('澜儿过来', { othersOnlyWhenNamed: false }), 'keyword:澜儿'));
check('关掉 othersOnlyWhenNamed → 别人 anyMessage 再生效', () =>
  assert.equal(otherMsg('嗯', { triggers: groupTr({ anyMessage: true }), othersOnlyWhenNamed: false }), 'anyMessage'));

// ── 边界 ──────────────────────────────────────────────────────────────
check('没有昵称时不误判 nameMention', () =>
  assert.equal(decideWake({ ...base, kind: 'group', triggers: groupTr(), plain: '鲲澜', isOwner: false, speakerId: STRANGER, selfNickname: '' }), null));
check('ownerNames 为空且没叫名字 → 不唤醒', () =>
  assert.equal(otherMsg('熊猫来了', { ownerNames: [] }), null));
check('ownerNames 自定义生效', () =>
  assert.equal(otherMsg('老王在不在', { ownerNames: ['老王'] }), 'ownerName:老王'));
check('默认管理员名字里有熊猫', () => assert.deepEqual(DEFAULT_OWNER_NAMES, ['熊猫']));

for (const [mark, name] of cases) console.log(mark, name);
const failed = cases.filter((c) => c[0] === '✘').length;
console.log(`\n${pass}/${cases.length} 通过`);
if (failed) process.exitCode = 1;