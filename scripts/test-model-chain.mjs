// 群聊模型自动降级链：纯逻辑单测（不联网、不碰生产状态）。
import assert from 'node:assert/strict';
import {
  DEFAULT_CHAIN, chainFromConfig, emptyState, normalizeState, pickModel,
  noteFailure, noteSuccess, isModelFailure, keyOf, CHAIN_PROVIDER,
} from '../src/model-chain.js';

let pass = 0;
const rows = [];
const check = (name, fn) => {
  try { fn(); pass += 1; rows.push(['✔', name]); } catch (e) { rows.push(['✘', `${name} —— ${e?.message ?? e}`]); }
};

const chain = DEFAULT_CHAIN.map((m) => ({ provider: CHAIN_PROVIDER, model: m }));

check('默认链按 MODELS.md 排列，首个是 particle-1', () => {
  assert.equal(DEFAULT_CHAIN[0], 'particle-ai/particle-1:free');
  assert.ok(DEFAULT_CHAIN.length >= 8);
  assert.ok(DEFAULT_CHAIN.includes('nvidia/nemotron-3.5-super-vl:free'));
  assert.ok(!DEFAULT_CHAIN.includes('liquid/lfm-3-1.7b:free'), '输出 8k 的模型不该进交互链');
});

check('配置可覆盖链（字符串与对象两种写法都认）', () => {
  const a = chainFromConfig({ dsh: { byKind: { group: { chain: ['a/x:free', 'b/y:free'] } } } });
  assert.deepEqual(a.map((x) => x.model), ['a/x:free', 'b/y:free']);
  const b = chainFromConfig({ dsh: { byKind: { group: { chain: [{ provider: 'p', model: 'm' }] } } } });
  assert.deepEqual(b[0], { provider: 'p', model: 'm' });
  const c = chainFromConfig({});
  assert.equal(c.length, DEFAULT_CHAIN.length, '没配置就用默认链');
});

check('空状态选第一个；失败后前进到第二个', () => {
  const st = emptyState();
  let pick = pickModel(chain, st);
  assert.equal(pick.entry.model, DEFAULT_CHAIN[0]);
  noteFailure(chain, st, '429');
  pick = pickModel(chain, st);
  assert.equal(pick.entry.model, DEFAULT_CHAIN[1]);
});

check('粘性：成功之后一直用同一个，不来回切', () => {
  const st = emptyState();
  noteFailure(chain, st, '502');
  noteSuccess(chain, st);
  const before = pickModel(chain, st).entry.model;
  for (let i = 0; i < 20; i += 1) noteSuccess(chain, st);
  assert.equal(pickModel(chain, st).entry.model, before, '连续成功不应换模型');
  assert.ok(st.successCount >= 20);
});

check('冷却期内跳过失败模型，冷却过后可再次选用', () => {
  const st = emptyState();
  const now = 1_000_000;
  noteFailure(chain, st, '429', 60_000, now);
  const inCool = pickModel(chain, st, now + 1000);
  assert.notEqual(keyOf(inCool.entry), keyOf(chain[0]));
  const afterCool = pickModel(chain, { ...st, index: 0 }, now + 61_000);
  assert.equal(keyOf(afterCool.entry), keyOf(chain[0]), '冷却结束应能回到首选');
});

check('整条链都在冷却时仍会返回一个（不卡死）', () => {
  const st = emptyState();
  const now = Date.now();
  for (let i = 0; i < chain.length; i += 1) noteFailure(chain, st, '429', 60_000, now);
  const pick = pickModel(chain, st, now + 1000);
  assert.ok(pick && pick.entry && pick.entry.model, '全挂也要给一个候选');
});

check('链尾环回链首', () => {
  const st = emptyState();
  st.index = chain.length - 1;
  noteFailure(chain, st, '429');
  assert.equal(st.index, 0);
});

check('脏状态不炸', () => {
  assert.equal(normalizeState(null).index, 0);
  assert.equal(normalizeState({ index: -5, cooldowns: 'x' }).index, 0);
  const st = normalizeState({ cooldowns: { 'a/b': Date.now() + 1000, 'c/d': 'bad' } });
  assert.equal(Object.keys(st.cooldowns).length, 1, '过期/非法冷却要被清掉');
});

check('isModelFailure 只认模型侧错误', () => {
  assert.equal(isModelFailure('HTTP 429 rate limit'), true);
  assert.equal(isModelFailure('model-unavailable: provider qw'), true);
  assert.equal(isModelFailure('Sign up for free to continue'), true);
  assert.equal(isModelFailure('transport failed'), true);
  // 2026-11-20：provider 实际返回的是 'temporarily rate-limited upstream'（带连字符），原来认不出来就不会切换
  assert.equal(isModelFailure('Provider returned error: particle-ai/particle-1:free is temporarily rate-limited upstream. Please retry shortly.'), true);
  assert.equal(isModelFailure('does not support reasoning effort "max"'), true);
  assert.equal(isModelFailure(''), false);
  assert.equal(isModelFailure('会话 group:1 在 DSH 侧已不存在'), false);
  assert.equal(isModelFailure('cancelled by user'), false);
});

console.log('===== 群聊模型自动降级链 =====');
for (const [i, n] of rows) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${rows.length} 通过 =====`);
if (pass !== rows.length) process.exitCode = 1;