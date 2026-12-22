// QQ 桥接安全硬边界：只允许 QQ MCP 工具与少量无害模型侧工具。
//
// 本文件是 qq-agent-presets bundle 里的**唯一权威实现**，由 qq-chat / qq-chat-v2 两个
// agent preset 的 qq-tool-restrict 行共同引用（dsh/agent-presets/<preset>/qq-tool-restrict.mjs
// 只是个 re-export 壳，避免出现两份会漂移的实现）。
//
// 为什么引用方式是「包名/子路径」而不是 `./qq-tool-restrict.mjs`（DSH 0.1.7 的机制变化）：
//   0.1.5 的 preset 是 ~/.dsh/.agent-presets/<preset>/ 目录，相对名按 preset 目录解析；
//   0.1.7 的 preset 变成一条 loader 行，子行 name 按**声明它的 loader 上下文**
//   （= profile 目录 file:///…/.dsh/profiles/<profile>/）解析，因此 `./x.mjs` 会去找
//   profile 根目录下的文件（不存在）。bundle patch 文件只对 insert 行自己的 name 做
//   「相对 patch 文件锚定」（dsh-app-boot 的 anchorInsertedPluginNames），不会走进
//   preset 行的 config.plugins —— 所以守卫只能用**从 profile 目录可解析的裸说明符**。
//   该包以 link: 依赖注册在 profile package.json，node_modules junction 由
//   scripts/setup-dsh.mjs（或 dsh-super-injector 的 dev_heal_links）维护：
//   不写死任何绝对路径，仓库搬家后重建链接即可。
// 作用：
//  1) 用 tools.restrict 把本地执行/文件类工具与开发工具从**工具清单**里隐藏（注册期）；
//  2) 用 tools.guard 白名单兜底：任何不在允许范围内的工具，执行时一律拒绝。
//
// ⚠️ 第 1 条是铁律 L7 的落点，不是"附注"：仿真会话的 preset 永不包含本地工具。
//    `tools.guard` 只能拒绝**执行**，工具名仍会出现在模型的 schema 里——
//    那既不满足"仿真会话不得拥有本地执行能力"的注册期要求，也会诱导模型去调它。
//    所以本地工具必须同时出现在下面的 restrict 名单里。
import { protectedFileReason } from './protected-paths.mjs'

export const name = 'qq-tool-restrict'

export const inject = ['tools']

