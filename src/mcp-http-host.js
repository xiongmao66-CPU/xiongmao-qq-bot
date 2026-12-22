// MCP 合并宿主（2026-11-17）
//
// 背景：机器人原来用 8 个独立 MCP 服务（7 个我们自己的 + junimo），每个都是
// 单独的 node.exe，实测占 ~250ms 启动时间和 200~300MB 常驻内存。
//
// 做法：把这 7 个服务**跑在同一个进程里**，每个仍然暴露一个独立的
// StreamableHTTP 端点（/mcp/<name>）。DSH 的 MCP 客户端配置里只把
// `command+args` 换成 `url`，serverName 不变 ⇒ 工具名还是
// mcp__snowluma__qq_send_message 这一套，**命名空间和习惯全部保留**，
// qq-tool-restrict 的 SAFE_PREFIXES、她提示词里的工具名都不用动。
//
// 为什么是 HTTP 而不是 stdio 合并：stdio 一条连接只有一个 server 实例，
// 合并就必然合并命名空间；HTTP 可以「一进程多端点」，才能保住前缀。
//
// 退化路径：不用这个宿主时，把 kl 的 cordis.patch.yml 改回 command 形态即可，
// 每个 mcp-*.js 里仍然保留 stdio 入口（见各文件的 __mcpHostMode 守卫）。

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

// 必须先置位再 import：各 mcp-*.js 底部有这个守卫，置位后它们不再抢 stdin/stdout。
globalThis.__mcpHostMode = true;

const ENDPOINTS = {
  snowluma: './mcp-snowluma-safe.js',
  'snowluma-host': './mcp-host-server.js',
  'web-search-safe': './mcp-web-search-safe.js',
  diary: './mcp-diary.js',
  gallery: './mcp-gallery.js',
  memory: './mcp-memory.js',
  phone: './mcp-phone.js',
  tbgjx: './mcp-tbgjx.js',
};

const MODULES = {};
for (const [name, spec] of Object.entries(ENDPOINTS)) {
  MODULES[name] = await import(spec);
}

export const MCP_ROUTE_PREFIX = '/mcp/';
export const MCP_ENDPOINT_NAMES = Object.keys(MODULES);

// 日志出口：桥接启动时注入自己的 log()（写 state/bridge.log）；
// 单独跑这个文件时退回 console.log。宿主不直接 import 桥接，保持可独立运行。
let mcpLog = (m) => { try { console.log(m); } catch {} };
export function setMcpLogger(fn) { if (typeof fn === 'function') mcpLog = fn; }

function sendJson(res, code, obj) {
  if (res.headersSent) {
    try { res.end(); } catch {}
    return;
  }
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.length),
    'connection': 'close',
  });
  res.end(body);
}

/**
 * 处理 /mcp/<name> 请求。命中返回 true（调用方直接 return），不命中返回 false。
 * 无状态模式：每个 POST 新建一个 server + transport，请求结束就释放。
 */
export async function handleMcpRequest(req, res, url) {
  if (!url || typeof url.pathname !== 'string' || !url.pathname.startsWith(MCP_ROUTE_PREFIX)) return false;
  const name = decodeURIComponent(url.pathname.slice(MCP_ROUTE_PREFIX.length)).replace(/\/+$/, '');
  const mod = MODULES[name];
  if (!mod || typeof mod.createServer !== 'function') {
    sendJson(res, 404, { error: 'unknown mcp endpoint: ' + name, endpoints: MCP_ENDPOINT_NAMES });
    return true;
  }
  if (req.method !== 'POST') {
    // 无状态模式下没有会话、也没有服务端推送流；GET/DELETE 直接拒绝（客户端会回落到 POST）。
    sendJson(res, 405, { error: 'stateless streamable-http endpoint: use POST' });
    return true;
  }
  let body;
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    body = raw ? JSON.parse(raw) : undefined;
  } catch {
    sendJson(res, 400, { error: 'invalid JSON body' });
    return true;
  }
  // 每次 DSH 连上来握手只打一行，方便以后确认「哪个端点没连上」；工具调用不打，免得刷屏。
  if (body && typeof body === 'object' && body.method === 'initialize') {
    mcpLog(`[mcp-host] ${name} initialize`);
  }
  const server = mod.createServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    try { transport.close(); } catch {}
    try { server.close(); } catch {}
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (error) {
    sendJson(res, 500, { error: String(error?.message ?? error) });
  }
  return true;
}

// 单独跑（调试/验证用）：node src/mcp-http-host.js
const isMain = (() => {
  try { return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; }
})();
if (isMain) {
  const port = Number(process.env.MCP_HOST_PORT) || 3110;
  const server = http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url ?? '/', 'http://127.0.0.1:' + port); } catch {
      sendJson(res, 400, { error: 'bad url' });
      return;
    }
    if (!(await handleMcpRequest(req, res, url))) {
      sendJson(res, 200, { ok: true, host: 'mcp-http-host', endpoints: MCP_ENDPOINT_NAMES });
    }
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`[mcp-host] http://127.0.0.1:${port}/mcp/<name>  endpoints: ${MCP_ENDPOINT_NAMES.join(', ')}`);
  });
}
