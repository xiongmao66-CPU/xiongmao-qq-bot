# 架构、端口与文件分工

## 一条消息怎么走

1. 网关把 QQ 事件通过 WebSocket 交给 [bridge.js](../src/bridge.js)。桥接检查拒绝名单、白名单和工作模式，用 `private:账号` 或 `group:群号` 定位会话。
2. 桥接决定是否唤醒，再通过 [DSH 客户端](../src/dsh-client.js)创建或复用会话。预设决定提示词和工具范围，模型由 DSH 调用。
3. 普通聊天与二代仿真的发送方式不同。**二代仿真（`reserved2`）不会自动把模型的正文发到 QQ**。模型要读取未读消息，决定等待、沉默，或调用 `qq_send_message` 等工具。网关负责实际投递。

所以，“有模型输出”“有发送工具”“QQ 收到消息”是三种检查。遇到最后一步不通，先看[故障手册 D1](PITFALLS.md)。

## 从哪里改

| 任务 | 入口 | 注意事项 |
| --- | --- | --- |
| 接网关、指定模型、设置白名单 | [配置模板](../config.example.json) → 本机 `config.json` | 顶层 `agentPreset` 是普通聊天用的预设。二代仿真另读 `socialV2.agentPreset` |
| 区分私聊与群聊 | [QQ 预设](../plugins/qq-agent-presets/presets/) · [模式控制台](../plugins/qq-mode-console/) | 维护环境用 `qq-chat-v2` 和 `qq-chat-v2-group`。模板未指定 `socialV2.agentPresetGroup`；需要分开时先注册群聊预设，再填这个字段，核对实际工具权限 |
| 换角色 | [人格卡指南](PERSONA-GUIDE.md) · [解析器](../src/role-card.js) | 在本机 `roles/` 放 Markdown 卡片，选择角色后检查与预设的说话规则是否冲突 |
| 核对投递和唤醒预算 | [会话策略](../src/core/conversation-policy.js) · [唤醒快照](../src/core/wake-context.js) | 只在对应会话确认已接收且仍有效的范围；自动回忆不写摘要，明确强化才更新所选行。角色标题可标 `〔仅本人〕`、`〔群聊〕`，子节继承；权限仍由工具守卫决定 |
| 调主动行为 | [唤醒规则](../src/wake-rules.js) · [自由时间与日记](FREE-TIME.md) | 主动开场、自由活动、写日记是不同的触发路径 |
| 查记忆来源 | [识海](../src/memory-graph.js) · [衰减](../src/memory-decay.js) · [关系](../src/relations.js) | `data/` 保存业务数据，`state/` 保存运行状态与日志。压缩会话不等于清空长期记忆 |
| 调整模型开销 | [模型链](../src/model-chain.js) · [轮换与预算](../src/session-reset.js) · [测算](TOKEN-COST.md) | 备用模型、轮换与预算要看实际配置，不能从模块存在推断已开启 |
| 查看或管理 | [控制面板](../launcher/) · [静态页面](../public/) | 桥接提供 `/brain`、`/room/`、`/tbgjx`；面板是另一个进程 |
| 3D 房屋与投屏 | [海岸暖居说明](COASTAL-HOME.md) · [房间状态](../src/home-state.js) · [本地取色](../public/room/frame-tone.js) | `/room/` 提供房间、状态和交互。手动开灯不会被睡眠心跳或旧状态回包覆盖。取色只在本机读取可见像素，不识别剧情、不上传截图 |
| 找测试与历史版本 | [离线入口](../scripts/run-public-tests.mjs) · [归档目录](../archive/README.md) | `scripts/` 还包含会连接真实服务的运维脚本。旧路由和旧可视化在归档中，不是当前入口 |

## 端口与启动条件

| 服务 | 地址或端口 | 说明 |
| --- | --- | --- |
| OneBot v11 | 示例 HTTP 3000、WS 3001 | 维护环境使用 SnowLuma，管理页 5099；以实际网关为准 |
| 桥接 | `127.0.0.1:3100` | 同一进程提供控制台与 MCP。控制台未指定令牌时自动生成到 `state/console-token` |
| DSH | `dsh.baseUrl` | 模板端口 3080，维护环境用 53687。面板管理端口优先读 `DSH_KL_PORT`，其次读配置 URL 的端口，均无时回退 61591 |
| [控制面板](../launcher/server.mjs) | `127.0.0.1:3210` | 打开本机页面后由服务设置 Cookie。脚本调用用 `x-panel-token`，与桥接令牌不同 |
| [本地向量服务](../local-embed/server.mjs) | `127.0.0.1:9310` | 可选，首次加载需要获取模型 |
| [语音合成服务](VOICE.md) | 维护环境 `127.0.0.1:3211` | 外部服务。公开版可以发已有音频，不能直接按文本合成 |

手动冷启动时，先准备好 DSH 的模型与预设，按 **网关 → 桥接 → 机器人 DSH 实例** 启动。如果 DSH 已经开着，在桥接就绪后确认 QQ 工具已连接。不要为了补连而启动第二个同端口实例。

### 面板能打开，不代表每个按钮都能用

