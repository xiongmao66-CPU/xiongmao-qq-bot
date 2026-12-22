// mcp-tbgjx.js — 群聊专用「贴吧怼人」查询工具（MCP 端点，由 src/mcp-http-host.js 在桥接进程内复用）。
//
// 只有一个只读工具 tbgjx_search：给群聊里被阴阳/被骂时的回复当参考素材库。
// 本地精选语料优先；本地没有命中才用贴吧实时搜索兜底（webSearch → anysearch，带 10 分钟缓存）。
// 私聊不注册本端点（preset 里用 trim 插件摘掉；见 qq-agent-presets/private-tbgjx-trim.mjs）。
//
// 不暴露任何写操作、不抓贴吧页面（实测 403）、不执行本地命令。

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { tbgjxSearch } from './tbgjx-service.js';

function projectRoot() {
  try {
    const entry = String(process.argv[1] ?? '');
    if (entry) {
      const dir = path.dirname(path.resolve(entry));
      if (path.basename(dir) === 'src') return path.dirname(dir);
    }
  } catch {}
  return process.cwd();
}

export function createServer() {
  const server = new McpServer({ name: 'tbgjx', version: '1.0.0' });
  server.tool(
    'tbgjx_search',
    '贴吧风格对喷素材库（只在群聊中被明确冒犯且命中技能条件时使用，返回 1~3 条短句作为语气参考；不要照抄，先判断语境）。',
    {
      query: z.string().describe('短查询词：场景或关键词，如 阴阳 / 被骂 废物 / 强制成人 / 命令 使唤'),
      limit: z.number().int().min(1).max(8).optional().describe('返回条数，默认 3，最多 8'),
      scene: z.string().optional().describe('可选：限定场景（阴阳/被骂/强制成人/命令/装懂/炫耀/伸手/emo/理中客/感谢/低俗/套话）'),
      level: z.enum(['light', 'mid', 'heavy']).optional().describe('可选：限定力度'),
    },
    async ({ query, limit, scene, level }) => {
      try {
        const result = await tbgjxSearch(query, { limit: limit ?? 3, scene, level, root: projectRoot() });
        const head = result.source === 'local'
          ? '【本地精选】参考素材（学腔调，别照抄）：'
          : result.source === 'tieba-live'
            ? '【贴吧实时】搜索结果（标题+摘要，仅参考）：'
            : '';
        return { content: [{ type: 'text', text: (head ? head + '\n' : '') + result.text }] };
      } catch (error) {
        return { content: [{ type: 'text', text: '检索失败：' + (error?.message ?? error) }], isError: true };
      }
    }
  );
  return server;
}

if (!globalThis.__mcpHostMode) {
  await createServer().connect(new StdioServerTransport());
}
