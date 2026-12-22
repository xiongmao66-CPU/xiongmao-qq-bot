// 私聊专用（qq-chat-v2）：把星露谷（junimo）/ B站（bili）/ 手机（phone）三组工具，
// 以及与 qq_send_message 功能重叠的 4 个发送工具从**默认工具清单**里摘掉，省掉每步的 schema token。
//
// 为什么不用 guard 拒绝：guard 只在调用时拦截，schema 照样随每一步提示词发送。
// 这里用 ctx.tools.restrict({ deny }) —— 它会把工具从模型可见清单里摘掉（restrict 返回 disposer，
// 可撤销）。为了让「摘掉 ≠ 功能没了」，本插件同时注册一个 qq_load_tools 工具：
// 模型需要时调用它（groups: junimo / bili / phone / senders / all），对应分组的
// restrict 被撤销，原来的工具恢复可见、可调用，功能保持不变。
//
// 必须声明 inject:['tools']，否则 Cordis 会在 apply 阶段报错。
// 只挂在 qq-chat-v2（私聊）预设里，群聊与其它预设不受影响。

export const name = 'private-chat-tool-trim';
export const inject = ['tools'];

const LOADER_NAME = 'qq_load_tools';

const GROUP_PREFIXES = {
  junimo: ['mcp__junimo__', 'junimo_'],
  bili: ['bili_'],
  phone: ['mcp__phone__'],
};
const GROUP_EXACT = {
  junimo: new Set(['junimo_doctor', 'junimo_focus', 'junimo_game_launch', 'junimo_load_save']),
  bili: new Set(),
  phone: new Set(),
  senders: new Set([
    'mcp__snowluma__qq_reply',
    'mcp__snowluma__qq_send_burst',
    'mcp__snowluma__qq_send_private_message',
    'mcp__snowluma__qq_send_group_message',
  ]),
};
const GROUPS = ['junimo', 'bili', 'phone', 'senders'];
const GROUP_LABELS = {
  junimo: '星露谷（游戏）工具',
  bili: 'B站工具',
  phone: '手机工具',
  senders: '与 qq_send_message 重叠的旧发送工具（qq_reply / qq_send_burst / qq_send_private_message / qq_send_group_message）',
};

export function groupOf(toolName) {
  if (typeof toolName !== 'string' || !toolName) return undefined;
  for (const g of GROUPS) {
    if (GROUP_EXACT[g]?.has(toolName)) return g;
    const prefixes = GROUP_PREFIXES[g];
    if (prefixes && prefixes.some((p) => toolName.startsWith(p))) return g;
  }
  return undefined;
}

