// 2026-12-21：私聊解除发送频率限制（群聊保持不变）回归测试。
// 只走 bridgeHarness 的临时目录 + 假网关，不碰生产状态、不真的发 QQ 消息。
import assert from 'node:assert/strict';
import http from 'node:http';
import { bridgeHarness } from './audit-bridge-harness.mjs';

const PRIVATE = 'private:123';
const GROUP = 'group:456';
const CONSOLE = { 'x-console-token': 'fixture-console-token' };

let failures = 0;
let total = 0;

function call(port, pathname, { method = 'POST', headers = {}, body } = {}) {
  const h = { 'content-type': 'application/json', ...CONSOLE, ...headers };
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers: h }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch {}
        resolve({ status: res.statusCode, json, body: data });
      });
    });
    req.on('error', reject);
    req.setTimeout(20000, () => req.destroy(new Error('fixture HTTP request timed out')));
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

async function test(name, fn) {
  total += 1;
  let h = null;
  try {
    // 表情发送会下载图片：在测试里换成内存 PNG，避免访问外网。
    const pngBuffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+k3ioAAAAASUVORK5CYII=', 'base64');
    h = await bridgeHarness({ globals: { safeFetchBuffer: async () => ({ buffer: pngBuffer, contentType: 'image/png' }) } });
    h.setMode('reserved2');
    // 假网关（harness 默认 fetch 已记录 http 调用并返回 ok）。拍一拍/群成员需要的方法补在 bot 上。
    const rawCalls = [];
    h.bot.raw = async (action, params) => { rawCalls.push({ action, params }); return {}; };
    h.bot.getGroupMemberList = async () => [{ user_id: 111 }];
    const server = h.startConsoleServer();
    if (!server.listening) await new Promise((r) => server.once('listening', r));
    const port = server.address().port;
    try {
      await fn({ h, port, rawCalls, req: (path, opts) => call(port, path, opts) });
      console.log('PASS', name);
    } finally {
      await new Promise((r) => server.close(r));
    }
  } catch (error) {
    failures += 1;
    console.error('FAIL', name, '—', error?.stack ?? error);
  } finally {
    if (h) await h.close();
  }
}

// 让指定会话的发送计数已经超过「每分钟」「每小时」上限。
function saturate(h, key, { perMinute = true, perHour = false } = {}) {
  const st = h.getSocialV2State(key);
  const now = Date.now();
  if (perMinute) st.sendTimes = [now, now];
  if (perHour) st.sendTimes = [...(st.sendTimes || []), now - 10 * 60 * 1000, now - 11 * 60 * 1000];
  return st;
}

function tighten(h) {
  h.cfg.socialV2.send.maxSendPerMinute = 1;
  h.cfg.socialV2.send.maxSendPerHour = 2;
}

const is429 = (res) => res.status === 429 && /发送频率超限/.test(String(res.json?.error ?? ''));

// ── 1. send-message：日志里 qq_send_message 实际走的端点 ──────────────────────
await test('send-message：私聊已超每分钟上限仍可发送，群聊仍 429', async ({ h, req }) => {
  tighten(h);
  const ps = saturate(h, PRIVATE);
  const gs = saturate(h, GROUP);
  const beforeP = ps.sendTimes.length;
  const beforeG = gs.sendTimes.length;
  const ok = await req('/api/socialV2/send-message', {
    headers: { 'x-agent-token': ps.agentToken },
    body: { key: PRIVATE, messages: ['私聊测试一', '私聊测试二'], gapMode: 'fixed', gapMs: 1000 }
  });
  assert.equal(ok.status, 200, '私聊不应被发送频率拦截：' + ok.body);
  assert.equal(ok.json?.ok, true);
  assert.equal(ok.json?.sent, 2);
  assert.equal(ps.sendTimes.length, beforeP + 2, '私聊发送仍记账（供统计，不用于拦截）');
  const bad = await req('/api/socialV2/send-message', {
    headers: { 'x-agent-token': gs.agentToken },
    body: { key: GROUP, messages: ['群聊测试一'] }
  });
  assert.equal(is429(bad), true, '群聊必须保持 429：' + bad.body);
  assert.equal(gs.sendTimes.length, beforeG, '群聊被拒时不预占额度');
});

// ── 2. send-message：每小时上限 ────────────────────────────────────────────────
await test('send-message：私聊已超每小时上限仍可发送，群聊仍 429', async ({ h, req }) => {
  tighten(h);
  h.cfg.socialV2.send.maxSendPerMinute = 0; // 只留每小时限制
  const ps = saturate(h, PRIVATE, { perMinute: false, perHour: true });
  const gs = saturate(h, GROUP, { perMinute: false, perHour: true });
  const ok = await req('/api/socialV2/send-message', {
    headers: { 'x-agent-token': ps.agentToken },
    body: { key: PRIVATE, messages: ['小时上限私聊'] }
  });
  assert.equal(ok.status, 200, '私聊不应被每小时上限拦截：' + ok.body);
  const bad = await req('/api/socialV2/send-message', {
    headers: { 'x-agent-token': gs.agentToken },
    body: { key: GROUP, messages: ['小时上限群聊'] }
  });
  assert.equal(is429(bad), true, '群聊每小时上限必须保持：' + bad.body);
});