/**
 * 本地执行 / 文件访问 / 进程控制类工具：仿真会话**不得**拥有。
 *
 * 名字**逐个核对过** DSH 0.1.7-rc.2 实际注册的工具名（来源包见每条注释），
 * 不是凭印象列举。教训：本名单初版把 `pwsh_persistent`/`bash_persistent`/
 * `cordis`/`goal_write`/`goal_read` 当成工具名，这五个**根本不存在**——
 * 而 `tools.restrict()` 对未知名字会抛错、被下面的 try/catch 逐个吞掉，
 * 于是坏名字**静默失效**。`test-preset-local-tools.mjs` 现在会把本数组与
 * DSH 真实工具名集合求差，专门防这类拼写假名。
 *
 * 2026-09-27 针对 0.1.7-rc.2 重新对账（不是逐个打补丁）：`dsh-tool-cordis` 仍在，
 * 但 `cordis_define`/`cordis_undefine`/`cordis_run`/`cordis_stop` 四个名字**已被删除**，
 * 现在只注册 `cordis_inspect_list`/`cordis_inspect_query`——旧名字留在名单里
 * 只会换来四条静默失效的 restrict（正是本名单最怕的失败模式），
 * 而新名字能读宿主运行期状态，属于必须隐藏的那一类，所以是**替换**不是删除。
 * 同一轮对账还补上了 0.1.7 新增的两个能力：
 *   - `load_workspace_dependencies`（自带 Python/Node/pnpm 的绝对路径 ⇒ 等于递上执行能力）
 *   - `list_subagent_models`（派生 agent 家族，暴露宿主模型路由配置）
 *
 * 来源包（0.1.7-rc.2）：
 *   dsh-tool-pwsh / -pwsh-persistent   → pwsh（persistent 变体注册的就是 "pwsh"）
 *   dsh-tool-bash / -bash-persistent   → bash（同上）
 *   dsh-tool-fs                        → read / read_image / write / edit
 *   dsh-tool-fs-search                 → glob / grep
 *   dsh-tool-str-replace-editor        → str_replace_editor
 *   dsh-tool-workspace-dependencies    → load_workspace_dependencies
 *                                        （返回内置 Python/Node/pnpm 的绝对路径）
 *   dsh-tool-subagent                  → subagent / subagent_fork / list_subagent_models
 *   dsh-tool-subagent-control          → send_message / interrupt_agent / list_agents
 *   dsh-tool-workflow / -ralph         → workflow / ralph
 *   dsh-tool-jobs                      → job_list / job_output / job_kill
 *   dsh-tool-todo / -skill / -present  → todo_write / skill / present
 *   dsh-tool-goal                      → get_goal / create_goal / update_goal
 *   dsh-tool-cordis                    → cordis_inspect_list / cordis_inspect_query
 *                                        （读宿主运行期状态；0.1.7 已无装载类工具名）
 *   dsh-plugin-guard（web profile bundle）→ dsh_snapshot / dsh_rollback / incident_resolved
 *                                        （读写 package.json/lockfile/patch 并 **spawn pnpm**）
 *   dsh-mode-boost（已装插件，当前未进 bundles）→ dev_mode_set / _status / _subagent
 *                                        （dev_mode_subagent 会派生 agent）
 *
 * ⚠️ 硬证据：2026-08-29 的一次 **qq-chat-v2 仿真会话**记录下来的工具清单里，
 * 除了 MCP 工具就只有 `ask_user_question`、`todo_write`、`dev_mode_*`、
 * `dsh_rollback`、`dsh_snapshot`、`incident_resolved`。也就是说
 * **`dsh_snapshot`/`dsh_rollback` 真的进过仿真会话的 schema**——本名单初版漏了它们。
 *
 * 2026-09-29 针对 DSH 0.2.0-rc.2 重新对账（同样不是逐个打补丁，而是拿安装包重扫）。
 * 对账工具：`node scripts/scan-dsh-tool-names.mjs`（可重复运行；它从已安装的
 * `@deepseek-ai/dsh-*` 里抽真实工具名，与本名单求双向差）。
 * 该轮结论：**旧名字全部还在**（0 个假名，0.1.7 那次替换后没有再次改名），
 * 但 0.2.0 的包里多出 13 个「危险语义」名字是名单没覆盖的，逐条判定如下：
 *
 *   ① 真的会进仿真会话、必须隐藏的（它们在**全局层**，所有 preset 都继承）：
 *      · `list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource`
 *        —— `dsh-base` 的 `mcp-resources` 行**默认启用**（cordis.patch.yml 里没有
 *        disabled），所以每个 QQ 会话都会继承这三个工具。`read_mcp_resource` 的
 *        `server` 参数可以指向**任意已配置的 MCP server**：用户一旦挂了
 *        filesystem 之类的能力型 MCP，QQ 群就通过它拿到了文件读取权。
 *        这正是 L7 要挡的那类越权路径，因此必须从 schema 里隐藏。
 *   ② 会派生 agent / 执行外部代码（当前只在 DSH 自带 preset 里挂载，QQ preset 不挂；
 *      列进来是**回归网**：别的 composition 一旦把它们推进全局层就被挡住）：
 *      · `subagent_codex` / `subagent_claude_code`（Codex / Claude Code 子智能体）
 *      · `spawn_teammate` / `team_task_create|get|list|update`（实验性 Team 模式）
 *   ③ 等于把插件装载权交出去 ⇒ 任意代码执行：
 *      · `plugin_manager`（安装/卸载/启停插件，内部会 spawn pnpm）
 *   ④ 无人值守的自我调度（`dsh-schedule`，0.2.0 起是可选 bundle）：
 *      · `schedule_create` / `schedule_list` / `schedule_update` / `schedule_delete`
 */
