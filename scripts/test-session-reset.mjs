// 私聊/群聊「每日 5 点重置」单测（纯函数，不碰真实会话）。
import assert from 'node:assert/strict';
import { logicalDay, shouldDailyReset, msUntilBoundary, resolveRotateThreshold, resolveRetireEnabled } from '../src/session-reset.js';

let pass = 0;
const rows = [];
const check = (name, fn) => {
  try { fn(); pass += 1; rows.push(['✔', name]); } catch (e) { rows.push(['✘', `${name} —— ${e?.message ?? e}`]); }
};

const at = (s) => new Date(`2026-11-14T${s}+08:00`);

check('凌晨 4:59 仍算前一天', () => {
  assert.equal(logicalDay(at('04:59:00'), 5), '2026-11-13');
});

check('凌晨 5:00 算新的一天', () => {
  assert.equal(logicalDay(at('05:00:00'), 5), '2026-11-14');
});

check('中午 12:00 属于当天', () => {
  assert.equal(logicalDay(at('12:00:00'), 5), '2026-11-14');
});

check('从没重置过 → 该重置', () => {
  const r = shouldDailyReset({ key: 'private:1', lastResetDay: '', now: at('05:10:00') });
  assert.equal(r.reset, true);
  assert.equal(r.reason, 'never-reset');
});

check('同一天已重置过 → 不再重置（幂等）', () => {
  const r = shouldDailyReset({ key: 'private:1', lastResetDay: '2026-11-14', now: at('18:00:00') });
  assert.equal(r.reset, false);
  assert.equal(r.reason, 'already-reset-today');
});

check('过了 5 点、日期变了 → 该重置', () => {
  const r = shouldDailyReset({ key: 'private:1', lastResetDay: '2026-11-13', now: at('05:00:01') });
  assert.equal(r.reset, true);
  assert.equal(r.reason, 'new-day');
});

check('前一天 23:00 与次日 04:59 是同一个逻辑日 → 不重置', () => {
  const day1 = logicalDay(at('23:00:00'), 5);
  const r = shouldDailyReset({ key: 'private:1', lastResetDay: day1, now: new Date('2026-11-15T04:59:00+08:00') });
  assert.equal(r.reset, false, '跨零点但没过 5 点，不该算新一天');
});

check('距离分界点的毫秒数为正且不超过 24 小时', () => {
  for (const t of ['00:10:00', '05:00:00', '12:00:00', '23:59:00']) {
    const ms = msUntilBoundary(at(t), 5);
    assert.ok(ms > 0 && ms <= 24 * 3600 * 1000, `${t} 的剩余时间异常：${ms}`);
  }
});

check('分界小时可配置（改 4 点）', () => {
  assert.equal(logicalDay(at('04:30:00'), 4), '2026-11-14');
  assert.equal(logicalDay(at('03:30:00'), 4), '2026-11-13');
});

// ── token 安全网按类型 ──────────────────────────────────
check('私聊关闭、群聊 60K（按类型配置）', () => {
  const cfg = { socialV2: { sessionRotateTokensByKind: { private: 0, group: 60000 } } };
  assert.equal(resolveRotateThreshold(cfg, 'private:1000000002'), 0, '私聊应关闭');
  assert.equal(resolveRotateThreshold(cfg, 'group:711749263'), 60000, '群聊应 60K');
});
check('没配 byKind 时回落到 sessionRotateTokens', () => {
  assert.equal(resolveRotateThreshold({ socialV2: { sessionRotateTokens: 150000 } }, 'group:1'), 150000);
  assert.equal(resolveRotateThreshold({ socialV2: { sessionRotateTokens: 0 } }, 'private:1'), 0);
  assert.equal(resolveRotateThreshold({}, 'group:1'), 35000, '默认 35000');
});

// ── 空闲退休按类型 ────────────────────────────────────
check('私聊不换、群聊空闲换（按类型配置）', () => {
  const mem = { retireEnabled: true, retireEnabledByKind: { private: false, group: true } };
  assert.equal(resolveRetireEnabled(mem, 'private:1'), false, '私聊应关闭');
  assert.equal(resolveRetireEnabled(mem, 'group:1'), true, '群聊应开启');
});
check('没配 byKind 时回落 retireEnabled', () => {
  assert.equal(resolveRetireEnabled({ retireEnabled: false }, 'group:1'), false);
  assert.equal(resolveRetireEnabled({ retireEnabled: true }, 'private:1'), true);
  assert.equal(resolveRetireEnabled({}, 'group:1'), true, '缺省视为开');
});

console.log('===== 会话每日重置 =====');
for (const [i, n] of rows) console.log(`${i} ${n}`);
console.log(`===== ${pass}/${rows.length} 通过 =====`);
if (pass !== rows.length) process.exitCode = 1;