// ── 3. send-burst：批量发送 ───────────────────────────────────────────────────
await test('send-burst：私聊已超上限仍可发送，群聊仍 429', async ({ h, req }) => {
  tighten(h);
  const ps = saturate(h, PRIVATE);
  const gs = saturate(h, GROUP);
  const ok = await req('/api/socialV2/send-burst', {
    headers: { 'x-agent-token': ps.agentToken },
    body: { key: PRIVATE, messages: ['批量一', '批量二'], gapMode: 'fixed', gapMs: 1000 }
  });
  assert.equal(ok.status, 200, '私聊批量发送不应被限频：' + ok.body);
  assert.equal(ok.json?.sent, 2);
  const bad = await req('/api/socialV2/send-burst', {
    headers: { 'x-agent-token': gs.agentToken },
    body: { key: GROUP, messages: ['群批量一', '群批量二'] }
  });
  assert.equal(is429(bad), true, '群聊批量发送必须保持 429：' + bad.body);
});

// ── 4. send-poke：拍一拍 ──────────────────────────────────────────────────────
await test('send-poke：私聊已超上限仍可拍，群聊仍 429', async ({ h, req, rawCalls }) => {
  tighten(h);
  const ps = saturate(h, PRIVATE);
  const gs = saturate(h, GROUP);
  const ok = await req('/api/socialV2/send-poke', {
    headers: { 'x-agent-token': ps.agentToken },
    body: { key: PRIVATE }
  });
  assert.equal(ok.status, 200, '私聊拍一拍不应被限频：' + ok.body);
  assert.ok(rawCalls.some((c) => c.action === 'send_poke'), '应真的调用拍一拍');
  const bad = await req('/api/socialV2/send-poke', {
    headers: { 'x-agent-token': gs.agentToken },
    body: { key: GROUP, targetUserId: '111' }
  });
  assert.equal(is429(bad), true, '群聊拍一拍必须保持 429：' + bad.body);
});

// ── 5. send-sticker：收藏表情 ─────────────────────────────────────────────────
await test('send-sticker：私聊已超上限仍可发表情，群聊仍 429', async ({ h, req }) => {
  tighten(h);
  const ps = saturate(h, PRIVATE);
  const gs = saturate(h, GROUP);
  // syncStickerLibrary 走 FakeBot.request 返回 fixture-sticker；下载已由测试夹具替换成内存 PNG。
  const ok = await req('/api/socialV2/send-sticker', {
    headers: { 'x-agent-token': ps.agentToken },
    body: { key: PRIVATE, stickerId: 'fixture-sticker' }
  });
  assert.equal(ok.status, 200, '私聊发表情不应被限频：' + ok.body);
  const bad = await req('/api/socialV2/send-sticker', {
    headers: { 'x-agent-token': gs.agentToken },
    body: { key: GROUP, stickerId: 'fixture-sticker' }
  });
  assert.equal(is429(bad), true, '群聊发表情必须保持 429：' + bad.body);
});

// ── 6. 统一发送端点 /api/send/private & /api/send/group ───────────────────────
await test('统一发送端点：私聊已超上限仍可发送，群聊仍 429', async ({ h, req }) => {
  tighten(h);
  const ps = saturate(h, PRIVATE);
  const gs = saturate(h, GROUP);
  const ok = await req('/api/send/private', {
    body: { token: ps.agentToken, userId: '123', message: '统一端点私聊' }
  });
  assert.equal(ok.status, 200, '统一端点私聊不应被限频：' + ok.body);
  assert.equal(ok.json?.sent, 1);
  const bad = await req('/api/send/group', {
    body: { token: gs.agentToken, groupId: '456', message: '统一端点群聊' }
  });
  assert.equal(is429(bad), true, '统一端点群聊必须保持 429：' + bad.body);
});

// ── 7. 私聊其他限制仍在：单次条数上限、敏感词、空消息 ─────────────────────────
await test('私聊只解除频率限制，条数上限与校验仍生效', async ({ h, req }) => {
  tighten(h);
  const ps = h.getSocialV2State(PRIVATE);
  const tooMany = await req('/api/socialV2/send-burst', {
    headers: { 'x-agent-token': ps.agentToken },
    body: { key: PRIVATE, messages: Array.from({ length: 9 }, (_, i) => '超量测试' + i) }
  });
  assert.equal(tooMany.status, 400, '超过 burstMaxMessages 仍应 400：' + tooMany.body);
  assert.match(String(tooMany.json?.error ?? ''), /最多发送/);
  const empty = await req('/api/socialV2/send-message', {
    headers: { 'x-agent-token': ps.agentToken },
    body: { key: PRIVATE, messages: [] }
  });
  assert.equal(empty.status, 400);
});

console.log('===== 私聊发送限频回归 =====');
console.log('===== ' + (total - failures) + '/' + total + ' 通过 =====');
if (failures) process.exitCode = 1;
