// 记忆 MCP server（stdio）——「L1 识海」的写入/召回/养护入口。
//
// 与 L2 日记的分工：
//   · 日记 = 她自己每天写的完整叙事，原文不动；
//   · 识海 = 一条一条可检索的事实/偏好/约定，带权重、会衰减、会被强化。
// 记忆全部存本地：data\记忆\mind_graph.json（可用 config.json 的 memory.dir 改位置）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { remember, recall, consolidate, stats, memoryDir, correctMemory } from './memory-graph.js';
import { updateRelation, relationLine, getRelation, STAGES, pruneRelations } from './relations.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

export function createServer() {
const server = new McpServer({ name: 'memory', version: '0.1.0' });

server.tool(
  'memory_remember',
  '往你的长期记忆里记一条事实/偏好/约定（不是流水账，也不是聊天记录）。只记以后真的用得上的：他喜欢什么、讨厌什么、答应过什么、发生过什么改不了的事。一句一条，≤200 字；能归到 core/important/normal 就选，拿不准用 normal。',
  {
    text: z.string().min(1).max(200).describe('一条事实，一句话说清楚，比如「熊猫讨厌被叫大肥鱼时会闷一会儿」'),
    level: z.enum(['core', 'important', 'normal']).optional().describe('core=永远记得的身份级事实；important=重要偏好/约定；normal=普通小事（默认）'),
    tags: z.array(z.string()).max(8).optional().describe('几个短标签，方便以后串起来，比如 ["熊猫","称呼","雷点"]'),
    raw: z.string().max(80).optional().describe('可选：当时的原话摘要，方便以后对得上'),
    change: z.string().max(200).optional().describe('可选：这条记忆让你以后怎么改（要能验证），比如「以后先看来源日志，不靠语气猜」'),
    source: z.enum(['owner', 'web', 'self', 'book']).optional().describe('这条从哪来的：owner=他明说的（默认，直接生效）；self=你自己推断/总结的（进候选，要再确认一次才算数）'),
    supersedes: z.string().optional().describe('可选：这条是用来取代哪一条记忆的 id（事实变了就用它，别新旧并存）'),
    kind: z.enum(['trait', 'fact', 'event', 'pending', 'note', 'stance', 'knowledge']).optional().describe('这条属于哪类：trait=性格习惯喜好 / fact=他告诉过你的事 / event=一起经历过的事 / pending=没做完的约定 / stance=你的态度或看法（可并存多条、可修正）/ knowledge=跟具体人无关的普遍知识（技巧、设定、资料，带 source 与 url）/ note=其它（默认）'),
    url: z.string().max(300).optional().describe('仅 kind=knowledge 时：来源链接（网上查到的尽量给）'),
    dueAt: z.string().max(20).optional().describe('只有 kind=pending 时用：约定的时间，YYYY-MM-DD。未了结的约定不会被遗忘曲线淡掉'),
    provenance: z.enum(['observed', 'told', 'inferred', 'unknown']).optional()
      .describe('这条的来源分级：observed=你亲眼看到/自己做到的（工具回执、画面）；told=别人告诉你的、转述、网上看的；inferred=你自己推测总结的；unknown=不确定。不填会按 source 推导'),
    refs: z.array(z.string().max(120)).max(3).optional()
      .describe('证据引用（最多 3 条）：能回溯到原处的短标识，比如「群聊 711749263 第 2843 条」「https://…」')
  },
  async ({ text, level, tags, raw, change, source, supersedes, kind, dueAt, provenance, refs, url }) => {
    try {
      const src = source ?? 'owner';
      // 2026-12-16：kind=knowledge 的普遍知识自动带「知识」标签；source 默认 self（模型总结）。
      const kk = kind === 'knowledge';
      const tagList2 = kk ? [...new Set([...(tags ?? []), '知识'])] : (tags ?? []);
      const r = remember({ text, level: level ?? (kk ? 'important' : 'normal'), tags: tagList2, source: src, raw: raw ?? '', change: change ?? '', supersedes: supersedes ?? '', kind: kind ?? 'note', dueAt: dueAt ?? '', url: url ?? '', provenance: provenance ?? '', refs: refs ?? [] });
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true, merged: r.merged, promoted: !!r.promoted, id: r.node.id, level: r.node.level, kind: r.node.kind, prov: r.node.prov, dueAt: r.node.dueAt ?? null, status: r.node.status ?? 'active' }, null, 2) }] };
    } catch (e) {
      return { content: [{ type: 'text', text: `记不进去：${e?.message ?? e}` }], isError: true };
    }
  }
);

