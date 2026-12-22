// 元测试：验证脚本自己不许腐烂。
//
// 起因（2026-11-12 全套检查）：`verify-dsh-021-adaptation.mjs` 一口气错了 5 处——
//   写死早已废弃的端口 3080（DSH 现在是 61590）、读了一个根本不存在的导出名、
//   把只读白名单误判成安全漏洞、断言"MCP 恰好 3 个"（其实早就是 7 个）、
//   真跑测试用了个 key 已失效的 provider。它们不进军 audit，所以烂了很久没人知道。
//
// 这里只做**静态**断言（不连网、不启服务），专门盯住"会随环境漂移"的写法：
//   ① 端口不得写死：verify-*/probe-* 必须能从 env / config.json 解析出 DSH 地址；
//   ② 守卫的导出名必须存在（改了名字要同步改脚本，别读到 undefined 还继续跑）；
//   ③ 验证脚本不得写死 provider（provider 是部署细节，写死迟早对不上）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'scripts');

let pass = 0;
const cases = [];
function check(name, fn) {
  try { fn(); pass += 1; cases.push(['✔', name]); } catch (e) { cases.push(['✘', name + ' —— ' + (e?.message ?? e)]); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

const targets = fs.readdirSync(DIR)
  .filter((f) => /^(verify|probe)-.*\.mjs$/.test(f))
  .sort();

/** 只看可执行代码：注释里会写「以前写死过 3080 / deepseek-official」做说明，别误判。 */
function codeOf(f) {
  return fs.readFileSync(path.join(DIR, f), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/).map((l) => l.replace(/\/\/.*$/, '')).join('\n');
}
/** 真的会连 DSH 的脚本：光扫文件的 probe 不需要 baseUrl，别拿同一条标准卡它。 */
function talksToDsh(code) {
  return /NodeApiClient|discoverDshSessionCookie|new WebSocket\(|127\.0\.0\.1/.test(code);
}

check('至少扫到 3 个 verify/probe 脚本', () => assert(targets.length >= 3, `只扫到 ${targets.length} 个`));

// ① 端口不得写死成默认值（只约束真的连 DSH 的脚本）
for (const f of targets) {
  const code = codeOf(f);
  if (!talksToDsh(code)) continue;
  check(`${f}：DSH 地址不写死（读 env 或 config.json）`, () => {
    const hardcoded = /(?:\|\||\?\?|=\s*)\s*'http:\/\/127\.0\.0\.1:3080'\s*;?/.test(code)
      && !code.includes('config.json');
    assert(!hardcoded, '把 3080 当默认值且没读 config.json');
    assert(/config\.json|DSH_BASE_URL/.test(code), '既没读 config.json 也没读 DSH_BASE_URL');
  });
}

// ② 守卫的导出名必须存在（脚本引用什么，模块就得导出什么）
const guardPath = path.join(ROOT, 'plugins', 'qq-agent-presets', 'qq-tool-restrict.mjs');
const guardMod = await import(pathToFileURL(guardPath).href);
check('守卫导出：脚本用到的那几个名字都在', () => {
  for (const name of ['RESTRICTED_TOOL_NAMES', 'OPTIONAL_RESTRICTED_TOOL_NAMES', 'READONLY_AGENT_TOOLS']) {
    assert(Array.isArray(guardMod[name]), `守卫缺少导出 ${name}`);
  }
});
check('守卫导出：旧的 OPTIONAL_BUNDLE_TOOL_NAMES 不再被脚本引用', () => {
  const offenders = targets.filter((f) => codeOf(f).includes('OPTIONAL_BUNDLE_TOOL_NAMES'));
  assert(offenders.length === 0, offenders.join(', '));
});

// ③ 验证脚本不得写死 provider
for (const f of targets.filter((x) => x.startsWith('verify-'))) {
  const src = codeOf(f);
  check(`${f}：不写死 provider`, () => {
    const m = src.match(/provider:\s*'([a-z0-9-]+)'/g);
    assert(!m, '写死了 provider：' + (m || []).join(', '));
  });
}

// ④ 数据/记忆/唤醒这些「纯逻辑」模块必须能被单独 import（不许反过来依赖桥接主循环）
check('纯逻辑模块可独立 import（无副作用启动）', async () => {
  for (const rel of ['src/wake-rules.js', 'src/relations.js']) {
    await import(pathToFileURL(path.join(ROOT, rel)).href);
  }
});

for (const [mark, name] of cases) console.log(mark, name);
const failed = cases.filter((c) => c[0] === '✘').length;
console.log(`\n${pass}/${cases.length} 通过`);
if (failed) process.exitCode = 1;