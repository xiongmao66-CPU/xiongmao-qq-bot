// 会话摘要跨会话共享（L3）回归：私聊留档带进群聊，但亲密内容不进群。
//
// 需求（操作者 2026-11-11）：「私聊那边的会话摘要也共享给群聊」。
// 背景：摘要一直在写（appendDigest）、也在老化（prune-digest），但唤醒 prompt 从没读过它——
// recallLine 只注入识海/日记/知识，所以「共享」实际是零。本文件钉住三件事：
//   1. 群聊 prompt 能带私聊留档（含「最近一次私聊留档」兜底）；
//   2. 亲密/情色内容一律不进群（强特征命中即拦，弱特征命中两条才拦）；
//   3. 私聊 prompt 不会被群聊摘要污染；mode 可调（sanitized/topics/full/关）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { looksPrivateIntimate, pickDigestLines, stripRoleplayBeats, digestTopicKeywords } from '../src/memory-graph.js';
import { bridgeHarness } from './audit-bridge-harness.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
let failures = 0;
let tests = 0;
async function test(name, run) {
  tests++;
  try { await run(); console.log('PASS', name); }
  catch (error) { failures++; console.error('FAIL', name, '—', error?.stack ?? error); }
}

const PRIVATE = 'private:1000000002';
const GROUP = 'group:456';
const row = (text, key = PRIVATE) => ({ at: Date.now(), key, text });

// ── 1. 私密闸门 ─────────────────────────────────────────────────────────────
await test('亲密内容识别：露骨/亲昵词命中即拦（动作描写靠剥离，不靠关键词）', () => {
  assert.equal(looksPrivateIntimate('抱我回去睡'), true, '抱+睡 两条弱特征＝亲密');
  assert.equal(looksPrivateIntimate('做爱之后记一笔'), true);
  assert.equal(looksPrivateIntimate('湿了，别闹'), true);
  assert.equal(looksPrivateIntimate('今天好累，早点睡'), false);
  assert.equal(looksPrivateIntimate('记得带点青菜，别光点肉'), false);
  assert.equal(looksPrivateIntimate(''), false);
});

await test('动作描写剥离：只留台词，括号内全删', () => {
  assert.equal(stripRoleplayBeats('（笑了一下，凑近）想听就直说'), '想听就直说');
  assert.equal(stripRoleplayBeats('a（半角）b(c)d'), 'a b d');
});

await test('话题词：优先取「聊到：」清单，缺失时退回剥离后的前 40 字', () => {
  assert.equal(digestTopicKeywords('私聊 要点：1) 吃了没 聊到：吃饭、课表、游戏。'), '吃饭、课表、游戏');
  assert.equal(digestTopicKeywords('（抱一下）记得吃饭'), '记得吃饭');
});

// ── 2. 群聊注入：私聊留档能进群，但亲密的不进 ───────────────────────────────
await test('群聊：普通私聊摘要以「私聊留档」进群（去掉动作描写）', () => {
  const lines = pickDigestLines({
    digests: [row('私聊要点：1) 记得带点青菜 2) （拍了拍你）别光点肉 聊到：吃饭、午饭、青菜。')],
    isGroup: true, sharePrivate: true, latestPrivate: null
  });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^· 私聊留档：/);
  assert.match(lines[0], /青菜/);
  assert.doesNotMatch(lines[0], /拍/, '动作描写（括号内容）必须剥掉');
});

await test('群聊：亲密摘要整条拦掉（原文/剥离后任一命中都拦）', () => {
  const lines = pickDigestLines({
    digests: [row('私聊要点：1) （手搭上你的头发，慢慢顺）躺好了，别乱动 2) 抱我回去睡')],
    isGroup: true, sharePrivate: true, latestPrivate: null
  });
  assert.deepEqual(lines, [], '亲密摘要不得进群');
});

await test('群聊：最近一次私聊留档作为兜底出现，且亲密的不带', () => {
  const ok = pickDigestLines({ digests: [], isGroup: true, sharePrivate: true, latestPrivate: row('私聊要点：明天记得带伞') });
  assert.equal(ok.length, 1);
  assert.match(ok[0], /最近一次私聊留档/);
  assert.match(ok[0], /带伞/);

  const blocked = pickDigestLines({ digests: [], isGroup: true, sharePrivate: true, latestPrivate: row('（凑近）亲一下再睡') });
  assert.deepEqual(blocked, []);
});

await test('群聊：条数上限 max=2，不会把整份摘要库灌进去', () => {
  const lines = pickDigestLines({
    digests: [row('私聊要点：甲'), row('私聊要点：乙'), row('私聊要点：丙')],
    isGroup: true, sharePrivate: true, latestPrivate: null, max: 2
  });
  assert.equal(lines.length, 2);
});

