// 关系数值：小数增量必须攒够整数才落盘，每日上限只管"真正落下去的量"。
// 回归 2026-11-11 的 bug：bumpRelation 每句 +0.03，被 Math.round 整个吃掉，
// 结果聊一整天 trust 一点不涨，而 budget 已经被扣满，上限形同白扣。
//
// 用 QQ_BRIDGE_DATA 指到临时目录，绝不碰 data/关系/relations.json。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kunlan-relations-'));
process.env.QQ_BRIDGE_DATA = tmp;

const mod = await import('../src/relations.js');
const { bumpRelation, updateRelation, loadRelations, stageFromCloseness, relationLine } = mod;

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

const owner = () => loadRelations().people.owner;

// 起点：trust 85 / closeness 50，预算清零
updateRelation({ person: 'owner', trust: 85, closeness: 50, possessiveness: 0, stage: '信任', note: '测试基线' });

check('起点写入正确，pending 归零', () => {
  const o = owner();
  assert.equal(o.trust, 85);
  assert.equal(o.closeness, 50);
  assert.deepEqual(
    { c: o.pending.closeness, t: o.pending.trust, p: o.pending.possessiveness },
    { c: 0, t: 0, p: 0 },
  );
});

// 1. 每句 +0.03：前 33 句一分不涨，但小数要留下
for (let i = 0; i < 33; i += 1) bumpRelation({ trust: 0.03 });
check('33 句基准消息后 trust 仍是 85（小数攒着不丢）', () => {
  const o = owner();
  assert.equal(o.trust, 85, 'trust 不该变');
  assert.ok(Math.abs(o.pending.trust - 0.99) < 1e-9, 'pending 应为 0.99，实际 ' + o.pending.trust);
});

// 2. 第 34 句：攒够 1，落地
bumpRelation({ trust: 0.03 });
check('第 34 句 trust 85 → 86', () => {
  const o = owner();
  assert.equal(o.trust, 86);
  assert.ok(o.pending.trust < 0.1, '落地后 pending 应清到 0.02 左右，实际 ' + o.pending.trust);
  assert.equal(o.budget.trust, 1, '预算只记落下去的 1');
});

// 3. 每日上限：再灌 10 个 +1，最多只到 89（上限 ±4）
for (let i = 0; i < 10; i += 1) bumpRelation({ trust: 1 });
check('每日上限 ±4：灌 +10 只到 89', () => {
  const o = owner();
  assert.equal(o.trust, 89, '实际 ' + o.trust);
  assert.equal(o.budget.trust, 4);
});

// 4. 上限是硬上限，不跨天补发：再灌也不会在明天突然涨
check('上限挡住后 excess 被丢弃（pending 不堆整数）', () => {
  const o = owner();
  assert.ok(Math.abs(o.pending.trust) < 1, 'pending 应只剩小数，实际 ' + o.pending.trust);
});

// 5. 冲突词 −1.2：能真的降（这条改动前后都有效，防止改坏）
bumpRelation({ trust: -1.2 });
bumpRelation({ trust: -1.2 });
check('冲突 −1.2 ×2 → trust 89 → 87', () => {
  const o = owner();
  assert.equal(o.trust, 87);
});

// 6. 亲昵词 +0.2：5 句攒够 1 才会涨（改动前永远不涨）
// 用 updateRelation 重设一次，把上一条留下的负数残留清零，单独验这条规则
updateRelation({ person: 'owner', trust: 86 });
const before = owner().trust;
for (let i = 0; i < 5; i += 1) bumpRelation({ trust: 0.2 });
check('亲昵 +0.2 ×5 攒够 1 → trust +1', () => {
  assert.equal(owner().trust, before + 1);
});

// 6b. 残留是"净额"：一记冲突要先被抵消掉，才会重新往上走
updateRelation({ person: 'owner', trust: 90 });
bumpRelation({ trust: -1.2 });                       // 90 → 89，残留 -0.2
check('冲突 −1.2 落在 89', () => assert.equal(owner().trust, 89));
bumpRelation({ trust: 0.2 });                        // 残留归零，不涨
check('一句亲昵先把负数残留抵平（仍 89）', () => assert.equal(owner().trust, 89));
bumpRelation({ trust: 0.2 });
bumpRelation({ trust: 0.9 });                        // 0.2 + 0.9 = 1.1 → 落 1
check('残留攒过 1 之后正常上涨（89 → 90）', () => assert.equal(owner().trust, 90));

// 7. 顶到 100 不再攒：在 100 上继续加，pending 必须归零，别等到哪天突然回落
updateRelation({ person: 'owner', trust: 100 });
for (let i = 0; i < 6; i += 1) bumpRelation({ trust: 0.5 });
check('trust 到 100 后继续加不再攒残留', () => {
  const o = owner();
  assert.equal(o.trust, 100);
  assert.equal(o.pending.trust, 0);
});

// 8. pinned 的占有欲不被 bump 改
updateRelation({ person: 'owner', possessiveness: 100 });
const data = loadRelations();
data.people.owner.pinnedPossessiveness = true;
fs.writeFileSync(path.join(tmp, '关系', 'relations.json'), JSON.stringify(data, null, 1));
bumpRelation({ possessiveness: -5 });
check('pinned 占有欲不会被自动改动', () => {
  assert.equal(owner().possessiveness, 100);
});

// 9. 档位仍按亲密度推 + 只读视图照常生成
check('档位仍由亲密度推出', () => {
  assert.equal(stageFromCloseness(100), '恋人');
  assert.equal(stageFromCloseness(30), '信任');
  assert.equal(stageFromCloseness(11), '陌生');
});

check('关系.md 生成了', () => {
  assert.ok(fs.existsSync(path.join(tmp, '关系', '关系.md')));
});

check('relationLine 只给定性描述，不带数字', () => {
  const line = relationLine('owner');
  assert.ok(line.includes('【关系】'));
  assert.ok(!/\d{2,3}\s*\/\s*100/.test(line), '不该出现数值：' + line);
});

// 10. 群聊观察者用 group 默认值，不污染 owner
bumpRelation({ person: 'group', closeness: 0.5 });
check('group 条目与 owner 各自独立', () => {
  const d = loadRelations();
  assert.ok(d.people.group, 'group 应被创建');
  assert.equal(d.people.owner.trust, 100);
});

fs.rmSync(tmp, { recursive: true, force: true });

for (const [mark, name] of cases) console.log(mark, name);
const failed = cases.filter((c) => c[0] === '✘').length;
console.log(`\n${pass}/${cases.length} 通过`);
if (failed) process.exitCode = 1;