const LOCAL_EXECUTION_TOOLS = [
  // shell / 进程
  'pwsh', 'bash',
  // 文件读写
  'read', 'read_image', 'write', 'edit', 'str_replace_editor',
  // 文件检索
  'glob', 'grep',
  // 自带运行时（Python/Node/pnpm 的绝对路径）⇒ 等于把"跑代码"递给模型
  'load_workspace_dependencies',
  // 派生 agent 与编排（都能间接拿到 shell）
  'subagent', 'subagent_fork', 'list_subagent_models',
  'send_message', 'interrupt_agent', 'list_agents',
  'workflow', 'ralph',
  // 插件/cordis 运行期检查：能读宿主状态（0.1.7 起只有这两个名字）
  'cordis_inspect_list', 'cordis_inspect_query',
  // 本机文件 + 进程：plugin-guard 会改写配置并 spawn pnpm
  'dsh_snapshot', 'dsh_rollback', 'incident_resolved',
  // 会话/交付/任务面
  // 注意：`todo_write` 与 `ask_user_question` **故意不在**此名单——它们是下面
  // SAFE_EXACT 允许的无害模型侧工具，两边不能自相矛盾。
  'job_list', 'job_output', 'job_kill', 'present',
  // 2026-12-05：'skill' 从这里移出、改列入 SAFE_EXACT。理由与 todo_write 同型——
  // 它只是把**已登记的技能根**下的 SKILL.md 读进上下文，不写文件、不进 shell；
  // 技能根本身由 preset 的 skill-filesystem 行写死（当前只有 persona-skill 一条）。
  'get_goal', 'create_goal', 'update_goal',
  // 0.2.0 新增对账（见上方长注释的 4 类判定）：
  //   ① 全局层默认启用 ⇒ 真的会进仿真会话
  'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource',
  //   ② 派生 agent / 执行外部代码
  'subagent_codex', 'subagent_claude_code',
  'spawn_teammate', 'team_task_create', 'team_task_get', 'team_task_list', 'team_task_update',
  //   ③ 插件装载权（= 任意代码执行）
  'plugin_manager',
  //   ④ 无人值守的自我调度
  'schedule_create', 'schedule_list', 'schedule_edit', 'schedule_view',
  'schedule_update', 'schedule_delete',
  // 2026-11-17：换到 kl 之后按**真实注册名**重新对了一遍（scripts/scan-dsh-tool-names.mjs
  // 的 ② 段：安装包里有、名单里没有的危险语义名字）。这几个是真名，之前没被挡住：
  //   apply_patch       —— 改文件（write/read 早就在名单里，唯独漏了它）
  //   office_*          —— 转换/渲染 Office，等于读写任意文档
  //   user_terminal_*   —— 面板终端（能读用户终端输出）
  'apply_patch',
  'office_convert', 'office_recalculate', 'office_render',
  'user_terminal_list', 'user_terminal_read',
  // DSH 0.2.1: persistent terminals, workspace/worktree access and session history.
  'terminal_open', 'terminal_send', 'terminal_read', 'terminal_signal', 'terminal_close', 'terminal_list',
  'working_directory', 'create_worktree', 'wait_agent', 'plugin_market',
  'session_search', 'session_event_search', 'session_trace', 'session_event_trace', 'session_event_read',
  // Installed Agent Teams plugin registers these globally, outside the QQ preset.
  'agent_teams_create', 'agent_teams_edit_plan', 'agent_teams_approve',
  'agent_teams_add_member', 'agent_teams_remove_member', 'agent_teams_resume',
  'agent_teams_send_message', 'agent_teams_status', 'agent_teams_update_task',
  'agent_teams_create_task', 'agent_teams_amend_task', 'agent_teams_reassign_task',
  'agent_teams_claim_task', 'agent_teams_delete',
  'ssh_exec', 'ssh_download', 'ssh_upload', 'ssh_tunnel', 'ssh_cluster', 'ssh_list',
  // 已装但当前未进 bundles 的插件（一旦加回就是新口子）
  'dev_mode_set', 'dev_mode_status', 'dev_mode_subagent',
]