`npm run panel` 用系统 Node 启动面板。要管理本机进程，在 `launcher/panel.config.json` 配置 `snowlumaDir`、`qqExe`、`panelPort`，可选 `ttsStartScript`、`botQQ`；首次向导里也能填写 QQ.exe、网关目录、管理页端口、密码与机器人 QQ 号（留空自动识别），保存时写进同一份配置（密码只存本机）。面板的「机器人 QQ 号」卡可以改号，不再写死一个号。仓库现在自带 `start.bat`、`launcher/launch-hidden.vbs` 与 `launcher/awake-guard.ps1`，没有 `tools/node.exe` 时面板退回用启动它的 `node`。QQ 客户端、OneBot 网关（SnowLuma）、DSH 和模型仍需自备并指向真实安装位置；部分依赖私有运维文件（`docs/交接包-20261118/verify.mjs`）的核对按钮在公开版里会失败，这是预期。

「启动全部」并行拉起机器人运行所需的进程（QQ、OneBot 网关、kl、向量服务、桥接），向量服务启动前会检测 `local-embed/node_modules` 依赖，缺了就 `npm install` 补装（首次运行会下载本地向量模型），网关连上机器人失败时转后台重试；向量服务是记忆召回的必要组成，会一起启动。语音模型（GPT-SoVITS）是可选组件，**不随「启动全部」拉起**，只有手动点「启用语音模型」才会启动。「停止全部」会停止桥接、网关、向量和语音服务，不包含 kl。若 DSH 由外部启动器托管，保持[单一启停入口](MAINTENANCE.md)。

面板「程序安装与更新」卡可以检查 GitHub 最新发布并一键安装/修复：下载 `xiongmao-qq-bot-source.zip`、按 `SHA256SUMS.txt` 校验、解压覆盖程序文件（`config.json`、`data/`、`state/`、`roles/`、`audio/`、`node_modules/`、`launcher/` 下的密钥与配置受保护，不覆盖），再运行 `npm install`。逻辑在 `launcher/install-core.mjs`，与 `installer/` 的 exe 相互独立。

### 启用向量召回

在仓库根目录运行 `npm --prefix local-embed install`，再运行 `npm run embed`。等 `http://127.0.0.1:9310/health` 返回 `ready: true`，再核对桥接读取的 `memory.embedding`。下例是要合并到本机配置中的片段，不是完整配置：

```json
{
  "memory": {
    "embedding": {
      "enabled": true,
      "baseURL": "http://127.0.0.1:9310/v1",
      "model": "Xenova/bge-small-zh-v1.5",
      "dims": 512,
      "batch": 10
    }
  }
}
```

桥接还要求 `memory.embedding.apiKey` 或环境变量 `EMBEDDING_API_KEY` 非空，否则不会建索引。仓库里的本地服务不验证密钥，确认地址是本机后可用非敏感占位串，不要填云服务密钥。服务就绪只证明模型已加载，检索是否用到向量还要检查索引。

## MCP 端点

在机器人实例的 MCP 客户端按需添加 Streamable HTTP 服务。例如名称 `snowluma` 对应 `http://127.0.0.1:3100/mcp/snowluma`。其余服务替换最后一段，名称保持一致，方便预设按工具前缀筛选。只在可信的本机环境使用，不要公开转发管理端口。

| 服务名 | 实现 | 用途 |
| --- | --- | --- |
| snowluma | [QQ 工具](../src/mcp-snowluma-safe.js) | 消息、群聊、空间、表情和唤醒 |
| snowluma-host | [宿主](../src/mcp-host-server.js) | 宿主侧辅助操作 |
| web-search-safe | [搜索](../src/mcp-web-search-safe.js) | 搜索与网页抓取 |
| diary | [日记](../src/mcp-diary.js) | 读写日记 |
| gallery | [图库](../src/mcp-gallery.js) | 存取图片 |
| memory | [记忆](../src/mcp-memory.js) | 识海、关系和知识 |
| phone | [手机](../src/mcp-phone.js) | 依赖已授权的 ADB 设备 |
| tbgjx | [贴吧素材与回合记录](../src/mcp-tbgjx.js) | 查参考素材；显式记录原话、按群与发送者区分、结束本轮。公开桥接不自动采集聊天原文 |

[路由表](../src/mcp-http-host.js)列出桥接能提供的服务；[现场核对](VERIFICATION.md)记录部署端能列出的工具。两者都不能代替会话里的实际工具清单。直接用浏览器 GET 访问这些无状态端点会返回 405，应由 MCP 客户端执行 `tools/list`。

[私聊工具裁剪](../plugins/qq-agent-presets/private-chat-tool-trim.mjs)默认隐藏 `junimo`、`bili`、`phone` 和 `senders`（四个旧发送工具）。例如 `qq_load_tools(groups=["bili"])` 只恢复已有工具，不会安装插件。会话重建或宿主重启后需重新加载。群聊使用[单独的筛选规则](../plugins/qq-agent-presets/group-tool-trim.mjs)。

## 换智能体宿主时

网关和已保存的业务数据可以保留。先适配会话创建、回合提交、状态查询和发送结果，再迁移预设、工具命名与权限控制。新宿主若不支持动态裁剪，应在注册工具时限制权限，不要只靠提示词要求模型自律。
