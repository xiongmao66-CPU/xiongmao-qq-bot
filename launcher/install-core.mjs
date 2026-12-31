// 程序安装 / 修复 / 更新（面板内置，和 installer/ 的 exe 走同一套思路）。
// 纯逻辑不依赖第三方包：环境检测、发布包选择、把发布源码安全地覆盖到安装目录。
// 保护现有用户数据：config.json / data / state / roles / audio / node_modules 等一律不覆盖。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const REPO = 'xiongmao66-CPU/xiongmao-qq-bot';
export const RELEASE_API = 'https://api.github.com/repos/' + REPO + '/releases/latest';
export const RELEASES_PAGE = 'https://github.com/' + REPO + '/releases/latest';
export const SOURCE_ASSET = 'xiongmao-qq-bot-source.zip';
export const CHECKSUM_ASSET = 'SHA256SUMS.txt';
export const MIN_NODE_MAJOR = 22;
export const MIN_NODE_MINOR = 13;

// 安装 / 更新时绝不覆盖的路径（相对安装根目录，/ 分隔）。
export const PROTECTED_PREFIXES = [
  'node_modules', '.git', '.github', 'data', 'state', 'roles', 'audio',
  'launcher/.panel-token', 'launcher/.snowluma-auth.json', 'launcher/.room-auth.json',
  'launcher/panel.config.json', 'launcher/.panel-boot.log', 'launcher/tts-model.json',
  'launcher/tts-warmup.json', 'launcher/.webview2', 'launcher/.panel-serve.log',
  'launcher/.awake.json', 'launcher/.awake-guard.status', 'launcher/.cleanup-last.json',
  'installer/bin', 'installer/obj', 'local-embed/models', 'local-embed/node_modules',
  'skills/xiongmao-tbgjx/insult-quotes.json', 'skills/xiongmao-tbgjx/insult-rounds.json',
];
export const PROTECTED_FILES = ['config.json', 'scripts/privacy-rules.json', 'package-lock.json'];

export function parseNodeVersion(v) {
  const m = /^v?(\d+)\.(\d+)/.exec(String(v || ''));
  return m ? { major: Number(m[1]), minor: Number(m[2]) } : null;
}

export function checkNodeVersion(version) {
  const p = parseNodeVersion(version);
  if (!p) return { ok: false, version: String(version || ''), required: '>=22.13.0', detail: '无法识别 Node 版本' };
  const ok = p.major > MIN_NODE_MAJOR || (p.major === MIN_NODE_MAJOR && p.minor >= MIN_NODE_MINOR);
  return { ok, version: String(version), required: '>=22.13.0', detail: ok ? '当前 Node 满足要求' : '需要 Node.js >= 22.13.0' };
}

function pickAsset(release, name) {
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const hit = assets.find((a) => a && a.name === name);
  if (!hit) return null;
  return { name: hit.name, url: String(hit.browser_download_url || hit.url || ''), size: Number(hit.size) || 0 };
}

/** 从 GitHub Release 的 assets 里挑出源码包。 */
export function pickSourceAsset(release) { return pickAsset(release, SOURCE_ASSET); }

export function pickChecksumAsset(release) { return pickAsset(release, CHECKSUM_ASSET); }

