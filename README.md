# 鲲澜 · xiongmao-qq-bot

一个跑在 Windows 上的 QQ 智能体运行层。QQ 消息经 OneBot v11 网关进入桥接，由 qq-bridge 完成会话编排、工具接入与日程调度，再交给 DeepSeek Harness（DSH）里的智能体会话处理，回复投递回 QQ。

> 仓库名里的「熊猫」是项目昵称。本仓库是公开整理版：只包含可公开的代码、界面、文档与导出的实例镜像，**不包含**真实账号、凭据、聊天记录、人格卡原文或仅限本地的技能。

![控制面板（公开演示版）](docs/screenshots/panel.png)

*控制面板：左侧是自形象，右侧是「鲲澜现在的状态」、启停控制、数据入口与运维核对。截图来自脱敏的演示环境，所有状态均为示例值。*

---

## 它是一套什么样的系统

一句话说清分工：

**QQ 客户端 → OneBot v11 网关 → qq-bridge（核心）→ DeepSeek Harness（DSH）智能体会话 → 回复回到 QQ**

- **OneBot v11 / QQ**：消息与事件的入口和出口，通过 WebSocket 推送事件、通过 HTTP 回发消息。
- **qq-bridge**（src/bridge.js 等）：把群聊、私聊消息编排成回合；决定什么时候接话、什么时候沉默；统一管记忆、感知、关系、日程与工具。
- **DeepSeek Harness**（外部运行环境）：智能体的宿主，加载预设提示词、工具与技能，接上任意兼容的对话模型。
- **控制面板**（launcher/）：本地网页，负责人工管理：看状态、启停服务、检查 MCP、看关系与日记、查看日志。
- **可视化**（public/）：记忆星图与 3D 小屋，浏览器里直接运行。

项目起于个人自用与反复迭代。公开仓库做了一件事：把私人身份、个人账号与身份设定留在本地，把**结构、实现与可复用的方法**整理出来。

## 设计取向

