// 群聊专用：把星露谷（junimo）与手机（phone）工具从**工具清单里移除**。
//
// 为什么不用 guard 拒绝：guard 只在调用时拦截，schema 照样随每一步提示词发送（1~2 万 token）。
// 这里用 ctx.tools.restrict({ deny }) —— 它会把工具从模型可见清单里摘掉，prefill 才会真的变小。
//
// 这个插件只挂在 qq-chat-v2-group 预设里，所以只影响群聊会话；私聊仍是完整的 qq-chat-v2。
//
// 2026-11-13 修复：**必须声明 inject:['tools']**，否则 Cordis 会在 apply 阶段拒绝
// 「cannot get property "tools" without inject」，整个 preset 实例化失败，
// 群聊会话就建不出来（表现为「无法创建 DSH 会话」）。

export const name = 'group-tool-trim';
export const inject = ['tools'];

const DENY_PREFIXES = ['mcp__junimo__', 'mcp__phone__'];

export function apply(ctx) {
  if (typeof ctx.tools?.view !== 'function' || typeof ctx.tools?.restrict !== 'function') {
    console.error('[group-tool-trim] 宿主没有 tools.view/restrict，跳过（不影响聊天）');
    return;
  }
  const denied = new Set();
  let refreshing = false;
  let pending = false;

  const matches = (name) => DENY_PREFIXES.some((p) => name.startsWith(p));

  const refresh = () => {
    if (refreshing) { pending = true; return; }
    do {
      pending = false;
      refreshing = true;
      try {
        for (const name of ctx.tools.view().restrictableNames ?? []) {
          if (!matches(name) || denied.has(name)) continue;
          denied.add(name);
          try {
            ctx.tools.restrict({ deny: [name] });
          } catch (error) {
            console.error(`[group-tool-trim] 禁止 ${name} 失败: ${error?.message ?? error}`);
          }
        }
        if (denied.size) {
          console.log(`[group-tool-trim] 群聊已移除 ${denied.size} 个工具（星露谷/手机）`);
        }
      } finally {
        refreshing = false;
      }
    } while (pending);
  };

  if (typeof ctx.on === 'function') ctx.on('tools/change', refresh, { global: true });
  refresh();

  // 执行期兜底：万一有名字在 restrict 之后才注册进来，这里也拦住
  ctx.tools.guard?.((exec) => {
    const name = exec?.name;
    if (typeof name === 'string' && matches(name)) return `群聊会话不提供该工具（${name}）`;
  });
}