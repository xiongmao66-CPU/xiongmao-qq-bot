// 日记独立调度（2026-12-26）：日记时间与自由时间分开独立计算。
// 纯函数用例 + 临时 bridgeHarness 里的真实 maybeDiaryWake 集成用例（不碰生产数据、不发 QQ）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bridgeHarness } from './audit-bridge-harness.mjs';
import {
  DIARY_WAKE_PROMPT, PROACTIVE_WAKE_SHARED_COOLDOWN_MS,
  diaryLogicalDay, diaryTimeSlot, diarySlotTarget, diaryWakeMessage,
  planDiaryWake, recordDiaryWake
} from '../src/diary-wake-schedule.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const DAY = '2026-12-26';
const at = (h, m = 0, day = 26, month = 11) => new Date(2026, month, day, h, m, 0, 0);
const cfg5 = { diary: { maxPerDay: 5, wake: { enabled: true, minGapMinutes: 120, activityQuietMinutes: 15 } } };
const base = (over = {}) => ({ now: at(10), cfg: cfg5, rec: null, sessionReady: true, busy: false, lastChatAt: 0, unreadCount: 0, lastProactiveAt: 0, ...over });
let tests = 0, failed = 0;
async function test(name, fn) {
  tests++;
  try { await fn(); console.log('PASS', name); }
  catch (e) { failed++; console.error('FAIL', name, '—', e?.stack ?? e); }
}

await test('时段目标：早1 / 中2 / 晚5；逻辑日从 05:00 起算', () => {
  assert.equal(diaryLogicalDay(at(8)), DAY);
  assert.equal(diaryLogicalDay(at(0, 30, 27)), DAY, '凌晨算前一晚');
  assert.equal(diaryLogicalDay(at(4, 59, 27)), DAY);
  assert.equal(diaryLogicalDay(at(5, 0, 27)), '2026-12-27');
  assert.equal(diaryTimeSlot(at(8)), '早');
  assert.equal(diaryTimeSlot(at(12)), '中');
  assert.equal(diaryTimeSlot(at(18)), '晚');
  assert.equal(diarySlotTarget(at(8), 5), 1);
  assert.equal(diarySlotTarget(at(12), 5), 2);
  assert.equal(diarySlotTarget(at(18), 5), 5);
  assert.equal(diarySlotTarget(at(8), 3), 1);
  assert.equal(diarySlotTarget(at(12), 3), 2);
  assert.equal(diarySlotTarget(at(18), 3), 3);
  assert.equal(diarySlotTarget(at(8), 1), 1, 'perDay 至少为 1');
});

await test('日记提示独立命名且不出现自由时间', () => {
  assert.match(DIARY_WAKE_PROMPT, /^【日记时间】/);
  assert.doesNotMatch(DIARY_WAKE_PROMPT, /自由时间/);
  const msg = diaryWakeMessage();
  assert.match(msg, /^【日记时间】/);
  assert.match(msg, /跳过这次日记时间/);
  assert.doesNotMatch(msg, /自由时间/);
});

await test('免打扰 01:00-07:59；08:00 起允许', () => {
  for (const h of [1, 4, 5, 7]) {
    const p = planDiaryWake(base({ now: at(h, 30) }));
    assert.equal(p.wake, false);
    assert.equal(p.reason, 'quiet-hours', 'hour=' + h);
  }
  assert.equal(planDiaryWake(base({ now: at(0, 30) })).wake, true, '00:30 仍属前一晚的晚段');
  assert.equal(planDiaryWake(base({ now: at(8) })).wake, true);
});

