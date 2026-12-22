// 运维开关（控制台 API 的薄封装）。用法：
//   node scripts/switches.mjs status           # 看当前状态
//   node scripts/switches.mjs pause|resume     # 全部暂停 / 恢复（唤醒与发送都停）
//   node scripts/switches.mjs quiet|wake       # 群里闭嘴(silent) / 正常(active)
//   node scripts/switches.mjs proactive-on|proactive-off   # 主动找你 开/关（只影响"主动开口"，不挡回复）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function loadConfig() {
  let t = fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8');
  if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
  return JSON.parse(t);
}
const cfg = loadConfig();
const port = Number(cfg.consolePort) || 3100;
const base = `http://127.0.0.1:${port}`;
let token = '';
try { token = fs.readFileSync(path.join(ROOT, 'state', 'console-token'), 'utf8').trim(); } catch {}
const headers = { 'content-type': 'application/json', ...(token ? { 'x-console-token': token } : {}) };

async function req(method, p, body) {
  const res = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) throw new Error(`${method} ${p} → HTTP ${res.status} ${text.slice(0, 160)}`);
  return json;
}

async function status(label = '当前状态') {
  const s = await req('GET', '/api/status');
  const roleState = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'state', 'current-role.json'), 'utf8')); } catch { return {}; } })();
  const pro = (() => { try { return loadConfig().socialV2?.proactive?.enabled; } catch { return undefined; } })();
  console.log(`[${label}] 角色 ${s.role}｜roleMode ${roleState.mode ?? s.roleMode}｜暂停 ${s.socialV2Paused ? '是' : '否'}｜主动 ${pro === false ? '关' : '开'}`);
}

const action = String(process.argv[2] ?? 'status').trim();
try {
  switch (action) {
    case 'status': await status(); break;
    case 'pause': await req('POST', '/api/socialV2/activity', { paused: true }); await status('已暂停'); break;
    case 'resume': await req('POST', '/api/socialV2/activity', { paused: false }); await status('已恢复'); break;
    case 'quiet': await req('POST', '/api/role-mode', { mode: 'silent' }); await status('群里已闭嘴'); break;
    case 'wake': await req('POST', '/api/role-mode', { mode: 'active' }); await status('已恢复正常'); break;
    case 'proactive-off': await req('POST', '/api/socialV2/config', { proactive: { enabled: false } }); await status('主动已关'); break;
    case 'proactive-on': await req('POST', '/api/socialV2/config', { proactive: { enabled: true } }); await status('主动已开'); break;
    default:
      console.log('用法：status | pause | resume | quiet | wake | proactive-on | proactive-off');
      process.exitCode = 2;
  }
} catch (e) {
  console.error('失败：' + (e?.message ?? e));
  process.exitCode = 1;
}
