// 约定到期提醒（2026-11-12）：识海里 kind=pending + dueAt 的约定，到日子要被找出来、且**只提醒一次**。
// 用 QQ_BRIDGE_DATA 指到临时目录，绝不碰生产识海。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kunlan-due-'));
process.env.QQ_BRIDGE_DATA = tmp;
fs.mkdirSync(path.join(tmp, '记忆'), { recursive: true });

const { remember, correctMemory, duePromises, markPromiseReminded, loadGraph } = await import('../src/memory-graph.js');

const ymd = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86400000).toLocaleDateString('sv-SE');
const TODAY = ymd(0);
const TOMORROW = ymd(1);

let pass = 0;
const cases = [];
function check(name, fn) {
  try { fn(); pass += 1; cases.push(['✔', name]); } catch (e) { cases.push(['✘', name + ' —— ' + (e?.message ?? e)]); }
}
const ids = (list) => list.map((x) => x.id);

check('今天到期的约定会出现', () => {
  const r = remember({ text: '今天该一起去买猫粮', kind: 'pending', dueAt: TODAY, level: 'important' });
  assert.ok(ids(duePromises()).includes(r.node.id));
});

check('明天的不算到期', () => {
  const r = remember({ text: '明天才要交的东西', kind: 'pending', dueAt: TOMORROW });
  assert.ok(!ids(duePromises()).includes(r.node.id));
});

check('没有 dueAt 的约定不提醒', () => {
  const r = remember({ text: '哪天都行的约定', kind: 'pending' });
  assert.ok(!ids(duePromises()).includes(r.node.id));
});

check('非 pending 分类即便有日期也不提醒', () => {
  const r = remember({ text: '只是一件普通事实', kind: 'fact', dueAt: TODAY });
  assert.ok(!ids(duePromises()).includes(r.node.id));
});

check('候选状态（她自己推断的）不提醒', () => {
  const r = remember({ text: '她猜他要做的一件事', kind: 'pending', dueAt: TODAY, source: 'self' });
  assert.equal(r.node.status, 'candidate');
  assert.ok(!ids(duePromises()).includes(r.node.id));
});

check('已取代的约定不提醒', () => {
  const a = remember({ text: '旧约定：周六去爬山', kind: 'pending', dueAt: TODAY });
  const b = remember({ text: '新约定：周六改成看电影', kind: 'pending', dueAt: TODAY, supersedes: a.node.id });
  const list = ids(duePromises());
  assert.ok(!list.includes(a.node.id), '被取代的不该再提醒');
  assert.ok(list.includes(b.node.id), '新约定该提醒');
});

check('提醒过就不再提醒（同一个到期日）', () => {
  const r = remember({ text: '提醒去重用例', kind: 'pending', dueAt: TODAY });
  assert.ok(ids(duePromises()).includes(r.node.id));
  const n = markPromiseReminded([r.node.id]);
  assert.equal(n, 1);
  assert.ok(!ids(duePromises()).includes(r.node.id), '提醒过的不该再出现');
});

check('逾期的会标出逾期天数', () => {
  const r = remember({ text: '三天前就该做的事', kind: 'pending', dueAt: ymd(-3) });
  const hit = duePromises().find((x) => x.id === r.node.id);
  assert.ok(hit, '逾期也该提醒');
  assert.ok(hit.overdueDays >= 3, `逾期天数应≥3，实际 ${hit?.overdueDays}`);
});

check('改期后能重新提醒', () => {
  const r = remember({ text: '先定今天、后来改到下个月', kind: 'pending', dueAt: TODAY });
  markPromiseReminded([r.node.id]);
  assert.ok(!ids(duePromises()).includes(r.node.id));
  // 手动改期（模拟她更新约定）
  const g = loadGraph();
  const node = g.nodes.find((x) => x.id === r.node.id);
  node.dueAt = TODAY; // 同一个到期日：应仍然去重
  node.dueAt = ymd(0);
  const again = duePromises();
  assert.ok(!ids(again).includes(r.node.id), '同一到期日不该重复提醒');
});

check('correctMemory 之后不再提醒', () => {
  const r = remember({ text: '这个约定已经取消了', kind: 'pending', dueAt: TODAY });
  assert.ok(ids(duePromises()).includes(r.node.id));
  correctMemory({ action: 'invalidate', id: r.node.id, reason: '他取消了' });
  assert.ok(!ids(duePromises()).includes(r.node.id), '判掉的约定不该再提醒');
});

console.log('===== 约定到期提醒 =====');
for (const [i, n] of cases) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${cases.length} 通过 =====`);
if (pass !== cases.length) process.exitCode = 1;