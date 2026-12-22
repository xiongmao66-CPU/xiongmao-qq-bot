// 向量模块 + 预算打包 + 态度 的纯函数单测（不联网）。
import assert from 'node:assert/strict';
import { cosine, hashText, indexDelta, vectorScores, blendScore, loadIndex, saveIndex } from '../src/embeddings.js';
import { packByBudget } from '../src/memory-graph.js';

let pass = 0;
const rows = [];
const check = (name, fn) => {
  try { fn(); pass += 1; rows.push(['✔', name]); } catch (e) { rows.push(['✘', `${name} —— ${e?.message ?? e}`]); }
};

check('余弦：同向=1，正交=0', () => {
  assert.equal(Math.round(cosine([1, 0], [1, 0])), 1);
  assert.equal(Math.round(cosine([1, 0], [0, 1])), 0);
  assert.equal(cosine([], [1]), 0);
});

check('hashText 稳定且区分内容', () => {
  assert.equal(hashText('abc'), hashText('abc'));
  assert.notEqual(hashText('abc'), hashText('abd'));
});

check('indexDelta 只挑新增/变化的', () => {
  const nodes = [{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }];
  let idx = { model: '', dims: 0, items: {} };
  assert.equal(indexDelta(nodes, idx).length, 2);
  idx.items.a = { h: hashText('x'), v: [1, 0] };
  const d = indexDelta(nodes, idx);
  assert.equal(d.length, 1);
  assert.equal(d[0].id, 'b');
  idx.items.b = { h: hashText('y'), v: [0, 1] };
  assert.equal(indexDelta(nodes, idx).length, 0, '都在索引里就不该再算');
});

check('vectorScores 取多条查询的最大值', () => {
  const nodes = [{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }];
  const idx = { items: { a: { v: [1, 0] }, b: { v: [0, 1] } } };
  const s = vectorScores(nodes, idx, [[0.9, 0.1]]);
  // 所有正分都会返回（阈值由 blendScore 把关），这里只验证"越像越高"
  assert.ok(s.get('a') > s.get('b'), 'a 应明显高于 b');
  assert.ok(s.get('a') > 0.9);
});

check('blendScore：向量太弱不掺和', () => {
  assert.equal(blendScore(0.8, 0.1), 0.8, '向量低于门槛时应保留词法分');
  assert.ok(blendScore(0, 0.9) > 0, '纯语义命中应给出分数');
});

check('索引落盘/读取', () => {
  const f = 'C:/Temp/emb-unit-test.json';
  saveIndex(f, { model: 'm', dims: 2, items: { a: { h: 'h', v: [1, 2] } } });
  const j = loadIndex(f);
  assert.equal(j.items.a.v[1], 2);
});

check('packByBudget：超预算就停，证据优先', () => {
  const entries = [
    { text: 'A'.repeat(40) },
    { text: 'B'.repeat(40), refs: ['群聊 2843'] },
    { text: 'C'.repeat(40) },
  ];
  const r = packByBudget(entries, 90);
  assert.ok(r.lines[0].startsWith('B'), '有 refs 的应排最前：' + r.lines[0]);
  assert.ok(r.used <= 90 + 1);
  assert.ok(r.dropped >= 1, '应该丢掉放不下的');
});

check('packByBudget：预算再小也至少给一条', () => {
  const r = packByBudget([{ text: 'X'.repeat(100) }], 10);
  assert.equal(r.lines.length, 1);
});

console.log('===== 向量召回 + 预算打包 =====');
for (const [i, n] of rows) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${rows.length} 通过 =====`);
if (pass !== rows.length) process.exitCode = 1;
