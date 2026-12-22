// 2026-11-12：给 dsh-whale-widget 打「安静显示」补丁。
// 背景：本机实际用的是阿里云百炼（QW_API_KEY），DeepSeek 的 API key（401）与登录 grant（40003）
// 都已失效，挂件左下角就常年糊一段红色「余额查询失败」。这不是挂件坏了，是**没有可查的余额来源**。
// 本补丁让这种“凭据/环境类失败”安静显示「—」，详细原因仍打到控制台，方便以后真配了 key 再恢复。
// 幂等：已打过就跳过。回滚：用同目录 whale-widget.js.bak-20261112 覆盖。
import fs from 'node:fs';
import { profilePath as _profilePath } from './lib/dsh-profile.mjs';

const p = _profilePath('node_modules', 'dsh-whale-widget', 'assets', 'whale-widget.js');
let s = fs.readFileSync(p, 'utf8');
let n = 0;

const a1 = "        state.status = 'error'\n        state.message = (data && data.error) ? String(data.error) : '获取失败'";
const b1 = "        state.status = 'error'\n        state.code = (data && data.code) || ''\n        state.message = (data && data.error) ? String(data.error) : '获取失败'";
if (s.includes(a1)) { s = s.replace(a1, b1); n++; }
else if (!s.includes('state.code = (data && data.code)')) console.log('锚点1没匹配');

const a2 = "  if (state.status === 'error') {\n    amount = shown !== null ? fmt(shown, state.currency) : '--'\n    hint = state.message ? state.message.slice(0, 14) : '获取失败 · 点击重试'";
const b2 = [
  "  if (state.status === 'error') {",
  "    // 2026-11-12 本机补丁：BOTH_FAILED / NO_KEY 属于「没有可用的余额来源」（本机走阿里云百炼，",
  "    // DeepSeek 的 key 与登录都已失效），不是故障。这种情况安静显示「—」，详细原因仍打到控制台。",
  "    var _credIssue = /BOTH_FAILED|NO_KEY|invalid|Authentication|未配置|401/.test(String(state.code || '') + ' ' + String(state.message || ''))",
  "    amount = shown !== null ? fmt(shown, state.currency) : (_credIssue ? '—' : '--')",
  "    hint = _credIssue ? '未配置余额来源 · 点击重试' : (state.message ? state.message.slice(0, 14) : '获取失败 · 点击重试')",
].join('\n');
if (s.includes(a2)) { s = s.replace(a2, b2); n++; }
else if (!s.includes("_credIssue")) console.log('锚点2没匹配');

if (n > 0) { fs.writeFileSync(p, s); }
console.log('补丁生效处数:', n, n === 0 ? '(已是打过补丁的状态)' : '');