server.tool(
  'memory_correct',
  '纠正记忆：事实变了/记错了/你自己推断的想确认时用它——不要靠再写一条把旧的挤掉。三种动作：supersede（用新说法替换旧条，旧的留档不再召回）、invalidate（这条是错的，以后别再当依据）、confirm（把候选记忆确认为正式记忆）。尽量少用，只在真的变了时用。',
  {
    action: z.enum(['supersede', 'invalidate', 'confirm']).describe('supersede=替换 / invalidate=判错 / confirm=确认候选'),
    id: z.string().describe('要改的那条记忆的 id（memory_recall 结果里带的 id）'),
    text: z.string().max(200).optional().describe('supersede 时的新说法；不填就用原文'),
    reason: z.string().max(200).optional().describe('为什么变（会记进这条记忆的「变」里）')
  },
  async ({ action, id, text, reason }) => {
    try {
      const r = correctMemory({ action, id, text: text ?? '', reason: reason ?? '' });
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true, action: r.action, id: r.node?.id, status: r.node?.status }, null, 2) }] };
    } catch (e) {
      return { content: [{ type: 'text', text: `改不了：${e?.message ?? e}` }], isError: true };
    }
  }
);

server.tool(
  'memory_recall',
  '按关键词/话题翻自己的长期记忆（识海 + 日记）。想确认“他以前说过什么”“这事我们是不是聊过”时用。命中的记忆会被强化（以后更容易想起来）。',
  {
    query: z.string().min(1).describe('要回忆什么，直接写句子也行'),
    limit: z.number().int().min(1).max(10).optional().describe('最多几条，默认 4')
  },
  async ({ query, limit }) => {
    const r = recall(query, { limit: limit ?? 4 });
    const lines = [];
    for (const { node, score } of r.nodes) {
      // 2026-11-12：带上牢固度（FSRS-5 的可提取度 R）和分类，让她知道哪条已经有点淡了
      const extra = [
        node.kind && node.kind !== 'note' ? `类 ${node.kind}` : '',
        Number.isFinite(node.retrievability) ? `牢固 ${Math.round(node.retrievability * 100)}%` : '',
        node.dueAt ? `约定 ${node.dueAt}` : '',
      ].filter(Boolean).join('｜');
      lines.push(`· [${node.level}] ${node.text}（相关度 ${score}${extra ? `｜${extra}` : ''}｜id ${node.id}）`);
    }
    for (const d of r.diary) lines.push(`· [日记 ${d.time}] ${d.title ? d.title + '：' : ''}${d.content}`);
    for (const t of r.transcript ?? []) lines.push(`· [对话记录] ${t}`);
    for (const d of r.digest ?? []) lines.push(`· [旧摘要 ${new Date(d.at).toLocaleString('zh-CN', { hour12: false })}] ${d.text}`);
    return { content: [{ type: 'text', text: lines.length ? lines.join('\n') : '没翻到相关的记忆。' }] };
  }
);



server.tool(
  'relation_update',
  '更新你和某人的关系档位（群聊/私聊共用一份，别每次聊天都改，只在关系真的变了时调）。数值 0-100，档位可按数值自动推。',
  {
    person: z.string().max(40).describe('对象，默认 owner（老爸）'),
    closeness: z.number().min(0).max(100).optional().describe('亲密度 0-100'),
    possessiveness: z.number().min(0).max(100).optional().describe('关注度 0-100（可选）'),
    trust: z.number().min(0).max(100).optional().describe('信任 0-100'),
    stage: z.enum(['陌生','熟悉','信任','暧昧','亲密','恋人']).optional().describe('档位；不填则按亲密度推'),
    note: z.string().max(120).optional().describe('一句话说明为什么变')
  },
  async ({ person, closeness, possessiveness, trust, stage, note }) => {
    const r = updateRelation({ person: person ?? 'owner', closeness, possessiveness, trust, stage, note });
    return { content: [{ type: 'text', text: JSON.stringify({ ok: true, relation: r }, null, 2) }] };
  }
);

server.tool(
  'memory_stats',
  '看自己的记忆库有多大、最强的是哪几条（只读）。',
  {},
  async () => ({ content: [{ type: 'text', text: JSON.stringify(stats(), null, 2) }] })
);

server.tool(
  'memory_consolidate',
  '养护记忆：合并重复的、淘汰太旧太轻的。管理员让你整理记忆时再调，别自己频繁跑。',
  {
    abstract: z.boolean().optional().describe('是否顺便把同一标签下的多条抽象成一条规律（默认 false）')
  },
  async ({ abstract }) => {
    const r = consolidate({ abstract: abstract === true });
    return { content: [{ type: 'text', text: JSON.stringify({ ok: true, ...r }, null, 2) }] };
  }
);
return server;
}

// —— 2026-11-17：MCP 合并 ——
// 注册逻辑抽成 createServer()，由 src/mcp-http-host.js 在同一个进程里按
// StreamableHTTP 端点复用；直接 node src/mcp-xxx.js 仍然是 stdio 服务，
// 所以 kl 的配置随时能退回 command 模式（这里不用改）。
if (!globalThis.__mcpHostMode) {
  await createServer().connect(new StdioServerTransport());
}


// （stdio 入口已移到上面的守卫里）
