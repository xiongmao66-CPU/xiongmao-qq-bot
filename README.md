<div align="center">

<img src="launcher/assets/icon.png" width="120" alt="xiongmao-qq-bot" />

# xiongmao-qq-bot

**Windows 上可自托管的拟人 QQ 角色运行层 —— 会自己记住事、自己过日子、会主动找你聊**

[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows-0078D6?style=flat-square&logo=windows&logoColor=white)](#快速开始)
[![Node](https://img.shields.io/badge/Node.js-%E2%89%A522.13-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Stars](https://img.shields.io/github/stars/xiongmao66-CPU/xiongmao-qq-bot?style=flat-square&logo=github&color=4C8BF5)](https://github.com/xiongmao66-CPU/xiongmao-qq-bot/stargazers)

[简介](#简介) · [截图](#截图) · [功能](#功能) · [省 token](docs/TOKEN-COST.md) · [技术栈](#技术栈) · [快速开始](#快速开始) · [常见问题](#常见问题) · [文档](#文档)

</div>

## 简介

### 我在 QQ 上养了条会写日记的鱼

小黑盒和 B 站上管这叫「养鱼」：给 DeepSeek 那条蓝色鲸鱼写一份人设，接进 QQ，让它用自己的号聊天、发空间、逛 B 站。

我更在意的是聊到第二天。昨晚说到一半的事，她还记不记得？群里两个人聊得正热闹，她能不能别插嘴？你忙起来没空回，她有没有自己的事做？这套项目就是从这些小事慢慢改出来的。「熊猫」是项目昵称，鱼叫什么，随你。

**最重要的还是人格卡。** 不管是养鱼，还是做一个自己喜欢的角色，先想好她会怎么说话、在意什么、什么时候会拒绝。比如「她很体贴」很难检验，换成「我说要睡了，她会收住话题，不再追问」就能拿对话来对照。可以从[公开示范](docs/PERSONA-SAMPLE.md)改起，关系和称呼留给你自己填。

我希望她像个活生生的人，也知道她会记错事、说前后矛盾的话。哪次答得不对，先看看她当时读到了什么，再决定要不要改人设。

> 第一次部署？从[快速开始](#快速开始)跑通一条文字私聊。也可以把仓库链接发给自己的 AI，让它按你的环境从零带你部署。账号和令牌只在本机填写。

### 把 token 花在刀刃上：一次私聊的单轮输入降了 44.6%

回复只有几个字，模型却可能读了几十万 token。一次长会话中，压缩前后单轮输入从 200,054 降到 110,772。另一项调整把默认可见工具从 112 个减到 51 个，省下的是每一步都要带的工具说明。

群里有人问「明天去看海吗」，机器人没必要先读一遍游戏进度和写日记的教程。现在普通来信只带相关提示，消息快照照旧。公开版离线对照中，群聊四轮的桥接文本合计少了 **22.3%**，私聊一轮少了 **16.0%**。

[省 token 的做法和积分账单](docs/TOKEN-COST.md)里有[这次的对照数据](docs/TOKEN-COST.md#wake-context)。桥接文本按字符算，长会话压缩按 token 算，两个降幅不能相加，也不代表账单会按同样比例下降。

2026-12-28 的第二轮把角色正文按受众投影，减少重复状态和提示文字。六组合成场景在固定角色与输入下，桥接唤醒文本减少 **11.5%–41.6%**，消息快照的序号、条数和哈希保持一致。这仍是 JavaScript 字符串长度，不是实际 token 或账单降幅，详见[第二轮对照](docs/TOKEN-COST.md)。

## 截图

<img src="docs/screenshots/panel.png" width="860" alt="本地控制面板：连接状态、服务启停、数据入口和运维检查" />

[面板演示页](docs/demo/panel.html)使用示例数据。下载后在浏览器里打开即可看布局，不需要连接 QQ。

### 记忆星图

<img src="docs/screenshots/brain-map.png" width="860" alt="记忆星图：按脑区分簇的记忆网络，右侧是实时事件列表（示例数据）" />

记忆星图把识海、日记、摘要等显示成一张按脑区分簇的网络。拖动可以旋转视角，点光点看详情，右侧列出实时事件。


### 3D 小屋 · 海岸暖居

<img src="docs/screenshots/room-coastal-overview.png" width="860" alt="海岸暖居：暖白与海绿色的现代客厅、卧室和厨房，虚构状态演示" />

3D 小屋把房间、她的状态和心情画在同一页。新版以暖白和海绿色为主，重做墙地材质、灯具、窗帘和家具细节，保留原户型和互动。更多画面：[客厅](docs/screenshots/room-coastal-living.png) · [夜景](docs/screenshots/room-coastal-night.png) · [手机视图](docs/screenshots/room-coastal-mobile.png) · [桌面界面](docs/screenshots/room-coastal-desktop.png)。设计与验证见[海岸暖居说明](docs/COASTAL-HOME.md)。

> 以上截图截自实际页面，接口返回替换为虚构示例数据，不含真实账号、私人记忆或聊天内容。不同设备和画质下的光影与性能可能不同。

## 功能

| 想做什么 | 仓库提供什么 | 还需要什么 |
| --- | --- | --- |
| 接入私聊和群聊 | 消息去重、会话路由、唤醒、主动开场和延迟追问 | QQ、OneBot v11 网关、可用的 DSH 模型与预设；私聊和群聊分别授权 |
| 换会话后还能接着聊 | 识海（长期记忆）、关系、日记、图库和知识检索 | 数据保存在本地；语义召回可另启向量服务 |
| 让她自己过日子 | [自由时间和日记](docs/FREE-TIME.md)分别调度，示例每天最多唤醒 3 次和 5 次 | 先建立管理员私聊会话；手机、B 站、星露谷等活动各有依赖 |
| 发语音 | 发送已有音频、面板语音控制、加载等待模块 | 示例关闭语音。文字转语音和六种情绪是[本机接入经验](docs/VOICE.md)，公开桥接不解析语音标记 |
| 看状态和记忆 | 面板、记忆星图、3D 小屋、贴吧素材库 | 管理动作需对应本机路径和服务。小屋和星露谷可用，仍在完善 |
| 给群聊加点脾气 | [贴吧模式](skills/xiongmao-tbgjx/SKILL.md)针对明确冲她来的挑衅，发起者停就收口 | 可选技能，需自行启用并遵守群规；普通玩笑和旁人的争执不触发 |

## 技术栈

QQ 客户端 → OneBot v11 网关 → **qq-bridge** → DeepSeek Harness（DSH）。网关通过 WebSocket 送来事件，桥接用 Node.js 编排会话并提供 MCP 工具，回复经网关回到 QQ。[架构与目录](docs/ARCHITECTURE.md)列出了模块入口、端口和可选服务。

## 部署与使用免责声明

**公开版尚未在全新环境中完成从安装到 QQ 收发及全部扩展的端到端验证。** 文档里的运行效果和成本来自维护者的环境。模型、插件版本、硬件和角色设定不同，结果也会不同，不保证照着安装就能复现。已验证的范围见[验证记录](docs/VERIFICATION.md)。

- **需要自备的条件**：QQ 账号与客户端、OneBot v11 网关、DSH 和可用的模型服务。手机、B 站和游戏扩展还需要相应的设备、账号、插件或游戏环境。请只使用有权操作的账号和设备，以及获准用于相应用途的素材。
- **仓库没有附带的部分**：公开版能发送已有音频，但不含维护者的语音合成服务、行首标记解析和参考音频。面板部分按钮还依赖未随仓提供的 `start.bat` 和 `tools/node.exe`，首次部署请先按下方步骤手动启动。
- **使用风险**：模型可能误发消息或误操作设备，自动化也可能触发平台风控。请遵守平台规则和群规，先限制白名单与工具权限，备份重要数据。聊天内容可能传给所选模型服务，请事先取得必要授权，妥善保管令牌和日志。主动消息和日程也可能产生费用，请自行设置预算并核对账单。

## 快速开始

准备一台 Windows 10/11 电脑、Git、Node.js ≥ 22.13 和 npm。QQ 客户端、合法授权的网关、DSH 和模型账号需自备。下面以 PowerShell 为例。克隆完成后，后续命令都在仓库根目录执行。

**1. 先连通 QQ 和网关。** 登录 QQ，启动 OneBot v11 网关，确认账号在线。记录 HTTP、正向 WebSocket 地址和访问令牌。

**2. 准备桥接。** 首次安装执行以下命令。已有配置时不要覆盖它。

```powershell
git clone https://github.com/xiongmao66-CPU/xiongmao-qq-bot.git
cd xiongmao-qq-bot
npm install
if (!(Test-Path config.json)) { Copy-Item config.example.json config.json }
npm run test:offline
```

离线测试只检查公开代码，不会登录 QQ。安装时 npm 会运行[兼容补丁](scripts/patch-snowluma-sdk.mjs)，为部分网关 SDK 的相对导入补齐扩展名。

**3. 准备机器人用的 DSH 实例。** 先在 DSH 里确认模型能回答，再配置 [QQ 预设](plugins/qq-agent-presets/)和[模式控制台](plugins/qq-mode-console/)，按[架构页](docs/ARCHITECTURE.md)接入所需的 MCP 服务。仓库带的是通用预设，安装桥接依赖不会自动把插件装进 DSH。[实例镜像](docs/INSTANCE-PACK.md)记录了一个 0.2.2-rc.3 环境，未验证跨版本还原。

**4. 编辑本机 `config.json`。** 对照[配置示例](config.example.json)，先只放行自己的测试私聊。

| 字段 | 填什么 |
| --- | --- |
| `dsh.baseUrl`、`dsh.provider`、`dsh.model` | 机器人实例的实际地址和可用模型。按实例要求配置 `dsh.authToken` |
| `snowluma.httpUrl`、`snowluma.wsUrl`、`snowluma.accessToken` | 与第 1 步的网关一致 |
| `ownerQQ`、`allow.private` | 前者指定管理员，后者是允许私聊的账号数组。两处都要填；管理员身份不代替白名单 |
| `allow.groups`、`allowAllWhenEmpty` | 首次保留空数组和 `false`。要接群聊，再逐个加入群号 |

**5. 启动桥接，检查连接。** 运行 `npm start`。如果机器人 DSH 还没开，等桥接开始监听再启动它；如果已经开着，直接检查会话里能否看到 QQ 发送工具。确认网关已连接、DSH 已就绪。

需要面板时另开终端执行 `npm run panel`，访问 <http://127.0.0.1:3210>。面板的「启动全部」依赖本地脚本，首次安装先用上面的手动方式。

**6. 用已放行的账号发一条私聊。** 确认 QQ 收到回复。要验证主动日程和分组工具，请确认当前模式为二代仿真（`reserved2`），并检查会话里的发送工具。只看到端口在监听，还不能证明能收发消息。

停止时先停桥接和自己启动的可选组件，再停机器人专用的 DSH 实例，最后停网关。共用实例不要随机器人一起停。仓库不会替你配置开机自启。

## 常见问题

<details>
<summary>面板显示在线，为什么没有回复？</summary>

先看网关有没有收到消息，再查对应的白名单和拒绝名单。空白名单默认不放行。私聊能回、群聊不回时，检查群聊静默、唤醒条件和群聊预设。最后看桥接日志里有没有模型或发送错误。具体例子见[故障手册](docs/PITFALLS.md)。

</details>

<details>
换了会话，角色卡和长期记忆还能重新读入，摘要只保留部分细节。如果她总记错同一件事，先纠正那条记忆。已经被替代或判错的条目会留档，但不会再通过关联检索绕回来。具体写法见[人格卡指南](docs/PERSONA-GUIDE.md)。

人格卡和已保存的长期记忆可以重新读入；会话摘要只保留部分细节。想纠正一件反复记错的事，先检查记忆条目，别把整段聊天塞回人格卡。[人格卡写法](docs/PERSONA-GUIDE.md)

</details>

<details>
<summary>每天聊天要花多少积分？</summary>

维护者的七天样本折算约 243 积分/天，私聊约 190、群聊约 53。WorkBuddy 可利用账号额度和低倍率模型降低日常开销，额度够时可能无需额外付费。主动日程也会调用模型，实际费用要看模型、缓存和聊天量。[查看计算过程](docs/TOKEN-COST.md)

</details>

## 文档

| 读到哪一步 | 入口 |
| --- | --- |
| 搭建环境 | [架构、端口与文件分工](docs/ARCHITECTURE.md) · [实例镜像和插件](docs/INSTANCE-PACK.md) |
| 写自己的角色 | [写法](docs/PERSONA-GUIDE.md) · [示范](docs/PERSONA-SAMPLE.md) · [日程](docs/FREE-TIME.md) |
| 调声音、算成本 | [语音与设备要求](docs/VOICE.md) · [省 token 和积分测算](docs/TOKEN-COST.md) |
| 长期运行 | [维护路线](docs/MAINTENANCE.md) · [单实例](docs/MAINTENANCE-SINGLE-INSTANCE.md) · [多实例](docs/MAINTENANCE-MULTI-INSTANCE.md) |
| 排障、核对版本 | [故障手册](docs/PITFALLS.md) · [验证范围](docs/VERIFICATION.md) · [更新记录](docs/CHANGELOG.md) |
| 小屋设计与界面 | [海岸暖居](docs/COASTAL-HOME.md) · [人格卡受众章节](docs/PERSONA-GUIDE.md) |

## 隐私与许可

公开版不提供真实账号、令牌、聊天记录、私人角色卡、记忆数据或参考音频。不要公开本机配置、面板令牌和运行日志。使用语音、图片和角色素材前，请确认相应授权。

项目代码采用 [MIT 许可](LICENSE)，Copyright (c) 2026 Derpyu520 and qq-bridge / QSH contributors。第三方组件及素材另见[来源与许可](THIRD_PARTY_NOTICES.md)。

给所有让这套东西变得更好的深夜，也给每一个愿意自己动手搭一遍的人。
