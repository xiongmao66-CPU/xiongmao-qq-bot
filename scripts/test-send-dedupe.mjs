// 发送去重单测（纯函数）。覆盖用户报的「整段发完之后又拆一半发第二遍」。
import assert from 'node:assert/strict';
import { normSentText, bigramSim, isContainedRepeat, isDuplicateSend, rememberSentText } from '../src/send-dedupe.js';

let pass = 0;
const rows = [];
const check = (name, fn) => {
  try { fn(); pass += 1; rows.push(['✔', name]); } catch (e) { rows.push(['✘', `${name} —— ${e?.message ?? e}`]); }
};

const FULL = '（把脸埋进你颈窝里，声音闷闷的）今天真的累了，你别急着走，再陪我坐一会儿行不行。';
const HALF = '今天真的累了，你别急着走，再陪我坐一会儿行不行。';
const OTHER = '明天早上的课我帮你看着时间，到点会叫你起床，你安心睡。';

check('整段之后发一半 → 判为重复（用户报的场景）', () => {
  const hist = rememberSentText([], FULL, { now: 1_000_000 });
  const r = isDuplicateSend(hist, HALF, { now: 1_030_000 });
  assert.equal(r.dup, true, `相似度 ${bigramSim(normSentText(FULL), normSentText(HALF)).toFixed(3)}`);
});

check('完全相同 → 重复', () => {
  const hist = rememberSentText([], FULL, { now: 1_000_000 });
  assert.equal(isDuplicateSend(hist, FULL, { now: 1_010_000 }).dup, true);
});

check('不同内容 → 不拦', () => {
  const hist = rememberSentText([], FULL, { now: 1_000_000 });
  assert.equal(isDuplicateSend(hist, OTHER, { now: 1_010_000 }).dup, false);
});

check('短句合理重复（<12 字）→ 不拦', () => {
  const hist = rememberSentText([], '晚安', { now: 1_000_000 });
  assert.equal(isDuplicateSend(hist, '晚安', { now: 1_050_000 }).dup, false, '两个字的话允许重复说');
});

check('超出时间窗（180s）→ 不拦', () => {
  const hist = rememberSentText([], FULL, { now: 1_000_000 });
  assert.equal(isDuplicateSend(hist, FULL, { now: 1_000_000 + 200_000 }).dup, false);
});

check('只有一点点重合（占比 <40%）→ 不拦', () => {
  const hist = rememberSentText([], '今天真的累了，你别急着走，再陪我坐一会儿行不行。', { now: 1_000_000 });
  const tiny = '今天累了。';
  assert.equal(isDuplicateSend(hist, tiny, { now: 1_010_000 }).dup, false);
});

check('isContainedRepeat 基本行为', () => {
  assert.equal(isContainedRepeat('abcdefghijklmn', 'abcdefghijklmnopqrstuvwx'), true);
  assert.equal(isContainedRepeat('ab', 'abcdefghijklmnop'), false, '太短不判');
  assert.equal(isContainedRepeat('完全不同的另一句话啊', 'abcdefghijklmnopqrst'), false);
});

check('历史只保留最近 N 条', () => {
  let hist = [];
  for (let i = 0; i < 30; i += 1) hist = rememberSentText(hist, `第${i}条比较长一点的消息内容`);
  assert.equal(hist.length, 16);
});

console.log('===== 发送去重 =====');
for (const [i, n] of rows) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${rows.length} 通过 =====`);
if (pass !== rows.length) process.exitCode = 1;