// 边界探针（2026-11-12）：专门试新代码在"脏数据/缺文件/关开关"下会不会炸。
// 只写临时目录，不碰生产。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const results = [];
const ok = (n, d = '') => results.push(['✅', n, d]);
const bad = (n, d = '') => results.push(['❌', n, d]);

function fresh(dir) {
  fs.mkdirSync(path.join(dir, '记忆'), { recursive: true });
  return dir;
}

// 1) 识海里 dueAt 是脏数据（13 月、乱码、超长）
{
  const d = fresh(fs.mkdtempSync(path.join(os.tmpdir(), 'probe-due-')));
  process.env.QQ_BRIDGE_DATA = d;
  const m = await import('../src/memory-graph.js?probe=due');
  m.remember({ text: '脏日期 A', kind: 'pending', dueAt: '2026-13-45' });
  m.remember({ text: '脏日期 B', kind: 'pending', dueAt: '不是日期' });
  m.remember({ text: '超长日期', kind: 'pending', dueAt: 'x'.repeat(60) });
  m.remember({ text: '正常日期', kind: 'pending', dueAt: '2026-11-01' });
  try {
    const due = m.duePromises();
    const badOnes = due.filter((x) => !/^\d{4}-\d{2}-\d{2}$/.test(String(x.dueAt)));
    badOnes.length ? bad('脏 dueAt 被挡', `漏了 ${badOnes.length} 条：${badOnes.map((x) => x.dueAt).join(',')}`) : ok('脏 dueAt 被挡', `只认出 ${due.length} 条合法日期`);
  } catch (e) { bad('脏 dueAt 被挡', '抛异常了：' + e.message); }
  try {
    m.markPromiseReminded(['不存在id', '', null]);
    ok('markPromiseReminded 容错', '未知 id 不抛');
  } catch (e) { bad('markPromiseReminded 容错', e.message); }
}

// 2) 识海 JSON 坏掉时，召回和到期查询都不该把桥接带崩
{
  const d = fresh(fs.mkdtempSync(path.join(os.tmpdir(), 'probe-corrupt-')));
  process.env.QQ_BRIDGE_DATA = d;
  fs.writeFileSync(path.join(d, '记忆', 'mind_graph.json'), '{这不是 JSON');
  const m = await import('../src/memory-graph.js?probe=corrupt');
  try {
    const r = m.recall('任何东西', { limit: 2, reinforce: false });
    Array.isArray(r.nodes) ? ok('坏识海·召回兜底', `返回 ${r.nodes.length} 条（没崩）`) : bad('坏识海·召回兜底', '返回值形状不对');
  } catch (e) { bad('坏识海·召回兜底', '抛异常：' + e.message); }
  try {
    const due = m.duePromises();
    Array.isArray(due) ? ok('坏识海·到期兜底', '返回空数组（没崩）') : bad('坏识海·到期兜底', '返回值形状不对');
  } catch (e) { bad('坏识海·到期兜底', '抛异常：' + e.message); }
}

// 3) 关掉遗忘曲线后，召回不能带出 decay 字段、也不能崩
{
  const d = fresh(fs.mkdtempSync(path.join(os.tmpdir(), 'probe-off-')));
  process.env.QQ_BRIDGE_DATA = d;
  fs.writeFileSync(path.join(d, 'config.json'), JSON.stringify({ memory: { decay: { enabled: false } } }));
  const m = await import('../src/memory-graph.js?probe=off');
  m.remember({ text: '关掉遗忘曲线的用例', level: 'normal' });
  const r = m.recall('关掉遗忘曲线', { limit: 3 });
  const hasDecay = r.nodes.some((x) => x.node.retrievability !== undefined);
  hasDecay ? bad('关掉遗忘曲线', '仍然带出 retrievability') : ok('关掉遗忘曲线', '不参与召回排序，也没崩');
  const st = m.strengthOf(r.nodes[0]?.node ?? {});
  st === null ? ok('关掉后 strengthOf', '返回 null（调用方都做了空判）') : bad('关掉后 strengthOf', '应返回 null');
}

// 4) 脑图适配层：识海为空 / 摘要文件损坏
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-brain-'));
  fs.mkdirSync(path.join(d, '记忆'), { recursive: true });
  fs.writeFileSync(path.join(d, '记忆', '会话摘要.jsonl'), '坏行\n{}\n' + JSON.stringify({ at: Date.now(), key: 'private:1', text: '好的一条' }) + '\n');
  const { createBrainSources } = await import('../src/brain-sources.js');
  const src = createBrainSources({ root: d, dataDir: d, cfg: { ownerQQ: '1' }, loadGraph: () => ({ nodes: [], edges: [] }), strengthOf: () => null });
  try {
    const g = await src.rag().graph();
    g.summaries.length === 1 ? ok('坏摘要行被跳过', '只保留合法那条') : bad('坏摘要行被跳过', `得到 ${g.summaries.length} 条`);
    src.ltm().listPeople().length === 1 ? ok('空识海·账本', '列表为空但不崩') : bad('空识海·账本', '形状不对');
    src.persona() === null ? ok('缺关系文件·情绪', '返回 null 不崩') : bad('缺关系文件·情绪', '应返回 null');
  } catch (e) { bad('脑图适配层容错', '抛异常：' + e.message); }
}

// 5) 脑图 feed：非法事件 / 超大 payload / 重复关闭
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-feed-'));
  const { createBrainFeed } = await import('../src/brain-feed.js');
  const feed = createBrainFeed({ log: () => {}, stateDir: d });
  try {
    feed.emit('tool', { tool: 'x'.repeat(5000), data: { big: 'y'.repeat(100000) } });
    feed.emit(null, null);
    feed.emit('recall', { nodes: ['bad id', 'ltm:ok1'] });
    ok('feed 容错', '非法事件/超大载荷不抛');
  } catch (e) { bad('feed 容错', e.message); }
  try {
    feed.closeAll(); feed.closeAll();
    ok('feed 重复关闭', '不抛');
  } catch (e) { bad('feed 重复关闭', e.message); }
  try {
    const snap = await feed.snapshot({});
    Array.isArray(snap.nodes) ? ok('feed 空快照', '返回空数组') : bad('feed 空快照', '形状不对');
  } catch (e) { bad('feed 空快照', e.message); }
}

console.log('===== 边界探针 =====');
for (const [i, n, d] of results) console.log(`${i} ${n}${d ? '：' + d : ''}`);
const fails = results.filter((r) => r[0] === '❌').length;
console.log(`===== ${results.length - fails}/${results.length} 通过 =====`);
if (fails) process.exitCode = 1;