await test('mode=topics 只带话题词；mode=full 带原文；sharePrivate=false 私聊摘要不进群', () => {
  const d = [row('私聊要点：1) 吃了没 聊到：吃饭、课表。')];
  assert.match(pickDigestLines({ digests: d, isGroup: true, sharePrivate: true, mode: 'topics' })[0], /吃饭、课表/);
  assert.match(pickDigestLines({ digests: d, isGroup: true, sharePrivate: true, mode: 'full' })[0], /吃了没/);
  assert.deepEqual(pickDigestLines({ digests: d, isGroup: true, sharePrivate: false }), []);
});

await test('私聊 prompt 不被群聊摘要污染；群聊摘要只进群聊', () => {
  const d = [row('群聊要点：群里在聊硬件', GROUP), row('私聊要点：记得带伞', PRIVATE)];
  const priv = pickDigestLines({ digests: d, isGroup: false, sharePrivate: true });
  assert.equal(priv.length, 1);
  assert.match(priv[0], /私聊留档/);
  const grp = pickDigestLines({ digests: [row('群聊要点：群里在聊硬件', GROUP)], isGroup: true, sharePrivate: true });
  assert.match(grp[0], /群聊留档/);
});

// ── 3. 真实摘要库体检（只读，不改生产文件）─────────────────────────────────
await test('真实摘要库：共享后注入量合理（不会一条都带不进、也不会全带进）', () => {
  const file = path.join(root, 'data', '记忆', '会话摘要.jsonl');
  let rows = [];
  try {
    rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { console.log('   (跳过：摘要文件不存在)'); return; }
  if (!rows.length) { console.log('   (跳过：摘要为空)'); return; }
  const privateRows = rows.filter((r) => !String(r.key).startsWith('group:'));
  const lines = pickDigestLines({ digests: privateRows.slice(-40), isGroup: true, sharePrivate: true, max: 2 });
  console.log(`   真实摘要 ${rows.length} 条：抽样 40 条私聊，共享进群 ${lines.length} 条`);
  for (const l of lines) console.log('   ' + l.slice(0, 80));
  assert.ok(lines.length >= 1, '至少应有一条能带进群（否则共享等于没做）');
});


// ── 4. 端到端接线：真实 bridge.js 的 recallLine 真的把这些行放进群聊 prompt ──────
// 用真的 pickDigestLines + 桩掉的 recallMemory/latestDigestFor：证明的不是「函数会算」，
// 而是「bridge 真的调了、行真的进了 prompt」。不读写生产记忆库。
const GROUP_KEY = 'group:456';
async function withBridge(run, globals = {}) {
  const h = await bridgeHarness({ globals });
  h.setMode('reserved2');
  try { await run(h); } finally { await h.close(); }
}
const pushMsg = (h, text) => h.appendSocialV2Message(GROUP_KEY, '小明', text, text, false, false, 'fixture-1', [], '789');
const stubMem = (digest) => ({
  recallMemory: () => ({ nodes: [], diary: [], transcript: [], digest, randomDiary: null }),
  latestDigestFor: () => null,
  pickDigestLines
});

await test('端到端：群聊唤醒 prompt 真的带「私聊留档」（recallLine 接线）', async () => {
  await withBridge(async (h) => {
    pushMsg(h, '在吗');
    const prompt = h.buildWakePromptV2(GROUP_KEY, 'atMention@seq1');
    assert.match(prompt, /【相关记忆】/, '记忆段必须存在（缺绑定会被 try/catch 静默吞掉）');
    assert.match(prompt, /私聊留档：/);
    assert.match(prompt, /记得带伞/);
  }, stubMem([{ at: Date.now(), key: 'private:1000000002', text: '私聊要点：1) 记得带伞' }]));
});

await test('端到端：亲密摘要不进群聊 prompt', async () => {
  await withBridge(async (h) => {
    pushMsg(h, '在吗');
    const prompt = h.buildWakePromptV2(GROUP_KEY, 'atMention@seq1');
    assert.doesNotMatch(prompt, /私聊留档/);
    assert.doesNotMatch(prompt, /抱我回去睡/);
  }, stubMem([{ at: Date.now(), key: 'private:1000000002', text: '私聊要点：抱我回去睡' }]));
});

await test('端到端：「最近一次私聊留档」兜底也进群 prompt', async () => {
  await withBridge(async (h) => {
    pushMsg(h, '在吗');
    const prompt = h.buildWakePromptV2(GROUP_KEY, 'atMention@seq1');
    assert.match(prompt, /最近一次私聊留档/);
  }, {
    recallMemory: () => ({ nodes: [], diary: [], transcript: [], digest: [], randomDiary: null }),
    latestDigestFor: () => ({ at: Date.now(), key: 'private:1000000002', text: '私聊要点：明天记得带伞' }),
    pickDigestLines
  });
});

if (failures) {
  console.error(`\n${failures}/${tests} 失败`);
  process.exit(1);
}
console.log(`\n全部 ${tests} 项通过`);
