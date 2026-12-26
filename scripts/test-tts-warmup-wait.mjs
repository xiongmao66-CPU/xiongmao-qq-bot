// 单测：src/tts-warmup-wait.js —— 后台语音模型加载窗口内，桥接等就绪再合成（2026-12-26）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { waitForTtsWarmup } from '../src/tts-warmup-wait.js';

let passed = 0, failed = 0;
function ok(cond, name) { if (cond) { passed++; console.log('  ok   ' + name); } else { failed++; console.error('  FAIL ' + name); } }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-warmup-test-'));
const file = path.join(tmp, 'tts-warmup.json');
const ttsUrl = 'http://127.0.0.1:9/say';
const writeRec = (expiresAt) => fs.writeFileSync(file, JSON.stringify({ startedAt: expiresAt - 90000, expiresAt }));
const rmRec = () => { try { fs.rmSync(file, { force: true }); } catch {} };
const H = (over = {}) => ({
  ok: true,
  json: async () => ({ ok: true, model_loaded: true, busy: false, guard: { state: 'loaded' }, ...over }),
});

// 1) 没有标记 → 立即 false，不 fetch
{
  rmRec();
  let calls = 0;
  const r = await waitForTtsWarmup({ file, ttsUrl, fetchImpl: async () => { calls++; return H(); } });
  ok(r === false && calls === 0, 'no warmup file -> returns false at once, no fetch');
}

// 2) 标记已过期 → 立即 false，不 fetch
{
  writeRec(Date.now() - 1);
  let calls = 0;
  const r = await waitForTtsWarmup({ file, ttsUrl, fetchImpl: async () => { calls++; return H(); } });
  ok(r === false && calls === 0, 'expired marker -> returns false at once, no fetch');
}

// 3) 有效标记 + 一开始 /health 连不上，随后就绪 → true，且真的轮询了
{
  let t = 1_000_000;
  writeRec(t + 60000);
  let calls = 0;
  const r = await waitForTtsWarmup({
    file, ttsUrl, now: () => t, sleep: async (ms) => { t += ms; },
    fetchImpl: async () => { calls++; if (calls <= 2) throw new Error('ECONNREFUSED'); return H(); },
  });
  ok(r === true && calls === 3, 'health refuses twice then loaded -> true after 3 fetch calls (calls=' + calls + ')');
}

// 4) /health 在线但 model_loaded=false / busy / guard 未 loaded → 继续等，直到 loaded
{
  let t = 2_000_000;
  writeRec(t + 60000);
  let calls = 0;
  const r = await waitForTtsWarmup({
    file, ttsUrl, now: () => t, sleep: async (ms) => { t += ms; },
    fetchImpl: async () => {
      calls++;
      if (calls === 1) return H({ model_loaded: false, guard: { state: 'unloaded' } });
      if (calls === 2) return H({ busy: true });
      if (calls === 3) return H({ guard: { state: 'unloaded' } });
      if (calls === 4) return { ok: false, status: 503, json: async () => ({ detail: 'busy' }) };
      return H();
    },
  });
  ok(r === true && calls === 5, 'not-loaded / busy / 503 states keep polling until loaded (calls=' + calls + ')');
}

// 5) 等的过程中 launcher 把标记删了（启动失败/用户停止）→ 立刻退出等待，不再 fetch
{
  let t = 3_000_000;
  writeRec(t + 60000);
  let calls = 0;
  const r = await waitForTtsWarmup({
    file, ttsUrl, now: () => t,
    sleep: async (ms) => {
      t += ms;
      if (calls === 1) rmRec();         // 第一次轮询后标记被清
    },
    fetchImpl: async () => { calls++; return H({ guard: { state: 'unloaded' } }); },
  });
  ok(r === false && calls === 2, 'marker removed mid-wait (load failed) -> final health confirm probe then stops (calls=' + calls + ')');
}

// 6) 标记不删但超时 → 到 deadline 返回 false（有界，不会无限等）
{
  let t = 4_000_000;
  writeRec(t + 60000);
  let calls = 0;
  const r = await waitForTtsWarmup({
    file, ttsUrl, now: () => t, sleep: async (ms) => { t += ms; }, timeoutMs: 2000,
    fetchImpl: async () => { calls++; return H({ guard: { state: 'unloaded' } }); },
  });
  ok(r === false && t - 4_000_000 >= 2000 && t - 4_000_000 < 3500, 'timeoutMs=2000 bounded: returns false at ~2s (elapsed ' + (t - 4_000_000) + 'ms, calls=' + calls + ')');
}

// 7) expiresAt 早于 timeoutMs 时以 expiresAt 为上限
{
  let t = 5_000_000;
  writeRec(t + 1000);
  const r = await waitForTtsWarmup({
    file, ttsUrl, now: () => t, sleep: async (ms) => { t += ms; }, timeoutMs: 60000,
    fetchImpl: async () => H({ guard: { state: 'unloaded' } }),
  });
  ok(r === false && t - 5_000_000 <= 1600, 'expiresAt caps the wait (' + (t - 5_000_000) + 'ms)');
}

// 8) /health 返回 ok:false（如熔断）不算就绪
{
  let t = 6_000_000;
  writeRec(t + 60000);
  let calls = 0;
  const r = await waitForTtsWarmup({
    file, ttsUrl, now: () => t, sleep: async (ms) => { t += ms; }, timeoutMs: 1000,
    fetchImpl: async () => { calls++; return H({ ok: false }); },
  });
  ok(r === false, 'health ok:false (guard tripped) is not treated as ready');
}

// 9) 没有 /health 响应的非法 ttsUrl → 立即 false
{
  let t = 7_000_000;
  writeRec(t + 60000);
  const r = await waitForTtsWarmup({ file, ttsUrl: 'not a url', now: () => t, sleep: async (ms) => { t += ms; } });
  ok(r === false, 'invalid ttsUrl -> false');
}


// 10) 标记被清但其实刚就绪（launcher 就绪后才删标记）→ 最后一次 /health 确认应返回 true
{
  let t = 8_000_000;
  writeRec(t + 60000);
  let calls = 0;
  let removed = false;
  const r = await waitForTtsWarmup({
    file, ttsUrl, now: () => t,
    sleep: async (ms) => { t += ms; if (calls === 1 && !removed) { rmRec(); removed = true; } },
    fetchImpl: async () => { calls++; return calls === 1 ? H({ guard: { state: 'unloaded' } }) : H(); },
  });
  ok(r === true && calls === 2, 'marker removed after launcher became ready -> final probe returns true (calls=' + calls + ')');
}

rmRec();
try { fs.rmdirSync(tmp); } catch {}
console.log(`\n[test-tts-warmup-wait] ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
