import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backupDay, inspectBackup} from './lib/backup-window.mjs';
const now=new Date(2026,11,28,0,4);
const valid={isFile:()=>true,size:72};
test('按本机时区凌晨五点切备份日，处理跨年、月末与闰日',()=>{
 assert.equal(backupDay(now),'20261227');assert.equal(backupDay(new Date(2027,0,1,4,59)),'20261231');
 assert.equal(backupDay(new Date(2027,0,1,5)),'20270101');assert.equal(backupDay(new Date(2024,2,1,0)),'20240229');
});
test('必须有当前周期完成记录和四份非空文件；目录、空文件与缺失均不算成功',()=>{
 const inspect=(mark,stat)=>inspectBackup('mock',now,mark,stat);
 assert.ok(inspect('20261227',()=>valid).ok);
 assert.equal(inspect('20261226',()=>valid).ok,false);
 assert.equal(inspect('20261227',()=>({isFile:()=>false,size:4})).ok,false);
 assert.equal(inspect('20261227',file=>file.endsWith('social-v2.json')?{...valid,size:0}:valid).ok,false);
 const allMissing=inspect('20261227',()=>{throw Error('missing')});
 assert.equal(allMissing.ok,false);assert.equal(allMissing.missing.length,4);
});