const KNOWN_DANGEROUS_GLOBAL_TOOLS = [
  // 本地执行面（见上）
  ...LOCAL_EXECUTION_TOOLS,
  // dsh-super-injector / 开发注入器（0.1.7-rc.2 实测注册的全局工具）
  // 说明：这些名字是**运行时**才出现的（注入即注册、卸载即消失），所以只能尽力 restrict；
  // 真正的边界是下面的执行期白名单。
  'dev_build_plugin',
  'dev_clear_routes',
  'dev_fix_patch',
  'dev_heal_links',
  'dev_inject_plugin',
  'dev_injected_list',
  'dev_install_package',
  'dev_plugin_status',
  'dev_release_plugin',
  'dev_reload_package',
  'dev_scaffold_plugin',
  'dev_self_test',
  'dev_stage_add',
  'dev_stage_call',
  'dev_stage_demote',
  'dev_stage_list',
  'dev_stage_promote',
  'dev_uninject_plugin',
]

// 供 test-preset-local-tools.mjs 导入并与 DSH 真实工具名对账，避免两份名单漂移。
export const RESTRICTED_TOOL_NAMES = Object.freeze([...KNOWN_DANGEROUS_GLOBAL_TOOLS])

// Older/optional bundles are not shipped in every desktop build. Keep their
// restrictions for existing installs, but don't label absence as a spelling error.
export const OPTIONAL_RESTRICTED_TOOL_NAMES = Object.freeze([
  'dsh_snapshot', 'dsh_rollback', 'incident_resolved', 'subagent_codex', 'subagent_claude_code',
  // 2026-11-10 实测 DSH 0.2.2：调度工具只有 create/list/edit/view，update/delete 是 remote-client 的 API 名，
  // 不是注册进模型工具面的工具名。保留限制（旧发行版/旧宿主逐个 try/catch），但不当作拼错。
  'schedule_update', 'schedule_delete',
  // 合并时 plus 的守卫名单带进了 agent_teams_*（团队编排）与 ssh_*（SSH 工具插件）。
  // 这些工具包在部分 DSH 安装里并不存在：限制对**已安装**的实例照旧生效，
  // 但不该把「本机没装」误报成「名字拼错 ⇒ 限制静默失效」（scripts/test-preset-local-tools.mjs 的口径）。
  'agent_teams_create', 'agent_teams_edit_plan', 'agent_teams_approve', 'agent_teams_add_member',
  'agent_teams_remove_member', 'agent_teams_resume', 'agent_teams_send_message', 'agent_teams_status',
  'agent_teams_update_task', 'agent_teams_create_task', 'agent_teams_amend_task', 'agent_teams_reassign_task',
  'agent_teams_claim_task', 'agent_teams_delete',
  // 2026-11-17：机器人环境换到 kl（0.2.2-rc.3 + 12 个 bundle）后，agent-team 那一套
  // 只有 team_task_* 注册了，`spawn_teammate` 不在（它来自实验性 Team 预设包，kl 没装）。
  // 限制对装了它的实例照旧生效；本机没装不该被判成假名（scripts/test-preset-local-tools.mjs）。
  'spawn_teammate',
  'ssh_exec', 'ssh_download', 'ssh_upload', 'ssh_tunnel', 'ssh_cluster', 'ssh_list',
])

