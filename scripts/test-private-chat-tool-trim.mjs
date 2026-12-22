
// 私聊按需工具裁剪插件的最小逻辑测试：mock ctx.tools，验证隐藏/加载/恢复/guard。
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const pluginPath = 'C:/qq-bridge/plugins/qq-agent-presets/private-chat-tool-trim.mjs';
const mod = await import(pathToFileURL(pluginPath).href + '?t=' + Date.now());
const names = [];
// 构造一批工具名：3 组 + senders + 保留项
for (let i = 0; i < 36; i++) names.push('mcp__junimo__t' + i);
names.push('junimo_doctor','junimo_focus','junimo_game_launch','junimo_load_save');
names.push('bili_comments','bili_confirm','bili_dm','bili_fav','bili_feed','bili_find','bili_inbox','bili_look','bili_look_zoom','bili_post','bili_surf','bili_comment','bili_follow');
for (let i = 0; i < 7; i++) names.push('mcp__phone__p' + i);
names.push('mcp__snowluma__qq_reply','mcp__snowluma__qq_send_burst','mcp__snowluma__qq_send_private_message','mcp__snowluma__qq_send_group_message');
names.push('mcp__snowluma__qq_send_message','mcp__snowluma__qq_send_sticker','mcp__snowluma__qq_send_poke','mcp__diary__diary_write','sql_keep');
let visible = new Set(names);
const restricted = new Map(); // name -> disposer token
const guards = [];
let registered = null;
const ctx = {
  tools: {
    view() { return { restrictableNames: new Set(names), visible: new Map([...visible].map(n => [n, {}])) }; },
    restrict(filter) { const n = filter.deny?.[0]; visible.delete(n); const token = {}; restricted.set(n, token); return () => { if (restricted.get(n) === token) { restricted.delete(n); visible.add(n); ctx.handlers.forEach((f) => f()); } }; },
    guard(fn) { guards.push(fn); return () => {}; },
    register(def) { registered = def; return () => {}; },
  },
  handlers: [],
  on(ev, fn) { if (ev === 'tools/change') this.handlers.push(fn); },
};
mod.apply(ctx);
assert.equal(registered?.name, 'qq_load_tools');
for (const n of names) {
  if (n.startsWith('mcp__junimo__') || n.startsWith('junimo_') || n.startsWith('bili_') || n.startsWith('mcp__phone__') || ['mcp__snowluma__qq_reply','mcp__snowluma__qq_send_burst','mcp__snowluma__qq_send_private_message','mcp__snowluma__qq_send_group_message'].includes(n)) {
    assert.equal(visible.has(n), false, 'should hide ' + n);
    assert.equal(guardVerdict(n)?.includes('qq_load_tools'), true, 'guard should mention loader for ' + n);
  } else assert.equal(visible.has(n), true, 'should keep ' + n);
}
function guardVerdict(n) { for (const g of guards) { const r = g({ name: n }); if (typeof r === 'string') return r; } return undefined; }
// 加载 phone 组
const out = await registered.execute({ groups: ['phone'] });
assert.equal(out.ok, true);
assert.ok(out.loaded.includes('phone'));
for (let i = 0; i < 7; i++) { assert.equal(visible.has('mcp__phone__p' + i), true, 'phone restored'); assert.equal(guardVerdict('mcp__phone__p' + i), undefined); }
assert.equal(visible.has('mcp__junimo__t0'), false, 'junimo still hidden');
// 加载 all 后全部恢复
const out2 = await registered.execute({ groups: ['all'] });
assert.equal(out2.ok, true);
for (const n of names) assert.equal(visible.has(n), true, 'all restored ' + n);
for (const n of names) assert.equal(guardVerdict(n), undefined, 'no guard after all loaded: ' + n);
console.log('PASS private-chat-tool-trim mock test');