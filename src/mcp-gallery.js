// 图库 MCP server（stdio）——「进阶 5③ 给她一个自己的相册」+ 只读访问主人的图片目录。
//
// 设计原则：
//   · 她自己的图库 = data\图库\（与 data\日记\ 同级，主人说"跟日记目录建在一起"）。
//   · 图库索引同样是纯文本 图库.jsonl，一行一条，人能打开、能 grep、能手改、备份=复制。
//   · 只给她两个动作：存一张（带一句理由）、翻自己的图库。没有删除、没有覆盖、没有改名。
//   · 主人的图片目录 **只读（含子目录）**：能列、能看、能挑一张存进她自己的图库；
//     永远不写、不删、不移动主人的原图。
//   · 看图时如果原图超过模型体积上限，用本地 ffmpeg 转一张限长边的临时 jpg 再发，不落永久文件。
//     ffmpeg 不再依赖剪映：优先 config → C:\qq-bridge\tools\ffmpeg\ffmpeg.exe → PATH。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp']);
const MAX_SOURCE_BYTES = 25 * 1024 * 1024; // 单张原图上限，防止把超大图存进来
const MAX_REASON_CHARS = 60;
const MAX_NAME_CHARS = 80;
const DEFAULT_LIST = 10;
const MAX_LIST = 30;
const DEFAULT_SCAN = 50;
const MAX_SCAN = 200;
const MAX_DEPTH = 3;      // 最多往下翻三层（C:\图片\VRChat\2026-08\xxx.jpg）
const MAX_WALK = 5000;    // 单次遍历上限，防止目录爆炸

function loadConfig() {
  try {
    let text = fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/** 数据根目录：测试可用 QQ_BRIDGE_DATA 指到临时目录，生产不设就是 ROOT/data。 */
function dataRoot() {
  return process.env.QQ_BRIDGE_DATA ? path.resolve(process.env.QQ_BRIDGE_DATA) : path.join(ROOT, 'data');
}

/** 聊天里收到的图片落在这里（桥接的 prefetchMedia 写的），文件名 md5+扩展名。 */
function mediaCacheDir() {
  return path.join(dataRoot(), 'media-cache');
}

function cfgGallery() {
  const c = loadConfig().gallery ?? {};
  // 测试模式下 QQ_BRIDGE_DATA 是**硬覆盖**：否则 config.json 里显式写的 gallery.dir
  // 会盖过临时目录，测试就写进真图库了（2026-11-12 踩过，污染过 2 条记录）。
  const testRoot = process.env.QQ_BRIDGE_DATA ? path.resolve(process.env.QQ_BRIDGE_DATA) : '';
  return {
    dir: testRoot ? path.join(testRoot, '图库')
      : (typeof c.dir === 'string' && c.dir.trim() ? path.resolve(c.dir) : path.join(dataRoot(), '图库')),
    ownerDir: typeof c.ownerDir === 'string' && c.ownerDir.trim() ? path.resolve(c.ownerDir) : 'C:\\图片',
    maxModelBytes: Number(c.maxModelBytes) > 0 ? Number(c.maxModelBytes) : 1572864,
    maxLongEdge: Number(c.maxLongEdge) > 0 ? Number(c.maxLongEdge) : 1400,
    ffmpegPath: typeof c.ffmpegPath === 'string' ? c.ffmpegPath.trim() : ''
  };
}

/** ffmpeg 定位：config → 自带 tools → PATH。都不在就返回 null（调用方走"原图直发/转不了"的分支）。 */
function resolveFfmpeg() {
  const candidates = [cfgGallery().ffmpegPath, path.join(ROOT, 'tools', 'ffmpeg', 'ffmpeg.exe')].filter(Boolean);
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return c;
    } catch {}
  }
  return null; // PATH 兜底不在这里判，交给 execFileSync 报 ENOENT
}

function indexFile() {
  return path.join(cfgGallery().dir, '图库.jsonl');
}