// 执行期白名单：不在这些范围内的工具一律拒绝。
// 前缀覆盖 DSH MCP client 暴露的命名空间工具。
const SAFE_PREFIXES = [
  'mcp__snowluma__',
  'mcp__snowluma-host__',
  'mcp__web-search-safe__',
  // 贴吧怼人素材库（2026-12-16，src/mcp-tbgjx.js）：只读查询，群聊专用；私聊由 private-tbgjx-trim 摘掉。
  'mcp__tbgjx__',
  // 星露谷（dsh-junimo + Junimo-MCP）：只放常用工具，省 schema token。
  'mcp__junimo__get_state', 'mcp__junimo__get_inventory', 'mcp__junimo__look',
  'mcp__junimo__go_to', 'mcp__junimo__face', 'mcp__junimo__swing_tool',
  'mcp__junimo__till', 'mcp__junimo__plant', 'mcp__junimo__water', 'mcp__junimo__harvest',
  'mcp__junimo__warp', 'mcp__junimo__menu_read', 'mcp__junimo__menu_click', 'mcp__junimo__menu_close',
  'mcp__junimo__pause_time', 'mcp__junimo__resume_time', 'mcp__junimo__sleep', 'mcp__junimo__story',
  'mcp__junimo__find_npc', 'mcp__junimo__gift', 'mcp__junimo__buy', 'mcp__junimo__ship',
  'mcp__junimo__chest_scan', 'mcp__junimo__chest_read', 'mcp__junimo__chest_take', 'mcp__junimo__chest_store',
  'mcp__junimo__eat', 'mcp__junimo__select_item', 'mcp__junimo__interact',
  'mcp__junimo__festival', 'mcp__junimo__chest_take_list', 'mcp__junimo__use_held',
  'mcp__junimo__map_info', 'mcp__junimo__press_key', 'mcp__junimo__festival_interact', 'mcp__junimo__festival_answer',
  // 日记（src/mcp-diary.js）：只往本地 .jsonl 追加/读取，没有删除、没有任意路径。
  'mcp__diary__',
  // 图库（src/mcp-gallery.js）：自己的图库只增不删；主人相册只读，路径已用 insideRoot 限定。
  'mcp__gallery__',
  // 记忆（src/mcp-memory.js）：只读写本地 data\记忆 与 data\日记，无删除、无任意路径。
  'mcp__memory__',
  // 手机控制（src/mcp-phone.js）：只操作 config.phone.serial 那台设备，无卸载/清数据动作。
  'mcp__phone__',
  // 识图（dsh-tool-vision）：把本地图片/URL 发给配置好的视觉模型（百炼 qwen3-vl-plus）只读识别，
  // 不写文件、不发消息，模型只能看到图片内容。文本模型靠它「看图」。
  'inspect_image', 'vision_probe_model',
]

// 无害模型侧工具：ask_user_question 用于把问题转给管理员/用户，
// todo_write 仅维护任务列表。若后续 preset 不再挂载这些工具，保留无害。
//
// 2026-10-08 再追加发图片工具 `qq_send_image`（桥接侧 /api/socialV2/send-image，MCP 注册在
// snowluma-safe，schema 名 `mcp__snowluma__qq_send_image`，同样已被前缀覆盖）。
// 为什么是**执行期放行名单（SAFE_EXACT）**而不是 restrict/隐藏名单：它是一个正常的 QQ 动作，
// 仿真会话本来就该能用；真正的边界在另一端——图床白名单（桥接维护的允许域名清单）、单张 ≤4MiB、
// 目标会话白名单与发送频率上限，全部由桥接在执行时把关。把它加进 restrict 名单会让
// 「模型会发图」这件事的守卫与实现自相矛盾（同 ask_user_question / todo_write 的口径）。
const SAFE_EXACT = new Set([
  // 2026-12-21：privchat-tool-trim 注册的按需加载器（只恢复本会话已隐藏的候选工具，无外部副作用）
  'qq_load_tools',
  // B站伙伴（dsh-bili-eyes）：只放只读工具；写操作（comment/like/fav/follow/dm/post/confirm）不放开。
  // 星露谷生命周期（dsh-junimo 原生工具，非 MCP）：启动/聚焦/读档/体检。
  'junimo_doctor', 'junimo_focus', 'junimo_game_launch', 'junimo_load_save',
  'bili_look', 'bili_look_zoom', 'bili_find', 'bili_feed', 'bili_surf', 'bili_comments', 'bili_inbox',
  // 私信只发给主人（ownerMid），受插件 dmMode/额度约束；其余写操作仍不放开。
  'bili_dm', 'bili_confirm', 'bili_fav', 'bili_post',
  'ask_user_question',
  'todo_write',
  'qq_send_image',
  // 技能加载器：只读 skill-filesystem 登记的技能根（preset 里只登记了 persona-skill），
  // 没有任何写文件/执行能力；放开它是为了让人格卡「先取 persona-skill」真正可执行。
  'skill',
])

