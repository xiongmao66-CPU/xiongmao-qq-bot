# 实例镜像说明 · kl-1.0.0.dspack

`distribution/kl-1.0.0.dspack` 是一份由 DeepSeek Harness 导出的 profile 实例镜像（dspack v3），本仓库**原样保留**，未修改、未重新打包。

## 文件校验

| 项目 | 值 |
|---|---|
| 大小 | 2,624,965 字节 |
| 文件头 | `PK`（zip 容器） |
| 外层 SHA-256 | `e622639afcd374a31fb2674398d06426e9ea6b93a197a81a1386e25110d54668` |

校验命令（PowerShell）：

```powershell
Get-FileHash .\distribution\kl-1.0.0.dspack -Algorithm SHA256
```

## 包内结构

解压后包含 `dspack.json`、`manifest.json` 和 `offline/` 目录。

- `dspack.json`：`{"format":"dspack","version":3}`
- `manifest.json`：`manifestVersion: 5`、`type: profile`、`name: kl`、`displayName: kl`、`version: 1.0.0`、`dshVersion: 0.2.2-rc.3`

### 声明的 bundles（12）

`@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app`、`qq-mode-console`、`qq-agent-presets`、`dsh-junimo`、`dsh-bili-eyes`、`dsh-context`、`dsh-free-search`、`dsh-whale-widget`、`dsh-plugin-wallpaper-engine`、`dsh-connect-workbuddy`、`dsh-workspace-reconciler`。

### 依赖版本

| 包 | 版本 / 引用 |
|---|---|
| qq-mode-console | 1.1.2 |
| qq-agent-presets | 1.1.2 |
| dsh-bili-eyes | 0.8.3 |
| dsh-context | 0.90.1 |
| dsh-free-search | 0.9.95 |
| dsh-whale-widget | 0.4.3 |
| dsh-plugin-wallpaper-engine | 1.5.4 |
| dsh-connect-workbuddy | 5.43.0 |
| dsh-junimo | file:offline/dsh-junimo-0.2.0.tgz |
| dsh-workspace-reconciler | file:offline/dsh-workspace-reconciler-1.0.0.tgz |

### 离线 tarball 与哈希（对 manifest 复算）

- dsh-junimo: match c69702242320b2906b39b7de05c9735a7e1978fde34ed79fecc3bcb94a02b8ed
- dsh-workspace-reconciler: match fc1372570c362c3b86ad310b783a6d9e6503896edaf4b86ff59b46d84d3ef36d

## 镜像里有什么、没有什么

- **有**：profile 清单 + 两个离线插件 tarball（dsh-junimo 0.2.0、dsh-workspace-reconciler 1.0.0），以及其余包的版本声明。
- **没有**：人格卡、本地技能正文、会话历史、记忆/日记/图库数据、令牌或配置、聊天记录。其余被列出的包由安装方通过 npm/DSH 获取。
- 公开仓库另附了一份脱敏的本地预设模板（`plugins/qq-agent-presets`）与面板代码；镜像本身不含这套预设的私人内容。

## 导入状态

- **实际导入未验证**：导出环境是 DSH 0.2.2-rc.3；本次整理仅验证了 zip 可正常解析、manifest 可解析、两个离线 tarball 的 SHA-256 与 manifest 一致。未在全新的 DSH 实例里执行导入。
- 目标机器需要相应版本的 DeepSeek Harness 才可能识别该格式；请把导入结果当作「可能需要手工补依赖」的实验性步骤，而不是一键还原保证。
- tarball 中的 dsh-workspace-reconciler 在本包内未见独立 LICENSE 文件，其 package.json 声明 MIT；-thirds 详见 THIRD_PARTY_NOTICES.md。


---

## 当前用到的插件（镜像声明 12 个 bundles）

镜像里的 `manifest.json` 声明了 12 个 bundle：`@deepseek-ai/dsh-base` 与 `@deepseek-ai/dsh-web-app` 是 DSH 自带的底座，其余 10 个是这套机器人真正启用的插件。每个插件对应哪个功能、为什么在：