// ── 内容去重（2026-11-19）────────────────────────────────────────────
// 以前只比文件名：同一张图换个名字（聊天缓存名/她起的名字不同）就会再存一遍，
// 图库里于是出现一对对一模一样的图。现在按 sha256 判断"这张图已经在图库里了"。
function hashIndexFile(dir) {
  return path.join(dir, '.sha256-index.json');
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** 读哈希索引；没有索引文件时扫一遍图库补建（一次），之后每次存图只更新一行。 */
function loadHashIndex(dir) {
  const idxPath = hashIndexFile(dir);
  try {
    const j = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    if (j && typeof j === 'object') return j;
  } catch {}
  const idx = {};
  try {
    for (const n of fs.readdirSync(dir)) {
      if (!isImageName(n)) continue;
      const p = path.join(dir, n);
      try {
        const st = fs.statSync(p);
        if (!st.isFile()) continue;
        idx[sha256File(p)] = n;
      } catch {}
    }
  } catch {}
  try { fs.writeFileSync(idxPath, JSON.stringify(idx, null, 2), 'utf8'); } catch {}
  return idx;
}

function saveHashIndex(dir, idx) {
  try { fs.writeFileSync(hashIndexFile(dir), JSON.stringify(idx, null, 2), 'utf8'); } catch {}
}

/** 图库里是否已有同一张图（按内容哈希）。给保存路径用，也导出给回归测试用。 */
export function duplicateInGallery(galleryDir, file) {
  try {
    const hash = sha256File(file);
    const idx = loadHashIndex(galleryDir);
    if (idx[hash]) return { hash, existing: idx[hash] };
    return null;
  } catch {
    return null;
  }
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function stamp(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fsStamp(date = new Date()) {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function oneLine(text) {
  return String(text ?? '').replace(/\r\n|\r|\n/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

/** 解析真实路径并确认落在 root 内（防 .. / 符号链接逃逸）。 */
function insideRoot(root, candidate) {
  let real;
  try {
    real = fs.realpathSync(candidate);
  } catch {
    return null;
  }
  let rootReal;
  try {
    rootReal = fs.realpathSync(root);
  } catch {
    return null;
  }
  const rel = path.relative(rootReal, real);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return real;
}

function isImageName(name) {
  return IMAGE_EXTS.has(path.extname(name).toLowerCase());
}

function readIndex() {
  const file = indexFile();
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const out = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed));
    } catch {
      out.push({ 时间: '', 文件: '', 理由: `[无法解析的一行] ${trimmed.slice(0, 80)}` });
    }
  }
  return out;
}

/** 把一张图变成模型能吃的 base64；超限就 ffmpeg 转临时 jpg。失败返回 null。 */
function toModelImage(srcPath) {
  const { maxModelBytes, maxLongEdge } = cfgGallery();
  const size = fs.statSync(srcPath).size;
  const ext = path.extname(srcPath).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  if (size <= maxModelBytes && (ext === '.jpg' || ext === '.jpeg' || ext === '.png' || ext === '.webp')) {
    return { data: fs.readFileSync(srcPath).toString('base64'), mimeType: mime };
  }
  const ffmpeg = resolveFfmpeg();
  if (!ffmpeg) return null;
  let tmp = null;
  try {
    tmp = path.join(os.tmpdir(), `gallery-${process.pid}-${Date.now()}.jpg`);
    execFileSync(ffmpeg, [
      '-y', '-loglevel', 'error', '-i', srcPath,
      '-vf', `scale='min(${maxLongEdge},iw)':-2`,
      '-frames:v', '1', '-q:v', '3', tmp
    ], { timeout: 20000, stdio: 'ignore' });
    if (fs.statSync(tmp).size > maxModelBytes) return null;
    return { data: fs.readFileSync(tmp).toString('base64'), mimeType: 'image/jpeg' };
  } catch {
    return null;
  } finally {
    if (tmp) { try { fs.unlinkSync(tmp); } catch {} }
  }
}

/** 她自己的图库：存一张（sourceRel 是 ownerDir 内的相对路径）。 */
function saveToGallery({ sourceRel, reason, preferredName }) {
  const g = cfgGallery();
  const sourcePath = path.join(g.ownerDir, sourceRel);
  const real = insideRoot(g.ownerDir, sourcePath);
  if (!real) return { ok: false, reason: `这张不在主人的图片目录里：${sourceRel}` };
  if (!isImageName(real)) return { ok: false, reason: '不是图片文件' };
  const size = fs.statSync(real).size;
  if (size > MAX_SOURCE_BYTES) return { ok: false, reason: `原图太大（${(size / 1048576).toFixed(1)}MB），上限 25MB` };
  return commitToGallery(real, {
    reason,
    preferredName,
    source: path.relative(g.ownerDir, real).split(path.sep).join('/'),
    size
  });
}

/** 真正落盘的动作（两条来源共用：主人的图片目录 / 聊天里收到的图）。 */
function commitToGallery(real, { reason, preferredName, source, size }) {
  const g = cfgGallery();
  fs.mkdirSync(g.dir, { recursive: true });
  // 先按内容判重：同一张图换名字/换来源都不再存第二份
  const dup = duplicateInGallery(g.dir, real);
  const hash = dup ? dup.hash : sha256File(real);
  const idx = loadHashIndex(g.dir);
  if (dup) {
    return {
      ok: false,
      duplicate: true,
      existing: dup.existing,
      reason: `这张图已经在图库里了（${dup.existing}），没有重复保存`,
    };
  }
  let base = oneLine(preferredName).slice(0, MAX_NAME_CHARS).replace(/[\\/:*?"<>|]/g, '_');
  if (base) {
    const pe = path.extname(base).toLowerCase();
    if (IMAGE_EXTS.has(pe)) base = base.slice(0, -pe.length).trim();
  }
  if (!base) base = path.basename(real, path.extname(real));
  let target = path.join(g.dir, base + path.extname(real).toLowerCase());
  if (fs.existsSync(target)) target = path.join(g.dir, `${base}-${fsStamp()}` + path.extname(real).toLowerCase());
  fs.copyFileSync(real, target);
  idx[hash] = path.basename(target);
  saveHashIndex(g.dir, idx);
  const entry = {
    时间: stamp(),
    文件: path.basename(target),
    理由: oneLine(reason).slice(0, MAX_REASON_CHARS),
    来源: source,
    字节: size,
    哈希: hash.slice(0, 16)
  };
  fs.appendFileSync(indexFile(), JSON.stringify(entry) + '\n', 'utf8');
  return { ok: true, entry };
}

/** 聊天里收到的图（桥接缓存在 data/media-cache），按修改时间倒序；默认只列「还没存进图库」的。 */
const CHAT_HASH_CACHE = new Map();
function chatHashCached(file, st) {
  const key = `${file}|${st.size}|${st.mtimeMs}`;
  const hit = CHAT_HASH_CACHE.get(key);
  if (hit) return hit;
  let h = null;
  try { h = sha256File(file); } catch {}
  if (h) CHAT_HASH_CACHE.set(key, h);
  return h;
}

function listChatImages(limit = 8) {
  const dir = mediaCacheDir();
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const galleryDir = cfgGallery().dir;
  let savedHashes = null;
  try { if (fs.existsSync(galleryDir)) savedHashes = loadHashIndex(galleryDir); } catch {}
  const items = [];
  for (const name of names) {
    if (!isImageName(name)) continue;
    const file = path.join(dir, name);
    try {
      const st = fs.statSync(file);
      if (!st.isFile()) continue;
      if (savedHashes) {
        const h = chatHashCached(file, st);
        if (h && savedHashes[h]) continue;   // 图库里已经有这张 → 不再列出来，别再存一遍
      }
      items.push({ 文件: name, 字节: st.size, mtime: st.mtimeMs, 修改时间: stamp(st.mtime) });
    } catch {}
  }
  return items.sort((a, b) => b.mtime - a.mtime).slice(0, Math.max(1, limit));
}

/**
 * 把聊天里收到的图存进她的图库。
 * 之前她根本没有这条路：gallery_save 只认主人的图片目录，
 * 而他发在 QQ 里的图落在 data/media-cache，于是「她存不下你发的图」。
 */
function saveChatToGallery({ file, reason, preferredName }) {
  const dir = mediaCacheDir();
  if (!fs.existsSync(dir)) return { ok: false, reason: '还没有收到过图片（缓存目录不存在）' };
  const recent = listChatImages(8);
  let real = null;
  if (file) {
    const wanted = path.basename(String(file).trim());
    real = insideRoot(dir, path.join(dir, wanted));
    if (!real) return { ok: false, reason: `缓存里没有这张：${wanted}`, recent };
  } else {
    if (!recent.length) return { ok: false, reason: '缓存里没有图片了（超过一天会被自动清理）' };
    real = insideRoot(dir, path.join(dir, recent[0].文件));
    if (!real) return { ok: false, reason: '这张缓存已经清掉了', recent };
  }
  const size = fs.statSync(real).size;
  if (size > MAX_SOURCE_BYTES) return { ok: false, reason: `原图太大（${(size / 1048576).toFixed(1)}MB），上限 25MB` };
  const r = commitToGallery(real, {
    reason,
    preferredName: preferredName || '',
    source: '聊天/' + path.basename(real),
    size
  });
  return { ...r, 用的这张: path.basename(real), 最近收到: recent.slice(0, 3).map((x) => x.文件) };
}
/** 遍历主人目录里的图（含子目录），返回相对路径。 */
function walkImages(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const d of entries) {
    if (out.length >= MAX_WALK) return;
    const p = path.join(dir, d.name);
    if (d.isDirectory()) {
      if (d.name.startsWith('.') || d.name === 'node_modules') continue;
      if (path.relative(cfgGallery().ownerDir, p).split(path.sep).length > MAX_DEPTH) continue;
      walkImages(p, out);
    } else if (d.isFile() && isImageName(d.name)) {
      out.push(p);
    }
  }
}

/** 主人的图片目录：列出（只读，含子目录，按修改时间倒序）。 */
function listOwnerAlbum(offset = 0, limit = DEFAULT_SCAN) {
  const g = cfgGallery();
  const files = [];
  walkImages(g.ownerDir, files);
  if (!files.length) return { ok: true, total: 0, offset: 0, items: [] };
  const items = files.map((p) => {
    const st = fs.statSync(p);
    return {
      文件: path.relative(g.ownerDir, p).split(path.sep).join('/'),
      字节: st.size,
      修改时间: stamp(st.mtime)
    };
  }).sort((a, b) => (a.修改时间 < b.修改时间 ? 1 : -1));
  const start = Math.max(0, Math.floor(offset));
  const n = Math.min(MAX_SCAN, Math.max(1, Math.floor(limit)));
  return { ok: true, total: items.length, offset: start, items: items.slice(start, start + n) };
}

export function createServer() {
const server = new McpServer({ name: 'gallery', version: '0.2.0' });

server.tool(
  'gallery_save',
  '把主人图片目录里的一张照片存进你自己的图库，并写一句你为什么留着它。只存真正想留的那张，不用存很多；一句话理由，别写小作文。',
  {
    file: z.string().min(1).describe('图片目录里的相对路径（用 gallery_owner_list 看到的「文件」字段，可能带子目录）'),
    reason: z.string().max(MAX_REASON_CHARS).describe('为什么留着它，一句话，比如「他挑的，跪坐撅嘴这张」'),
    name: z.string().max(MAX_NAME_CHARS).optional().describe('可选：存进来叫什么名字，不填就用原名')
  },
  async ({ file, reason, name }) => {
    const result = saveToGallery({ sourceRel: String(file).trim(), reason, preferredName: name });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  'gallery_save_chat',
  '把聊天里收到的图片存进你自己的图库（他刚发的那张就在缓存里）。想留住他发的图时用它，不用问他要文件路径。不填 file 就是最近收到的那张。',
  {
    file: z.string().max(120).optional().describe('可选：缓存里的文件名（gallery_chat_list 能看到）；不填＝最近收到的那张'),
    reason: z.string().max(MAX_REASON_CHARS).describe('为什么留着它，一句话，比如「他随手拍的猫，糊得很可爱」'),
    name: z.string().max(MAX_NAME_CHARS).optional().describe('可选：存进来叫什么名字')
  },
  async ({ file, reason, name }) => {
    const r = saveChatToGallery({ file, reason, preferredName: name });
    return { content: [{ type: 'text', text: JSON.stringify(r, null, 2) }] };
  }
);

server.tool(
  'gallery_chat_list',
  '看看聊天里最近收到过哪些图（还没存进图库的那些）。想从里面挑一张存时用。',
  { count: z.number().int().min(1).max(20).optional().describe('看几张，默认 8') },
  async ({ count }) => {
    const items = listChatImages(Number.isFinite(count) ? count : 8);
    if (!items.length) return { content: [{ type: 'text', text: '缓存里没有图片（超过一天会被自动清理）。' }] };
    const text = items.map((x, i) => `${i + 1}. ${x.文件}  ${x.修改时间}  ${Math.round(x.字节 / 1024)}KB`).join('\n');
    return { content: [{ type: 'text', text }] };
  }
);

server.tool(
  'gallery_list',
  '翻你自己的图库（只读，最新的在后）。想看看自己收过哪些图、当初为什么留下时用。',
  {
    count: z.number().int().min(1).max(MAX_LIST).optional().describe(`看最近几条，默认 ${DEFAULT_LIST}，最多 ${MAX_LIST}`)
  },
  async ({ count }) => {
    const n = Number.isFinite(count) ? Math.min(MAX_LIST, Math.max(1, Math.floor(count))) : DEFAULT_LIST;
    const entries = readIndex().slice(-n);
    if (!entries.length) return { content: [{ type: 'text', text: '图库还是空的。' }] };
    const text = entries.map((e) => `${e.时间} ${e.文件}${e.理由 ? `——${e.理由}` : ''}`).join('\n');
    return { content: [{ type: 'text', text }] };
  }
);

server.tool(
  'gallery_view',
  '看你图库里的一张图（返回图片本身）。',
  {
    file: z.string().min(1).describe('图库里的文件名（用 gallery_list 看到的）')
  },
  async ({ file }) => {
    // 允许查看 data/ 下任意图片（她发出去的图可能不在图库目录里），也兼容只传文件名。
    const dataRoot = path.resolve(ROOT, 'data');
    const raw = String(file).trim();
    let real = insideRoot(dataRoot, path.isAbsolute(raw) ? raw : path.resolve(ROOT, raw));
    if (!real) real = insideRoot(dataRoot, path.join(dataRoot, raw));
    if (!real) real = insideRoot(cfgGallery().dir, path.join(cfgGallery().dir, path.basename(raw)));
    if (!real) return { content: [{ type: 'text', text: '没找到这张图（只读 data 目录）。' }] };
    const img = toModelImage(real);
    if (!img) return { content: [{ type: 'text', text: '这张太大，转换失败了。' }] };
    return { content: [{ type: 'text', text: `看 ${path.basename(real)}` }, { type: 'image', data: img.data, mimeType: img.mimeType }] };
  }
);

server.tool(
  'gallery_owner_list',
  '只读：列主人图片目录里的照片（含子目录）。想挑一张存进自己图库时用；只看文件名和时间，不需要全列。',
  {
    offset: z.number().int().min(0).optional().describe('跳过前 N 张，默认 0'),
    limit: z.number().int().min(1).max(MAX_SCAN).optional().describe(`一次列几张，默认 ${DEFAULT_SCAN}，最多 ${MAX_SCAN}`)
  },
  async ({ offset, limit }) => {
    const result = listOwnerAlbum(offset ?? 0, limit ?? DEFAULT_SCAN);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  'gallery_owner_view',
  '只读：看主人图片目录里的一张照片（返回图片本身），只是看一眼，不会存进你的图库。',
  {
    file: z.string().min(1).describe('图片目录里的相对路径（用 gallery_owner_list 看到的）')
  },
  async ({ file }) => {
    const g = cfgGallery();
    const target = path.join(g.ownerDir, String(file).trim());
    const real = insideRoot(g.ownerDir, target);
    if (!real) return { content: [{ type: 'text', text: `图片目录里没有这张：${file}` }] };
    const img = toModelImage(real);
    if (!img) return { content: [{ type: 'text', text: '这张太大，转换失败了。' }] };
    return { content: [{ type: 'text', text: `看 ${path.relative(g.ownerDir, real).split(path.sep).join('/')}` }, { type: 'image', data: img.data, mimeType: img.mimeType }] };
  }
);
return server;
}

// —— 2026-11-17：MCP 合并 ——
// 注册逻辑抽成 createServer()，由 src/mcp-http-host.js 在同一个进程里按
// StreamableHTTP 端点复用；直接 node src/mcp-gallery.js 仍然是 stdio 服务。


// 只有「被当成程序直接跑」时才起 stdio 服务；被 import（单测）时只导出纯函数，
// 免得测试一 import 就把 stdin/stdout 占住。
export { listChatImages, saveChatToGallery, cfgGallery, mediaCacheDir };

const isMain = (() => {
  try { return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; }
})();
if (isMain) await createServer().connect(new StdioServerTransport());