await test('早段最多1次，中段累计到2，晚段累计到5，不占自由时间额度', () => {
  let p = planDiaryWake(base({ rec: { day: DAY, count: 0, lastAt: 0 } }));
  assert.equal(p.wake, true); assert.equal(p.target, 1); assert.equal(p.perDay, 5);
  let rec = recordDiaryWake(null, at(8), p);
  assert.equal(rec.count, 1);
  p = planDiaryWake(base({ now: at(10), rec }));
  assert.equal(p.reason, 'quota', '早段第二次不发');
  p = planDiaryWake(base({ now: at(12), rec }));
  assert.equal(p.wake, true, '12点进入中段可写第二次'); assert.equal(p.target, 2);
  rec = recordDiaryWake(rec, at(12), p); assert.equal(rec.count, 2);
  p = planDiaryWake(base({ now: at(13), rec })); assert.equal(p.reason, 'quota');
  p = planDiaryWake(base({ now: at(18), rec }));
  assert.equal(p.wake, true, '18点进入晚段可补到5'); assert.equal(p.target, 5);
  for (let i = 0; i < 3; i++) { rec = recordDiaryWake(rec, at(18 + i * 2), p); p = planDiaryWake(base({ now: at(18 + i * 2), rec })); }
  assert.equal(rec.count, 5);
  p = planDiaryWake(base({ now: at(23), rec })); assert.equal(p.reason, 'quota', '满5次不再唤醒');
});

await test('次日重置记录并可重新获得早段配额', () => {
  const old = { day: DAY, count: 5, lastAt: at(22).getTime(), slots: { 早: true, 中: true, 晚: true }, slotCounts: { 早: 1, 中: 1, 晚: 3 } };
  const p = planDiaryWake(base({ now: at(8, 0, 27), rec: old }));
  assert.equal(p.wake, true); assert.equal(p.day, '2026-12-27'); assert.equal(p.target, 1);
  const rec = recordDiaryWake(old, at(8, 0, 27), p);
  assert.equal(rec.day, '2026-12-27'); assert.equal(rec.count, 1); assert.deepEqual(rec.slotCounts, { 早: 1, 中: 0, 晚: 0 });
  assert.equal(rec.slots.中, undefined);
});

await test('间隔默认120分钟；配短间隔生效；无 lastAt 不挡首次', () => {
  const rec = { day: DAY, count: 1, lastAt: at(11, 0).getTime() };
  const p1 = planDiaryWake(base({ now: at(12, 30), rec }));
  assert.equal(p1.reason, 'gap');
  assert.equal(p1.nextAt, at(13, 0).getTime());
  assert.equal(planDiaryWake(base({ now: at(13, 0), rec })).wake, true);
  const cfgShort = { diary: { maxPerDay: 5, wake: { enabled: true, minGapMinutes: 30, activityQuietMinutes: 15 } } };
  const recOpen = { day: DAY, count: 0, lastAt: at(11, 0).getTime() }; // 早段尚有配额，单测间隔
  assert.equal(planDiaryWake(base({ now: at(11, 40), rec: recOpen, cfg: cfgShort })).wake, true);
  assert.equal(planDiaryWake(base({ now: at(11, 20), rec: recOpen, cfg: cfgShort })).reason, 'gap');
  assert.equal(planDiaryWake(base({ now: at(8), rec: { day: DAY, count: 0, lastAt: 0 } })).wake, true);
});

await test('不忙/未读/刚聊完/会话未就绪均不发，且这些跳过不耗配额', () => {
  assert.equal(planDiaryWake(base({ sessionReady: false })).reason, 'session-missing');
  assert.equal(planDiaryWake(base({ busy: true })).reason, 'busy');
  assert.equal(planDiaryWake(base({ unreadCount: 1 })).reason, 'unread');
  assert.equal(planDiaryWake(base({ unreadCount: [1, 2] })).reason, 'unread');
  const now = at(10);
  assert.equal(planDiaryWake(base({ now, lastChatAt: now.getTime() - 14 * 60000 })).reason, 'active-chat');
  assert.equal(planDiaryWake(base({ now, lastChatAt: now.getTime() - 15 * 60000 })).wake, true, '满15分钟可发');
  assert.equal(planDiaryWake(base({ now, lastChatAt: now.getTime() - 4 * 60000, cfg: { diary: { maxPerDay: 5, wake: { activityQuietMinutes: 3 } } } })).wake, true);
});

