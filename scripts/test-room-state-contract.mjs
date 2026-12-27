import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyHomeState,homeView,applyHomeAction,advanceHomeState,normalizeHomeState} from '../src/home-state.js';
const time=new Date(2026,11,27,23,47).getTime();
const bed=()=>({...emptyHomeState(time),room:'her_room',spot:'bed',route:null,walking:false,asleep:false,lamp:true});
test('入睡熄灯，手动开灯不被下一次心跳覆盖，关灯和醒来仍有效',()=>{
 let s=applyHomeAction(bed(),{action:'sleep',at:time}).state;
 assert.equal(s.asleep,true);assert.equal(homeView(s,time).env.lamp,false);
 s=applyHomeAction(s,{action:'lamp',on:true,at:time+1}).state;
 assert.equal(homeView(s,time+1).env.lamp,true);
 for(const elapsed of [1200,2400,3600,66000]){
   s=advanceHomeState(normalizeHomeState(s,time+elapsed),time+elapsed,{}).state;
   assert.ok(s.asleep);assert.equal(homeView(s,time+elapsed).env.lamp,true);
 }
 s=applyHomeAction(s,{action:'lamp',on:false,at:time+67000}).state;
 assert.equal(homeView(s,time+67000).env.lamp,false);
 s=applyHomeAction(s,{action:'wake',at:time+68000}).state;
 assert.ok(!s.asleep);assert.equal(homeView(s,time+68000).env.lamp,true);
});
test('时间推进不会反复触发入睡或重复写事件',()=>{
 let s=advanceHomeState(bed(),time+1000).state;
 assert.equal(s.asleep,true); assert.equal(s.lamp,false);
 const count=homeView(s,time+1000).events.length;
 for(let k=2;k<30;k++)s=advanceHomeState(s,time+1000*k).state;
 assert.equal(homeView(s,time+30000).events.length,count);
});
