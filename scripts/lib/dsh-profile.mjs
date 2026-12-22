// 2026-11-17：DSH profile 路径的唯一来源（替代散落各处的 'profiles/web' 硬编码）。
//
// 优先级：
//   1. DSH_PROFILE 环境变量（临时切换/测试用）
//   2. config.json 的 dsh.profile（机器人真正跑在哪个环境，唯一真相）
//   3. 'kl'（2026-11-17 起机器人环境是 kl；旧的 'web' 兜底已经删掉，
//      否则任何"忘了设变量"的脚本都会去读旧环境，正是漏迁的来源）
//
// DSH_HOME 决定家目录（默认 ~/.dsh）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** DSH 家目录。
 *
 * 顺序：DSH_HOME 环境变量 → config.json 的 dsh.home → ~/.dsh。
 * 2026-11-17 家目录搬到 D 之后，桥接/面板脚本不能只靠环境变量（面板先起、
 * 继承的还是旧环境），所以 config.json 里也写一份作为兜底。
 */
export function dshHome() {
  const env = String(process.env.DSH_HOME || '').trim();
  if (env) return path.resolve(env);
  const cfgHome = configuredDshHome();
  if (cfgHome) return cfgHome;
  return path.join(os.homedir(), '.dsh');
}

/** config.json 里声明的家目录（读不到就是空串）。 */
export function configuredDshHome() {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const file = path.join(here, '..', '..', 'config.json');
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const home = String(j?.dsh?.home || '').trim();
    if (home) return path.resolve(home);
  } catch {}
  return '';
}

/** config.json 里声明的 profile（读不到就是空串）。 */
export function configuredProfileName() {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));      // <repo>/scripts/lib
    const file = path.join(here, '..', '..', 'config.json');        // <repo>/config.json
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const name = String(j?.dsh?.profile || '').trim();
    if (name) return name;
  } catch {}
  return '';
}

/** 当前 profile 名。
 *
 * **config.json 优先，环境变量次之**：这条顺序是踩出来的。
 * 如果 env 优先，那么从 web 实例的 shell 里跑任何脚本都会继承 `DSH_PROFILE=web`
 * （DSH 会给子进程注入它），于是体检/审计静默去看旧环境 —— 正是"漏迁"的来源。
 * 想临时看别的 profile：改 config.json 的 dsh.profile，或用 `DSH_PROFILE=x node ...`
 * 之前先把 shell 里的继承值显式覆盖掉。
 */
export function profileName() {
  return configuredProfileName() || String(process.env.DSH_PROFILE || '').trim() || 'kl';
}

/** 当前 profile 目录（绝对路径）。 */
export function profileDir() {
  return path.join(dshHome(), 'profiles', profileName());
}

/** profile 下的某个文件/目录。 */
export function profilePath(...parts) {
  return path.join(profileDir(), ...parts);
}

/** 该 profile 是否已安装（有 package.json 即视为已建）。 */
export function profileExists() {
  try { return fs.existsSync(profilePath('package.json')); } catch { return false; }
}

/**
 * 取「实际生效的 profile 目录」：
 * 当前 profile 不存在时回落到 web，并给出提示（避免体检在空 profile 上全红）。
 * @returns {{dir:string, name:string, fellBack:boolean}}
 */
export function effectiveProfileDir() {
  if (profileExists()) return { dir: profileDir(), name: profileName(), fellBack: false };
  const webDir = path.join(dshHome(), 'profiles', 'web');
  if (fs.existsSync(path.join(webDir, 'package.json'))) {
    return { dir: webDir, name: 'web', fellBack: true };
  }
  return { dir: profileDir(), name: profileName(), fellBack: false };
}

/** 供日志用：一行说明当前指向。 */
export function describeProfile() {
  const e = effectiveProfileDir();
  const env = [];
  if (process.env.DSH_HOME) env.push('DSH_HOME=' + process.env.DSH_HOME);
  if (process.env.DSH_PROFILE) env.push('DSH_PROFILE=' + process.env.DSH_PROFILE);
  return `${e.name} (${e.dir})${e.fellBack ? ' ← 回落（当前 profile 不存在）' : ''}${env.length ? ' [' + env.join(', ') + ']' : ''}`;
}