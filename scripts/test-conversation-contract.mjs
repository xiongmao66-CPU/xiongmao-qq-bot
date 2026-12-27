import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as role from '../src/role-card.js';
import * as tb from '../src/tbgjx-memory.js';
import {bridgeHarness} from './audit-bridge-harness.mjs';

const card = '# 测试\n共用\n## 甲 〔仅本人〕\n只给本人\n### 子标题\n仍属本人\n## 乙 〔群聊〕\n只给群\n## 丙 〔二代〕\n二代公共\n## 尾\n共用尾';
const key = 'private:123';
async function stage(t, config={}) {
  const h = await bridgeHarness({config,files:{'state/current-role.json':{role:'test',mode:'active'},'roles/test.md':card},globals:{...role,
    relationLine:()=> '私有关系量表', loadMemoryGraph:()=>({nodes:[]}), activeStances:()=>[], recallMemory:()=>({nodes:[],diary:[],digest:[]})}});
  t.after(()=>h.close()); h.setMode('reserved2'); await h.ensureSession(key);
  return {h,st:h.getSocialV2State(key),append:(n)=>h.appendSocialV2Message(key,'访客','消息'+n,'消息'+n,false,true,String(n)),deliver:()=>h.deliverPrompt(key,'',{wakeReason:'private',silent:true})};
}
test('角色：普通章节不变，子节继承受众限制，预览保留全卡',()=>{
  assert.match(role.selectRoleText(card,'v2'),/只给本人/);
  const g=role.selectRoleText(card,'v2','group');
  assert.match(g,/共用尾/); assert.match(g,/只给群/); assert.match(g,/二代公共/);
  assert.doesNotMatch(g,/只给本人|仍属本人|〔群聊〕/);
  assert.doesNotMatch(role.selectRoleText(card,'v1','owner'),/只给群|二代公共/);
});
test('场景：相近号码和群聊都拿不到仅本人的内容与量表',async t=>{
  const {h}=await stage(t,{allow:{private:['123','1234'],groups:['456']}});
  for(const k of ['group:456','private:1234']){
    const msg=h.buildWakePromptV2(k,'bootstrap');
    assert.ok(msg.includes('共用尾'));assert.ok(!/只给本人|仍属本人|私有关系量表/.test(msg));
    assert.equal(msg.includes('只给群'),k==='group:456');
  }
  const owner=h.buildWakePromptV2(key,'bootstrap');assert.ok(owner.includes('私有关系量表')&&owner.includes('仍属本人')&&!owner.includes('只给群'));
});
test('空闲唤醒不携带无关群对话给其他私聊',async t=>{
  const {h}=await stage(t,{allow:{private:['123','1234'],groups:['456']}});
  h.appendSocialV2Message('group:456','访客','测试旁白','测试旁白',false,true,'55');
  assert.ok(!h.buildWakePromptV2('private:1234','timeout').includes('测试旁白'));
});
test('生成和被拒的快照不改变回信游标',async t=>{
  const {h,st,append,deliver}=await stage(t);append(1); const before=st.wakeSnapshotSeq;
  h.buildWakeSnapshotV2(key);assert.equal(st.wakeSnapshotSeq,before);
  h.api.sessions.prompt=async()=>({result:{ok:false,error:{code:'fixture',message:'declined'}}});
  assert.equal((await deliver()).ok,false);assert.equal(st.wakeSnapshotSeq,before);assert.equal(st.unread.length,1);
});
test('回信只消费已接收首屏，不丢分页或并发到达的新消息',async t=>{
  const {h,st,append,deliver}=await stage(t,{socialV2:{context:{wakeMessageLimit:2,wakeRecentLimit:0}}});
  append(1);append(2);append(3);const accept=h.api.sessions.prompt;
  h.api.sessions.prompt=async p=>{append(4);return accept(p)};
  await deliver();assert.equal(st.wakeSnapshotSeq,2);assert.equal(st.unread.length,4);
  h.advanceReadAfterReply(key);assert.equal(st.lastReadThroughSeq,2);assert.equal(st.unread.map(m=>m.seq).join(','),'3,4');
  h.advanceReadAfterReply(key);assert.equal(st.unread.length,2);
});
test('撤回已展示范围后，旧回信不吞掉需要重新处理的消息',async t=>{
  const {h,st,append,deliver}=await stage(t);append(1);append(2);await deliver();
  h.restoreUnreadForPreempt(st,2);h.advanceReadAfterReply(key);assert.ok(st.unread.some(m=>m.seq===2));assert.ok(!st.modelSeenSeqs.has(2));
});
test('不在状态栏重复消息正文，保留投递快照和补读说明',async t=>{
  const {h,append,deliver}=await stage(t);append(1);await deliver();
  const msg=h.calls.prompts.at(-1).content[0].text;assert.equal(msg.split('消息1').length-1,1);assert.match(msg,/partial=true/);
});
function corpus(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'scope-quote-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));tb._resetInboundForTest();return {dir,groupId:'1',senderId:'2'}}
test('贴吧：按消息 ID 定位原文而不是拿最新一条，缺失不冒领',t=>{
  const ctx=corpus(t);tb.recordInbound({...ctx,messageId:'-15',text:'第一句'});tb.recordInbound({...ctx,messageId:'19',text:'第二句'});
  const r=tb.observeInsult({...ctx,messageId:'-15'});assert.equal(r.quote,'第一句');assert.throws(()=>tb.observeInsult({...ctx,messageId:'99'}));
  assert.equal(tb.loadQuotes(ctx).items.length,1);
});
test('贴吧：同群不同人的同号回执与同毫秒消息均不串人',t=>{
  const ctx=corpus(t);const one={...ctx,text:'甲的发言',messageId:'100'};tb.observeInsult(one);
  const two=tb.observeInsult({...one,senderId:'3',text:'乙的发言'});assert.equal(two.senderId,'3');assert.equal(two.cached,false);
  for(const senderId of ['2','3'])assert.equal(tb.observeInsult({...ctx,time:1234567890000,senderId,text:'这句话雷同'}).senderId,senderId);
});
test('贴吧：短片段不吞长句，归一化与轻微变体依然命中',()=>{
  assert.equal(tb.repeatMatch('闭嘴','你让别人闭嘴之前怎么不先说清楚').match,false);
  assert.equal(tb.repeatMatch('大海','海边和大海完全是不同话题').match,false);
  assert.equal(tb.repeatMatch('第一句原话','你的第一句原话呢').match,true);
  assert.equal(tb.normalizeText('Ａ\u200bＢ， Ｃ！'),'abc');
});
test('贴吧：迟到事件不能倒拨同一轮的活跃时间',t=>{
  const ctx=corpus(t);const now=Date.now();for(const [i,time] of [now,now-30000].entries())tb.observeInsult({...ctx,time,text:'同一条',messageId:String(50+i)});
  assert.equal(tb.loadRounds(ctx).rounds['g:1|u:2'].updatedAt,now);
});

test('角色签名可从磁盘恢复，换会话、受众或正文后必须重新投递',async t=>{
  const {h,st,append,deliver}=await stage(t);append(1);await deliver();
  const sig=st.roleSig;assert.ok(sig);assert.ok(!h.buildWakePromptV2(key,'private').includes('只给本人'));
  const stored=JSON.parse(fs.readFileSync(path.join(h.temp,'state','social-v2.json'),'utf8'));
  assert.equal(stored.conversations[key].roleSig,sig);
  const h2=await bridgeHarness({savedState:h.state,files:{'state/social-v2.json':stored,'state/current-role.json':{role:'test',mode:'active'},'roles/test.md':card}});
  t.after(()=>h2.close());h2.setMode('reserved2');
  assert.equal(h2.getSocialV2State(key).roleSig,sig);
  assert.ok(!h2.buildWakePromptV2(key,'private').includes('只给本人'));
  h2.state.sessions[key]='different'; assert.ok(h2.buildWakePromptV2(key,'private').includes('只给本人'));
  h2.state.sessions[key]=h.state.sessions[key];h2.cfg.ownerQQ=456;
  const other=h2.buildWakePromptV2(key,'private');assert.ok(other.includes('共用尾')&&!other.includes('只给本人'));
  h2.cfg.ownerQQ=123;fs.writeFileSync(path.join(h2.temp,'roles','test.md'),card+'\n新约定');
  assert.ok(h2.buildWakePromptV2(key,'private').includes('新约定'));
});
test('同文不同群不同人：词库一条、筛选不串人、收口后重送不重开',t=>{
  const ctx=corpus(t);const msg={...ctx,text:'今天风浪大',messageId:'1',sender:'甲'};
  tb.observeInsult(msg);tb.closeRound(ctx);assert.ok(tb.observeInsult(msg).cached);
  assert.equal(tb.closeRound(ctx).closed,false);
  const newer={...msg,groupId:'22',senderId:'33',sender:'乙'};
  tb.observeInsult(newer);tb.observeInsult({...newer,messageId:'2'});
  assert.equal(tb.loadQuotes(ctx).items.length,1);
  const a=tb.searchQuotes(ctx), b=tb.searchQuotes({...ctx,groupId:'22',senderId:'33'});
  assert.equal(a.items[0].count,1);assert.equal(b.matched,1);assert.equal(b.items[0].count,2);
  assert.equal(b.items[0].sender,'乙');assert.ok(!JSON.stringify(b.items).includes('甲'));
  assert.equal(tb.searchQuotes({...ctx,senderId:'33'}).matched,0);
});
test('相同时间双向回执：抢占重投期间迟到的确认不能复活旧水位',async t=>{
  const {h,st,append,deliver}=await stage(t);append(1);append(2);const accept=h.api.sessions.prompt;
  h.api.sessions.prompt=async p=>{h.restoreUnreadForPreempt(st,1);return accept(p)};
  await deliver();h.advanceReadAfterReply(key);assert.equal(st.unread.length,2);assert.equal(st.modelSeenSeqs.size,0);
});