/** 比较两个版本号（忽略前缀 v 与 -rc 等后缀），返回 -1/0/1。 */
export function compareVersions(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split(/[.\-+]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split(/[.\-+]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/** latest 是否比 current 新（面板显示「有更新」用）。 */
export function isNewerVersion(latest, current) {
  if (!String(latest || '').trim() || !String(current || '').trim()) return false;
  return compareVersions(latest, current) > 0;
}

export function releaseSummary(release) {
  return {
    tag: String(release?.tag_name || ''), name: String(release?.name || ''),
    publishedAt: String(release?.published_at || ''), htmlUrl: String(release?.html_url || ''),
    asset: pickSourceAsset(release), checksums: pickChecksumAsset(release),
  };
}

export async function fetchLatestRelease({ fetchImpl = fetch, timeoutMs = 12000 } = {}) {
  const r = await fetchImpl(RELEASE_API, {
    headers: { 'user-agent': 'xiongmao-qq-bot-panel', accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error('GitHub API HTTP ' + r.status);
  return releaseSummary(await r.json());
}

/** 相对路径是否属于受保护的用户数据（安装/更新时跳过）。 */
export function isProtected(rel) {
  const s = String(rel || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!s) return true;
  for (const f of PROTECTED_FILES) if (s === f) return true;
  for (const p of PROTECTED_PREFIXES) if (s === p || s.startsWith(p + '/')) return true;
  return false;
}

/** 递归列出目录下所有文件（相对路径，/ 分隔）。 */
export function listFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      const r = rel ? rel + '/' + ent.name : ent.name;
      if (ent.isDirectory()) walk(full, r);
      else if (ent.isFile()) out.push(r);
    }
  };
  walk(root, '');
  return out;
}

/** 把发布源码目录覆盖到安装目录：只写非受保护文件，返回写入/跳过数量。 */
export function installFromDir(srcRoot, targetDir, { log = () => {} } = {}) {
  const files = listFiles(srcRoot);
  let copied = 0, skipped = 0;
  for (const rel of files) {
    if (isProtected(rel)) { skipped++; continue; }
    const from = path.join(srcRoot, ...rel.split('/'));
    const to = path.join(targetDir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    copied++;
  }
  log('已写入 ' + copied + ' 个文件，跳过 ' + skipped + ' 个受保护文件');
  return { copied, skipped, total: files.length };
}

/** 解压 zip（Windows 10+ 自带 bsdtar 支持 zip；没有 tar 时退回 PowerShell Expand-Archive），返回解压后的顶层源码目录。 */
export function extractZip(zipFile, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  let done = false;
  try {
    execFileSync('tar', ['-xf', zipFile, '-C', destDir], { windowsHide: true, timeout: 180000 });
    done = true;
  } catch {}
  if (!done) {
    const ps = `Expand-Archive -LiteralPath '${zipFile.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`;
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 180000 });
  }
  const ents = fs.readdirSync(destDir);
  if (ents.length === 1 && fs.statSync(path.join(destDir, ents[0])).isDirectory()) return path.join(destDir, ents[0]);
  return destDir;
}

/** 下载文件到指定路径（流式写盘）。 */
export async function downloadFile(url, file, { fetchImpl = fetch, timeoutMs = 180000 } = {}) {
  const r = await fetchImpl(url, {
    headers: { 'user-agent': 'xiongmao-qq-bot-panel' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error('下载失败：HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(file, buf);
  return buf.length;
}

export function sha256File(file) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(file));
  return h.digest('hex');
}

/** 解析 SHA256SUMS.txt（`<hash>  <name>` 每行一条）。 */
export function parseChecksums(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line.trim());
    if (m) out[m[2]] = m[1].toLowerCase();
  }
  return out;
}

/** 在安装目录执行 npm install。 */
export function runNpmInstall(targetDir, { timeoutMs = 900000, npm = process.platform === 'win32' ? 'npm.cmd' : 'npm' } = {}) {
  try {
    const out = execFileSync(npm, ['install', '--no-audit', '--no-fund'], {
      cwd: targetDir, windowsHide: true, timeout: timeoutMs, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, output: String(out || '').trim() };
  } catch (e) {
    // Node 20+ 在 Windows 上直接 spawn .cmd 会报 EINVAL：改用 node 跑 npm-cli.js 再试一次。
    const m = /^(EINVAL|ENOENT)/.test(String(e?.code || ''));
    if (m) {
      try {
        const cli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
        if (fs.existsSync(cli)) {
          const out = execFileSync(process.execPath, [cli, 'install', '--no-audit', '--no-fund'], {
            cwd: targetDir, windowsHide: true, timeout: timeoutMs, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
          });
          return { ok: true, output: String(out || '').trim() };
        }
      } catch (e2) {
        return { ok: false, output: String((e2?.stdout || '') + '\n' + (e2?.stderr || e2?.message || '')).trim().slice(-4000) };
      }
    }
    return { ok: false, output: String((e?.stdout || '') + '\n' + (e?.stderr || e?.message || '')).trim().slice(-4000) };
  }
}


/** 检测并补齐 local-embed 依赖（向量服务是记忆召回的一部分；fresh clone 里没有 local-embed/node_modules）。 */
export function ensureLocalEmbedDeps(bridgeRoot, { log = () => {}, npmInstall = runNpmInstall } = {}) {
  const dir = path.join(bridgeRoot, 'local-embed');
  const dep = path.join(dir, 'node_modules', '@huggingface', 'transformers', 'package.json');
  if (fs.existsSync(dep)) return { ok: true, installed: false };
  if (!fs.existsSync(path.join(dir, 'package.json'))) return { ok: false, installed: false, error: '找不到 local-embed/package.json' };
  log('向量服务依赖缺失，运行 npm install（local-embed）…');
  const r = npmInstall(dir, { timeoutMs: 600000 });
  if (!r.ok) return { ok: false, installed: false, error: r.output };
  return { ok: fs.existsSync(dep), installed: true };
}
export function readProjectVersion(projectRoot) {
  try { return String(JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')).version || ''); } catch { return ''; }
}

/** 面板「一键安装 / 修复」：下载最新源码包 → 校验 → 解压 → 覆盖（跳过受保护文件）→ npm install。 */
export async function installLatest({ projectRoot, log = () => {}, fetchImpl = fetch, onProgress = () => {}, skipNpm = false } = {}) {
  const step = (msg) => { log(msg); onProgress(msg); };
  step('读取最新发布信息…');
  const rel = await fetchLatestRelease({ fetchImpl });
  if (!rel.asset) throw new Error('最新发布里没有源码包 ' + SOURCE_ASSET);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiongmao-install-'));
  const zip = path.join(tmp, SOURCE_ASSET);
  try {
    step('下载源码包 ' + rel.tag + '…');
    await downloadFile(rel.asset.url, zip, { fetchImpl });
    if (rel.checksums) {
      step('校验文件完整性…');
      const sumsText = await (await fetchImpl(rel.checksums.url, {
        headers: { 'user-agent': 'xiongmao-qq-bot-panel' }, signal: AbortSignal.timeout(30000),
      })).text();
      const want = parseChecksums(sumsText)[SOURCE_ASSET];
      if (!want) throw new Error('校验文件里没有 ' + SOURCE_ASSET + ' 的记录');
      const got = sha256File(zip);
      if (got !== want) throw new Error('源码包校验失败（sha256 不匹配）');
      step('校验通过');
    }
    step('解压…');
    const srcRoot = extractZip(zip, path.join(tmp, 'src'));
    step('写入安装目录（保留配置与记忆）…');
    const res = installFromDir(srcRoot, projectRoot, { log });
    if (!fs.existsSync(path.join(projectRoot, 'config.json')) && fs.existsSync(path.join(projectRoot, 'config.example.json')))
      fs.copyFileSync(path.join(projectRoot, 'config.example.json'), path.join(projectRoot, 'config.json'));
    if (!skipNpm) {
      step('运行 npm install（可能需要几分钟）…');
      const npm = runNpmInstall(projectRoot);
      if (!npm.ok) throw new Error('npm install 失败：' + npm.output);
      step('依赖安装完成');
    }
    return { ok: true, tag: rel.tag, ...res };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
}
