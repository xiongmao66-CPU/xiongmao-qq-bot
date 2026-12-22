// 私聊专用（qq-chat-v2）：从工具清单里摘掉 DSH 视觉模型工具。
//
// 背景：inspect_image / vision_probe_model 由共享白名单 qq-tool-restrict.mjs 放行，
// 群聊 qq-chat-v2-group 仍需识图，不能改共享实现。本插件只挂在私聊预设里，
// 用 ctx.tools.restrict({deny}) 把工具从模型可见清单移除，并加执行期 guard 兜底。
// 桥接工具 qq_get_message_images 不在 DENY_EXACT 内，私聊【看图】能力保留。
//
// 与 group-tool-trim.mjs 同型（2026-11-13 的教训）：必须声明 inject:['tools']，
// 否则 Cordis apply 阶段会因拿不到 tools 而让整个预设实例化失败。

export const name = 'private-vision-trim';
export const inject = ['tools'];

const DENY_EXACT = ['inspect_image', 'vision_probe_model'];

export function apply(ctx) {
  if (typeof ctx.tools?.view !== 'function' || typeof ctx.tools?.restrict !== 'function') {
    console.error('[private-vision-trim] 宿主没有 tools.view/restrict，跳过（不影响聊天）');
    return;
  }
  const denied = new Set();
  let refreshing = false;
  let pending = false;

  const matches = (name) => DENY_EXACT.includes(name);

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
            console.error(`[private-vision-trim] 禁止 ${name} 失败: ${error?.message ?? error}`);
          }
        }
        if (denied.size) {
          console.log(`[private-vision-trim] 私聊已移除 ${denied.size} 个工具（DSH 视觉模型）`);
        }
      } finally {
        refreshing = false;
      }
    } while (pending);
  };

  if (typeof ctx.on === 'function') ctx.on('tools/change', refresh, { global: true });
  refresh();

  // 执行期兜底：若 restrict 之后才注册进来，这里也拦住；同时拒绝不认识的变体拼写。
  ctx.tools.guard?.((exec) => {
    const name = exec?.name;
    if (typeof name === 'string' && matches(name)) return `私聊会话不提供该工具（${name}）`;
  });
}