/**
 * v0.3.0：L1「本地只读 Agent」（qq-agent-readonly preset）额外放行的只读工具。
 *
 * 为什么 L1 不能只靠 DSH 的 read-only 沙箱：rc.2 文档写明 Windows 上 read-only 是 partial
 * （ACL 只限制写、硬链接/NUL 等仍有缝隙），而且沙箱拒绝写入后模型可以申请「越权重试」，
 * owner 一旦误批就真的写了。L1 直接在**工具层**不给 shell 与写文件工具 —— 与操作系统无关。
 * 这里只放行：读文件、读图片、glob/grep 检索、DSH 内置联网搜索/抓取（只读）。
 */
export const READONLY_AGENT_TOOLS = Object.freeze(['read', 'read_image', 'glob', 'grep', 'web_search', 'web_fetch'])

/**
 * v0.3.0：L2/L3 运维 Agent（qq-agent-workspace / qq-agent-full）的 profile。
 * 这里只负责**拒绝**派生/编排/插件/调度类工具与凭据文件读取；pwsh 与写入是否要审批由
 * qq-approval-gate.mjs 决定（守卫只能拒绝，不能要求审批）。
 */
export const OPERATOR_DENY_TOOLS = Object.freeze([
  'subagent', 'subagent_fork', 'subagent_codex', 'subagent_claude_code', 'list_subagent_models',
  'send_message', 'interrupt_agent', 'list_agents', 'spawn_teammate',
  'team_task_create', 'team_task_get', 'team_task_list', 'team_task_update',
  'workflow', 'ralph', 'plugin_manager', 'load_workspace_dependencies',
  'schedule_create', 'schedule_list', 'schedule_update', 'schedule_delete',
  'cordis_inspect_list', 'cordis_inspect_query',
  'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource',
  'dsh_snapshot', 'dsh_rollback', 'incident_resolved',
])

