// 首次使用向导与记忆迁移的纯逻辑（不依赖第三方包）。
// 安全约束：只读写白名单配置字段；导入包只允许写入 data/ 下的三个子目录。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

export const MIN_NODE_MAJOR = 22;
export const MIN_NODE_MINOR = 13;
export const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
export const MAX_EXPORT_FILES = 20000;
export const MAX_FILE_BYTES = 16 * 1024 * 1024;
export const MEMORY_DIRS = ['记忆', '日记', '关系'];

function stripBom(text) { return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text; }
function isPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function readJsonObject(file) {
  const raw = stripBom(fs.readFileSync(file, 'utf8'));
  const v = JSON.parse(raw);
  if (!isPlainObject(v)) throw new Error('配置顶层必须是 JSON 对象');
  return v;
}
function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.' + Math.random().toString(36).slice(2) + '.tmp';
  try { fs.writeFileSync(tmp, text, 'utf8'); fs.renameSync(tmp, file); }
  catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; }
}

/** 读取配置（不存在时用示例，不创建文件）。 */
export function loadConfig(projectRoot) {
  const cfgFile = path.join(projectRoot, 'config.json');
  if (fs.existsSync(cfgFile)) return { exists: true, config: readJsonObject(cfgFile) };
  const example = path.join(projectRoot, 'config.example.json');
  return { exists: false, config: fs.existsSync(example) ? readJsonObject(example) : {} };
}

export function checkNode(version = process.versions.node) {
  const m = /^v?(\d+)\.(\d+)/.exec(String(version));
  const major = Number(m?.[1] || 0), minor = Number(m?.[2] || 0);
  const ok = major > MIN_NODE_MAJOR || (major === MIN_NODE_MAJOR && minor >= MIN_NODE_MINOR);
  return { ok, version: String(version), required: '>=22.13.0', detail: ok ? '当前 Node 满足要求' : '需要 Node.js >= 22.13.0' };
}

function hostPort(raw, fallbackPort) {
  try { const u = new URL(raw); return { host: u.hostname || '127.0.0.1', port: Number(u.port) || fallbackPort }; }
  catch { return { host: '127.0.0.1', port: fallbackPort }; }
}

export function tcpProbe(host, port, timeoutMs = 1200) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let done = false;
    const finish = (ok) => { if (done) return; done = true; socket.destroy(); resolve(ok); };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

async function httpProbe(baseUrl, timeoutMs = 2500) {
  if (!baseUrl) return { ok: false, error: '未填写地址' };
  try {
    const r = await fetch(baseUrl, { signal: AbortSignal.timeout(timeoutMs) });
    return { ok: r.status < 500, status: r.status };
  } catch (e) { return { ok: false, error: String(e?.message ?? e) }; }
}

