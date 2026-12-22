// 实时脑图（2026-11-12 移植自上游 dsh-memory-brain）：事件总线 + 本地数据适配。
// 重点验证三件事：
//   1) 事件只走旁路：区域计数对、原文不进落盘轨迹（隐私）；
//   2) 工具名能正确落到脑区（图库=视觉、语音=听觉、其余=输出）；
//   3) 适配层把我们的识海/摘要/关系翻成脑图认的形状，且数据缺失时只是空着、不抛。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kunlan-brain-'));
process.env.QQ_BRIDGE_DATA = tmp;
fs.mkdirSync(path.join(tmp, '记忆'), { recursive: true });

const feedMod = await import('../src/brain-feed.js');
const { createBrainFeed, toolRegion, filterTraceRecord, REGIONS, EVENT_TYPES } = feedMod;
const srcMod = await import('../src/brain-sources.js');
const graphMod = await import('../src/memory-graph.js');

let pass = 0;
const cases = [];
function check(name, fn) {
  try { fn(); pass += 1; cases.push(['✔', name]); } catch (e) { cases.push(['✘', name + ' —— ' + (e?.message ?? e)]); }
}
async function checkAsync(name, fn) {
  try { await fn(); pass += 1; cases.push(['✔', name]); } catch (e) { cases.push(['✘', name + ' —— ' + (e?.message ?? e)]); }
}

const stateDir = path.join(tmp, 'state');
const feed = createBrainFeed({ log: () => {}, stateDir });

check('事件类型都在已知脑区里', () => {
  for (const t of EVENT_TYPES) assert.ok(REGIONS.includes(feedMod.TYPE_REGION[t]), `${t} 没有对应脑区`);
});

check('工具名 → 脑区映射', () => {
  assert.equal(toolRegion('qq_send_message'), 'output');
  assert.equal(toolRegion('qq_get_message_images'), 'vision');
  assert.equal(toolRegion('gallery_save_chat'), 'vision', '图库保存应点亮视觉区');
  assert.equal(toolRegion('qq_tts_voice'), 'audio');
  // 2026-11-12：按真实工具名分流，否则图上除「表达」外永远是 0
  assert.equal(toolRegion('mcp__memory__memory_remember'), 'hippo', '写记忆应点亮海马体');
  assert.equal(toolRegion('mcp__memory__memory_recall'), 'core', '回忆应点亮核心');
  assert.equal(toolRegion('mcp__diary__diary_write'), 'life', '写日记应点亮生活');
  assert.equal(toolRegion('mcp__junimo__harvest'), 'life');
  assert.equal(toolRegion('mcp__snowluma__qq_send_message'), 'output');
  assert.equal(toolRegion('mcp__snowluma__qq_tts_voice'), 'audio');
});

check('emit 会按脑区计数', () => {
  feed.emit('msg.in', { key: 'private:1000000002', n: { msgs: 1 } });
  feed.emit('msg.out', { key: 'private:1000000002', n: { msgs: 2 } });
  feed.emit('recall', { key: 'private:1000000002', nodes: ['ltm:abc'] });
  feed.emit('tool', { key: 'private:1000000002', tool: 'gallery_save_chat' });
  const counts = feed.regionCounts();
  assert.ok(counts.input >= 1, `input 应≥1，实际 ${counts.input}`);
  assert.ok(counts.output >= 1, `output 应≥1，实际 ${counts.output}`);
  assert.ok(counts.core >= 1, `core 应≥1，实际 ${counts.core}`);
  assert.ok(counts.vision >= 1, `vision 应≥1，实际 ${counts.vision}`);
});

check('未知事件类型被忽略（不抛、不计数）', () => {
  const before = JSON.stringify(feed.regionCounts());
  assert.equal(feed.emit('不存在的类型', {}), null);
  assert.equal(JSON.stringify(feed.regionCounts()), before);
});

check('落盘轨迹不含原文（只留编号和数字）', () => {
  const rec = filterTraceRecord({ id: 1, at: Date.now(), type: 'recall', key: 'private:1000000002', nodes: ['ltm:abc'], n: { hits: 3 }, data: { top: ['这是不该落盘的原文'] } });
  const s = JSON.stringify(rec);
  assert.ok(!s.includes('不该落盘'), '轨迹里出现了原文');
  assert.ok(s.includes('ltm:abc'), '节点编号应保留');
});

check('节点 id 非法会被过滤（防注入）', () => {
  const cleaned = feedMod.cleanNodes(['ltm:ok_1', 'bad id with space', 'x:1', 'diary:123']);
  assert.deepEqual(cleaned, ['ltm:ok_1', 'diary:123']);
});

