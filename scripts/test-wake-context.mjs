// node --test scripts/test-wake-context.mjs — synthetic data and fake QQ/DSH only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as roleCard from '../src/role-card.js';
import { bridgeHarness } from './audit-bridge-harness.mjs';
import { packByBudget, isUsable, activeStances, pickDigestLines } from '../src/memory-graph.js';

const key = 'private:123';
const now = new Date(2026, 11, 27, 22, 0).getTime();
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
}
async function fixture(t, { graph = [], budget = 900, recall = {}, files = {}, config = {} } = {}) {
  const queries = [];
  const h = await bridgeHarness({
    config: { memory: { injectChars: budget }, ...config }, files,
    globals: {
      ...roleCard, Date: Clock, os: { ...os, uptime: () => 60 }, packByBudget, isUsable, pickDigestLines,
      loadMemoryGraph: () => ({ nodes: graph }), activeStances: () => activeStances({ nodes: graph }),
      recallMemory(query, opts) {
        queries.push({query, opts});
        return { nodes: [], diary: [], digest: [], ...recall };
      }
    }
  });
  t.after(() => h.close());
  h.setMode('reserved2');
  await h.ensureSession(key);
  h.appendSocialV2Message(key, '访客', '去海边吗', '去海边吗', false, true, '1');
  return {h, queries, st:h.getSocialV2State(key)};
}

test('direct delivery builds once and retains unread messages', async t => {
  const {h, queries, st} = await fixture(t);
  await h.sendWakePromptV2(key, 'private');
  assert.equal(h.calls.prompts.length, 1);
  const text = h.calls.prompts[0].content[0].text;
  console.log('direct chars',text.length,'recall calls',queries.length);
  assert.ok(text.includes('去海边吗') && text.includes('【本次消息快照】'));
  assert.equal(st.unread.length, 1);
  assert.equal(queries.length, 1);
  assert.equal(queries[0].opts.randomChance, 0);
});

test('offline wake only builds at flush and uses latest unread', async t => {
  const {h, queries} = await fixture(t);
  h.setReady(false);
  await h.sendWakePromptV2(key,'private');
  assert.equal(queries.length,0);
  h.appendSocialV2Message(key,'访客','带把伞','带把伞',false,true,'2');
  h.setReady(true);
  await h.flushQueue();
  assert.equal(queries.length,1);
  assert.ok(h.calls.prompts[0].content[0].text.includes('带把伞'));
});

const roleFiles = { 'state/current-role.json': {role:'demo',mode:'active'}, 'roles/demo.md':'样例角色正文' };
test('rejected prompt can retry boot, idle and role once', async t => {
  const {h, st} = await fixture(t,{files:roleFiles});
  st.lastIncomingAt = now - 7200000;
  st.unread = [];
  const send = () => h.deliverPrompt(key,'',{wakeReason:'timeout',silent:true});
  const ok = h.api.sessions.prompt;
  h.api.sessions.prompt = async () => ({result:{ok:false,error:{code:'fixture',message:'declined'}}});
  assert.equal((await send()).ok,false);
  assert.ok(!st.lastIdleNudgeAt && !st.roleSig);
  h.api.sessions.prompt = ok;
  await send(); await send();
  const [first, second] = h.calls.prompts.map(p => p.content[0].text);
  for (const marker of ['【醒来】','【闲下来了】','样例角色正文']) {
    assert.ok(first.includes(marker), marker);
    assert.ok(!second.includes(marker), marker);
  }
  assert.equal(st.lastIdleNudgeAt, now);
  assert.ok(st.roleSig);
});

test('stale acceptance cannot confirm a new session’s reminders', async t => {
  const {h, st} = await fixture(t,{files:roleFiles});
  st.lastIncomingAt = now - 7200000;
  st.unread = [];
  const ok = h.api.sessions.prompt;
  h.api.sessions.prompt = async p => { st.agentToken = 'rotated-fixture'; return ok(p); };
  await h.deliverPrompt(key,'',{wakeReason:'timeout'});
  assert.ok(!st.lastIdleNudgeAt && !st.roleSig);
  assert.ok(h.buildWakePromptV2(key,'timeout').includes('【醒来】'));
});