export function apply(ctx, config = {}) {
  // profile：默认（不配）= QQ 群友会话的最严白名单；'readonly-agent' = L1 只读 Agent；
  // 'operator' = L2/L3 运维 Agent（只拒绝派生/编排/插件类工具与凭据读取，其余交给审批闸门）。
  const readonlyAgent = config?.profile === 'readonly-agent'
  const operator = config?.profile === 'operator'
  if (operator) {
    for (const name of OPERATOR_DENY_TOOLS) {
      try { ctx.tools.restrict({ deny: [name] }) } catch (error) { console.error(`[qq-tool-restrict] skip restrict ${name}: ${error?.message ?? error}`) }
    }
    ctx.tools.guard((exec) => {
      const name = exec?.name
      if (typeof name !== 'string' || name.length === 0) return '工具名无效，已拒绝'
      if (OPERATOR_DENY_TOOLS.includes(name) || /^dev_/.test(name)) return `工具 "${name}" 不允许在运维 Agent 中使用（派生 agent / 编排 / 插件 / 调度类）`
      if (['read', 'read_image', 'glob', 'grep', 'write', 'edit', 'str_replace_editor'].includes(name)) return protectedFileReason(exec)
      return undefined
    })
    return
  }
  const extraAllowed = new Set(readonlyAgent ? READONLY_AGENT_TOOLS : [])
  // 1) 把已知危险全局工具从 schema 隐藏（restrict 只影响继承的全局层，
  //    不会误删 preset 自己注册的 scoped 工具）。
  // 逐个 restrict：当前 DSH 版本不存在的工具名会单独抛错并跳过，
  // 不会导致整批限制失败（restrict 的 unknown 校验是整批原子性的）。
  //
  // 口径（2026-09-27 实测 web profile 的全局层）：实际存在的全局工具只有
  // `dev_*`（注入器）与三个 MCP 命名空间的工具；`read`/`pwsh`/`subagent` 这类
  // 是**各 preset 行自己注册的 scoped 工具**，在 QQ preset 里根本没挂载，
  // 因此本名单主要防的是"别的 composition 把它们注册进全局层"这种回归，
  // 以及 MCP 之外的宿主工具（plugin-guard / cordis 检查工具等）。
// 合并口径：以 dsh-qq 的分级白名单为准（extraAllowed / protectedFileReason / L1 只读 Agent），
  // 采用 qq-bridge-plus 的 DSH 0.2.1 收敛机制（tools/change 后重新 restrict 晚注册的全局工具）。
  const allowed = (name) =>
    SAFE_EXACT.has(name) || extraAllowed.has(name) || SAFE_PREFIXES.some((prefix) => name.startsWith(prefix));
  if (typeof ctx.tools.view === 'function' && typeof ctx.on === 'function') {
    // DSH 0.2.1 会在共享 preset 树启动之后才挂载部分全局工具；
    // 一次「未知工具名」的 restrict 覆盖不到之后注册的工具，所以订阅 tools/change 反复收敛。
    const restricted = new Set();
    let refreshing = false;
    let pending = false;
    const refresh = () => {
      if (refreshing) { pending = true; return; }
      do {
        pending = false;
        refreshing = true;
        try {
          for (const name of ctx.tools.view().restrictableNames) {
            if (allowed(name) || restricted.has(name)) continue;
            // restrict() 自身会触发 tools/change；调用前先记账，避免自激循环。
            restricted.add(name);
            ctx.tools.restrict({ deny: [name] });
          }
        } finally { refreshing = false; }
      } while (pending);
    };
    ctx.on('tools/change', refresh, { global: true });
    refresh();
  } else {
    // 2026-11-16：旧宿主没有 registry view，**一次**把要禁的名字全传进去。
    // 原先是逐个 restrict，对不存在的名字每个都抛异常 + 打一行日志（启动段 30+ 行），
    // 纯耗启动时间；合并成一次后最多只失败一次，且只汇总打一行。
    const deniedInOneShot = KNOWN_DANGEROUS_GLOBAL_TOOLS.filter((name) => !extraAllowed.has(name))
    if (deniedInOneShot.length) {
      try {
        ctx.tools.restrict({ deny: deniedInOneShot })
      } catch (error) {
        // 名字不存在时整体跳过；执行期白名单仍然兜底。
        console.error(`[qq-tool-restrict] 一次性 restrict ${deniedInOneShot.length} 个工具失败（已由执行期白名单兜底）: ${error?.message ?? error}`)
      }
    }
  }

  // 2) 执行期白名单：任何不在允许范围内的工具调用都会被拒绝。
  ctx.tools.guard((exec) => {
    const name = exec?.name
    if (typeof name !== 'string' || name.length === 0) return '工具名无效，已拒绝'
if (SAFE_EXACT.has(name)) return
    if (extraAllowed.has(name)) return protectedFileReason(exec)
    if (SAFE_PREFIXES.some((prefix) => name.startsWith(prefix))) return
    if (readonlyAgent) return `工具 "${name}" 不在 L1 只读 Agent 白名单内，已拒绝（L1 只允许读文件/检索/联网只读；需要写入或执行命令请让 owner 在 QQ 私聊用 /level L2 申请提升）`
    return `工具 "${name}" 不在 QQ 桥接白名单内，已拒绝（仅允许 QQ MCP 工具与无害模型侧工具）`
  })
}
