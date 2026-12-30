// run-public-tests.mjs — 公开版离线测试入口（不访问网络、不连接任何运行中服务）
// 仅运行在当前公开副本中可独立通过、且不依赖私有身份设定的用例。
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tests = [
  'test-daily-budget.mjs',
  'test-embeddings.mjs',
  'test-image-gate.mjs',
  'test-memory-decay.mjs',
  'test-memory-due.mjs',
  'test-memory-time.mjs',
  'test-memory-provenance.mjs',
  'test-memory-state.mjs',
  'test-wake-context.mjs',
  'test-model-chain.mjs',
  'test-model-choice.mjs',
  'test-send-dedupe.mjs',
  'test-session-reset.mjs',
  'test-wake-rules.mjs',
  'test-wake-flood.mjs',
  'test-relations-bump.mjs',
  'test-v2-wait.mjs',
  'test-hardening.mjs',
  'test-tts-warmup-wait.mjs',
  'test-diary-wake-schedule.mjs',
  // 2026-12-28: contracts, room state/frame tone, time and backup window.
  'test-conversation-contract.mjs',
  'test-recall-contract.mjs',
  'test-role-card.mjs',
  'test-qq-model-view.mjs',
  'test-room-frame.mjs',
  'test-room-state-contract.mjs',
  'test-time-awareness.mjs',
  'test-backup-window.mjs',
  'test-tool-restrict-guard.mjs',
  // 2026-12-28: first-run onboarding and memory transfer.
  'test-setup-onboarding.mjs',
  'test-setup-http.mjs',
  // 2026-12-31: in-panel installer / updater.
  'test-install-core.mjs'
];
let failed = 0;
for (const t of tests) {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', t)], { cwd: root, encoding: 'utf8' });
  const tail = ((r.stdout || '') + (r.stderr || '')).trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || '';
  console.log((r.status === 0 ? 'PASS ' : 'FAIL ') + t + '  ' + tail.slice(0, 110));
  if (r.status !== 0) failed++;
}
console.log(`\n${tests.length - failed}/${tests.length} 通过`);
process.exit(failed ? 1 : 0);