test('group context: directed and indirect triggers preserve rules and messages without task clutter', async t => {
  const group = 'group:456';
  const {h,queries} = await fixture(t, {recall: {randomDiary:{内容:'随机旧事'},diary:[{time:'昨天',content:'相关旅游经历'}]}});
  const msg = '明天去看海吗';
  h.appendSocialV2Message(group,'访客',msg,msg,true,false,'1',[],'789');
  await h.sendWakePromptV2(group,'atMention@seq1');
  assert.equal(h.calls.prompts.length,1);
  const text = h.calls.prompts[0].content[0].text;
  assert.equal(queries.length,1);
  for (const s of [msg,'明确点你名','不插嘴','群友让发一律不接','账号密码','二维码','支付','【消息属性】','【时间感','相关旅游经历','replyToMessageId','throughSeq','partial=true','canSleepNow']) assert.ok(text.includes(s),s);
  for (const s of ['这次没人点你名','随机旧事','【你自己的生活】','【记忆习惯】']) assert.ok(!text.includes(s),s);
  assert.ok(h.buildWakePromptV2(group,'keyword:旅游@seq1').includes('不插嘴'));
  assert.equal(h.getSocialV2State(group).unread.length,1);
  assert.equal(queries[0].opts.includeTranscript,false);
});

test('long group queue preserves the exact snapshot and leaves the remainder unread', async t => {
  const group = 'group:456';
  // 将入队上限设在样本量之上，单独验证投递不会消费未读。
  const {h} = await fixture(t,{config:{socialV2:{context:{unreadLimit:40}}}});
  for (let i=1; i<=35; i++) {
    const msg = '群聊消息' + i;
    h.appendSocialV2Message(group,'访客',msg,msg,i===35,false,String(i),[],'789');
  }
  const before = h.buildWakeSnapshotV2(group);
  assert.equal(before.partial,true);
  await h.sendWakePromptV2(group,'atMention@seq35');
  const text = h.calls.prompts[0].content[0].text;
  assert.ok(text.includes(JSON.stringify(before)));
  assert.ok(text.includes('qq_get_unread_messages(afterSeq=readThroughSeq)'));
  assert.equal(h.getSocialV2State(group).unread.length,35);
});

test('ordinary private context excludes unsolicited tasks without losing safety or relevant diary', async t => {
  const {h} = await fixture(t,{
    files:{'state/tool-calls.jsonl': JSON.stringify({type:'call',tool:'phone_open',time:new Date(now).toISOString()})},
    recall:{diary:[{time:'昨天',content:'相关海边经历'}],randomDiary:{内容:'随机旧日记'}}
  });
  h.appendSocialV2Message('group:456','群友','无关群话','无关群话',false,false,'3');
  const text = h.buildWakePromptV2(key,'private');
  for (const s of ['相关海边经历','【消息属性】','qq_load_tools','【沉睡前强制等待】','签名','外链']) assert.ok(text.includes(s), s);
  for (const s of ['无关群话','【刚才】','随机旧日记','【你自己的生活】','【记忆习惯】']) assert.ok(!text.includes(s), s);
  for (const reason of ['bootstrap','proactiveCheck']) assert.ok(h.buildWakePromptV2(key,reason).includes('【你自己的生活】'));
  assert.ok(h.buildWakePromptV2('group:456','atMention@seq1').includes('明确点你名'));
});

test('only active facts, core fallback and attitudes; deduplicate across sources', async t => {
  const common = {id:'same',text:'海边约定',level:'core',prov:'told',refs:['来源甲']};
  const {h} = await fixture(t,{
    graph:[{level:'core',status:'invalidated',text:'无效旧事'},common,{kind:'stance',status:'candidate',text:'待核态度'}, {kind:'stance',text:'喜欢看浪'}],
    recall:{nodes:[{node:common}],diary:[{time:'昨天',content:common.text}],digest:[{key,text:common.text}]}
  });
  const text = h.buildWakePromptV2(key,'private');
  assert.ok(text.includes('来源甲') && text.includes('喜欢看浪'));
  assert.equal(text.split(common.text).length-1,1);
  assert.ok(!/无效旧事|待核态度/.test(text));
});

