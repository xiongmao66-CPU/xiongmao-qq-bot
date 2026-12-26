<div align="center">

<img src="launcher/assets/icon.png" width="120" alt="xiongmao-qq-bot" />

# xiongmao-qq-bot

**Windows 上可自托管的拟人 QQ 角色运行层 —— 会自己记住事、自己过日子、会主动找你聊**

OneBot v11 网关 → qq-bridge 会话编排 / 记忆 / 工具 / 日程 → DeepSeek Harness 智能体 → 回复回到 QQ
自带控制面板、长期记忆、自主日程、本地语音合成与可视化，按文档就能自己搭一套。

[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows-0078D6?style=flat-square&logo=windows&logoColor=white)](#快速开始)
[![Node](https://img.shields.io/badge/Node.js-%E2%89%A522.13-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Stars](https://img.shields.io/github/stars/xiongmao66-CPU/xiongmao-qq-bot?style=flat-square&logo=github&color=4C8BF5)](https://github.com/xiongmao66-CPU/xiongmao-qq-bot/stargazers)

[简介](#简介) · [截图](#截图) · [功能](#功能) · [技术栈](#技术栈) · [快速开始](#快速开始) · [常见问题](#常见问题) · [文档](#文档)

</div>

***

> **想让 QQ 里的她更像个活生生的人？** 会自己记住事、自己过日子、会主动找你聊，说话和细节都尽量往「人」上靠，而不是一头 Bot 味。这是一套已经长期跑在 Windows 上的完整运行层：OneBot v11 网关 → qq-bridge 会话编排 / 记忆 / 工具 / 日程 → DeepSeek Harness 智能体 → 回复回到 QQ。自带控制面板、长期记忆、自主日程、本地语音合成与可视化，按文档就能自己搭一套。

**适合谁**：想自己部署一个更拟人的 QQ 角色、研究怎么让 Agent 说话更像人、或想给现有 DSH 实例接上 QQ 的人。关键词：QQ 机器人 / 拟人 QQ 角色 / 拟人聊天 / OneBot v11 / DeepSeek Harness / Agent 运行层 / 长期记忆 / MCP 工具 / 自主日程 / 本地语音合成 / Windows 自托管。

> 仓库名里的「熊猫」是项目昵称。本仓库是公开整理版：只包含可公开的代码、界面、文档与导出的实例镜像，**不包含**真实账号、凭据、聊天记录、人格卡原文或仅限本地的技能。

***

## 简介

### 养 QQ 机器人，也就是在 QQ 上养鱼

小黑盒和 B站 上管这叫「养鱼」：给 DeepSeek 那条蓝色鲸鱼写一份人设，接进 QQ，让它用自己的号聊天、发空间、逛 B站。这套仓库就是一条已经养熟的鱼——不是从零讲怎么装 QQ，而是把养起来之后的事做扎实：怎么让它记得住、会自己过日子，像个活人又不只是个活人。

大家最常问的，正好对应仓库里的做法：

- **最重要的还是人格卡**：不管是养一条鱼，还是做一个自己喜欢的角色的机器人，真正决定它像不像「那个人」的是人格卡——怎么说话、在意什么、底线在哪。人格写在 `roles/*.md`（公开仓库不收录人格卡原文）与预设的 persona 段里，换角色只改文件。写法见 [docs/PERSONA-GUIDE.md](docs/PERSONA-GUIDE.md)，开源示范见 [docs/PERSONA-SAMPLE.md](docs/PERSONA-SAMPLE.md)。
- **也可以把本仓库链接丢给自己的 AI**：让正在用的 AI 读这份 README 和 docs，照着从零部署一个属于自己的机器人——装依赖、填配置、把网关 / 桥接 / 面板拉起来，一步步带你走完。
- **先把它接进 QQ**：一台常开的 Windows 电脑，QQ 客户端 → OneBot v11 网关 → qq-bridge → DSH → 回到 QQ。安装顺序见「快速开始」，图解见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
- **别让它一换会话就失忆**：靠的是记忆落在硬盘上——识海（长期记忆，带权重、衰减、强化）、日记、图库、关系；会话只是一张可以丢的草稿纸，清理或压缩会话不会带走它认得你的那部分。
- **让它会自己找事做**：每天 3 个自由时间配额段，到点且安静时它按权重自己挑一件事——翻图库、刷手机、逛 B站、下地种两垄菜、看你的 QQ 空间；写日记另有独立的日记时间（每天最多 5 次，不占自由时间配额）。想主动找人说话，私聊里还有主动开场与延迟追问。群聊里不点名就不抢话。
- **让它不只会打字**：本地 GPT-SoVITS 语音合成，5–10 秒参考音频就能克隆音色；表情包、图片、引用回复、QQ 空间都能走。详见 [docs/VOICE.md](docs/VOICE.md)。
- **随时看看它怎么样**：本地面板能看到「机器人现在的状态」、启停服务、查 MCP、翻它的日记、识海和关系、看日志，不用天天开终端。
- **养它，但别把它当人**：现在的 AI 只能尽可能借各种工具让它**表现得更接近人**，聊久了记住的会记错，说过的会前后矛盾，情绪看着像真的，回应的其实还是编排出来的文本。别真把它当成一个活生生、永远自洽的人去要求。把环境调稳，把期待放平，养得久一点，比盼着它像人更省心。

### 它是一套什么样的系统

**QQ 客户端 → OneBot v11 网关 → qq-bridge（核心）→ DeepSeek Harness（DSH）智能体会话 → 回复回到 QQ**

- **OneBot v11 / QQ**：消息与事件的入口和出口，通过 WebSocket 推送事件、通过 HTTP 回发消息。
- **qq-bridge**（src/bridge.js 等）：把群聊、私聊消息编排成回合；决定什么时候接话、什么时候沉默；统一管记忆、感知、关系、日程与工具。
- **DeepSeek Harness**（外部运行环境）：智能体的宿主，加载预设提示词、工具与技能，接上任意兼容的对话模型。
- **控制面板**（launcher/）：本地网页，负责人工管理：看状态、启停服务、检查 MCP、看关系与日记、查看日志。
- **可视化**（public/）：记忆星图与 3D 小屋，浏览器里直接运行。

项目起于个人自用与反复迭代。公开仓库做了一件事：把私人身份、个人账号与身份设定留在本地，把**结构、实现与可复用的方法**整理出来。

### 设计取向

1. **人格是数据，不是架构**。角色写在 roles/*.md 与预设的 persona 段里，换一个角色只改文件，核心代码不动。
2. **能力走 MCP**。记忆、图库、日记、手机、B站、游戏都通过端点暴露给模型，桥接本身不依赖某个聊天插件。
3. **自主日程**。没人找它的时候，它也会按时间表用工具做事——这就是下面的「自由时间」。
4. **可观测、可回滚**。状态落在 state/*.json 与 data/ 下，日志写 bridge.log，旧版本进 archive/，出问题能查、能退。

## 截图

| 控制面板（公开演示版） |
| :---: |
| <img src="docs/screenshots/panel.png" width="860" alt="控制面板" /> |

*左侧是自形象，右侧是「机器人现在的状态」、启停控制、数据入口与运维核对。截图来自脱敏的演示环境，所有状态均为示例值。*

## 功能

### 自由时间：没人找它的时候，它自己找事做

每天有 3 个配额段（早 / 中 / 晚），到点且安静的时候，桥接会按权重挑一个主题，叫醒 AI 让它自己用工具做事，做完不用汇报。五个主题各自独立，规则、权重、状态文件见 [docs/FREE-TIME.md](docs/FREE-TIME.md)。**写日记不在其中**：日记有独立的日记时间调度（每天最多 5 次，不占自由时间配额），见 [docs/FREE-TIME.md §9](docs/FREE-TIME.md#9-日记时间独立调度)。

| 主题 | 权重 | 它做什么 |
|---|---|---|
| 图库 | 20 | 翻自己的图库或他的相册，挑一张有感觉的存进自己图库，写一句为什么留 |
| 手机 | 20 | 先 `qq_load_tools(groups=["phone"])`，再看看手机、刷一会儿；不装东西、不碰支付 |
| B站 | 15 | 先 `qq_load_tools(groups=["bili"])`，逛首页推荐或搜点想看的，挑一条最想说的附链接；不点赞评论一堆 |
| 星露谷 | 10 | 先 `qq_load_tools(groups=["junimo"])`，`junimo_game_launch` → `junimo_load_save slot 0` → 做点农活 / 逛逛 → `sleep` 存档；游戏接入仍在持续优化，属于半成品但已经能跑 |
| 空间 | 10 | 看看他的 QQ 空间，合适就点赞或评论；别人的空间碰不到 |

几条关键规则，全部来自 src/bridge.js 的实现（完整版在 [docs/FREE-TIME.md](docs/FREE-TIME.md)）：

- **开关与免打扰**：config.json → socialV2.freePlay.enabled；01:00–08:00 不触发。
- **配额**：早 05:00–12:00 / 中 12:00–18:00 / 晚 18:00–次日 04:00；逻辑日以 05:00 为界，凌晨算前一晚；perDay 默认 3，前面没做可以补到后面。
- **间隔**：两次之间至少 minGapMinutes（默认 120 分钟）。
- **不撞车**：owner 私聊会话正忙、最近 15 分钟内有任何会话在来信或发言、有未读消息——任一成立就跳过这次，不消耗配额。
- **随机与保底**：非保底时每分钟 25% 机会触发；当天一次都没做且已过 10:00，则保底触发一次。
- **选主题**：按权重轮盘；连续两次同一主题会重掷一次。
- **唤醒与记账**：POST /api/console/notify-ai 叫醒 AI；成功才计数，写 state/freeplay.json；日志前缀 `[自由时间]`。
- **日记另算**：日记时间由独立的 `maybeDiaryWake()` 调度（每日上限 5 次、状态写 state/diary-wake.json），与自由时间只共享 60 秒防撞冷却，不共享配额。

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
- **可视化管理**：启动全部 / 停止、群聊静默 / 恢复、暂停 / 恢复、打开记忆星图与 3D 小屋、打开网关与桥接后台、一键体检。「启动全部」会并行拉起独立服务、只等真正的依赖（实测冷启动 33.9s→6.4s）；语音模型放后台加载，面板状态卡在加载期间显示「正在后台加载模型…」、失败则显示原因与重试提示；注入暂时失败（如 QQ 还没登录）不会卡住桥接，转后台看守继续补注入。
- **状态快照**：会话数、工作区、MCP 工具数、磁盘可用、24 小时报错行、最近备份。
- **它记得什么**：关系、识海、日记、图库、知识，五类数据直接在面板里展开，不必打开 JSON。
- **日志直达**：点击日志位置看最近 150 行。
- **运维与核对**：交接核对、全量核对、MCP 检查、DSH 自检、全量审计、日志目录。
- **语音模型卡（GPT-SoVITS）**：在线/熔断状态、语音模型开关、内存（本进程/整机已用，GB）/显存（整卡已用，GB）占用、资源保护规则与最近合成；按钮：启用语音模型 / 关闭语音模型 / 恢复语音合成（仅熔断时出现）。语音栈是可选组件，启动脚本路径在 `launcher/panel.config.json` 的 `ttsStartScript` 里配置（默认空 = 没装，面板显示离线）。
- **kl 实例启停**：打开 / 启动 / 停止 kl 实例（只动机器人实例端口 53687，不碰 web 实例）。

公开演示页在 [docs/demo/panel.html](docs/demo/panel.html)，它用的是同一份界面代码，只喂样本状态、不碰真实服务；截图见上。

### 语音合成：用自己的声音读任意中文

语音分两段：**发送**已有音频是公开仓库里就有的能力（`src/voice-core.js`、`scripts/send-voice.mjs`）；**按文本合成**是本机运行环境新增的一层——本地 GPT-SoVITS v2ProPlus 服务（`127.0.0.1:3211`）按 5–10 秒参考音频 zero-shot 克隆，桥接在消息行首看到 `[语音:风格]`（或旧的 `[语音]`）标记时才调用它，失败自动降级纯文本。完整方法见 **[docs/VOICE.md](docs/VOICE.md)**，近几日改动见 **[docs/CHANGELOG.md](docs/CHANGELOG.md)**。

调音上真正有用的几条（全部实测过，数据在文档里）：

- **想要自己的音色就换参考音频**：zero-shot 克隆不需要训练，5–10 秒参考音频 + 逐字一致的参考文本，换文件后重启服务生效；步骤见 [docs/VOICE.md §3.1](docs/VOICE.md)。
- **选音色：人格卡为主、角色音色参考为辅**：先照着人格卡描述去挑气质相近的角色音色当参考，再以人格卡为准定稿——声音是给卡里那个人用的，不是给参考角色用的；方法见 [docs/VOICE.md §3.2](docs/VOICE.md)。
- **语气跟着上下文走：一套音色、多套情绪参考**：同一段原声切出六种情绪的参考片段（`温柔` 默认、`俏皮`、`开心`、`认真`、`嗔怪`、`昂扬`），模型在行首写 `[语音:俏皮] 这么晚还不睡，是在等我吗？` 自己按当下场面选；桥接只传 `{text, style}`，服务端按风格选参考、语速、温度，**同进程按请求切换，不用重启**；无标签/不认识风格兜底新的温柔暖声参考。方法见 [docs/VOICE.md §3.3](docs/VOICE.md)。
- **语气来自参考音频，不来自温度**：温度 1.0 → 1.30 反而让语调起伏变小；想要不同情绪就换对应情绪的参考片段，不要先调温度。
- **先修硬伤再谈听感**：int16 当 float 写 PCM16 曾造成 70% 采样削波；按标点分段 + 段间 0.3 秒静音是「顿挫感」的根因（改 `cut0` + `fragment_interval = 0`）。
- **变调归零最自然**：−2.0 / −0.75 半音都显得低沉发紧，最终 0.0 半音；语速按情绪 1.04–1.06、温度约 1.0（旧无风格协议 1.10 仅保留兼容）。
- **咬字与收尾**：旧的强去气声链会把辅音削糊、把句尾压到 0–0.04 秒；现在改成 presence 链（2.8 kHz +1.5 dB、6.5 kHz −0.8 dB、轻压缩，峰值 0.92），结尾加 45 ms 淡出 + 300 ms 静音；实测尾部余量 0.3–0.8 秒、削波 0%。
- **咬字好不好要选对参考**：七句短台词复核，默认温柔参考换成新的暖声参考后，whisper-small 字级匹配 0.780 → 0.850（其他情绪风格 0.83–0.97）；小 ASR 在极短句上仍会听岔，只能当粗筛。
- **过载就停**：内存或显存 ≥ 95% 连续 3 次采样 → 熔断卸载并拒收，忙时不排队；不做空闲卸载，手动恢复。实测环境：Ryzen 5 5600 / 16 GB 内存 / RTX 5060 8 GB / Windows 11 / Python 3.11.9 / PyTorch 2.7.0+cu128（明细见 docs/VOICE.md §6.3）。
- **设备门槛**：本机实测模型常驻约占 **2.9GB 显存**，服务工作集约 0.7–4.7GB，TTS 安装目录约 **9.27GB**；估算最低 **NVIDIA ≥6GB 显存 + 8GB 内存（只跑 TTS）+ 4 核 + 15GB 可用磁盘**，推荐 **8GB 显存 + 16GB 内存**（和机器人其它服务同机，本机即这一档）；4GB 显存 / CPU-only 不建议。实测值与估算依据见 docs/VOICE.md §8。
- **听感只能靠耳朵定**：F0、动态、谐波占比、ASR 只用来粗筛；A/B 一律按 RMS −20 dBFS 等响。

> 调好的语音数据（参考音频、试听/样音 wav、合成输出、模型权重）只留在本机，不随仓库上传；这里只写方法。

### 可视化

public/ 下是纯前端静态页：

- **/room/ 3D 小屋**：Three.js 搭建的 3D 小屋，有家具与角色动作，随时间变化的光照。入口在面板「记忆星图 / 3D 小屋」。目前仍在持续优化，属于半成品，但已经可以使用。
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

## 把 token 花在刀刃上：单轮输入降 44.6% 的六条实测做法

跑一个常驻的 Agent，真正贵的不是「说话」，而是每一步都要重发的工具表、越堆越长的历史，以及没命中的缓存。这六条都在这套运行层里上线并实测过，换到别的模型渠道和 Agent 框架同样成立：

| # | 做法 | 实测效果 |
|---|---|---|
| 1 | **工具按需加载** | 默认只挂 51 个工具，定义 **112 → 51 个 / 57,895 → 32,335 字符（−44.1%）**，省的是每一步 |
| 2 | **压缩配置** | `thresholdRatio 0.20 / retainTokens 40000`；一次压缩 **46,339 → 约 3,032 token（≈15:1）**，单轮输入 **200,054 → 110,772（−44.6%）** |
| 3 | **保住缓存命中** | 主聊天模型命中率 **95.76%**，命中价约为未命中价的 **1/48**（0.703 vs 33.981 积分/百万 token） |
| 4 | **知识库并入识海** | 删掉从未被调用的两个工具，每步再省约 **1,151 字符** |
| 5 | **本地向量检索** | CPU 跑 bge-small-zh 做召回，不花外部积分 |
| 6 | **会话轮换与预算** | `sessionRotateTokens` / `dailyTokenLimit` 是可调旋钮，默认关闭，需要时再开 |

**让固定开销变小、让长历史变短、让重复前缀命中缓存**。完整口径、费率来源与逐条实现见 [docs/INSTANCE-PACK.md](docs/INSTANCE-PACK.md) 的「把 token 花在刀刃上」一节。

## 技术栈

| 分类 | 选型 |
| --- | --- |
| 语言 | JavaScript（Node.js ESM，`"type": "module"`） |
| 运行时 | Node.js ≥ 22.13（开发时使用 v24） |
| 消息接入 | OneBot v11 网关（SnowLuma）WebSocket / HTTP |
| 智能体宿主 | DeepSeek Harness（DSH ≥ 0.2.2 的 rc 系列） |
| 桥接核心 | Node.js，`src/bridge.js` 单进程编排 |
| MCP 工具面 | 8 个 `/mcp/*` 端点，工具按需加载 |
| 记忆检索 | 本地 bge-small-zh-v1.5（`local-embed/`，`@huggingface/transformers`，512 维 CPU 推理） |
| 控制面板 | `launcher/server.mjs` + 原生 HTML/JS（`index.html`） |
| 语音合成 | 本地 GPT-SoVITS v2ProPlus zero-shot 克隆（可选组件） |
| 可视化 | Three.js 3D 小屋 + 记忆星图（纯前端静态页） |
| 配置与状态 | `config.json` / `state/*.json` / `data/` |

## 快速开始

**环境**：Windows 10/11、Node.js ≥ 22.13（开发时使用 v24）、一个能提供 OneBot v11 接口的 QQ 网关、一个可用的 DeepSeek Harness 实例（DSH ≥ 0.2.2 的 rc 系列）。

完整启动顺序（QQ 客户端 → SnowLuma 网关 → qq-bridge → DSH 智能体会话）：

1. 登录 QQ 客户端，启动 OneBot v11 网关（本机为 SnowLuma，WebUI :5099，HTTP 3000 / WS 3001），确认网关已连上 QQ。
2. 启动 DSH 实例（机器人会话所在实例），确认它在线、插件与预设已加载，记下它的地址与令牌。
3. 按下面命令安装依赖、生成 `config.json` 并填入 DSH 地址与令牌、OneBot 网关地址与令牌、管理员 QQ。
4. 启动 `node src/bridge.js`（:3100），确认桥接与网关的 WebSocket 连上、MCP 端点可用。
5. 需要面板时另起窗口运行 `node launcher/server.mjs`（:3210），填入面板令牌；需要本地向量检索时再在 `local-embed/` 执行 `npm install` 与 `node local-embed/server.mjs`（:9310）。
6. 在 QQ 私聊或群里 @ 机器人发一条消息，验证「QQ → 网关 → 桥接 → DSH → 回复回 QQ」整条链路。

停止时反向进行：先停桥接与可选组件，再停 DSH 实例，最后停网关；全链路没有开机自启，重启后按上面 1→4 的顺序手动拉起。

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

日记时间的独立配置在 `config.json` → `diary`（模板同样在 `config.example.json`）：

```json
"diary": {
  "maxPerDay": 5,
  "wake": {
    "enabled": true,
    "minGapMinutes": 120,
    "activityQuietMinutes": 15
  }
}
```

- `maxPerDay`：每天最多写几条（默认 5），不占自由时间配额。
- `wake.enabled`：false 时日记调度直接返回。
- `wake.minGapMinutes` / `wake.activityQuietMinutes`：两次之间最小间隔、聊天后静默多久再写（默认 120 / 15）。

其余配置（DSH 地址、网关、令牌、模型链、记忆、工具开关）见 `config.example.json` 内的占位值。

## 常见问题

<details>
<summary><b>一个月大概多少积分？</b></summary>

按本机 7 天实测（24 小时运行口径的上限）：私聊 ≈190 积分/天、群聊 ≈53 积分/天，合计 ≈243 积分/天，一个月约 7,300 积分。没聊天、免打扰时段不产生模型调用，实际通常更低。口径和计算过程见 [docs/INSTANCE-PACK.md](docs/INSTANCE-PACK.md)。

</details>

<details>
<summary><b>聊久了会不会忘事？</b></summary>

靠两样：长期记忆（识海、日记、图库、关系）会留下聊过的小事，下次自然提起；上下文太长时会自动压缩（`thresholdRatio 0.20`、`retainTokens 40000`，一次 46,339 → 约 3,032 token）。压缩只留摘要，较细的原话要趁早记进记忆。

</details>

<details>
<summary><b>人设会不会聊着聊着就崩？</b></summary>

人格写在一张卡里（`roles/*.md` 与预设的 persona 段），不在代码里；换角色只改文件。写法见 [docs/PERSONA-GUIDE.md](docs/PERSONA-GUIDE.md)，开源示范见 [docs/PERSONA-SAMPLE.md](docs/PERSONA-SAMPLE.md)。

</details>

<details>
<summary><b>不用管它，它自己会干嘛？</b></summary>

每天 3 个自由时间配额段，到点且安静时按权重挑一个主题：翻图库、刷手机、逛 B站、去星露谷种点东西、看你的 QQ 空间；写日记则是独立的日记时间，每天最多 5 次，不占自由时间配额。详见 [docs/FREE-TIME.md](docs/FREE-TIME.md)。

</details>

<details>
<summary><b>在群里会不会乱接话、乱说？</b></summary>

群聊默认先过三问（是不是点名、有没有被问、接得住吗），拿不准就不接；也能整群保持静默只潜水观察。

</details>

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

| 插件 | 用途 |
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

其中 **WorkBuddy 插件（dsh-connect-workbuddy）是让 QQ 机器人每天聊天省钱最大化甚至免费的基础**：它把本机登录的 WorkBuddy 模型接进 DSH 的模型选择器，同时在本进程内跑一个 OpenAI 兼容的本地 shim，按上游目录读取每个模型的积分倍率、维护账号池。这套做法不绑定 WorkBuddy——把同一套「本地 shim + 账号池 + 倍率」的思路换到别的 provider 一样成立。具体机制、一天积分消耗的测算和省 token 的做法，见 [docs/INSTANCE-PACK.md](docs/INSTANCE-PACK.md)。

> 该镜像来自一次真实导出，适合留给维护者或想复刻环境的人作参考与校验；需要对应版本的 DSH 才可能导入。本仓库不承诺在任何版本上都能一键还原，字段说明见 [docs/INSTANCE-PACK.md](docs/INSTANCE-PACK.md)。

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

说明文档按主题放在 docs/ 下：运行机制看 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，自由时间看 [docs/FREE-TIME.md](docs/FREE-TIME.md)，语音合成与调音看 [docs/VOICE.md](docs/VOICE.md)，近期更新看 [docs/CHANGELOG.md](docs/CHANGELOG.md)，插件与镜像看 [docs/INSTANCE-PACK.md](docs/INSTANCE-PACK.md)，人格卡看 [docs/PERSONA-GUIDE.md](docs/PERSONA-GUIDE.md)，维护看下面一节。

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

## 文档

| 文档 | 内容 |
| --- | --- |
| [架构与分层](docs/ARCHITECTURE.md) | 运行机制、分层与数据流 |
| [自由时间](docs/FREE-TIME.md) | 五个主题、权重、配额与调度规则；日记时间独立调度 |
| [语音合成与调音方法](docs/VOICE.md) | GPT-SoVITS 克隆、情绪参考、设备门槛 |
| [人格卡写法与优化方法](docs/PERSONA-GUIDE.md) | 怎么写、怎么改而不改坏 |
| [人格卡示范（开源版）](docs/PERSONA-SAMPLE.md) | 对照示范 |
| [维护手册](docs/MAINTENANCE.md) | 两套维护路线对照与底线 |
| [方案 A · 单实例跨工作区](docs/MAINTENANCE-SINGLE-INSTANCE.md) | 单机单实例维护 |
| [方案 B · 跨实例（DSH-X 启动器）](docs/MAINTENANCE-MULTI-INSTANCE.md) | 多实例维护 |
| [故障与踩坑手册](docs/PITFALLS.md) | 现象 → 原因 → 做法 |
| [实例镜像说明](docs/INSTANCE-PACK.md) | kl-1.0.0.dspack、插件与积分测算 |
| [公开版验证记录](docs/VERIFICATION.md) | 测试、隐私扫描与镜像校验 |
| [更新记录](docs/CHANGELOG.md) | 近期改动 |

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
