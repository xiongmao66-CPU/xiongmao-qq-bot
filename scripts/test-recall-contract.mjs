import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {bridgeHarness} from './audit-bridge-harness.mjs';
import {visibleCursor, recentToolLines} from '../src/core/conversation-policy.js';
import {pickDigestLines,activeStances} from '../src/memory-graph.js';

test('自动召回不写文件，明确强化只修改命中行，同文跨会话隔离',async t=>{
  const h=await bridgeHarness(); t.after(()=>h.close());
  fs.writeFileSync(path.join(h.temp,'package.json'),JSON.stringify({type:'module'}));
  for(const f of ['memory-graph.js','embeddings.js','memory-decay.js']) fs.copyFileSync(new URL('../src/'+f,import.meta.url),path.join(h.temp,'src',f));
  const old=process.env.QQ_BRIDGE_DATA;process.env.QQ_BRIDGE_DATA=h.temp;
  try {
    const m=await import(pathToFileURL(path.join(h.temp,'src','memory-graph.js')).href);
    assert.equal(path.relative(h.temp,m.memoryDir()).startsWith('..'),false);
    fs.mkdirSync(m.memoryDir(),{recursive:true});
    const rows=['group:456','group:999','private:123'].map((key,i)=>JSON.stringify({key,at:10+i,text:'海边灯塔'}));
    const orig=rows.join('\n')+'\nbad-row\n';fs.writeFileSync(m.digestFile(),orig);
    for(const nodes of [[],[{text:'海边灯塔',id:'1',level:'core'}]]){
      const res=m.recall('海边灯塔',{graph:{nodes,edges:[]},reinforce:false,randomChance:0,includeTranscript:false});
      assert.ok(res.digest.length>0);assert.equal(fs.readFileSync(m.digestFile(),'utf8'),orig);
    }
    m.searchDigest('海边灯塔',1);
    const out=fs.readFileSync(m.digestFile(),'utf8').split('\n');assert.deepEqual(out.slice(0,2),rows.slice(0,2));assert.equal(JSON.parse(out[2]).hits,1);assert.equal(out[3],'bad-row');
  }finally{ if(old===undefined)delete process.env.QQ_BRIDGE_DATA;else process.env.QQ_BRIDGE_DATA=old; }
});
test('群聊过滤其他群、私有节点与日记，显式可见的摘要不丢失',async t=>{
  const key='group:456';const nodes=[{id:'1',text:'仅本人标记甲',level:'core',visibility:'private'},{id:'2',text:'可见事项乙',level:'core'}];
  const h=await bridgeHarness({globals:{pickDigestLines,activeStances,loadMemoryGraph:()=>({nodes}),recallMemory:()=>({nodes:nodes.map(node=>({node})),diary:[{title:'仅本人标记丙',content:'私人资料',scope:'private'}],digest:[{text:'其他群丁',key:'group:999'},{text:'本群戊',key}]})}});t.after(()=>h.close());
  h.setMode('reserved2');h.appendSocialV2Message(key,'甲','海风','海风',false,false,'1');const msg=h.buildWakePromptV2(key,'question');
  assert.ok(!/仅本人标记|其他群丁/.test(msg)); assert.ok(msg.includes('可见事项乙')&&msg.includes('本群戊'));
});
test('话题和印象按完整条目限额，最新可用内容仍在',async t=>{
  const h=await bridgeHarness(); t.after(()=>h.close());h.setMode('reserved2'); const key='private:123';const st=h.getSocialV2State(key);
  const base=h.buildWakePromptV2(key,'private');st.activeTopics=[...Array.from({length:9},(_,i)=>({text:'老'+i+'潮'.repeat(210)})),{text:'新船期'}];
  const msg=h.buildWakePromptV2(key,'private');assert.ok(msg.includes('新船期')); assert.ok(msg.length-base.length<=704);assert.equal(st.activeTopics.length,10);
});
test('大序号跳过仅限已逐出前缀；不可跨过中间尚未送达消息',()=>{
  const n=1e8;const st={lastUnreadSeq:n+2,unread:[{seq:n},{seq:n+1},{seq:n+2}]};
  assert.equal(visibleCursor(st,[{seq:n},{seq:n+2}]),n);assert.equal(visibleCursor(st,st.unread),n+2);
});
test('工具日志只取完整行且保留中文边界',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'recent-logs-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'a');
  fs.writeFileSync(file,'头'.repeat(80000)+'\r\n第二行\n第三行\n');assert.deepEqual(recentToolLines(file,6,32),['第二行','第三行']);assert.deepEqual(recentToolLines(file,1),['第三行']);
});
