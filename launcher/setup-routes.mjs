// 首次使用向导与记忆迁移的 HTTP 路由。
import fs from 'node:fs';
import path from 'node:path';
import {
  loadConfig, redactConfig, checkEnvironment, checkNode, saveSetupConfig,
  createMemoryExport, importMemoryPackage, listMemorySummary, mergeSetupConfig
} from './setup-core.mjs';

async function readJsonBody(req, { limit = 66 * 1024 * 1024 } = {}) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) { const e = new Error('请求体过大'); e.statusCode = 413; throw e; }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) return {};
  try { return JSON.parse(text); }
  catch { const e = new Error('请求体不是有效 JSON'); e.statusCode = 400; throw e; }
}

/**
 * 处理 /api/setup/* 与 /api/memory/*。返回 true 表示已响应（调用方直接 return）。
 * 依赖外部传入 json 响应器与 projectRoot（仓库根，config.json 所在处）。
 */
export async function handleSetupRoute(req, res, url, { projectRoot, json, onSaved }) {
  const p = url.pathname;
  if (p === '/api/setup/state' && req.method === 'GET') {
    const { exists, config } = loadConfig(projectRoot);
    let panel = {};
    try { panel = JSON.parse(fs.readFileSync(path.join(projectRoot, 'launcher', 'panel.config.json'), 'utf8')); } catch {}
    json(res, 200, {
      ok: true, exists, config: redactConfig(config), memory: listMemorySummary(projectRoot, config),
      panel: { qqExe: String(panel.qqExe || ''), snowlumaDir: String(panel.snowlumaDir || ''), snowlumaWebuiPort: Number(panel.snowlumaWebuiPort) || 5099, botQQ: String(panel.botQQ || ''), hasSnowlumaPassword: (() => { try { return !!JSON.parse(fs.readFileSync(path.join(projectRoot, 'launcher', '.snowluma-auth.json'), 'utf8')).password; } catch { return false; } })() },
      node: checkNode(), platform: process.platform, arch: process.arch
    });
    return true;
  }
  if (p === '/api/setup/check' && req.method === 'POST') {
    let body;
    try { body = await readJsonBody(req); }
    catch (e) { json(res, e.statusCode || 400, { ok: false, error: e.message }); return true; }
    let config;
    try {
      const { config: base } = loadConfig(projectRoot);
      config = body && typeof body === 'object' && body.dsh ? mergeSetupConfig(base, body) : base;
    } catch (e) { json(res, 400, { ok: false, error: e.message }); return true; }
    const env = await checkEnvironment(config);
    json(res, 200, { ok: true, env });
    return true;
  }
  if (p === '/api/setup/save' && req.method === 'POST') {
    let body;
    try { body = await readJsonBody(req); }
    catch (e) { json(res, e.statusCode || 400, { ok: false, error: e.message }); return true; }
    try {
      const result = saveSetupConfig(projectRoot, body?.fields ?? body ?? {}, { dryRun: body?.dryRun === true });
      const { config } = loadConfig(projectRoot);
      // 保存后让面板热更新内存里的路径配置（QQ / SnowLuma 目录 / WebUI 端口）。
      try { if (typeof onSaved === 'function') onSaved(result); } catch {}
      json(res, 200, { ...result, memory: listMemorySummary(projectRoot, config) });
    } catch (e) { json(res, 400, { ok: false, error: String(e?.message ?? e) }); }
    return true;
  }
  if (p === '/api/memory/summary' && req.method === 'GET') {
    const { config } = loadConfig(projectRoot);
    json(res, 200, { ok: true, memory: listMemorySummary(projectRoot, config) });
    return true;
  }
  if (p === '/api/memory/export' && req.method === 'GET') {
    try {
      const { config } = loadConfig(projectRoot);
      const pkg = createMemoryExport(projectRoot, config);
      const name = 'xiongmao-memory-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json';
      const payload = JSON.stringify(pkg);
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': 'attachment; filename="' + name + '"',
        'cache-control': 'no-store'
      });
      res.end(payload);
    } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }); }
    return true;
  }
  if (p === '/api/memory/import' && req.method === 'POST') {
    let body;
    try { body = await readJsonBody(req); }
    catch (e) { json(res, e.statusCode || 400, { ok: false, error: e.message }); return true; }
    try {
      const wrapped = body && body.package ? body : { package: body };
      const { config } = loadConfig(projectRoot);
      const result = importMemoryPackage(projectRoot, config, wrapped.package, {
        replace: wrapped.replace === true, dryRun: wrapped.dryRun === true
      });
      const { config: after } = loadConfig(projectRoot);
      json(res, 200, { ...result, memory: listMemorySummary(projectRoot, after) });
    } catch (e) { json(res, 400, { ok: false, error: String(e?.message ?? e) }); }
    return true;
  }
  return false;
}

export { readJsonBody };