await test('禁用与共享防撞冷却（仅冷却，不共享配额计数）', () => {
  const disabled = { diary: { maxPerDay: 5, wake: { enabled: false } } };
  assert.equal(planDiaryWake(base({ cfg: disabled })).reason, 'disabled');
  const now = at(10);
  assert.equal(planDiaryWake(base({ now, lastProactiveAt: now.getTime() - 30000 })).reason, 'shared-recent');
  assert.equal(planDiaryWake(base({ now, lastProactiveAt: now.getTime() - PROACTIVE_WAKE_SHARED_COOLDOWN_MS })).wake, true);
  // 只有 lastProactiveAt 被挡；rec 仍为 0，下一次不被写进状态
  let rec = null;
  assert.equal(planDiaryWake(base({ now, lastProactiveAt: now.getTime() - 1000 })).wake, false);
  assert.equal(rec, null);
});

await test('recordDiaryWake 推进独立计数、槽位与时间；失败不发时不应调用', () => {
  const p1 = planDiaryWake(base({ now: at(8) }));
  let rec = recordDiaryWake(null, at(8), p1);
  assert.equal(rec.day, DAY); assert.equal(rec.count, 1); assert.equal(rec.lastAt, at(8).getTime());
  assert.deepEqual(rec.slotCounts, { 早: 1, 中: 0, 晚: 0 });
  const p2 = planDiaryWake(base({ now: at(12), rec }));
  rec = recordDiaryWake(rec, at(12), p2);
  assert.equal(rec.count, 2); assert.deepEqual(rec.slotCounts, { 早: 1, 中: 1, 晚: 0 });
  assert.equal(rec.slotCounts.晚, 0);
});

await test('bridgeHarness：静默群聊他人新消息不阻断日记；机器人在群里刚发言才阻断', async () => {
  const KEY = 'private:123', GKEY = 'group:456';
  const setup = async () => {
    const h = await bridgeHarness({
      config: { ownerQQ: 123, diary: { maxPerDay: 5, wake: { enabled: true, minGapMinutes: 120, activityQuietMinutes: 15 } } },
      files: { 'state/console-token': 'fixture-console-token' },
    });
    h.state.sessions[KEY] = 'session-1'; h.state.sessions[GKEY] = 'session-g';
    const st = h.getSocialV2State(KEY); st.lastIncomingAt = at(10).getTime() - 30 * 60000; st.lastAiReplyAt = 0; st.unread = [];
    const gs = h.getSocialV2State(GKEY); gs.lastIncomingAt = at(10).getTime() - 60000; gs.lastAiReplyAt = 0; gs.unread = [];
    return { h, gs };
  };
  const a = await setup();
  try {
    await a.h.maybeDiaryWake(at(10));
    assert.equal(fs.existsSync(a.h.DIARY_WAKE_FILE), true, '静默群他人闲聊不得把日记饿死');
    const c = a.h.calls.http.filter((x) => x.url.endsWith('/api/console/notify-ai'));
    assert.equal(c.length, 1);
  } finally { await a.h.close(); }
  const b = await setup();
  try {
    b.gs.lastAiReplyAt = at(10).getTime() - 5 * 60000; // 机器人自己在群里刚发过言
    await b.h.maybeDiaryWake(at(10));
    assert.equal(fs.existsSync(b.h.DIARY_WAKE_FILE), false, '机器人活跃刚发言要防打扰');
    assert.equal(b.h.calls.http.filter((x) => x.url.endsWith('/api/console/notify-ai')).length, 0);
  } finally { await b.h.close(); }
});

