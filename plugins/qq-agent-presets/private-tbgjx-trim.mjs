// 私聊专用（qq-chat-v2）：把「贴吧怼人」MCP 工具从工具清单里摘掉。
//
// 背景：tbgjx 是群聊专用素材库（被阴阳/被骂/被强制成人模式时用），私聊不需要，
// 每多一个工具 schema 就多一份 prefill。这里用 ctx.tools.restrict({deny}) 从模型可见
// 清单移除，并加执行期 guard 兜底——与 private-vision-trim.mjs / group-tool-trim.mjs 同型。
// 必须声明 inject:['tools']，否则 Cordis apply 阶段拿不到 tools 会让预设实例化失败。

export const name = 'private-tbgjx-trim';
export const inject = ['tools'];

const DENY_PREFIX = 'mcp__tbgjx__';

export function apply(ctx) {
  if (typeof ctx.tools?.view !== 'function' || typeof ctx.tools?.restrict !== 'function') {
    console.error('[private-tbgjx-trim] 宿主没有 tools.view/restrict，跳过（不影响聊天）');
    return;
  }
  const denied = new Set();
  let refreshing = false;
  let pending = false;

  const matches = (name) => typeof name === 'string' && name.startsWith(DENY_PREFIX);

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
            console.error(`[private-tbgjx-trim] 禁止 ${name} 失败: ${error?.message ?? error}`);
          }
        }
        if (denied.size) {
          console.log(`[private-tbgjx-trim] 私聊已移除 ${denied.size} 个工具（贴吧怼人）`);
        }
      } finally {
        refreshing = false;
      }
    } while (pending);
  };

  if (typeof ctx.on === 'function') ctx.on('tools/change', refresh, { global: true });
  refresh();

  ctx.tools.guard?.((exec) => {
    const name = exec?.name;
    if (matches(name)) return `私聊会话不提供该工具（${name}）`;
  });
}