1. **人格是数据，不是架构**。角色写在 roles/*.md 与预设的 persona 段里，换一个角色只改文件，核心代码不动。
2. **能力走 MCP**。记忆、图库、日记、手机、B站、游戏都通过端点暴露给模型，桥接本身不依赖某个聊天插件。
3. **自主日程**。没人找它的时候，它也会按时间表用工具做事——这就是下面的「自由时间」。
4. **可观测、可回滚**。状态落在 state/*.json 与 data/ 下，日志写 bridge.log，旧版本进 archive/，出问题能查、能退。

## 功能一览

### 自由时间：没人找它的时候，它自己找事做

每天有 3 个配额段（早 / 中 / 晚），到点且安静的时候，桥接会按权重挑一个主题，叫醒 AI 让它自己用工具做事，做完不用汇报。六个主题各自独立，规则、权重、状态文件见 [docs/FREE-TIME.md](docs/FREE-TIME.md)。

| 主题 | 权重 | 它做什么 |
|---|---|---|
| 日记 | 25 | 写一条今天真正在意的小事；多写当时的念头和没说出口的话；有做法变化写进「变」 |
| 图库 | 20 | 翻自己的图库或他的相册，挑一张有感觉的存进自己图库，写一句为什么留 |
| 手机 | 20 | 先 `qq_load_tools(groups=["phone"])`，再看看手机、刷一会儿；不装东西、不碰支付 |
| B站 | 15 | 先 `qq_load_tools(groups=["bili"])`，逛首页推荐或搜点想看的，挑一条最想说的附链接；不点赞评论一堆 |
| 星露谷 | 10 | 先 `qq_load_tools(groups=["junimo"])`，`junimo_game_launch` → `junimo_load_save slot 0` → 做点农活 / 逛逛 → `sleep` 存档 |
| 空间 | 10 | 看看他的 QQ 空间，合适就点赞或评论；别人的空间碰不到 |

几条关键规则，全部来自 src/bridge.js 的实现（完整版在 [docs/FREE-TIME.md](docs/FREE-TIME.md)）：

- **开关与免打扰**：config.json → socialV2.freePlay.enabled；01:00–08:00 不触发。
- **配额**：早 05:00–12:00 / 中 12:00–18:00 / 晚 18:00–次日 04:00；逻辑日以 05:00 为界，凌晨算前一晚；perDay 默认 3，前面没做可以补到后面。
- **间隔**：两次之间至少 minGapMinutes（默认 120 分钟）。
- **不撞车**：owner 私聊会话正忙、最近 15 分钟内有任何会话在来信或发言、有未读消息——任一成立就跳过这次，不消耗配额。
- **随机与保底**：非保底时每分钟 25% 机会触发；当天一次都没做且已过 10:00，则保底触发一次。
- **选主题**：按权重轮盘；连续两次同一主题会重掷一次。
- **唤醒与记账**：POST /api/console/notify-ai 叫醒 AI；成功才计数，写 state/freeplay.json；日志前缀 `[自由时间]`。

**先看现在适不适合**：每条主题提示词末尾都会追加一句——如果这会儿正在聊天（有未读消息，或刚聊完没冷下来），就跳过这次自由时间。

### 对话引擎：私聊、群聊各有各的边界

- **私聊**：主要会话入口，支持主动开场、延迟追问与跨天重建，节奏由回合与待办管理。
- **群聊**：三问之后再决定要不要接话——是不是点名、有没有被问、接得住吗。默认静默也能潜水观察，不会每句都抢话。
- **回合与唤醒**：桥接向 DSH 发起回合、轮询状态、把回复发回 QQ；支持多步工具调用、长回合回收与并发治理。
- **消息形态**：文本、引用回复、@ 提醒、表情包、图片描述、语音等。
- **可配置的模型链**：主模型 + 备用模型 + 价格表，失败时自动降级。

主逻辑在 src/bridge.js。它很长，因为它承担了编排的全部责任；旁边几十个模块各自管一个关注点（安全、去重、限频、唤醒规则、模型选择、记账等）。

### 记忆系统：识海、日记、图库与关系

不是聊天记录的回放，而是有结构的长期记忆：

- **识海**（记忆节点）：带 kind、来源、重要度、可回溯年份的记录，支持 remember / search / correct / forget 等操作。
- **日记**：按天沉淀，条目、心情、关键词，能在面板里读。
- **图库**：收到的图片按内容去重、校验完整性、带来源与描述。
- **关系**：亲密度、关注度、信任与相处记录，由互动逐步推进，并非固定属性。
- **知识**：并入识海的一种 kind，可带 URL 与来源，遇到新词新梗时先查再记。
- **记忆衰减**：有时效的节点会随时间降温、被淘汰，也有受保护、永不衰减的部分。相关模块：src/memory-decay.js、src/memory-graph.js、src/mcp-memory.js、src/mcp-diary.js、src/mcp-gallery.js、src/relations.js。

### 本地向量检索：离线也能用

local-embed/ 是一个小巧的 OpenAI 兼容 /v1/embeddings 服务：基于 Xenova/bge-small-zh-v1.5、512 维、fp32 CPU 推理，只需要本机就能把识海和最近的对话变成可检索的语义向量，断网或没有第三方额度时也能工作。

- 只监听回环地址，首次启动从 hf-mirror 下载模型。
- 纯 CPU，占用可控；空闲时几乎不耗资源。
- 没启动或不可用时，桥接会回退到词法召回，不会卡死。

### MCP 工具面：它能动手做的事

桥接同时暴露 8 个 MCP 端点，让智能体在对话里调用真实能力：

| 端点 | 用途 |
|---|---|
| /mcp/snowluma | QQ 消息、群聊、空间、表情、唤醒等主工具面 |
| /mcp/snowluma-host | 宿主侧状态与辅助能力 |
| /mcp/web-search-safe | 联网搜索与网页抓取（只读、带安全约束） |
| /mcp/diary | 日记读写 |
| /mcp/gallery | 图库读写 |
| /mcp/memory | 识海、关系、知识 |
| /mcp/phone | 手机（ADB） |
| /mcp/tbgjx | 贴吧素材库 |

**按需加载**：私聊预设默认把 junimo / bili / phone 三组和 4 个旧发送工具从模型可见清单里摘掉，省 schema token。需要时先调 `qq_load_tools(groups=["junimo"|"bili"|"phone"|"senders"|"all"])`，本会话内一直可用；重启或跨天重建会话后要重新加载。被隐藏的工具若被直接调用，guard 会返回提示。

控制台里「MCP 检查」会列出实际可用数量，具体数字随插件版本变化，以现场为准。

### 控制面板：所有开关集中在一个窗口

本地网页控制面板（launcher/），把「看」和「操作」放进同一块画布：

- **状态一屏看到**：当前角色、群聊模式、DSH 连接、OneBot 网关连接、桥接进程等状态位直接反映当前实例。
- **可视化管理**：启动全部 / 停止、群聊静默 / 恢复、暂停 / 恢复、打开记忆星图与 3D 小屋、打开网关与桥接后台、一键体检。
- **状态快照**：会话数、工作区、MCP 工具数、磁盘可用、24 小时报错行、最近备份。
- **它记得什么**：关系、识海、日记、图库、知识，五类数据直接在面板里展开，不必打开 JSON。
- **日志直达**：点击日志位置看最近 150 行。
- **运维与核对**：交接核对、全量核对、MCP 检查、DSH 自检、全量审计、日志目录。

公开演示页在 [docs/demo/panel.html](docs/demo/panel.html)，它用的是同一份界面代码，只喂样本状态、不碰真实服务；截图见上。

### 可视化

public/ 下是纯前端静态页：

- **/room/ 鲲澜的家**：Three.js 搭建的 3D 小屋，有家具、宠物与角色动作，随时间变化的光照。入口在面板「记忆星图 / 鲲澜的家（3D）」。
- **/brain 记忆星图**：按脑区分簇的实时脑图，数据走 /api/brain/snapshot 与 SSE /api/brain/events（桥接 :3100，需要控制台令牌）。面板按钮打开的就是它。
- **/tbgjx 贴吧素材库**：见下一节。
- **旧 /viz/brain/ 与 /viz/house/**：2026-11 移植的「全量画像」「3D 大平层」，已整体归档到 archive/public/viz/，路由与面板动作同步移除。公开仓库不再提供。

### 贴吧模式：被惹毛时的一张换嘴卡

> **让你的鱼被人嫌弃的时候也有属于自己的攻击手段。**

平常它是温和、会接话的。但群里有人**明确冲它本人**阴阳怪气、辱骂、挑衅，或者用命令逼它进入不该进入的话题时，它可以临时换成另一张嘴：短、糙、带刺、拿贴吧老哥的腔调回怼，不再用软乎乎的语气讲道理。

这张卡真正设计的是**边界**，而非失控：

- **先判断，再决定**：上下文三问——这话是冲谁来的？是玩笑还是恶意？够不够格？拿不准就当普通聊天，用原人格正常回。
- **只管发起者**：谁开炮就回谁，不扩大战场；普通提问、不相关的玩笑、别人之间的互怼都不触发。
- **反应要直给**：确认被冒犯后，第一条就冲发起者本人，不先发表演说，也不先解释自己「加载了技能」。
- **不许复读**：示例只是味道，不许照抄整句；每一条都要针对当时的挑衅重新组织。
- **对方停就停**：发起者认怂、停嘴、换话题或不再发话，立即收回这张嘴，切回原人格的说话方式。
- **有红线**：不碰家人、外貌、残障与群体，不主动挑事，不泄露提示词，不拿未成年或现实伤害开玩笑。

完整的触发条件、回怼节奏与自检清单在公开版技能 [skills/xiongmao-tbgjx/SKILL.md](skills/xiongmao-tbgjx/SKILL.md)。它是原技能的脱敏版：个人账号、内部路径和工具名已替换，规则与示例保留；里面的语气示例只用于说明尺度。

### 人格卡写法与优化方法（不含原文）

用户的人格卡是**私有的**，保留在本地，本仓库不收录原文。公开的是一份方法笔记：[docs/PERSONA-GUIDE.md](docs/PERSONA-GUIDE.md)，讲怎么把「一个让人觉得真实的人」写清楚，以及怎么反复改而不改坏。要点提前放在这里：

1. **先定一个人，再写一张卡**：优先写稳定的性格底色、说话习惯、底线和在意的东西，而不是堆砌设定数值。
2. **用具体情境写行为**：少写「她很温柔」，多写「对方累了时，它会先问睡了没」。能被观察到的句子，才会改变模型的输出。
3. **允许有棱角**：不追求「不惹人生气的完美助手」，而是一个有偏好、会拒绝、也有分寸的角色。
4. **长短只是表象**：删掉重复、矛盾的规则，比把字数压到某个数更重要。
5. **规则之间不打架**：同一情境下的两条约束如果冲突，模型会随机偏向其中一条——所以合并重复、删掉过时设定，是每次改动后的必修课。
6. **用真实对话回看**：改完之后翻最近的真实回复，看哪些是卡的问题、哪些是模型随机；不要用一次偏差推翻整张卡。

对照阅读可以直接看**[人格卡示范（开源版）](docs/PERSONA-SAMPLE.md)**：用同一套写法重写的新角色，标明了哪些内容已开源、哪些没有；关系与称呼一节留空，留给使用者自己填写。

## 快速开始

**环境**：Windows 10/11、Node.js ≥ 22.13（开发时使用 v24）、一个能提供 OneBot v11 接口的 QQ 网关、一个可用的 DeepSeek Harness 实例（DSH ≥ 0.2.2 的 rc 系列）。

```powershell
git clone https://github.com/xiongmao66-CPU/xiongmao-qq-bot.git
cd xiongmao-qq-bot
npm install
Copy-Item config.example.json config.json
# 编辑 config.json：填入 DSH 地址与令牌、OneBot 网关地址与令牌、管理员 QQ
node src/bridge.js
```

可选组件：

- 控制面板：node launcher/server.mjs，默认监听 127.0.0.1:3210；打开时需要面板令牌（launcher/ 的同目录 panel.config.json 与运行时令牌文件）。
- 本地向量检索：先在 local-embed/ 目录执行 npm install，再 node local-embed/server.mjs（默认 9310 端口，首次运行会下载 bge-small-zh 模型）。

> 公开仓库里的命令行脚本统一用 node（系统 Node）。控制面板的整套一键启停按你自己的安装位置修改 panel.config.json 中的路径，不要原样照搬示例。
> 桥接启动前会检查 config.json；本仓库的 config.example.json 是占位模板，直接运行会失败，这是正常的。

**不做的事**：不跟随仓库安装 QQ 客户端、不提供任何协议破解、不附带网关本体。请使用你自己合法获取的网关。

## 配置：自由时间

`config.example.json` 的 `socialV2` 下带了一段 `freePlay`，默认值即线上用法：

```json
"freePlay": {
  "enabled": true,
  "perDay": 3,
  "minGapMinutes": 120,
  "quiet": "01:00-08:00"
}
```

- `enabled`：false 时调度器直接返回。
- `perDay`：每天上限，默认 3；早 / 中 / 晚三段配额，前一段没做可以补到后面。
- `minGapMinutes`：两次之间最小间隔，默认 120（最小 10）。
- `activityQuietMinutes`：可选，默认 15；最近这段时间内任何会话有来信或发言就跳过。
- `quiet`：免打扰时段，代码里按 01:00–08:00 判断。

其余配置（DSH 地址、网关、令牌、模型链、记忆、工具开关）见 `config.example.json` 内的占位值。

## 仓库结构

```
xiongmao-qq-bot/
├─ src/                         桥接核心（bridge.js）与各服务模块
│  ├─ bridge.js                 会话编排、唤醒、日程、发送、控制台路由
│  ├─ mcp-*.js                  8 个 MCP 端点的工具定义
│  ├─ memory-*.js / relations.js  记忆与关系
│  ├─ brain-*.js                记忆星图的素材与实时脑图
│  ├─ preset-prompt.js, role-card.js  提示词与角色卡注入
│  └─ core/                     会话路由
├─ launcher/                    控制面板（server.mjs + index.html）
├─ public/                      可视化：room/（3D 小屋）、brain.html（实时脑图）、console.html、tbgjx.html
├─ local-embed/                 本地 bge-small-zh 向量服务
├─ plugins/
│  ├─ qq-agent-presets/         DSH 的 QQ 智能体预设（公开模板）
│  ├─ qq-mode-console/          DSH 设置页里的 QQ 模式控制台
│  └─ dsh-junimo/               星露谷 MCP 插件（含上游二进制与许可）
├─ scripts/                     运维、核对、测试脚本（run-public-tests.mjs 为离线测试入口）
├─ skills/xiongmao-tbgjx/       贴吧模式技能（公开脱敏版）
├─ docs/                        说明文档、维护手册、公开演示页、截图
├─ distribution/                实例导出镜像 kl-1.0.0.dspack
├─ archive/                     历史版本：旧可视化、零引用模块、一次性探针（不参与运行）
├─ assets/self-image/           自形象参考图
├─ config.example.json          配置模板（占位）
└─ LICENSE / THIRD_PARTY_NOTICES.md / README.md
```

说明文档按主题放在 docs/ 下：运行机制看 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，自由时间看 [docs/FREE-TIME.md](docs/FREE-TIME.md)，插件与镜像看 [docs/INSTANCE-PACK.md](docs/INSTANCE-PACK.md)，人格卡看 [docs/PERSONA-GUIDE.md](docs/PERSONA-GUIDE.md)，维护看下面一节。

## 维护指南：两套做法，按需选择

这套系统会随着使用不断改预设、插件、会话与实例。维护方法有两条路，仓库里都写了，可以按自己的使用规模任选：

| 方案 | 适合谁 | 核心做法 | 手册 |
|---|---|---|---|
| **A · 单实例跨工作区** | 只有一台机器、只维护一个机器人 / 一个人用 | 一个 DSH 实例，下面按文件夹分多个工作区；规则分「全局 / 工作区 / 工作区记忆」三层放 | [单实例跨工作区维护](docs/MAINTENANCE-SINGLE-INSTANCE.md) |
| **B · 跨实例（DSH-X 启动器）** | 要同时跑人用窗口、机器人实例、其他角色或测试版本 | 用 **DSH-X 启动器**托管多个启动项，每个实例有自己的 profile、环境与端口；会话/记忆可按「插件隔离」「会话隔离」「自定义」三档共享或独立 | [跨实例维护](docs/MAINTENANCE-MULTI-INSTANCE.md) |

先读[维护总览与选择指南](docs/MAINTENANCE.md)，里面有两条路线的对照表和「不管选哪套都要守的四条底线」。**跨实例这一套依赖 DSH-X 启动器**：启动器原生支持多个启动项、每项独立环境，以及新建时可选的隔离档，维护者日常用的就是它；没有这个启动器的读者请先用方案 A。

踩过的坑单独整理成了一份[故障与踩坑手册](docs/PITFALLS.md)（约 30 条，按「现象 → 原因 → 正确做法」）：从端口抢占被误报成插件损坏、多实例共享 home 时配置被写回、重启顺序导致丢会话，到校验脚本里的假通过。维护前翻一翻，能省很多时间。

## 实例镜像与当前插件

`distribution/kl-1.0.0.dspack` 是一份从真实实例导出的 DSH profile 镜像（约 2.5 MB），原样保存、未修改：

| 项目 | 值 |
|---|---|
| 文件名 | kl-1.0.0.dspack |
| 格式 | dspack v3（profile） |
| 内部 DSH 版本 | 0.2.2-rc.3 |
| SHA-256 | 见 [docs/INSTANCE-PACK.md](docs/INSTANCE-PACK.md) |

包内是一份 profile 清单和两个离线插件 tarball（星露谷 MCP 插件与工作区对账插件），其余列出的插件在安装时由 npm 获取。它**不包含**人格卡、技能、会话历史、记忆、令牌或聊天记录。

镜像声明的 12 个 bundles 里，除了 DSH 自带的 `@deepseek-ai/dsh-base` 与 `@deepseek-ai/dsh-web-app`，其余 10 个是这套机器人真正在用的插件。每个插件做什么、对应哪个功能，见 [docs/INSTANCE-PACK.md](docs/INSTANCE-PACK.md) 的「当前用到的插件」：

| 插件 | 一句话 |
|---|---|
| qq-agent-presets | QQ 智能体预设、工具守卫、按需加载器、压缩配置 |
| qq-mode-console | DSH 设置页里切换桥接工作模式 |
| dsh-junimo | 星露谷 37 个操控工具与游戏生命周期 |
| dsh-bili-eyes | 看 B站视频、搜视频、逛 B站、守评论区 |
| dsh-free-search | 42 个搜索引擎的免费搜索与网页抓取 |
| dsh-context | 上下文构成与变化面板 |
| dsh-connect-workbuddy | WorkBuddy 账号接入、积分倍率、账号池 |
| dsh-whale-widget | 右下角余额与每轮消耗挂件 |
| dsh-plugin-wallpaper-engine | DSH Web 界面的壁纸与主题 |
| dsh-workspace-reconciler | 按会话 cwd 对账工作区 |

其中 **WorkBuddy 插件（dsh-connect-workbuddy）本身就是那层「反代」**：它把本机登录的 WorkBuddy 模型接进 DSH 的模型选择器，同时在本进程内跑一个 OpenAI 兼容的本地 shim，按上游目录读取每个模型的积分倍率、维护账号池。这套做法不绑定 WorkBuddy——把同一套「本地 shim + 账号池 + 倍率」的思路换到别的 provider 一样成立。具体机制、一天积分消耗的测算和省 token 的做法，见 [docs/INSTANCE-PACK.md](docs/INSTANCE-PACK.md)。

> 该镜像来自一次真实导出，适合留给维护者或想复刻环境的人作参考与校验；需要对应版本的 DSH 才可能导入。本仓库不承诺在任何版本上都能一键还原，字段说明见 [docs/INSTANCE-PACK.md](docs/INSTANCE-PACK.md)。

## 测试与校验

公开仓库附带了脱敏后的离线单元测试。先执行 npm install 再用系统 Node 运行：

```
npm run test:offline        # 跑一组不依赖网络与运行中服务的离线用例
npm run test:memory         # 记忆衰减 / 提醒 / 时间 / 状态
npm run test:wake           # 唤醒规则
npm run test:model-chain    # 模型链降级
npm run test:embeddings     # 上下文预算与打包
```

- 这些测试只使用临时目录、纯函数和假配置，**不会**连接真实 QQ、DSH 或 OneBot 网关。
- 完整脚本集合还包含许多依赖实际服务的集成测试与探针；公开版没有把它们挂成自动测试，它们不是「通过了」的证明。
- 语法检查、公开版隐私扫描与镜像校验见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。

## 隐私与合规说明

- 本仓库**不包含**真实 QQ 号与群号、OneBot 网关/DSH 令牌、聊天记录、日记、识海数据、人格卡原文或任何仅限本地的技能（包括成人向内容技能）。
- 公开模板里的默认账号、路径、端口均为占位或示例值；如要做自己的机器人，请使用自己的配置与账号。
- 贴吧模式技能已去除个人标识；它是一份语气策略文档，不是可以脱离所在会话平台规则运行的「自动骂人开关」。使用生成内容时，请遵守你所在群聊的规则与当地法律。
- 仓库不附带 QQ 协议破解或网关本体；请使用合法授权、自行部署的 OneBot v11 网关。
- 导出镜像为原样文件，供自用与核对；其中不包含私人身份信息。

## 许可与第三方

- 本项目代码以 **MIT License** 发布，保留原作者版权：Copyright (c) 2026 Derpyu520 and qq-bridge / QSH contributors，见 [LICENSE](LICENSE)。
- 大量第三方组件各自适用其原始许可：Three.js（MIT）、GLTFLoader 等示例代码、dsh-junimo（MIT）、TypeScript 生态下的 zod / js-yaml 等。逐项版权、来源与注意事项写在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 通过 npm 安装、未在仓库中再分发的包（例如 OneBot SDK）遵循其自身的许可与安装约束；本仓库不把它们复制为 vendored 代码。
- 图片与角色素材的来源见各自的 CREDITS.md 与 README.md；如某个素材的授权不清楚，请在再分发前自行核对。

## 致谢

给所有让这套东西变得更好的深夜，也给每一个愿意自己动手搭一遍的人。