| 插件 | 版本 | 做什么 | 对应功能 |
|---|---|---|---|
| **qq-agent-presets** | 1.1.2 | 把 `qq-chat`、`qq-chat-v2`、`qq-chat-v2-group` 等预设作为 `@deepseek-ai/dsh-agent-preset` 行插入 profile；携带工具守卫 `qq-tool-restrict`、按需加载器 `private-chat-tool-trim`、群聊工具裁剪 `group-tool-trim`、发送/视觉/贴吧的 trim 与审批门。 | 私聊、群聊、自由时间的按需加载 |
| **qq-mode-console** | 1.1.2 | 在 DSH 设置页里切换桥接的工作模式：`chat`（纯聊天）、`reserved` / `reserved2`（二代仿真，带会话令牌与唤醒配置）、`closed-agent`（运维 Agent）。 | 控制面板与模式切换 |
| **dsh-junimo** | 0.2.0 | 星露谷 37 个操控工具 + 部署自检 + 游戏生命周期。 | 自由时间「星露谷」主题 |
| **dsh-bili-eyes** | 0.8.3 | 让模型「看」B站视频（分镜图 + 台词 + 热评 + 弹幕热词）、搜视频、逛 B站、看收件箱、守主人投稿评论区；点赞/评论/收藏/私信/动态/关注默认关闭，按「对谁」分档、带额度。 | 自由时间「B站」主题、群聊看视频 |
| **dsh-free-search** | 0.9.95 | 42 个搜索引擎的免费搜索与网页抓取，自动路由、失败回退、多引擎合并、平台搜索、时间过滤。 | 桥接的 `web_search` 回退链（DeepSeek → anysearch → Bing） |
| **dsh-context** | 0.90.1 | 上下文构成与变化的洞察面板：看清楚上下文由什么组成、怎么演化。 | 排查上下文膨胀、配合压缩调参 |
| **dsh-connect-workbuddy** | 5.43.0 | 把本机登录的 WorkBuddy（国内版 `workbuddy` / 国际版 `workbuddy-global`）接进 DSH 模型选择器：每次刷新按上游目录读每个模型的积分倍率，逐模型图片开关，多账号与账号池自动换号，每日签到，只读积分概览。 | 机器人的主模型渠道（见下一节） |
| **dsh-whale-widget** | 0.4.3 | DSH Web 界面右下角的余额小鲸鱼挂件：DeepSeek API 余额、今日已用、每轮消耗、峰谷定价。 | 人用窗口的用量提示（不参与机器人链路） |
| **dsh-plugin-wallpaper-engine** | 1.5.4 | 给 DSH Web 界面加 Wallpaper Engine 壁纸（Scene / Web / Video）与主题。 | 人用窗口的外观 |
| **dsh-workspace-reconciler** | 1.0.0 | 按会话 cwd 对账工作区分组，修复新会话在实例重启/跨实例覆盖后掉进「未分组」。 | 多工作区维护 |

另有 **2 个本地技能**（不在镜像里）：`xiongmao-tbgjx`（贴吧模式，公开脱敏版在 `skills/`）与 `xiongmao-crms`（成人向，仅本地）。以及桥接自带的 8 个 MCP 端点（见 [ARCHITECTURE.md](ARCHITECTURE.md)），它们不是插件，跑在 qq-bridge 进程里。

## WorkBuddy 插件与「反代」

「WB 反代」不是一个独立进程，它就是 `dsh-connect-workbuddy` 插件的一部分。理解了它，就能理解这套机器人的模型渠道为什么长这样。

### 它解决什么问题

WorkBuddy 只提供本机登录态，没有面向第三方的公开 HTTP 端点。DSH 的模型选择器要的是一个能列出模型、能发对话请求的 provider。插件做的是把「本机登录态」翻译成 DSH 认识的 provider。

### 精华三步

1. **本地 shim**：插件在 DSH 进程内起一个 OpenAI 兼容的本地服务（只监听回环），把 `/v1/models` 与对话请求按上游的 wire 格式转发出去。上游返回 SSE 时原样透传；上游只认自己的模型 id 与字段，shim 负责把请求形状对齐。
2. **积分倍率**：每个模型带一个 `creditMultiplier`（国内区目录里 `deepseek-v4.1-flash` 是 **0.11**，`glm-5.3-flash` 是 0.08，`hy4flash` 是 0.03，免费模型是 0）。插件每 6 小时只读刷新一次目录，倍率变了选择器与卡片跟着变。倍率是上游给的计费系数，不是插件自己算的价。
3. **账号池**：多个 WorkBuddy 账号可以同时登录，池子按可用性选号；某个号额度用尽、被限流或上游报 502，自动换下一个。免费模型的判据是 `creditMultiplier === 0`。

### 为什么这套做法不绑定 WorkBuddy

把「本地 shim + 倍率目录 + 账号池」拆开看，每一层都是通用的：

- **shim** 只做协议翻译，换任何只提供本机登录态、没有公开 API 的模型服务都一样。
- **倍率** 是上游目录里的一个字段，读法通用；没有倍率概念的 provider 可以映射成价格表。
- **账号池** 解决的是「一个号会被限流」，与具体是谁无关。

