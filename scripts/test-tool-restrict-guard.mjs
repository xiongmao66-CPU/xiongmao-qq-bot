// Test the bridge's guard contract without a running DSH, tool execution or a clock delay.
// Current hosts publish tools/change; the legacy API accepts an array in one call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, RESTRICTED_TOOL_NAMES } from '../plugins/qq-agent-presets/qq-tool-restrict.mjs';

function fixture({ dynamic = false, fail = false, names = [] } = {}) {
  const calls = { batches: [], hidden: new Set(), guard: null };
  let changed;
  const tools = {
    guard(fn) { calls.guard = fn; },
    restrict({deny}) {
      calls.batches.push([...deny]);
      if (fail) throw new Error('fixture registration failure');
      for (const name of deny) calls.hidden.add(name);
      changed?.(); // Registration itself can synchronously notify all listeners.
    }
  };
  const ctx = {tools};
  if (dynamic) {
    tools.view = () => ({restrictableNames: [...names]});
    ctx.on = (event, fn, options) => {
      assert.equal(event, 'tools/change');
      assert.equal(options.global, true);
      assert.equal(changed, undefined);
      changed = fn;
    };
  }
  return {ctx, calls, add(...more) { names.push(...more); changed(); }};
}

test('旧接口批量登记失败会报告原因，且仍安装执行期守卫', t => {
  const log = t.mock.method(console, 'error', () => {});
  const {ctx,calls} = fixture({fail:true});
  apply(ctx);
  assert.deepEqual(calls.batches, [[...RESTRICTED_TOOL_NAMES]]);
  assert.equal(log.mock.callCount(), 1);
  assert.match(log.mock.calls[0].arguments.join(' '), /fixture registration failure/);
  assert.equal(calls.hidden.size, 0);
  assert.equal(typeof calls.guard({name:'write'}), 'string');
});

test('事件式注册补齐晚到工具，重复变更和同步回调均不会重复登记', t => {
  const log = t.mock.method(console,'error',()=>{});
  const {ctx,calls,add} = fixture({dynamic:true, names:['skill']});
  apply(ctx);
  assert.equal(calls.hidden.size,0);
  add(...RESTRICTED_TOOL_NAMES.slice(0,2));
  assert.deepEqual(calls.hidden, new Set(RESTRICTED_TOOL_NAMES.slice(0,2)));
  add(...RESTRICTED_TOOL_NAMES.slice(2)); add(); add('skill');
  assert.deepEqual(calls.hidden,new Set(RESTRICTED_TOOL_NAMES));
  assert.equal(calls.batches.flat().length,calls.hidden.size);
  assert.equal(log.mock.callCount(),0);
});

test('旧接口一次提交完整集合，无错误噪声', t => {
  const log = t.mock.method(console,'error',()=>{});
  const {ctx,calls} = fixture();
  apply(ctx);
  assert.ok(RESTRICTED_TOOL_NAMES.length > 0);
  assert.deepEqual(calls.batches, [[...RESTRICTED_TOOL_NAMES]]);
  assert.deepEqual(calls.hidden,new Set(RESTRICTED_TOOL_NAMES));
  assert.equal(log.mock.callCount(),0);
});

for (const dynamic of [false,true]) test('执行期白名单保持不变：'+(dynamic?'事件式':'批量式'), () => {
  const { ctx, calls } = fixture({dynamic});
  apply(ctx);
  assert.equal(typeof calls.guard, 'function', '必须注册执行期 guard');
  const guard = calls.guard;
  for (const name of ['mcp__snowluma__qq_send_message', 'mcp__snowluma-host__snowluma_status', 'mcp__web-search-safe__web_search', 'ask_user_question', 'todo_write', 'skill']) {
    assert.equal(guard({ name }), undefined, `${name} 应放行`);
  }
  for (const name of ['dev_inject_plugin', 'dev_plugin_status', 'pwsh', 'read', 'write', 'dsh_snapshot']) {
    assert.match(String(guard({ name })), /不在 QQ 桥接白名单内/, `${name} 必须拒绝`);
  }
  assert.match(String(guard({ name: '' })), /工具名无效/);
  assert.match(String(guard({})), /工具名无效/);
});
