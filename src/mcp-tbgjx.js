// mcp-tbgjx.js — 群聊可选的“贴吧风格”素材和回合记录工具（MCP 端点，由 mcp-http-host.js 复用）。
//
// tbgjx_search 查询本地精选或实时参考；tbgjx_observe 显式记录明确针对性的原话；
// tbgjx_quotes 查询词库；tbgjx_round_close 结束某个人的这一轮表达。
// 公开版不自动采集桥接聊天原文；记录只写入 TBGJX_SKILL_DIR 或默认的技能目录。
// 不抓贴吧页面、不执行本地命令。

import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { tbgjxSearch } from './tbgjx-service.js';
import { observeInsult, searchQuotes, closeRound, formatObserve, formatQuotes } from './tbgjx-memory.js';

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
  const server = new McpServer({ name: 'tbgjx', version: '1.1.0' });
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

  server.tool(
    'tbgjx_observe',
    '贴吧模式第一步：只记录明确针对你的恶意原话。公开版不自动收集聊天，请显式传 text，并尽量带 groupId、senderId、messageId 定位。识别同一人本轮复读并给出不同回应角度；引用转述、玩笑、旁人插话不算；收口用 tbgjx_round_close。',
    {
      text: z.string().optional().describe('对方针对你的原话，原样传入（不要改写或摘要）。公开版不自动读取桥接聊天；调用方也可先显式记录有限入站缓存'),
      groupId: z.string().optional().describe('群标识；用于本轮按群隔离，建议显式传入'),
      senderId: z.string().optional().describe('发送者稳定标识；按人隔离，建议显式传入'),
      sender: z.string().optional().describe('对方群名片/昵称（可省略）'),
      messageId: z.string().optional().describe('这条消息的 messageId（可省略；传了可幂等去重）'),
    },
    async ({ text, groupId, senderId, sender, messageId }) => {
      try {
        const r = observeInsult({ text, groupId, senderId, sender, messageId });
        return { content: [{ type: 'text', text: formatObserve(r) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: '记录失败：' + (error?.message ?? error) }], isError: true };
      }
    }
  );

  server.tool(
    'tbgjx_quotes',
    '查贴吧模式存下来的明确针对性原话词库（只读，用于回看）：可按关键词、发送者、群过滤，按出现次数排序。',
    {
      query: z.string().optional().describe('关键词（模糊匹配，忽略标点空格）'),
      senderId: z.string().optional().describe('按发送者 QQ 过滤'),
      groupId: z.string().optional().describe('按群号过滤'),
      limit: z.number().int().min(1).max(50).optional().describe('返回条数，默认 10，最多 50'),
    },
    async ({ query, senderId, groupId, limit }) => {
      try {
        const r = searchQuotes({ query, senderId, groupId, limit });
        return { content: [{ type: 'text', text: formatQuotes(r, query) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: '查询失败：' + (error?.message ?? error) }], isError: true };
      }
    }
  );

  server.tool(
    'tbgjx_round_close',
    '发起者收口（认怂/停嘴/换话题/不再针对你/管理员叫停）时调用：结束他在本群的这一轮辱骂，返回本轮汇总（总条数、重复了几次、重复原话）。下一轮他再骂，重复计数从零开始。',
    {
      groupId: z.string().optional().describe('群号（可省略）'),
      senderId: z.string().optional().describe('对方 QQ 号'),
      sender: z.string().optional().describe('对方群名片/昵称（senderId 给不了时用这个）'),
    },
    async ({ groupId, senderId, sender }) => {
      try {
        const r = closeRound({ groupId, senderId, sender });
        return { content: [{ type: 'text', text: r.closed ? ('已结束本轮：共 ' + r.total + ' 条，重复 ' + r.repeatCount + ' 次。' + r.message) : r.message }] };
      } catch (error) {
        return { content: [{ type: 'text', text: '结束轮次失败：' + (error?.message ?? error) }], isError: true };
      }
    }
  );

  return server;
}

if (!globalThis.__mcpHostMode) {
  await createServer().connect(new StdioServerTransport());
}