所以「反代」这个词指的不是某个私有协议，而是**在进程内把不标准的渠道包成标准 OpenAI 接口**这层适配。

## 一天花多少积分：按实测 token 算

> **测算只按主聊天模型 DeepSeek-V4.1-Flash（`workbuddy`，倍率 x0.11）算，而且是 24 小时连续运行口径，可以当上限看。** 机器人只在有消息、有回合时才调用模型，夜里没人说话时几乎不消耗。真实一天的消耗通常低于这个数，具体低多少取决于当天聊了多少、静默了多久。

### 先说口径

- **只算模型调用**：`state/token-usage.jsonl` 里 `provider=workbuddy` 的 `k=turn` 记录，桶是 `cacheMiss`（未命中输入）、`cacheHit`（缓存命中输入）、`output`（输出）。这些是上游返回的真实 usage。
- **费率来源**：WorkBuddy 官方积分说明只说「按实际用量扣、不同模型单价不同、上下文越长消耗越多」，没有公开单价。下面的单价取自第三方 2026-11-29/30 的实测反推（[Coding Plan 额度实测](https://codingplan.fyi/articles/quota_tests/workbuddy/)，CodeBuddy CLI 黑盒测 16 个付费档位），**不是官方报价**，且会随上游调整；请以 WorkBuddy 账单为准。
- 采样：2026-12-16 至 2026-12-22 共 7 天，4,284 条 turn 记录。

### 实测：只算主聊天模型 DeepSeek-V4.1-Flash（x0.11）—— 私聊

> **这一节只统计私聊**：那 7 天里 `deepseek-v4.1-flash` 的调用全部来自 private 会话。群聊走的是另一个模型 `glm-5.3-flash`，见下一小节。

样本：2026-12-16 至 2026-12-22 共 7 天，**只筛 `provider=workbuddy`、`model=deepseek-v4.1-flash`** 的 `k=turn` 记录（同期日志里还有 glm-5.3-flash、deepseek-account 等少量别的渠道，不计入本表）。共 3,406 次调用。

| 桶 | 7 天合计 | 日均 |
|---|---|---|
| cacheMiss（未命中输入） | 24,894,814 | 3,556,402 |
| cacheHit（命中输入） | 562,633,984 | 80,376,283 |
| output（输出） | 645,590 | 92,227 |
| 调用条数 | 3,406 | 486.6 |

命中率 = hit / (hit + cacheMiss) = **95.76%**。模型每天「看到」的输入约 8,393 万 token，其中 95.8% 是缓存命中。

### 群聊那部分（同一个 7 天窗口）

| 项 | 数值 |
|---|---|
| 模型 / 倍率 | `workbuddy/glm-5.3-flash`，x0.08 |
| 调用 | 7 天 773 次，日均 110.4 次 |
| 日均 token | 未命中输入 394,132 / 缓存命中 8,577,911 / 输出 7,573 |
| 命中率 | 95.61% |
| 单价（积分/百万 token，已含 x0.08） | 17.698 / 5.335 / 61.529 |

```
394,132 × 17.698 / 1e6 =  6.98
8,577,911 × 5.335 / 1e6 = 45.77
7,573 × 61.529 / 1e6   =  0.47
──────────────────────────────
群聊日均 ≈ 53 积分
```

所以那 7 天的实际总账（私聊 + 群聊）：

| 渠道 | 模型 | 日均积分 |
|---|---|---|
| 私聊 | deepseek-v4.1-flash ×0.11 | ≈ 190 |
| 群聊 | glm-5.3-flash ×0.08 | ≈ 53 |
| **合计** | | **≈ 243 积分/天，一个月约 7,300** |

同样是 24 小时连续运行口径的上限。若群聊不常开（当时是「群聊静默」模式，773 次全部集中在少数几天），这 53 也会低很多。

### 一天多少积分（x0.11）

费率来自第三方实测（非官方，见上），已含 x0.11 倍率：

| 桶 | 基准（倍率前） | ×0.11 后实付（积分 / 百万 token） |
|---|---|---|
| 普通输入（未命中） | 308.918 | 33.981 |
| 缓存读取（命中） | 6.391 | 0.703 |
| 输出 | 1,245.418 | 136.996 |

```
未命中输入  3,556,402 × 33.981 / 1e6 = 120.85
缓存命中   80,376,283 ×  0.703 / 1e6 =  56.50
输出           92,227 × 136.996 / 1e6 =  12.63
──────────────────────────────────────────
日均 ≈ 190 积分   （一个月 30 天 ≈ 5,700 积分，均为 24h 运行口径）
```

**为什么跟上一步的全模型口径（219）不一样**：219 是同期所有模型、所有渠道混在一起的平均；这里只算主聊天模型 DeepSeek-V4.1-Flash，并把其它渠道的调用剔除了。如果一天里大部分对话都走它，就用 190 这个数。

**口径提醒（重要）**：这是 24 小时连续运行、且 7 天都在线时的平均，可以当**上限**看。机器人只在有消息、有回合时才调用模型——深夜无人说话、免打扰时段（01:00–08:00）、以及跨天重建后没人找它时，不产生模型调用。这 7 天里每天都有大段空窗，日志里的 486 次/天是「有聊才跑」后的结果，不是 24 小时不停在调。实际一天的消耗通常低于 190，具体低多少取决于当天聊了多少、静默了多久。

### 如果没有缓存

同一份输入如果全部按未命中价计费（`(3,556,402 + 80,376,283) × 33.981 / 1e6`）：

```
输入全部未命中 ≈ 2,852 积分/天（命中约省 2,675，占 93.8%）
输出              13 积分
──────────────────────────────
合计 ≈ 2,865 积分/天  vs  190 积分/天（有缓存）
```

**结论**：每天的积分大头不是输出，而是「输入 × 缓存是否命中」。保住缓存命中率，比省那点输出字数值钱得多。

## 把 token 花在刀刃上：单轮输入降 44.6% 的六条实测做法

下面每条都来自这套系统的实测，前三条在 WorkBuddy 渠道验证过，后三条与渠道无关。

### 1. 工具按需加载（已上线）

私聊预设默认只挂 51 个工具，把 junimo（40 个）、bili（11 个）、phone（7 个）与 4 个旧发送工具从可见清单里摘掉，用 `qq_load_tools` 按需恢复。

- 实测：工具定义 **112 → 51 个**，字符 **57,895 → 32,335（−44.1%）**。
- 工具表在每一步都会随请求发送，所以这部分省的是**每一步**。
- 这不是 WorkBuddy 特有的：任何带工具调用的 agent 都吃这一套。把不常用的工具组折叠、需要时再加载，效果与渠道无关。

### 2. 压缩配置（已上线）

私聊 `compaction-basic` 从 `thresholdRatio 0.30 / retainRatio 0.15` 改为 `thresholdRatio 0.20 / retainTokens 40000`。

- 实测：一次压缩把 **46,339 token 的旧历史压成约 3,032 token 的摘要（≈15:1）**；压缩后的单轮输入从约 **200,054 降到 110,772（−44.6%）**。
- 压缩本身要花一次调用（那次 usage：input 31,062 / output 1,822 / cacheRead 83,968），但之后每一步都按更短的上下文计费。
- 同样与渠道无关：长会话的任何 agent 都需要「什么时候压、留多少」的配置。

### 3. 保住缓存命中（已上线，靠架构而非调参）

- 实测命中率 95.76%（只算 DeepSeek-V4.1-Flash）。按上述费率，缓存命中价约为未命中价的 1/48（0.703 vs 33.981），所以 8,000 万命中 token 的实际成本远低于账面。
- 会打断缓存的事：会话中途改系统提示、换模型、账号池轮换到没有缓存的号、上下文被整段重写。
- 这条对任何带 prompt cache 的 provider 都成立：稳定前缀、少改工具表、少换模型。

### 4. 知识库并入识海（已上线）

原来独立的知识库有两个工具（`knowledge_save` / `knowledge_search`，约 1,151 字符的定义）从未被调用；并入识海后删掉这两个工具，知识变成 `memory_remember(kind=knowledge)` 的一个类型。

- 省的是每一步的工具定义；也少了模型「不知道该用哪个库」的犹豫。
- 可迁移：同一个能力拆成两个工具还是合并成一个，按调用频率决定。

### 5. 本地向量检索（已上线）

`local-embed` 用 CPU 跑 bge-small-zh，把识海和最近对话变成 512 维向量。embedding 不花外部积分；召回在本地完成，模型只看到召回后的几条。

- 可迁移：能用本地小模型做的检索、分类、去重，不必每次都叫大模型。

### 6. 会话轮换与预算（已上线）

`sessionRotateTokens` 按 token 阈值退役旧会话（默认 0，即关闭；群聊有单独阈值）；`dailyTokenLimit` 默认 0（不限）。它们是旋钮，不是默认开启的省法——需要时再调。

### 一句话

省 token 不是「少说话」，是**让每一步的固定开销变小**（工具表、系统提示）、**让长历史变短**（压缩、轮换）、**让重复的前缀命中缓存**。这三件事换到任何模型渠道、任何 agent 上都成立；WorkBuddy 插件只是恰好提供了「倍率」与「账号池」这两个额外的杠杆。
