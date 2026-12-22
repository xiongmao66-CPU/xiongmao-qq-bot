// 2026-11-14：记忆「相对时间钉成绝对日期」单测。
import assert from 'node:assert/strict';
import { normalizeRelativeTime } from '../src/memory-graph.js';

let pass = 0;
const rows = [];
const check = (name, fn) => {
  try { fn(); pass += 1; rows.push(['✔', name]); } catch (e) { rows.push(['✘', `${name} —— ${e?.message ?? e}`]); }
};

// 固定一个周六，方便断言
const SAT = new Date('2026-11-14T19:55:00+08:00');

check('「现在在学校」钉成当天日期', () => {
  const out = normalizeRelativeTime('熊猫现在在学校，中午外卖慢', SAT);
  assert.ok(out.includes('11月14日'), out);
  assert.ok(!out.includes('熊猫现在'), '不应残留"现在"');
});

check('「明天」= 次日并带星期', () => {
  const out = normalizeRelativeTime('明天要考试', SAT);
  assert.ok(out.includes('11月15日') && out.includes('周日'), out);
});

check('「昨天/前天」往前推', () => {
  assert.ok(normalizeRelativeTime('昨天他没回', SAT).includes('11月13日'));
  assert.ok(normalizeRelativeTime('前天的事', SAT).includes('11月12日'));
});

check('「大后天」优先于「后天」', () => {
  const out = normalizeRelativeTime('大后天体检', SAT);
  assert.ok(out.includes('11月17日'), out);
});

check('原文已有绝对日期时不重复', () => {
  const out = normalizeRelativeTime('他答应明天（11月15号）补过生日', SAT);
  assert.equal((out.match(/11月15日/g) || []).length, 1, out);
  assert.ok(!out.includes('（11月15号）'), out);
});

check('「我现在叫鲲澜」这种不当时间状语', () => {
  const out = normalizeRelativeTime('我现在叫鲲澜，旧名鲲仔', SAT);
  assert.equal(out, '我现在叫鲲澜，旧名鲲仔');
});

check('空串/null 安全', () => {
  assert.equal(normalizeRelativeTime('', SAT), '');
  assert.equal(normalizeRelativeTime(null, SAT), '');
});

console.log('===== 记忆相对时间固定 =====');
for (const [i, n] of rows) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${rows.length} 通过 =====`);
if (pass !== rows.length) process.exitCode = 1;