// 遗忘曲线（2026-11-12，移植自上游 qq-bridge 0.5.2 的 memory-decay.js）。
// 三件事必须成立：
//   1) 纯算法：久不提牢固度会掉；被想起（review）会拉长牢固度；
//   2) 冻结不删：R < 0.5 只「不主动冒出来」，原文还在；
//   3) 豁免：core 条目 + 未了结的约定（pending）永远不冻结。
// 用 QQ_BRIDGE_DATA 指到临时目录，绝不碰生产识海。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kunlan-decay-'));
process.env.QQ_BRIDGE_DATA = tmp;
fs.mkdirSync(path.join(tmp, '记忆'), { recursive: true });

const decayMod = await import('../src/memory-decay.js');
const { createMemoryDecay, retrievability, ltmUnitMeta } = decayMod;

const DAY = 86400000;
let pass = 0;
const cases = [];
function check(name, fn) {
  try { fn(); pass += 1; cases.push(['✔', name]); } catch (e) { cases.push(['✘', name + ' —— ' + (e?.message ?? e)]); }
}

// ── 1. 纯算法 ────────────────────────────────────────────────────────────
check('R 随时间单调下降', () => {
  const r1 = retrievability(1, 7);
  const r2 = retrievability(10, 7);
  const r3 = retrievability(30, 7);
  assert.ok(r1 > r2 && r2 > r3, `应递减：${r1} ${r2} ${r3}`);
  // FSRS-5：t = S 时 R ≈ 0.9，所以 S=7 要到 200 天左右才跌破 0.5；
  // 这里用很小的 S 验证「确实能跌破冻结线」，而不是拿 S=7 直接断言。
  assert.ok(retrievability(30, 0.5) < 0.5, `S=0.5、30 天应低于冻结线，实际 ${retrievability(30, 0.5)}`);
});

check('review 会拉长牢固度', () => {
  const statePath = path.join(tmp, 'decay-a.json');
  const d = createMemoryDecay({ statePath });
  const meta = ltmUnitMeta({ at: new Date(Date.now() - 20 * DAY).toISOString(), cat: 'fact' });
  const before = d.state('ltm:a1', meta);
  assert.ok(before && before.S > 0, '应有初始牢固度');
  const after = d.review('ltm:a1', meta, 'good');
  assert.ok(after && after.R > 0.95, `想起后应回鲜，实际 R=${after?.R}`);
  assert.ok(after.S >= before.S, '牢固度不应变短');
  d.drop('ltm:a1');
});

// ── 2. 冻结不删 ──────────────────────────────────────────────────────────
check('久不提会冻结，但 state 仍可查（不删）', () => {
  const statePath = path.join(tmp, 'decay-b.json');
  const d = createMemoryDecay({ statePath });
  const meta = ltmUnitMeta({ at: new Date(Date.now() - 400 * DAY).toISOString(), cat: 'note' });
  const st = d.state('ltm:b1', meta);
  assert.equal(st.frozen, true, `400 天没提应冻结，实际 R=${st.R}`);
  const again = d.state('ltm:b1', meta);
  assert.ok(again, '冻结后仍能查到状态');
});

check('冻结的被想起一次就解冻', () => {
  const statePath = path.join(tmp, 'decay-c.json');
  const d = createMemoryDecay({ statePath });
  const meta = ltmUnitMeta({ at: new Date(Date.now() - 400 * DAY).toISOString(), cat: 'note' });
  assert.equal(d.state('ltm:c1', meta).frozen, true);
  const after = d.review('ltm:c1', meta, 'good');
  assert.equal(after.frozen, false, '想起后应解冻');
  d.drop('ltm:c1');
});

// ── 3. 豁免 ──────────────────────────────────────────────────────────────
check('core 条目永不冻结', () => {
  const d = createMemoryDecay({ statePath: path.join(tmp, 'decay-d.json') });
  const meta = ltmUnitMeta({ at: new Date(Date.now() - 400 * DAY).toISOString(), cat: 'trait', core: true });
  const st = d.state('ltm:d1', meta);
  assert.equal(st.frozen, false, 'core 应豁免');
});

check('未了结的约定（pending）永不冻结', () => {
  const d = createMemoryDecay({ statePath: path.join(tmp, 'decay-e.json') });
  const meta = ltmUnitMeta({ at: new Date(Date.now() - 400 * DAY).toISOString(), cat: 'pending', status: 'open' });
  assert.equal(d.state('ltm:e1', meta).frozen, false, '未了结约定应豁免');
  // 了结之后就不再豁免
  const done = ltmUnitMeta({ at: new Date(Date.now() - 400 * DAY).toISOString(), cat: 'pending', status: 'done' });
  assert.equal(d.state('ltm:e2', done).frozen, true, '做完的约定该正常淡掉');
});

// ── 4. 与识海的接线（分类 / 约定 / 召回带牢固度）─────────────────────────────
const graph = await import('../src/memory-graph.js');
const { remember, recall, strengthOf } = graph;

check('remember 支持 kind / dueAt', () => {
  const r = remember({ text: '熊猫答应周末一起去看海', level: 'important', kind: 'pending', dueAt: '2026-11-16' });
  assert.equal(r.node.kind, 'pending');
  assert.equal(r.node.dueAt, '2026-11-16');
});

check('非法 kind 退回 note', () => {
  const r = remember({ text: '这条分类写错了', kind: '不存在的分类' });
  assert.equal(r.node.kind, 'note');
});

check('strengthOf 给得出牢固度', () => {
  const r = remember({ text: '熊猫喜欢喝冰美式', level: 'normal', kind: 'trait' });
  const st = strengthOf(r.node);
  assert.ok(st && Number.isFinite(st.R), '应算得出 R');
  assert.ok(st.R > 0 && st.R <= 1, `R 应在 (0,1]，实际 ${st.R}`);
});

check('recall 结果带 retrievability，且被想起后不掉', () => {
  const r = remember({ text: '熊猫的生日在十一月', level: 'important', kind: 'fact' });
  const first = recall('生日');
  const hit = first.nodes.find((x) => x.node.id === r.node.id);
  assert.ok(hit, '应能召回');
  assert.ok(Number.isFinite(hit.node.retrievability), '应带牢固度');
  assert.equal(hit.node.frozen, false);
});

console.log('===== 遗忘曲线 =====');
for (const [i, n] of cases) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${cases.length} 通过 =====`);
if (pass !== cases.length) process.exitCode = 1;