/** 环境检测：回执只含状态，不返回令牌。 */
export async function checkEnvironment(config, { probeTcp = tcpProbe, probeHttp = httpProbe, nodeVersion } = {}) {
  const dsh = config?.dsh || {}, sl = config?.snowluma || {};
  const dshTarget = hostPort(dsh.baseUrl || 'http://127.0.0.1:3080', 3080);
  const slHttp = hostPort(sl.httpUrl || 'http://127.0.0.1:3000', 3000);
  const slWs = hostPort(sl.wsUrl || 'ws://127.0.0.1:3001', 3001);
  const [dshHttp, dshTcp, slHttpRes, slHttpTcp, slWsTcp] = await Promise.all([
    probeHttp(dsh.baseUrl || 'http://127.0.0.1:3080'), probeTcp(dshTarget.host, dshTarget.port),
    probeHttp(sl.httpUrl || 'http://127.0.0.1:3000'), probeTcp(slHttp.host, slHttp.port), probeTcp(slWs.host, slWs.port)
  ]);
  const allow = config?.allow || {};
  const checks = [
    { id: 'node', label: 'Node.js 版本', ok: checkNode(nodeVersion ?? process.versions.node).ok, detail: checkNode(nodeVersion ?? process.versions.node).detail },
    { id: 'config', label: 'config.json 文件', ok: isPlainObject(config) && Object.keys(config).length > 0, detail: isPlainObject(config) ? '可读取' : '无配置' },
    { id: 'dsh', label: 'DSH 服务', ok: !!dshHttp.ok, detail: dshHttp.ok ? ('HTTP ' + dshHttp.status) : ('连不上 ' + (dsh.baseUrl || '') + (dshTcp.ok ? '（端口通但 HTTP 失败）' : '')) },
    { id: 'snowluma-http', label: 'OneBot HTTP', ok: !!slHttpRes.ok, detail: slHttpRes.ok ? ('HTTP ' + slHttpRes.status) : ('连不上 ' + (sl.httpUrl || '') + (slHttpTcp.ok ? '（端口通但 HTTP 失败）' : '')) },
    { id: 'snowluma-ws', label: 'OneBot 正向 WS', ok: !!slWsTcp, detail: slWsTcp ? '端口可连接' : ('连不上 ' + (sl.wsUrl || '')) },
    { id: 'owner', label: '管理员 QQ', ok: !!config?.ownerQQ, detail: config?.ownerQQ ? '已填写' : '未填写，首次向导建议补上' },
    { id: 'whitelist', label: '私聊白名单', ok: Array.isArray(allow.private) && allow.private.length > 0, detail: (Array.isArray(allow.private) ? allow.private.length : 0) + ' 个账号' },
    { id: 'model', label: '模型填写', ok: !!(dsh.provider && dsh.model), detail: dsh.provider && dsh.model ? (dsh.provider + ' / ' + dsh.model) : '未填写 provider/model' },
    { id: 'memory', label: '记忆目录', ok: true, detail: '可导出 / 导入' },
  ];
  return { ok: checks.every(c => c.id === 'owner' || c.id === 'whitelist' ? true : c.ok), ready: checks.filter(c => ['node','config','dsh','snowluma-http','snowluma-ws'].includes(c.id)).every(c => c.ok), checks, node: checkNode(nodeVersion ?? process.versions.node), platform: os.platform(), arch: os.arch() };
}

function normalizeField(fields, key, toStr = false) {
  if (!(key in fields)) return undefined;
  let v = fields[key];
  if (v === undefined) return undefined;
  if (toStr) v = String(v ?? '');
  return v;
}

