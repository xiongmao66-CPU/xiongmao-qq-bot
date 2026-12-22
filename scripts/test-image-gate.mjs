// 群聊识图门控单测（纯函数，不联网）。
import assert from 'node:assert/strict';
import { shouldAllowImage, ADDRESS_WINDOW_MS } from '../src/image-gate.js';

let pass = 0;
const rows = [];
const check = (name, fn) => {
  try { fn(); pass += 1; rows.push(['✔', name]); } catch (e) { rows.push(['✘', `${name} —— ${e?.message ?? e}`]); }
};

const G = 'group:711749263';
const P = 'private:1000000002';

check('私聊永远允许（对方发的图一直能看）', () => {
  assert.equal(shouldAllowImage({ key: P, messageId: '1' }).allow, true);
});

check('群聊未点名的图 → 不放行', () => {
  const r = shouldAllowImage({ key: G, messageId: '100', addressedIds: new Set(['999']), lastAddressedAt: 0 });
  assert.equal(r.allow, false);
  assert.equal(r.reason, 'not-addressed');
});

check('群聊这条消息本身 @/引用 了她 → 放行', () => {
  const r = shouldAllowImage({ key: G, messageId: '100', addressedIds: new Set(['100']), lastAddressedAt: 0 });
  assert.equal(r.allow, true);
  assert.equal(r.reason, 'same-message');
});

check('刚 @ 过她（2 分钟内补发图）→ 放行', () => {
  const now = 1_000_000;
  const r = shouldAllowImage({ key: G, messageId: '200', addressedIds: new Set(), lastAddressedAt: now - 30_000, now });
  assert.equal(r.allow, true);
  assert.equal(r.reason, 'recently-addressed');
});

check('@ 过但她隔了很久才发图 → 不放行', () => {
  const now = 1_000_000;
  const r = shouldAllowImage({ key: G, messageId: '200', addressedIds: new Set(), lastAddressedAt: now - (ADDRESS_WINDOW_MS + 1000), now });
  assert.equal(r.allow, false);
});

check('配置显式放开 → 全部允许', () => {
  assert.equal(shouldAllowImage({ key: G, messageId: '1', allowAll: true }).allow, true);
});

check('消息文字里喊了她名字 → 放行（图先看字）', () => {
  const r = shouldAllowImage({ key: G, messageId: '108', addressedIds: new Set(), lastAddressedAt: 0, mentionedName: true });
  assert.equal(r.allow, true);
  assert.equal(r.reason, 'mentioned-name');
});

check('脏参数不炸（messageId 缺失 / 集合为 null）', () => {
  assert.equal(shouldAllowImage({ key: G, messageId: null, addressedIds: null, lastAddressedAt: 0 }).allow, false);
  assert.equal(shouldAllowImage({ key: '', messageId: '1' }).allow, true, '空 key 按私聊处理（不拦）');
  assert.equal(shouldAllowImage({}).allow, true);
});

console.log('===== 群聊识图门控 =====');
for (const [i, n] of rows) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${rows.length} 通过 =====`);
if (pass !== rows.length) process.exitCode = 1;