export function apply(ctx) {
  if (typeof ctx.tools?.view !== 'function' || typeof ctx.tools?.restrict !== 'function') {
    console.error('[private-chat-tool-trim] 宿主没有 tools.view/restrict，跳过（不影响聊天）');
    return;
  }
  const denied = new Map(); // tool name -> disposer (restriction layer)
  const loadedGroups = new Set();
  let refreshing = false;
  let pending = false;

  // 对仍在清单里的目标工具逐个 restrict；已加载（已恢复）的分组跳过。
  const refresh = () => {
    if (restoring) return;
    if (refreshing) { pending = true; return; }
    do {
      pending = false;
      refreshing = true;
      try {
        let count = 0;
        for (const toolName of ctx.tools.view().restrictableNames ?? []) {
          if (toolName === LOADER_NAME) continue;
          const g = groupOf(toolName);
          if (!g || loadedGroups.has(g) || denied.has(toolName)) continue;
          try {
            const d = ctx.tools.restrict({ deny: [toolName] });
            denied.set(toolName, typeof d === 'function' ? d : null);
            count++;
          } catch (error) {
            console.error(`[private-chat-tool-trim] 隐藏 ${toolName} 失败: ${error?.message ?? error}`);
          }
        }
        if (count) console.log(`[private-chat-tool-trim] 私聊已隐藏 ${count} 个工具（可在需要时用 ${LOADER_NAME} 恢复）`);
      } finally {
        refreshing = false;
      }
    } while (pending);
  };

  let restoring = false;
  const restoreGroup = (group) => {
    restoring = true;
    try {
    // 先标记「已加载」，再调用 disposer：disposer 会同步触发 tools/change → refresh，
    // 若此时 loadedGroups 还不含该组，refresh 会把刚还原的工具又隐藏回去（重入踩踏）。
    loadedGroups.add(group);
    const restored = [];
    for (const [toolName, disposer] of [...denied.entries()]) {
      if (groupOf(toolName) !== group) continue;
      denied.delete(toolName);
      try {
        if (typeof disposer === 'function') disposer();
        restored.push(toolName);
      } catch (error) {
        console.error(`[private-chat-tool-trim] 恢复 ${toolName} 失败: ${error?.message ?? error}`);
      }
    }
    return restored;
    } finally { restoring = false; }
  };

  if (typeof ctx.on === 'function') ctx.on('tools/change', refresh, { global: true });
  refresh();

  // 执行期兜底：被隐藏的工具在恢复前拒绝执行，并提示如何按需加载。
  ctx.tools.guard?.((exec) => {
    const toolName = exec?.name;
    if (typeof toolName !== 'string' || !toolName) return undefined;
    const g = groupOf(toolName);
    if (g && !loadedGroups.has(g)) {
      return `私聊会话默认不启用该工具（${toolName}）。如需使用，请先调用 ${LOADER_NAME} 加载分组 "${g}"（${GROUP_LABELS[g]}），再调用它。`;
    }
    return undefined;
  });

  // 按需加载器：默认常驻工具清单（只占一个很小的 schema），按分组恢复原工具。
  const definition = {
    name: LOADER_NAME,
    description:
      '私聊按需加载工具。本会话默认只提供精简后的工具清单；星露谷（junimo）、B站（bili）、手机（phone）以及 3 个与 qq_send_message 重叠的旧发送工具已从默认清单隐藏。' +
      '需要用到这些能力时先调用本工具加载对应分组，它们就会恢复可见并可正常调用：groups=["junimo"]=星露谷/游戏工具（如需先加载再 junimo_game_launch / junimo_load_save）；["bili"]=B站工具（bili_look / bili_dm 等）；' +
      '["phone"]=手机工具（mcp__phone__*）；["senders"]=旧发送工具（qq_reply / qq_send_burst / qq_send_private_message / qq_send_group_message）；["all"]=全部。' +
      '加载后在本次会话内有效，之后直接调用原工具即可，不用重复加载。',
    parameters: {
      type: 'object',
      properties: {
        groups: {
          type: 'array',
          description: '要加载的分组：junimo / bili / phone / senders / all',
          items: { type: 'string', enum: [...GROUPS, 'all'] },
          minItems: 1,
        },
      },
      required: ['groups'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          loaded: { type: 'array', items: { type: 'string' } },
          tools: { type: 'array', items: { type: 'string' } },
          message: { type: 'string' },
        },
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: String(value?.message ?? '') }],
    },
    async execute(args) {
      const requested = Array.isArray(args?.groups) ? args.groups : [];
      const targets = requested.includes('all') ? GROUPS.filter((g) => !loadedGroups.has(g)) : [...new Set(requested.filter((g) => GROUPS.includes(g)))];
      const loaded = [];
      const restoredTools = [];
      for (const g of targets) {
        if (loadedGroups.has(g)) { loaded.push(g); continue; }
        // 先刷新，确保刚注册进来的全局工具也能被识别并恢复
        refresh();
        const restored = restoreGroup(g);
        if (restored.length) { loaded.push(g); restoredTools.push(...restored); }
        else { loaded.push(g); }
      }
      const refreshed = () => (ctx.tools.view().visible ? [...ctx.tools.view().visible.keys()] : []);
      setTimeout(() => { try { refresh(); } catch {} }, 0);
      setTimeout(() => { try { refresh(); } catch {} }, 200);
      const nowVisible = refreshed().filter((n) => groupOf(n));
      const message = loaded.length
        ? `已加载分组：${loaded.map((g) => g + '（' + GROUP_LABELS[g] + '）').join('、')}。现在可用：${nowVisible.join(', ') || '（新工具将在下一步生效）'}`
        : `没有加载任何分组。可选：${GROUPS.join(' / ')} / all`;
      return { ok: true, loaded, tools: nowVisible, message };
    },
  };

  try {
    const regDisposer = ctx.tools.register(definition);
    console.log(`[private-chat-tool-trim] 已注册按需加载工具 ${LOADER_NAME}`);
    if (typeof regDisposer === 'function') {
      // 插件卸载时注销 loader（由 Cordis effect 管理，正常不需要手动调用）
    }
  } catch (error) {
    console.error(`[private-chat-tool-trim] 注册 ${LOADER_NAME} 失败: ${error?.message ?? error}`);
  }
}