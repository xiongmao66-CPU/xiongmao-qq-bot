// 本地 embedding HTTP 服务（OpenAI 兼容）— 给 qq-bridge 用
// 契约对齐 src/embeddings.js 的 embedTexts：
//   请求：POST /v1/embeddings  { model, input: string|string[], dimensions? }
//   响应：{ data: [{index, embedding}], model, dims, usage }
//   dimensions 参数收到就忽略（bge-small-zh 固定 512 维）
// 鉴权：接受任意 Authorization（本地回环，不校验），但要求请求来自 127.0.0.1
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.LOCAL_EMBED_PORT || 9310);
const MODEL = 'Xenova/bge-small-zh-v1.5';
const DIMS = 512;
const BATCH_MAX = 10;   // 与 embeddings.js 的批次上限一致

let extractor = null;
let loading = null;
let ready = false;
const reqLog = [];

function log(...a) {
  const line = '[' + new Date().toLocaleTimeString('zh-CN', { hour12: false }) + '] ' + a.join(' ');
  console.log(line);
  reqLog.push(line);
  if (reqLog.length > 200) reqLog.shift();
}

async function ensureModel() {
  if (ready) return;
  if (loading) { await loading; return; }
  loading = (async () => {
    const t = Date.now();
    log('loading model ' + MODEL + ' ...');
    const m = await import('@huggingface/transformers');
    m.env.remoteHost = 'https://hf-mirror.com';
    m.env.cacheDir = path.join(__dirname, 'models');
    m.env.allowLocalModels = true;
    extractor = await m.pipeline('feature-extraction', MODEL, { dtype: 'fp32' });
    ready = true;
    log('model ready in ' + (Date.now() - t) + 'ms');
  })();
  await loading;
}

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const remote = String(req.socket.remoteAddress || '');

  // 只允许本机回环
  if (!/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(remote)) {
    send(res, 403, { error: { message: 'local only' } });
    return;
  }

  if (url.pathname === '/health') {
    send(res, 200, { ok: true, ready, model: MODEL, dims: DIMS, port: PORT });
    return;
  }

  if (url.pathname === '/v1/models') {
    send(res, 200, { object: 'list', data: [{ id: MODEL, object: 'model', owned_by: 'local' }] });
    return;
  }

  if (url.pathname === '/v1/embeddings' && req.method === 'POST') {
    const t0 = Date.now();
    let body;
    try { body = await readBody(req); }
    catch { send(res, 400, { error: { message: 'invalid json' } }); return; }

    // input 可能是字符串或字符串数组
    const raw = body?.input;
    const list = (Array.isArray(raw) ? raw : [raw])
      .map(v => (typeof v === 'string' ? v : (v?.text ?? '')))
      .map(v => String(v ?? '').trim())
      .filter(Boolean)
      .slice(0, BATCH_MAX);

    if (!list.length) {
      send(res, 400, { error: { message: 'input is empty' } });
      return;
    }

    // 注意：body.dimensions 被刻意忽略 —— 本地模型固定 512 维
    try {
      await ensureModel();
      const out = await extractor(list, { pooling: 'mean', normalize: true });
      const arr = out.tolist();
      const data = arr.map((embedding, index) => ({ object: 'embedding', index, embedding }));
      const ms = Date.now() - t0;
      log('embed n=' + list.length + ' ' + ms + 'ms');
      send(res, 200, {
        object: 'list',
        data,
        model: MODEL,
        dims: DIMS,
        usage: { prompt_tokens: list.reduce((s, x) => s + x.length, 0), total_tokens: list.reduce((s, x) => s + x.length, 0) },
      });
    } catch (e) {
      log('ERROR ' + (e?.message ?? e));
      send(res, 500, { error: { message: String(e?.message ?? e) } });
    }
    return;
  }

  // 兼容 OpenAI 旧路径
  if (url.pathname === '/embeddings' && req.method === 'POST') {
    res.writeHead(307, { location: '/v1/embeddings' });
    res.end();
    return;
  }

  send(res, 404, { error: { message: 'not found: ' + url.pathname } });
});

server.listen(PORT, '127.0.0.1', () => {
  log('listening on 127.0.0.1:' + PORT + '  model=' + MODEL + '  dims=' + DIMS);
  // 启动即预热，避免第一次请求等 200ms
  ensureModel().catch(e => log('preload failed: ' + (e?.message ?? e)));
});

process.on('SIGINT', () => { log('bye'); process.exit(0); });
process.on('SIGTERM', () => { log('bye'); process.exit(0); });
