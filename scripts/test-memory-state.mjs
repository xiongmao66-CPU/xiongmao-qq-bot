// 记忆状态机（借鉴 dsh-mnemosyne）：候选 / 取代 / 判错 / 向后兼容。
// 用 QQ_BRIDGE_DATA 指到临时目录，绝不碰生产识海。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kunlan-memstate-'));
process.env.QQ_BRIDGE_DATA = tmp;
fs.writeFileSync(path.join(tmp,'config.json'), JSON.stringify({memory:{decay:{enabled:true},diaryDir:tmp}}));
const DIR = path.join(tmp, '记忆');
fs.mkdirSync(DIR, { recursive: true });

const mod = await import('../src/memory-graph.js');
const { remember, recall, correctMemory, loadGraph, nodeState } = mod;

let pass = 0;
const cases = [];
function check(name, fn) {
  try { fn(); pass += 1; cases.push(['✔', name]); } catch (e) { cases.push(['✘', name + ' —— ' + (e?.message ?? e)]); }
}

const stateOf = (id) => nodeState(loadGraph().nodes.find((n) => n.id === id) || {});
const recalled = (q) => recall(q, { reinforce: false, minScore: 0 }).nodes.map((x) => x.node.id);

// 1. 他明说的 → 直接是正式记忆
const a = remember({ text: '熊猫喜欢喝冰美式，不加糖', level: 'important', source: 'owner' });
check('owner 来源直接 active', () => assert.equal(stateOf(a.node.id), 'active'));

// 2. 她自己推断的 → 候选，不进召回
const b = remember({ text: '熊猫今天大概心情不好，回话很短', level: 'normal', source: 'self' });
check('self 来源是 candidate', () => assert.equal(stateOf(b.node.id), 'candidate'));
check('候选不进召回（推断≠事实）', () => {
  assert.ok(!recalled('心情不好 回话很短').includes(b.node.id));
  assert.ok(recalled('心情不好 回话很短').length === 0);
});
check('候选仍留档（可在面板/文件里看到）', () => {
  assert.ok(loadGraph().nodes.some((n) => n.id === b.node.id));
});

// 3. 同一件事再记一次 → 合并并晋升
const b2 = remember({ text: '熊猫今天大概心情不好，回话很短', level: 'normal', source: 'self' });
check('二次写入合并并晋升为 active', () => {
  assert.equal(b2.merged, true);
  assert.equal(b2.promoted, true);
  assert.equal(stateOf(b.node.id), 'active');
  assert.ok(recalled('心情不好 回话很短').includes(b.node.id));
});

// 4. 显式确认
const c = remember({ text: '熊猫最近在折腾记忆系统', source: 'self' });
check('confirm 把候选转正', () => {
  assert.equal(stateOf(c.node.id), 'candidate');
  correctMemory({ action: 'confirm', id: c.node.id, reason: '他确认了' });
  assert.equal(stateOf(c.node.id), 'active');
});

// 5. 取代：事实变了
const old = remember({ text: '熊猫的机器人号是 1111111', level: 'important', source: 'owner' });
const sup = correctMemory({ action: 'supersede', id: old.node.id, text: '熊猫的机器人号改成 1000000001 了', reason: '换号' });
check('supersede：新条 active、version=2、留链', () => {
  assert.equal(stateOf(sup.node.id), 'active');
  assert.equal(sup.node.version, 2);
  assert.equal(sup.node.supersedes, old.node.id);
});
check('supersede：旧条 superseded 并指回新条', () => {
  assert.equal(stateOf(old.node.id), 'superseded');
  const o = loadGraph().nodes.find((n) => n.id === old.node.id);
  assert.equal(o.supersededBy, sup.node.id);
});
check('supersede：旧说法不再被召回', () => {
  const got = recalled('机器人号');
  assert.ok(!got.includes(old.node.id), '旧条不该被召回');
  assert.ok(got.includes(sup.node.id), '新条应该被召回');
});
check('supersede：新写法和旧说法不同，不会被合并掉', () => {
  assert.notEqual(sup.node.id, old.node.id);
});

// 6. 判错
const wrong = remember({ text: '熊猫讨厌猫', level: 'normal', source: 'owner' });
correctMemory({ action: 'invalidate', id: wrong.node.id, reason: '他纠正了' });
check('invalidate：节点变 invalidated 且不再召回', () => {
  assert.equal(stateOf(wrong.node.id), 'invalidated');
  assert.ok(!recalled('讨厌猫').includes(wrong.node.id));
});
check('invalidate：数据仍留着（可回退）', () => {
  assert.ok(loadGraph().nodes.some((n) => n.id === wrong.node.id));
});

// 7. 旧格式不等于陈年记忆。固定近期样本，避免因真实日期变化撞上冻结线。
const recent = Math.floor(Date.now()/1000) - 60;
fs.writeFileSync(path.join(DIR, 'mind_graph.json'), JSON.stringify({
  version: 1,
  nodes: [{ id: 'legacy1', text: '老节点：小满爱喝热牛奶', level: 'important', tags: [], source: 'owner', created: recent, updated: recent, weight: 5, hits: 0 }],
  edges: [],
}, null, 1));
check('老节点无 status → 视为 active 且能召回', () => {
  assert.equal(stateOf('legacy1'), 'active');
  assert.ok(recalled('热牛奶').includes('legacy1'));
});

// 旧格式仍受真实衰减约束。只推进本进程的测试时钟，不改变生产阈值。
check('无状态旧节点仍是 active，长期未复习会冻结，核心节点豁免', () => {
  const realNow = Date.now;
  const node = loadGraph().nodes.find(n => n.id === 'legacy1');
  const core = { ...node, id: 'legacy-core', level: 'core' };
  fs.writeFileSync(mod.graphFile(), JSON.stringify({version:1, nodes:[node, core], edges:[]}));
  try {
    Date.now = () => Math.max(recent * 1000, Date.parse('2026-11-12T00:00:00+08:00')) + 365 * 86400000;
    assert.equal(stateOf(node.id), 'active');
    assert.equal(mod.strengthOf(node).frozen, true);
    assert.equal(mod.strengthOf(core).frozen, false);
    assert.deepEqual(recalled('热牛奶'), [core.id]);
  } finally { Date.now = realNow; }
});

// 8. 去重不能把冻结节点并进正式记忆
fs.writeFileSync(path.join(DIR, 'mind_graph.json'), JSON.stringify({
  version: 1,
  nodes: [
    { id: 'act1', text: '熊猫喜欢喝冰美式不加糖', level: 'important', tags: [], source: 'owner', created: 2, updated: 2, weight: 5, hits: 0, status: 'active' },
    { id: 'dead1', text: '熊猫喜欢喝冰美式不加糖', level: 'important', tags: [], source: 'owner', created: 1, updated: 1, weight: 5, hits: 0, status: 'superseded' },
  ],
  edges: [],
}, null, 1));
check('dedupe 跳过 superseded（不把废条目并进正式记忆）', () => {
  const r = mod.dedupeNearIdentical({ threshold: 0.9 });
  assert.equal(r.merged, 0);
  const g = loadGraph();
  assert.equal(g.nodes.filter((n) => n.id === 'dead1').length, 1, '废条目应原样保留');
});

fs.rmSync(tmp, { recursive: true, force: true });

for (const [mark, name] of cases) console.log(mark, name);
const failed = cases.filter((c) => c[0] === '✘').length;
console.log(`\n${pass}/${cases.length} 通过`);
if (failed) process.exitCode = 1;