/** 把向导提交的字段合并进现有配置：保留未知字段，拒绝无效必填项。 */
export function mergeSetupConfig(base, fields) {
  if (!isPlainObject(base)) throw new Error('现有配置不是对象');
  if (!isPlainObject(fields)) throw new Error('提交内容不是对象');
  const cfg = structuredClone(base);
  const errors = [];
  const str = (v) => String(v ?? '').trim();
  const nonnegInt = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 0) throw new Error('不是非负整数'); return n; };
  const qqList = (v, label) => {
    if (v === undefined || v === null || v === '') return [];
    const arr = Array.isArray(v) ? v : String(v).split(/[\s,，]+/);
    return arr.map(x => str(x)).filter(Boolean).map(x => {
      if (!/^\d{5,15}$/.test(x)) { errors.push(label + ' 里的 QQ 号无效：' + x); return x; }
      return x;
    });
  };
  const dsh = { ...(isPlainObject(cfg.dsh) ? cfg.dsh : {}) };
  const dshFields = fields.dsh;
  if (isPlainObject(dshFields)) {
    for (const k of ['baseUrl', 'provider', 'model', 'authToken', 'authHeader', 'authPrefix']) {
      if (k in dshFields) dsh[k] = str(dshFields[k]);
    }
    if (dsh.baseUrl && !/^https?:\/\//i.test(dsh.baseUrl)) errors.push('DSH baseUrl 必须以 http:// 或 https:// 开头');
    if ('allowRemote' in dshFields) dsh.allowRemote = !!dshFields.allowRemote;
  }
  const sl = { ...(isPlainObject(cfg.snowluma) ? cfg.snowluma : {}) };
  const slFields = fields.snowluma;
  if (isPlainObject(slFields)) {
    for (const k of ['httpUrl', 'wsUrl', 'accessToken', 'launcherPath', 'homeDir']) {
      if (k in slFields) sl[k] = str(slFields[k]);
    }
    if (sl.httpUrl && !/^https?:\/\//i.test(sl.httpUrl)) errors.push('OneBot HTTP 地址必须以 http:// 开头');
    if (sl.wsUrl && !/^wss?:\/\//i.test(sl.wsUrl)) errors.push('OneBot WS 地址必须以 ws:// 或 wss:// 开头');
  }
  if ('consolePort' in fields) {
    try { const p = Number(fields.consolePort); if (!Number.isInteger(p) || p < 1024 || p > 65535) throw new Error(); cfg.consolePort = p; }
    catch { errors.push('consolePort 需在 1024-65535 之间'); }
  }
  if ('sessionCwd' in fields) cfg.sessionCwd = str(fields.sessionCwd);
  if ('agentPreset' in fields) cfg.agentPreset = str(fields.agentPreset);
  if ('ownerQQ' in fields) {
    const oq = str(fields.ownerQQ);
    if (oq && !/^\d{5,15}$/.test(oq)) errors.push('管理员 QQ 号格式无效');
    cfg.ownerQQ = oq || null;
  }
  if ('allow' in fields && isPlainObject(fields.allow)) {
    const allow = { ...(isPlainObject(cfg.allow) ? cfg.allow : {}) };
    if ('private' in fields.allow) allow.private = qqList(fields.allow.private, '私聊白名单');
    if ('groups' in fields.allow) allow.groups = qqList(fields.allow.groups, '群聊白名单');
    cfg.allow = allow;
  }
  if ('allowAllWhenEmpty' in fields) cfg.allowAllWhenEmpty = fields.allowAllWhenEmpty === true;
  if (isPlainObject(fields.settings)) {
    for (const k of ['role', 'diary', 'memory']) if (isPlainObject(fields.settings[k])) {
      cfg[k] = { ...(isPlainObject(cfg[k]) ? cfg[k] : {}), ...fields.settings[k] };
    }
  }
  if (errors.length) throw new Error(errors.join('；'));
  cfg.dsh = dsh; cfg.snowluma = sl;
  return cfg;
}

/** 脱敏视图：密钥不回显明文（但有 has 标记）。 */
export function redactConfig(cfg) {
  const clone = structuredClone(cfg || {});
  const mask = (obj, keys) => {
    if (!isPlainObject(obj)) return;
    for (const k of keys) if (k in obj) {
      const v = String(obj[k] ?? '');
      obj[k] = v ? '••••' + v.slice(-4) : '';
    }
  };
  mask(clone.dsh, ['authToken']); mask(clone.snowluma, ['accessToken']); mask(clone, ['consoleToken']);
  if (isPlainObject(clone.webSearch)) mask(clone.webSearch, ['apiKey']);
  return clone;
}

/** 保存向导配置：校验后备份原文件并原子写入。 */
export function saveSetupConfig(projectRoot, fields, { dryRun = false } = {}) {
  const cfgFile = path.join(projectRoot, 'config.json');
  const { config: base } = loadConfig(projectRoot);
  const next = mergeSetupConfig(base, fields);
  if (dryRun) return { ok: true, dryRun: true, config: redactConfig(next) };
  let backup = null;
  if (fs.existsSync(cfgFile)) {
    backup = cfgFile + '.bak-' + new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(cfgFile, backup);
  }
  atomicWrite(cfgFile, JSON.stringify(next, null, 2) + '\n');
  // 面板自身的路径配置（QQ / OneBot 网关目录）也由向导一起保存；只写白名单字段。
  let panelCfgFile = null;
  try {
    if (isPlainObject(fields.panel)) {
      panelCfgFile = path.join(projectRoot, 'launcher', 'panel.config.json');
      let old = {};
      try { old = JSON.parse(stripBom(fs.readFileSync(panelCfgFile, 'utf8'))); } catch {}
      const nextPanel = { ...old };
      for (const k of ['qqExe', 'snowlumaDir', 'ttsStartScript']) {
        if (typeof fields.panel[k] === 'string') nextPanel[k] = fields.panel[k].trim();
      }
      if (typeof fields.panel.botQQ === 'string') {
        const q = fields.panel.botQQ.trim();
        if (q && !/^\d{5,15}$/.test(q)) throw new Error('机器人 QQ 号格式无效（5~15 位数字）');
        nextPanel.botQQ = q;
      }
      for (const k of ['panelPort', 'snowlumaWebuiPort']) {
        if (fields.panel[k] !== undefined && fields.panel[k] !== '') {
          const n = Number(fields.panel[k]);
          if (Number.isInteger(n) && n >= 1024 && n <= 65535) nextPanel[k] = n;
        }
      }
      atomicWrite(panelCfgFile, JSON.stringify(nextPanel, null, 2) + '\n');
    }
  } catch (e) { if (/机器人 QQ 号格式无效/.test(String(e && e.message || e))) throw e; }
  // SnowLuma 管理密码（只存本机 launcher/.snowluma-auth.json，不回显）。留空表示不修改。
  let snowlumaAuth = null;
  try {
    if (typeof fields.snowlumaPassword === 'string' && fields.snowlumaPassword.trim()) {
      snowlumaAuth = path.join(projectRoot, 'launcher', '.snowluma-auth.json');
      let old = {};
      try { old = JSON.parse(stripBom(fs.readFileSync(snowlumaAuth, 'utf8'))); } catch {}
      old.password = fields.snowlumaPassword.trim();
      atomicWrite(snowlumaAuth, JSON.stringify(old, null, 2) + '\n');
    }
  } catch {}
  return { ok: true, config: redactConfig(next), backup: backup || null, panelConfig: panelCfgFile, snowlumaAuth: snowlumaAuth || null };
}

/** 记忆根目录：与 memory-graph.js / mcp-diary.js / relations.js 的约定一致。 */
export function memoryRoots(projectRoot, config = {}) {
  const dataRoot = path.join(projectRoot, 'data');
  const roots = {
    '记忆': typeof config?.memory?.dir === 'string' && config.memory.dir.trim() ? path.resolve(config.memory.dir) : path.join(dataRoot, '记忆'),
    '日记': typeof config?.diaryDir === 'string' && config.diaryDir.trim() ? path.resolve(config.diaryDir) : path.join(dataRoot, '日记'),
    '关系': path.join(dataRoot, '关系'),
  };
  return { dataRoot, roots };
}

function listFilesSafe(root, relBase, out, maxFiles = MAX_EXPORT_FILES) {
  if (!fs.existsSync(root)) return;
  const stack = [[root, relBase]];
  while (stack.length) {
    const [dir, rel] = stack.pop();
    const ents = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      const r = rel ? rel + '/' + ent.name : ent.name;
      if (ent.isDirectory()) stack.push([full, r]);
      else if (ent.isFile()) {
        if (out.length >= maxFiles) throw new Error('导出文件数量超过上限 ' + maxFiles);
        out.push({ root, rel: r, full });
      }
    }
  }
}

/** 生成导出包（固定顶层结构，不写任何密钥）。 */
export function createMemoryExport(projectRoot, config) {
  const { roots } = memoryRoots(projectRoot, config);
  const files = [];
  for (const name of MEMORY_DIRS) listFilesSafe(roots[name], name, files);
  const outFiles = [];
  let bytes = 0;
  for (const f of files.sort((a, b) => a.rel.localeCompare(b.rel))) {
    const buf = fs.readFileSync(f.full);
    if (buf.length > MAX_FILE_BYTES) throw new Error('文件过大，不能放入导出包：' + f.rel);
    bytes += buf.length;
    outFiles.push({ path: f.rel, data: buf.toString('base64') });
  }
  return {
    format: 'xiongmao-memory-export', version: 1,
    createdAt: new Date().toISOString(),
    note: '本地记忆备份；明文（base64）且可能含隐私内容，请勿上传或分享。',
    files: outFiles,
    stats: { totalFiles: outFiles.length, totalBytes: bytes, dirs: MEMORY_DIRS },
  };
}

function safeRel(rel) {
  const s = String(rel || '').replace(/\\/g, '/');
  if (!s || s.startsWith('/') || /^[A-Za-z]:/.test(s) || s.includes('\0')) throw new Error('导出包包含非法路径');
  const parts = s.split('/');
  if (parts.some(p => !p || p === '.' || p === '..')) throw new Error('导出包包含路径穿越：' + s);
  if (!MEMORY_DIRS.includes(parts[0])) throw new Error('导出包包含未知目录：' + parts[0]);
  return parts.join('/');
}

function validateMemoryPackage(pkg) {
  if (!isPlainObject(pkg) || pkg.format !== 'xiongmao-memory-export' || pkg.version !== 1 || !Array.isArray(pkg.files)) throw new Error('不是有效的记忆导出包（格式/版本不符）');
  if (pkg.files.length > MAX_EXPORT_FILES) throw new Error('导出包文件过多');
  let total = 0;
  const seen = new Set();
  for (const f of pkg.files) {
    if (!isPlainObject(f) || typeof f.path !== 'string' || typeof f.data !== 'string') throw new Error('导出包文件项格式错误');
    const rel = safeRel(f.path);
    if (seen.has(rel)) throw new Error('导出包包含重复路径：' + rel);
    seen.add(rel);
    const buf = Buffer.from(f.data, 'base64');
    if (buf.toString('base64') !== f.data.replace(/\s+/g, '')) throw new Error('导出包含非法 base64：' + rel);
    if (buf.length > MAX_FILE_BYTES) throw new Error('文件过大：' + rel);
    total += buf.length;
    if (total > MAX_IMPORT_BYTES) throw new Error('导出包总大小超过上限');
  }
  return { files: pkg.files.map(f => ({ path: safeRel(f.path), buf: Buffer.from(f.data, 'base64') })), total };
}

/** 导入记忆包：先完整校验，再备份现有三个目录并写入。replace=true 先清掉旧文件。 */
export function importMemoryPackage(projectRoot, config, pkg, { replace = false, dryRun = false } = {}) {
  const valid = validateMemoryPackage(pkg);
  const { roots } = memoryRoots(projectRoot, config);
  if (dryRun) return { ok: true, dryRun: true, files: valid.files.length, bytes: valid.total };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(projectRoot, 'state', 'memory-import-backups', stamp);
  const wrote = [];
  for (const name of MEMORY_DIRS) {
    const r = roots[name];
    if (fs.existsSync(r)) { fs.mkdirSync(backupDir, { recursive: true }); fs.cpSync(r, path.join(backupDir, name), { recursive: true }); }
  }
  if (replace) {
    for (const name of MEMORY_DIRS) {
      const r = roots[name];
      if (fs.existsSync(r)) {
        for (const ent of fs.readdirSync(r, { withFileTypes: true })) {
          if (ent.isDirectory()) fs.rmSync(path.join(r, ent.name), { recursive: true, force: true });
          else fs.rmSync(path.join(r, ent.name), { force: true });
        }
      }
    }
  }
  for (const f of valid.files) {
    const target = path.join(roots[f.path.split('/')[0]], ...f.path.split('/').slice(1));
    const relTarget = path.relative(path.resolve(roots[f.path.split('/')[0]]), path.resolve(target));
    if (relTarget.startsWith('..') || path.isAbsolute(relTarget)) throw new Error('目标路径越界：' + f.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.buf);
    wrote.push(f.path);
  }
  return { ok: true, files: wrote.length, bytes: valid.total, backup: fs.existsSync(backupDir) ? backupDir : null, replace: !!replace };
}

export function listMemorySummary(projectRoot, config) {
  const { roots } = memoryRoots(projectRoot, config);
  const out = [];
  for (const name of MEMORY_DIRS) {
    const r = roots[name];
    let files = 0, bytes = 0;
    const fsList = [];
    try { listFilesSafe(r, name, fsList); files = fsList.length; bytes = fsList.reduce((n, f) => n + fs.statSync(f.full).size, 0); } catch {}
    out.push({ name, exists: fs.existsSync(r), files, bytes });
  }
  return out;
}
