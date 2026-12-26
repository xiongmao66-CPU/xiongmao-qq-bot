# 架构与分层

这份文档回答三个问题：系统由哪几层组成、请求怎么流转、换一个 agent 宿主时要改什么。

## 1. 分层

| 层 | 组件 | 职责 | 换宿主时 |
|---|---|---|---|
| 接入层 | OneBot v11 网关（外部） | QQ 消息与事件 → HTTP / WebSocket | 不动 |
| 编排层 | `src/bridge.js` + `src/mcp-*.js` + `src/*.js` | 回合、唤醒、限频、去重、记忆、日程、工具端点 | 不动 |
| 推理层 | DeepSeek Harness（DSH） | 会话、模型调用、工具调度 | 换适配器 |
| 预设层 | `plugins/qq-agent-presets/` | 提示词、工具守卫、按需加载、压缩配置 | 改提示词与工具名映射 |
| 能力层 | `dsh-bili-eyes`、`dsh-junimo`、手机 ADB、`dsh-free-search` 等 | 具体工具 | 按同名工具替换或改映射 |
| 人格层 | `roles/*.md` + 预设 persona 段 | 说话方式、边界、称呼 | 只改数据 |
| 展示层 | `launcher/`、`public/` | 控制面板、3D 小屋、实时脑图、贴吧素材库 | 不动 |

## 2. 一条消息的流转

```
QQ
 │  消息事件
 ▼
OneBot 网关 ──HTTP/WS──▶ qq-bridge
                          │ 1. 收到事件，写 socialV2 状态
                          │ 2. 判断要不要叫醒（唤醒规则 / 限频 / 去重）
                          │ 3. 向 DSH 发起回合（session/prompt）
                          ▼
                        DSH（kl 实例，qq-chat-v2 或 qq-chat-v2-group 预设）
                          │ 模型调用工具：qq_get_unread、qq_send_message、memory_search…
                          │ 这些工具都指向 http://127.0.0.1:3100/mcp/<name>
                          ▼
                        qq-bridge 的 MCP 端点（同一进程内）
                          │ 工具结果回到模型
                          ▼
                        DSH 回合结束
                          │
                          ▼
                        qq-bridge 把回复经 OneBot 发回 QQ
```

## 3. 进程与端口

| 进程 | 默认端口 | 说明 |
|---|---|---|
| qq-bridge | 3100 | 编排 + 8 个 MCP 端点（同一 Node 进程） |
| 控制面板 | 3210 | `launcher/server.mjs` |
| local-embed | 9310 | 本地向量检索（可选） |
| DSH kl | 53687 | 机器人大脑（DSH 实例） |
| OneBot 网关 | 3000 / 3001 / 5099 | 外部网关，不在本仓库 |
| DSH web | 61590 | 人用的窗口，不是机器人实例 |

## 4. MCP 端点

`src/mcp-http-host.js` 的 `ENDPOINTS` 把 8 个模块挂在同一个 HTTP 服务的 `/mcp/<name>` 下：

| 端点 | 模块 | 工具面 |
|---|---|---|
| snowluma | `mcp-snowluma-safe.js` | 消息、群聊、空间、表情、唤醒、贴纸 |
| snowluma-host | `mcp-host-server.js` | 宿主侧状态 |
| web-search-safe | `mcp-web-search-safe.js` | 联网搜索、抓取 |
| diary | `mcp-diary.js` | 日记 |
| gallery | `mcp-gallery.js` | 图库 |
| memory | `mcp-memory.js` | 识海、关系、知识 |
| phone | `mcp-phone.js` | 手机 ADB |
| tbgjx | `mcp-tbgjx.js` | 贴吧素材库 |

同一个进程跑全部端点，省掉每个端点一个 node.exe 的启动时间与常驻内存；命名空间（`mcp__<name>__<tool>`）保持不变。

## 5. 关键机制

- **回合**：桥接向 DSH 发起一轮对话，轮询状态直到结束，再把回复发回 QQ。
- **唤醒**：群聊默认潜水；被 @、被点名、被提问或按概率唤醒。私聊直接进入回合。
- **按需工具加载**：`private-chat-tool-trim.mjs` 用 `ctx.tools.restrict` 把 junimo / bili / phone 三组与 4 个旧发送工具从可见清单摘掉，`qq_load_tools` 恢复。
- **压缩**：`compaction-basic` 在上下文达到阈值时把旧历史压成摘要；私聊配置 `thresholdRatio 0.2`、`retainTokens 40000`。
- **跨天重置**：逻辑日以 05:00 为界，私聊会话跨天重建，主动检查重新排队。
- **会话轮换**：`sessionRotateTokens` 默认 0（关闭）；群聊按 `sessionRotateTokensByKind.group` 轮换。
- **模型链**：主模型 + 备用模型 + 价格表，失败自动降级。
- **状态文件**：`state/*.json` 存会话、日程、唤醒、模型链；`data/` 存记忆、日记、图库。
- **日记时间独立调度**：日记不占自由时间主题池与配额；`maybeDiaryWake()`（规则在 `src/diary-wake-schedule.js`）独立按 `diary.maxPerDay`（默认 5）与时段目标唤醒，状态写 `state/diary-wake.json`，与自由时间只共享 60 秒防撞冷却。详见 [FREE-TIME.md §9](FREE-TIME.md#9-日记时间独立调度)。

## 6. 换一个 agent 宿主要改什么

| 层 | 现状 | 迁移动作 |
|---|---|---|
| 桥接核心 | 纯 Node，不依赖 DSH 插件；对外是 MCP | 不用改 |
| 推理宿主 | 通过 DSH Web API 发起会话 | 写一个适配层：创建会话、发消息、取回复、轮询状态 |
| 预设 | `qq-chat-v2` / `qq-chat-v2-group` 的提示词与工具清单 | 把提示词迁过去，工具名按新宿主的命名空间改 |
| 按需加载 | `ctx.tools.restrict` 是 DSH 的 API | 新宿主若没有等价能力，改为提示词约束或按需注册 |
| 外部能力 | bili / junimo / phone / 搜索等 | 换成同名工具或改提示词里的工具名 |
| 人格 | `roles/*.md` + persona 段 | 只改数据 |

核心不绑定人格，也不绑定某个聊天插件。人格卡、预设提示词、工具分组都是数据或配置。换宿主时，日程、记忆、图库、日记这些数据不用动。

## 7. 目录约定

- `src/`：运行时代码，只有被入口引用或被动态加载的模块留在这里。
- `plugins/`：随仓库分发的 DSH 插件（公开版只有 3 个）。
- `public/`：浏览器端静态资源。
- `scripts/`：运维与测试脚本；`run-public-tests.mjs` 是公开离线测试入口。
- `docs/`：说明文档。
- `archive/`：历史版本，不参与运行，保留供回滚与查阅。
- `distribution/`：实例镜像。
- `_tmp/`（不入库）：临时产物。