await test('静态接线：桥接导入调度、timer 调用、自由时间池只剩5主题且无日记', () => {
  const bridgePath = path.join(root, 'src', 'bridge.js');
  const src = fs.readFileSync(bridgePath, 'utf8');
  assert.match(src, /from '\.\/diary-wake-schedule\.js'/, '必须导入独立调度模块');
  assert.match(src, /setInterval\(\(\) => \{ void maybeBiliInboxWake\(\); void maybeFreePlayWake\(\); void maybeDiaryWake\(\);/, '定时器调用独立日记调度');
  assert.match(src, /async function maybeDiaryWake\(/, '必须有 maybeDiaryWake');
  assert.match(src, /path\.join\(ROOT, 'state', 'diary-wake\.json'\)/, '独立状态文件');
  const start = src.indexOf('const ACTIVITIES = [');
  const end = src.indexOf('];', start);
  assert.ok(start > 0 && end > start);
  const block = src.slice(start, end);
  assert.doesNotMatch(block, /日记/, '自由时间主题池不得再含日记');
  const names = [...block.matchAll(/\['([^']+)',\s*\d+,/g)].map((m) => m[1]);
  assert.deepEqual(names, ['图库', '手机', 'B站', '星露谷', '空间'], '自由时间保留其余5主题');
  // 公开副本不跟踪 config.json（被 .gitignore 排除），模板配置以受跟踪的 config.example.json 为准
  const example = JSON.parse(fs.readFileSync(path.join(root, 'config.example.json'), 'utf8').replace(/^\uFEFF/, ''));
  assert.equal(example.diary.maxPerDay, 5, '日记每天5次写入上限不能降');
  assert.equal(example.diary.wake.enabled, true);
  assert.equal(example.socialV2.freePlay.perDay, 3, '自由时间每天3次配额不变');
});

await test('bridgeHarness：真实 maybeDiaryWake 成功写独立状态且不写 freeplay', async () => {
  const h = await bridgeHarness({
    config: { ownerQQ: 123, diary: { maxPerDay: 5, wake: { enabled: true, minGapMinutes: 120, activityQuietMinutes: 15 } } },
    files: { 'state/console-token': 'fixture-console-token' },
  });
  try {
    const KEY = 'private:123';
    h.state.sessions[KEY] = 'session-1';
    h.getSocialV2State(KEY);
    const now = at(10, 0);
    await h.maybeDiaryWake(now);
    const calls = h.calls.http.filter((x) => x.url.endsWith('/api/console/notify-ai'));
    assert.equal(calls.length, 1, '应发一次 notify-ai');
    assert.equal(calls[0].body.key, KEY);
    assert.match(calls[0].body.message, /^【日记时间】/);
    assert.doesNotMatch(calls[0].body.message, /自由时间/);
    const rec = JSON.parse(fs.readFileSync(h.DIARY_WAKE_FILE, 'utf8'));
    assert.equal(rec.day, DAY); assert.equal(rec.count, 1); assert.equal(rec.lastAt, now.getTime());
    assert.equal(fs.existsSync(h.FREEPLAY_FILE), false, '日记唤醒不得写 freeplay 状态');
  } finally { await h.close(); }
});

await test('bridgeHarness：notify-ai 失败不扣次数、不写 diary-wake', async () => {
  let calls = 0;
  const h = await bridgeHarness({
    config: { ownerQQ: 123, diary: { maxPerDay: 5, wake: { enabled: true, minGapMinutes: 120, activityQuietMinutes: 15 } } },
    files: { 'state/console-token': 'fixture-console-token' },
    globals: { fetch: async (url) => { if (String(url).endsWith('/api/console/notify-ai')) calls++; return { ok: false, status: 503, json: async () => ({ ok: false, error: 'fixture-down' }) }; } },
  });
  try {
    const KEY = 'private:123';
    h.state.sessions[KEY] = 'session-1';
    h.getSocialV2State(KEY);
    await h.maybeDiaryWake(at(10));
    assert.equal(calls, 1);
    assert.equal(fs.existsSync(h.DIARY_WAKE_FILE), false, '失败不得写独立记录');
  } finally { await h.close(); }
});

console.log('\n' + tests + ' tests, ' + failed + ' failed');
if (failed) process.exit(1);
