// 每日 token 软上限单测（纯函数 + 唤醒门禁行为）。
import assert from 'node:assert/strict';
import { resolveDailyTokenLimit, isDailyTokenExceeded } from '../src/session-reset.js';
import { decideWake } from '../src/wake-rules.js';

let pass = 0;
const rows = [];
const check = (name, fn) => {
  try { fn(); pass += 1; rows.push(['✔', name]); } catch (e) { rows.push(['✘', `${name} —— ${e?.message ?? e}`]); }
};

check('0 = 关闭，永不超限', () => {
  assert.equal(isDailyTokenExceeded(9999999, 0).exceeded, false);
  assert.deepEqual(resolveDailyTokenLimit({}, 'group:1'), 0);
});

check('按类型取上限，未配置回落全局', () => {
  const cfg = { socialV2: { dailyTokenLimit: 200000, dailyTokenLimitByKind: { group: 50000 } } };
  assert.equal(resolveDailyTokenLimit(cfg, 'group:1'), 50000);
  assert.equal(resolveDailyTokenLimit(cfg, 'private:1'), 200000);
});

check('达到上限才算超（边界）', () => {
  assert.equal(isDailyTokenExceeded(49999, 50000).exceeded, false);
  assert.equal(isDailyTokenExceeded(50000, 50000).exceeded, true);
  assert.equal(isDailyTokenExceeded(70000, 50000).exceeded, true);
});

const base = {
  kind: 'group',
  triggers: { atMention: true, nameMention: true, keywords: ['鲲澜'], question: true, probability: 0.5 },
  selfNickname: '鲲澜', ownerNames: ['熊猫'], speakerId: '111', speakerLabel: '熊猫',
  isOwner: true, random: () => 0, now: 1_000_000, plain: '随便聊聊',
};

check('超预算：@她仍然要回', () => {
  assert.equal(decideWake({ ...base, budgetExhausted: true, isAtSelf: true }), 'atMention');
});

check('超预算：引用她仍然要回', () => {
  assert.equal(decideWake({ ...base, budgetExhausted: true, quoteTargetIsSelf: true }), 'atMention');
});

check('超预算：叫名字仍然要回', () => {
  assert.equal(decideWake({ ...base, budgetExhausted: true, plain: '鲲澜你过来' }), 'nameMention');
});

check('超预算：概率/关键词/提问全部安静', () => {
  assert.equal(decideWake({ ...base, budgetExhausted: true, random: () => 0 }), null);
  assert.equal(decideWake({ ...base, budgetExhausted: true, plain: '鲲澜' }), 'nameMention', '有关键词但也是名字');
});

check('没超预算时行为不变', () => {
  assert.equal(decideWake({ ...base, budgetExhausted: false, random: () => 0 }), 'probability');
});

console.log('===== 每日用量软上限 =====');
for (const [i, n] of rows) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${rows.length} 通过 =====`);
if (pass !== rows.length) process.exitCode = 1;
