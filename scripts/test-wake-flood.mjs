// 2026-11-13：群聊接话收敛规则单测（刷屏限流 / @别人不接 / speaker 间隔）。
import assert from 'node:assert/strict';
import { decideWake, resolveWakeLimits } from '../src/wake-rules.js';

let pass = 0;
const rows = [];
const check = (name, fn) => {
  try { fn(); pass += 1; rows.push(['✔', name]); } catch (e) { rows.push(['✘', `${name} —— ${e?.message ?? e}`]); }
};

const base = {
  kind: 'group',
  triggers: { atMention: true, nameMention: true, speakerIds: ['111'], keywords: ['鲲澜'], question: true, probability: 0.5 },
  selfNickname: '鲲澜',
  ownerNames: ['熊猫'],
  speakerId: '111',
  speakerLabel: '熊猫',
  isOwner: true,
  random: () => 0,           // 概率必中
  now: 1_000_000,
};

check('正常情况：主人发言能唤醒（speaker 路）', () => {
  assert.equal(decideWake({ ...base }), 'speaker:熊猫');
});

check('刷屏（≥8 条/分钟）时不接：仅 @/引用 例外', () => {
  const r = decideWake({ ...base, groupRatePerMinute: 12, floodPerMinute: 8 });
  assert.equal(r, null, '刷屏时应安静');
  assert.equal(decideWake({ ...base, groupRatePerMinute: 12, isAtSelf: true }), 'atMention', '@她仍然要回');
  assert.equal(decideWake({ ...base, groupRatePerMinute: 12, quoteTargetIsSelf: true }), 'atMention', '引用她仍然要回');
});

check('刷屏阈值边界：7 条不拦、8 条拦', () => {
  assert.equal(decideWake({ ...base, groupRatePerMinute: 7, floodPerMinute: 8 }), 'speaker:熊猫');
  assert.equal(decideWake({ ...base, groupRatePerMinute: 8, floodPerMinute: 8 }), null);
});

check('消息 @ 了别人（不是她）→ 不自发接话', () => {
  assert.equal(decideWake({ ...base, atOthers: true }), null, '他们在聊别人的事，别插嘴');
  assert.equal(decideWake({ ...base, atOthers: true, isAtSelf: true }), 'atMention', '同时又 @ 了她，要回');
});

check('speaker 触发有最短间隔', () => {
  const now = 1_000_000;
  const r = decideWake({ ...base, now, lastSpeakerWakeAt: now - 30_000, speakerMinGapMs: 180_000 });
  assert.equal(r, null, '3 分钟内的第二句不接');
  const ok = decideWake({ ...base, now, lastSpeakerWakeAt: now - 200_000, speakerMinGapMs: 180_000 });
  assert.equal(ok, 'speaker:熊猫');
});

check('关掉刷屏限流（floodPerMinute=0）就恢复旧行为', () => {
  assert.equal(decideWake({ ...base, groupRatePerMinute: 99, floodPerMinute: 0 }), 'speaker:熊猫');
});

check('@她 / 引用她 无视一切上限（刷屏+概率+间隔全开）', () => {
  const now = 1_000_000;
  const worst = {
    ...base,
    now,
    groupRatePerMinute: 999,                 // 疯狂刷屏
    floodPerMinute: 8,
    lastSpeakerWakeAt: now - 1,              // speaker 刚唤醒过
    speakerMinGapMs: 180_000,
    activeMinGapMs: 180_000,
    activeProbability: 0,
    random: () => 0.999,                     // 概率必不中
  };
  assert.equal(decideWake({ ...worst, isAtSelf: true }), 'atMention', '@她必须回');
  assert.equal(decideWake({ ...worst, quoteTargetIsSelf: true }), 'atMention', '引用她必须回');
  assert.equal(decideWake({ ...worst, isAtSelf: true, atOthers: true }), 'atMention', '@别人同时@她也要回');
});

check('私聊不受这些规则影响', () => {
  assert.equal(decideWake({ ...base, kind: 'private', groupRatePerMinute: 99 }), 'private');
});

check('按会话覆盖限频：群聊 30 / 私聊跟随全局 40', () => {
  const cfg = { socialV2: { wake: { maxWakePerHour: 40, maxWakePerMinute: 3, perConversation: { 'group:1': { maxWakePerHour: 30 } } } } };
  assert.deepEqual(resolveWakeLimits(cfg, 'group:1'), { maxPerMinute: 3, maxPerHour: 30 });
  assert.deepEqual(resolveWakeLimits(cfg, 'private:2'), { maxPerMinute: 3, maxPerHour: 40 });
  assert.deepEqual(resolveWakeLimits({}, 'group:1'), { maxPerMinute: 0, maxPerHour: 0 }, '没配置=不限');
});

console.log('===== 群聊接话收敛 =====');
for (const [i, n] of rows) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${rows.length} 通过 =====`);
if (pass !== rows.length) process.exitCode = 1;