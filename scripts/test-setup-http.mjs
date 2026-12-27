// 首次向导 HTTP 路由回归（本机临时端口，不触碰真实运行环境）。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { handleSetupRoute } from '../launcher/setup-routes.mjs';

const project = fs.mkdtempSync(path.join(os.tmpdir(), 'xiongmao-setup-http-'));
fs.mkdirSync(path.join(project, 'data', '记忆'), { recursive: true });
fs.writeFileSync(path.join(project, 'config.example.json'), JSON.stringify({ dsh: { baseUrl: 'http://127.0.0.1:3080' }, allow: { private: [] } }));
fs.writeFileSync(path.join(project, 'data', '记忆', 'mind_graph.json'), JSON.stringify({ nodes: [], edges: [] }));

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (await handleSetupRoute(req, res, url, { projectRoot: project, json })) return;
    json(res, 404, { ok: false, error: 'not found' });
  } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;

let pass = 0, failed = 0;
async function t(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { failed++; console.log('❌ ' + name + ' — ' + (e?.message ?? e)); } }
async function req(method, p, body) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, headers: r.headers, json: await r.json().catch(() => null), text: r.headers.get('content-type')?.includes('json') ? null : await r.text() };
}

await t('GET /api/setup/state 返回示例配置与记忆概览', async () => {
  const r = await req('GET', '/api/setup/state');
  assert.equal(r.status, 200); assert.equal(r.json.exists, false);
  assert.equal(r.json.config.dsh.baseUrl, 'http://127.0.0.1:3080');
  assert.ok(Array.isArray(r.json.memory));
});
await t('POST /api/setup/save 合并字段并保留已有字段', async () => {
  fs.writeFileSync(path.join(project, 'config.json'), JSON.stringify({ keep: 1, dsh: { model: 'old' } }));
  const r = await req('POST', '/api/setup/save', { fields: { dsh: { baseUrl: 'http://127.0.0.1:3080', model: 'new' }, ownerQQ: '10001', allow: { private: ['10001'] } } });
  assert.equal(r.status, 200); assert.equal(r.json.ok, true);
  const saved = JSON.parse(fs.readFileSync(path.join(project, 'config.json'), 'utf8'));
  assert.equal(saved.keep, 1); assert.equal(saved.dsh.model, 'new'); assert.equal(saved.ownerQQ, '10001');
  assert.ok(r.json.config.dsh.authToken === undefined || r.json.config.dsh.authToken === '');
});
await t('POST /api/setup/save 拒绝坏配置返回 400', async () => {
  const r = await req('POST', '/api/setup/save', { fields: { dsh: { baseUrl: 'bad' } } });
  assert.equal(r.status, 400); assert.equal(r.json.ok, false);
});
await t('POST /api/setup/check 返回检查项', async () => {
  const r = await req('POST', '/api/setup/check', { dsh: { baseUrl: 'http://127.0.0.1:9' } });
  assert.equal(r.status, 200); assert.equal(r.json.ok, true);
  assert.ok(Array.isArray(r.json.env.checks));
});
await t('GET /api/memory/export 返回附件和可导入包', async () => {
  const r = await req('GET', '/api/memory/export');
  assert.equal(r.status, 200);
  assert.ok(r.headers.get('content-disposition').includes('attachment'));
  assert.equal(r.json.format, 'xiongmao-memory-export');
  assert.ok(r.json.files.some(f => f.path === '记忆/mind_graph.json'));
});
await t('POST /api/memory/import 拒绝路径穿越包', async () => {
  const r = await req('POST', '/api/memory/import', { package: { format: 'xiongmao-memory-export', version: 1, files: [{ path: '../evil.json', data: 'eA==' }] } });
  assert.equal(r.status, 400); assert.equal(r.json.ok, false);
  assert.ok(!fs.existsSync(path.join(project, 'evil.json')));
});
await t('POST /api/memory/import 合法包可恢复', async () => {
  const exp = await req('GET', '/api/memory/export');
  fs.writeFileSync(path.join(project, 'data', '记忆', 'mind_graph.json'), JSON.stringify({ nodes: [{ id: 'gone' }], edges: [] }));
  const r = await req('POST', '/api/memory/import', { package: exp.json, replace: true });
  assert.equal(r.status, 200); assert.equal(r.json.ok, true);
  const g = JSON.parse(fs.readFileSync(path.join(project, 'data', '记忆', 'mind_graph.json'), 'utf8'));
  assert.deepEqual(g.nodes, []);
});

server.close();
try { fs.rmSync(project, { recursive: true, force: true }); } catch {}
console.log('\n' + pass + '/' + (pass + failed) + ' 通过');
process.exit(failed ? 1 : 0);
