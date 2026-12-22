// 群聊/私聊分别用不同模型（2026-11-12）。纯函数，不碰网络。
import assert from 'node:assert/strict';
import { resolveChatModel, describeChatModels, validateModelChoice, kindOfKey } from '../src/model-choice.js';

let pass = 0;
const cases = [];
function check(name, fn) {
  try { fn(); pass += 1; cases.push(['✔', name]); } catch (e) { cases.push(['✘', name + ' —— ' + (e?.message ?? e)]); }
}

const base = { dsh: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' } };

check('key → 类型', () => {
  assert.equal(kindOfKey('group:711749263'), 'group');
  assert.equal(kindOfKey('private:1000000002'), 'private');
  assert.equal(kindOfKey(''), 'private');
});

check('没配 byKind：群聊私聊都用默认', () => {
  const g = resolveChatModel(base, 'group:1');
  const p = resolveChatModel(base, 'private:2');
  assert.deepEqual([g.provider, g.model], ['deepseek-account', 'deepseek-flash']);
  assert.deepEqual([p.provider, p.model], ['deepseek-account', 'deepseek-flash']);
  assert.equal(g.source, 'default');
  assert.equal(p.source, 'default');
});

check('只有群聊单独配：私聊保持默认', () => {
  const cfg = { dsh: { ...base.dsh, byKind: { group: { provider: 'qw', model: 'qwen3.8-max' } } } };
  const g = resolveChatModel(cfg, 'group:1');
  const p = resolveChatModel(cfg, 'private:2');
  assert.deepEqual([g.provider, g.model], ['qw', 'qwen3.8-max']);
  assert.equal(g.source, 'byKind');
  assert.deepEqual([p.provider, p.model], ['deepseek-account', 'deepseek-flash']);
  assert.equal(p.source, 'default');
});

check('只有私聊单独配：群聊保持默认', () => {
  const cfg = { dsh: { ...base.dsh, byKind: { private: { model: 'deepseek-v4-pro' } } } };
  const p = resolveChatModel(cfg, 'private:2');
  const g = resolveChatModel(cfg, 'group:1');
  assert.equal(p.model, 'deepseek-v4-pro');
  assert.equal(p.provider, 'deepseek-account', 'provider 缺省时回落');
  assert.equal(g.model, 'deepseek-flash');
});

check('两套都配 + 各自思考强度', () => {
  const cfg = {
    dsh: {
      ...base.dsh,
      byKind: {
        private: { provider: 'deepseek-account', model: 'deepseek-v4-pro', reasoningEffort: 'max' },
        group: { provider: 'qw', model: 'qwen3.8-max', reasoningEffort: 'medium' },
      },
    },
  };
  assert.equal(resolveChatModel(cfg, 'private:1').reasoningEffort, 'max');
  assert.equal(resolveChatModel(cfg, 'group:1').reasoningEffort, 'medium');
});

check('配了但和默认一样 → 视为 default（界面不显示"已单独配"）', () => {
  const cfg = { dsh: { ...base.dsh, byKind: { group: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' } } } };
  assert.equal(resolveChatModel(cfg, 'group:1').source, 'default');
});

check('describeChatModels 给出两套', () => {
  const cfg = { dsh: { ...base.dsh, byKind: { group: { model: 'deepseek-v4-pro' } } } };
  const d = describeChatModels(cfg);
  assert.equal(d.group.model, 'deepseek-v4-pro');
  assert.equal(d.private.model, 'deepseek-flash');
});

check('validateModelChoice：目录里的通过、不存在的拒绝', () => {
  const catalog = [
    { id: 'qw', models: [{ id: 'qwen3.8-max' }, { id: 'deepseek-v4-pro' }] },
    { id: 'deepseek-account', models: [{ id: 'deepseek-flash' }] },
  ];
  assert.equal(validateModelChoice(catalog, 'qw', 'qwen3.8-max').ok, true);
  assert.equal(validateModelChoice(catalog, 'qw', 'nope').ok, false);
  assert.equal(validateModelChoice(catalog, 'unknown', 'x').ok, false);
  assert.equal(validateModelChoice([], 'anything', 'x').ok, true, '拿不到目录不拦');
});

check('脏配置不炸', () => {
  assert.equal(resolveChatModel(null, 'group:1').model, 'deepseek-flash');
  assert.equal(resolveChatModel({ dsh: { byKind: '坏值' } }, 'group:1').provider, 'deepseek-official');
  assert.equal(resolveChatModel({ dsh: { byKind: { group: null } } }, 'group:1').source, 'default');
});

console.log('===== 群聊/私聊分模型 =====');
for (const [i, n] of cases) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${cases.length} 通过 =====`);
if (pass !== cases.length) process.exitCode = 1;