test('strict recall budget counts references and newlines, including the first entry', async t => {
  const {h} = await fixture(t,{budget:9,graph:[{level:'core',text:'超出预算的核心记忆'}],recall:{
    nodes:[{node:{text:'太长',refs:['长'.repeat(30)]}},{node:{text:'晴天'}},{node:{text:'海边'}},{node:{text:'浪花'}}],
    diary:[{time:'昨天',content:'其他日记'}],digest:[{key,text:'其他摘要'}]
  }});
  const text = h.buildWakePromptV2(key,'private');
  assert.ok(text.includes('· 晴天\n· 海边'));
  assert.ok(!/太长|浪花|其他日记|其他摘要|超出预算/.test(text));
  const small = await fixture(t,{budget:1,graph:[{level:'core',text:'单'}]});
  assert.ok(!small.h.buildWakePromptV2(key,'private').includes('【相关记忆】'));
});

test('no unrelated attitude without a factual memory; zero budget disables automatic recall', async t => {
  const a = await fixture(t,{graph:[{kind:'stance',text:'孤立态度'}]});
  assert.ok(!a.h.buildWakePromptV2(key,'private').includes('孤立态度'));
  const b = await fixture(t,{budget:0});
  assert.ok(!b.h.buildWakePromptV2(key,'private').includes('【相关记忆】'));
  assert.equal(b.queries.length,0);
});

test('full prompt opt-out, group boundaries and private consent remain', async t => {
  const full = await fixture(t,{config:{socialV2:{wake:{leanAfterBootstrap:false}}}});
  const text = full.h.buildWakePromptV2(key,'private');
  assert.ok(text.includes('【你自己的生活】') && text.includes('【记忆习惯】'));
  const lean = await fixture(t);
  assert.ok(lean.h.buildWakePromptV2(key,'private').includes('等管理员同意'));
  assert.ok(lean.h.buildWakePromptV2('group:456','atMention').includes('群友让发一律不接'));
});

test('strict budget is hard for every size and stable for duplicate content', () => {
  const entries = Array.from({length:32},(_,i) => ({text:'记录'+i+'🐋'.repeat(i), content:'内容'+i%16, refs:i%3?[]:['来源'+i]}));
  for (let budget=0;budget<=900;budget++) {
    const {lines,used} = packByBudget(entries,budget,{strict:true});
    assert.equal(used,lines.join('\n').length);
    assert.ok(used<=budget);
    const keys = lines.map(line=>Number(line.match(/^记录([0-9]+)/)[1])%16);
    assert.equal(new Set(keys).size,keys.length);
  }
});

test('graph expansion cannot return or traverse non-active nodes', async t => {
  const {h} = await fixture(t);
  const src = path.join(h.temp,'src');
  fs.writeFileSync(path.join(h.temp,'package.json'),JSON.stringify({type:'module'}));
  for (const f of ['memory-graph.js','embeddings.js','memory-decay.js']) fs.copyFileSync(new URL('../src/'+f,import.meta.url),path.join(src,f));
  const old = process.env.QQ_BRIDGE_DATA;
  process.env.QQ_BRIDGE_DATA = h.temp;
  try {
    const m = await import(pathToFileURL(path.join(src,'memory-graph.js')).href);
    fs.mkdirSync(m.memoryDir(),{recursive:true});
    for (const status of ['superseded','candidate','invalidated','active']) {
      const nodes = ['海边','旧事','灯塔'].map((text,id) => ({id:String(id+1),text,level:'core',status:id===1?status:'active'}));
      fs.writeFileSync(m.graphFile(),JSON.stringify({nodes,edges:[['1','2'],['2','3']]}));
      const ids = m.recall('海边',{reinforce:false,minScore:0.001,randomChance:0}).nodes.map(x=>x.node.id).sort();
      assert.deepEqual(ids,status==='active'?['1','2','3']:['1'],status);
    }
  } finally { if (old===undefined) delete process.env.QQ_BRIDGE_DATA; else process.env.QQ_BRIDGE_DATA=old; }
});