await checkAsync('快照：数据源全为空也能返回（不抛）', async () => {
  const snap = await feed.snapshot({ ltm: null, rag: null, persona: null, diaryDir: null, freezeBelow: 0.5 });
  assert.ok(Array.isArray(snap.nodes), '应返回 nodes 数组');
  assert.ok(Array.isArray(snap.links));
});

// ── 适配层 ───────────────────────────────────────────────────────────────
const n1 = graphMod.remember({ text: '熊猫喜欢冰美式', level: 'important', kind: 'trait', tags: ['熊猫', '咖啡'] });
const n2 = graphMod.remember({ text: '答应周末去看海', level: 'important', kind: 'pending', dueAt: '2026-11-16', tags: ['熊猫'] });
const n3 = graphMod.remember({ text: '她自己猜的一条', source: 'self', kind: 'fact' });

check('适配层：识海 → 长时账本条目（只收 active）', () => {
  const src = srcMod.createBrainSources({ root: tmp, dataDir: tmp, cfg: { ownerQQ: '1000000002' }, loadGraph: graphMod.loadGraph, strengthOf: graphMod.strengthOf });
  const ltm = src.ltm();
  assert.equal(ltm.listPeople().length, 1);
  const v = ltm.personView('1000000002');
  assert.ok(v.items.length >= 2, `条目应≥2，实际 ${v.items.length}`);
  const it = v.items.find((x) => x.id === n2.node.id);
  assert.equal(it.cat, 'pending');
  assert.equal(it.core, false);
  assert.ok(it.sourceKey === 'private:1000000002');
  // 2026-11-12 同步规则：她自己推断的候选不算「已确认的记忆」，不进账本
  assert.ok(!v.items.some((x) => x.id === n3.node.id), '候选不该进长时账本');
});

check('适配层：得到遗忘曲线状态', () => {
  const src = srcMod.createBrainSources({ root: tmp, dataDir: tmp, cfg: { ownerQQ: '1000000002' }, loadGraph: graphMod.loadGraph, strengthOf: graphMod.strengthOf });
  const v = src.ltm().personView('1000000002');
  const st = src.ltmDecayOf(v.items[0]);
  assert.ok(st && Number.isFinite(st.R), '应算得出 R');
});

await checkAsync('适配层：摘要按天归块 + 候选进 note', async () => {
  fs.writeFileSync(path.join(tmp, '记忆', '会话摘要.jsonl'), [
    JSON.stringify({ at: Date.parse('2026-11-10T12:00:00+08:00'), key: 'private:1000000002', kind: 'digest', text: '10 号的摘要' }),
    JSON.stringify({ at: Date.parse('2026-11-11T12:00:00+08:00'), key: 'private:1000000002', kind: 'digest', text: '11 号的摘要' }),
  ].join('\n') + '\n');
  const src = srcMod.createBrainSources({ root: tmp, dataDir: tmp, cfg: { ownerQQ: '1000000002' }, loadGraph: graphMod.loadGraph, strengthOf: graphMod.strengthOf });
  const g = await src.rag().graph();
  assert.equal(g.summaries.length, 2, '两条摘要');
  assert.equal(g.chunks.length, 2, '两天两个块');
  assert.ok(g.summaries.every((s) => g.chunks.some((c) => c.chunk_id === s.chunk_id)), '每条摘要都要挂在已存在的块上');
  assert.ok(g.notes.some((x) => x.note_id === n3.node.id), '候选记忆应进 note');
  assert.ok(g.entities.length >= 2, '标签应变成实体');
});

check('适配层：关系档位 → 情绪区', () => {
  fs.mkdirSync(path.join(tmp, '关系'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '关系', 'relations.json'), JSON.stringify({
    people: { owner: { stage: '恋人', closeness: 100, trust: 89, possessiveness: 100, lastSeen: Date.now() } },
  }));
  const src = srcMod.createBrainSources({ root: tmp, dataDir: tmp, cfg: { ownerQQ: '1000000002' }, loadGraph: graphMod.loadGraph, strengthOf: graphMod.strengthOf });
  const p = src.persona();
  assert.ok(p, '应有 persona');
  const st = p.console.status();
  assert.equal(st.emotion.core.trust, 89);
  const people = p.console.people();
  assert.equal(people[0].userId, '1000000002', 'owner 要翻译成 QQ 号');
});

check('适配层：数据文件缺失时返回空、不抛', () => {
  const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kunlan-brain-empty-'));
  const src = srcMod.createBrainSources({ root: emptyRoot, cfg: {}, loadGraph: () => ({ nodes: [], edges: [] }), strengthOf: () => null });
  assert.equal(src.ltm().listPeople().length, 0);
  assert.equal(src.persona(), null);
});

console.log('===== 实时脑图 =====');
for (const [i, n] of cases) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${cases.length} 通过 =====`);
if (pass !== cases.length) process.exitCode = 1;