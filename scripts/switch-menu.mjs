// 交互菜单（给 开关.bat 双击用）。一次只做一件事，做完退出，不做循环。
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const actions = [
  ['1', 'pause', '全部暂停（不唤醒、不发送）'],
  ['2', 'resume', '恢复'],
  ['3', 'quiet', '群里闭嘴（只回私聊）'],
  ['4', 'wake', '群恢复正常'],
  ['5', 'proactive-off', '关掉「主动找你」'],
  ['6', 'proactive-on', '打开「主动找你」'],
  ['7', 'status', '看当前状态']
];

function run(action) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'switches.mjs'), action], { stdio: 'inherit' });
  process.exitCode = r.status ?? 1;
}

const arg = process.argv[2];
if (arg) { run(arg); } else {
  console.log('========== 鲲仔开关 ==========');
  for (const [k, , label] of actions) console.log(` ${k}. ${label}`);
  console.log('==============================');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.question('输入数字然后回车: ', (answer) => {
    rl.close();
    const hit = actions.find(([k]) => k === String(answer).trim());
    if (!hit) { console.log('没选到有效数字。'); process.exitCode = 2; return; }
    run(hit[1]);
  });
}
