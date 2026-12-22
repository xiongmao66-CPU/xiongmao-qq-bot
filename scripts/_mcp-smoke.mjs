import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

// 2026-12-18：补上 12/17 新增的 tbgjx（1 个工具 tbgjx_search），共 8 个端点 / 59 个工具。
const NAMES = ['snowluma', 'snowluma-host', 'web-search-safe', 'tbgjx', 'diary', 'gallery', 'memory', 'phone'];
let total = 0;
for (const name of NAMES) {
  const client = new Client({ name: 'smoke-' + name, version: '0.0.1' }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(new URL('http://127.0.0.1:3100/mcp/' + name));
  try {
    await client.connect(transport);
    const r = await client.listTools();
    const tools = (r.tools || []).map((t) => t.name);
    total += tools.length;
    console.log(name.padEnd(16), String(tools.length).padStart(3), '个工具 |', tools.slice(0, 4).join(', ') + (tools.length > 4 ? ' …' : ''));
  } catch (e) {
    console.log(name.padEnd(16), '❌', String(e?.message ?? e).slice(0, 120));
  } finally {
    try { await client.close(); } catch {}
  }
}
console.log('合计', total, '个工具');
