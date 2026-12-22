// 记忆来源分级（provenance）单测。
import assert from 'node:assert/strict';
import { deriveProvenance, PROVENANCE_LEVELS } from '../src/memory-graph.js';

let pass = 0;
const rows = [];
const check = (name, fn) => {
  try { fn(); pass += 1; rows.push(['✔', name]); } catch (e) { rows.push(['✘', `${name} —— ${e?.message ?? e}`]); }
};

check('他说的（owner/group/web/book）→ told', () => {
  for (const s of ['owner', 'group', 'web', 'book']) assert.equal(deriveProvenance(s), 'told');
});

check('她自己推断（self）→ inferred', () => {
  assert.equal(deriveProvenance('self'), 'inferred');
});

check('亲历（observed）→ observed', () => {
  assert.equal(deriveProvenance('observed'), 'observed');
});

check('未知来源 → unknown（不默认当成事实）', () => {
  assert.equal(deriveProvenance(''), 'unknown');
  assert.equal(deriveProvenance('随便什么'), 'unknown');
  assert.equal(deriveProvenance(null), 'unknown');
});

check('四个级别都有中文标签', () => {
  for (const k of ['observed', 'told', 'inferred', 'unknown']) {
    assert.ok(PROVENANCE_LEVELS[k], `缺标签：${k}`);
  }
});

console.log('===== 记忆来源分级 =====');
for (const [i, n] of rows) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${rows.length} 通过 =====`);
if (pass !== rows.length) process.exitCode = 1;
