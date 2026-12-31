# 验证记录 · 2026-12-31

**这一版的公开仓库副本通过了离线回归。** 32 个测试文件以 Node.js v24.22.1 运行、全部退出码为 0。此验证未登录真实 QQ、未启动维护实例、未从公开版发出任何消息。

## 2026-12-31 · v0.3.5：机器人 QQ 号选择 + 依赖检测 + 面板精简

- 隔离面板 3299 实测：`GET /api/panel-config` 返回 `botQQ`/`effectiveBotQQ`/`botQQCandidates`；`POST {"botQQ":"1000000001"}` 返回 ok 且 `effectiveBotQQ=1000000001`；`GET /` 含 botQQSection；测试后已删掉测试 botQQ 值。
- `ensureLocalEmbedDeps` 单测：缺依赖时调用注入的 npmInstall 补装、齐全后不再调用；`test-install-core.mjs` 11/11；`test-setup-onboarding.mjs` 10/10（新增 botQQ 校验，发现并修掉 panel 保存异常被吞导致非法 QQ 不报错的问题）；全量 32/32。
- 面板去掉「打开发布页」链接；release.yml 发布说明改为两行；演示页同步 botQQ 卡与 mock；截图 1440×2053。

## 2026-12-31 · 删除面板「状态快照」区块

- `launcher/index.html`：删除「状态快照」section（7 行数据）、`renderStats(s.stats)` 调用、`renderStats` 函数定义、以及不再使用的 `.rows/.row` CSS；`docs/demo/panel.html` 同步。
- 重截 `docs/screenshots/panel.png`：无头 Edge 打开演示页，1440×1852 整页（346,353 B），pageerror 0；README alt 去掉「状态快照」；离线测试 32/32。服务端 `/api/state.stats` 未动。

## 2026-12-31 · 启动全部只起机器人需要的服务

- 用户要求：软件只需要拉起对机器人有用的东西，语音模型是选择性拉起、不能一次性全塞到用户电脑里；向量服务是组成记忆的一部分、必要的拉起项目。改 `launcher/server.mjs`：`startAllParallel` 不再探测 TTS 端口、不再 `ensureTtsWarmup('start:all')`、notes 去掉语音模型项（保留 QQ/SnowLuma/网关/kl/向量/桥接）；`ensureTtsWarmup` 默认 src 改为 tts:enable，唯一调用点是 `tts:enable`。向量服务 embedJob 保留不变。
- 同步改文案：`launcher/index.html` 与 `docs/demo/panel.html`（TTS 标题加「（可选）」，离线提示改为只有点启用才拉起），`docs/ARCHITECTURE.md`、`docs/PITFALLS.md` D6、`docs/VOICE.md`、`src/tts-warmup-wait.js` 注释。
- 验证：`node --check launcher/server.mjs` 通过；`node scripts/run-public-tests.mjs` 32/32 通过；未在真实环境点启动全部（会拉真实服务），代码层面 startAllParallel 已无 TTS 探测/加载语句。

## 2026-12-31 · 未签名说明与上游来源（v0.3.3 之后）

- 五篇小黑盒文章用无头 Edge 打开 www.xiaoheihe.cn/app/bbs/link/<id> 读到标题与正文：3a68729c4e4b《从零养一只住在QQ里的AI小鲸鱼『真·傻瓜式操作』》（文中给出 pinganbbOvO/ai-companion-kit 与 Derpyu520/qq-bridge）；51c6729d32e0《进阶篇｜（日记 · 听歌 · 会主动找你 · 给她一台手机）》；778572b6486a《我找了让鲸鱼娘永生的方法，不再受上下文限制》；ad0972b90668《还在担心你的小鲸鱼命不久矣？四层记忆框架让你的小鲸鱼永生！》；a05172b8a44f《安装插件给“小鲸鱼”deepseek完整的一生》。share 短链直接抓只有 SPA 外壳，标题是从渲染后的正文读到的。
- README 与 THIRD_PARTY_NOTICES 重写来源表，删除「文章清单未能找回」的旧说明；THIRD_PARTY_NOTICES 增加 Derpyu520/qq-bridge 一行（GitHub API 查得其许可 NOASSERTION、archived=true）。
- README / SETUP / 安装器 WinForm 副标题加入未签名（NotSigned）说明与放行方式；本地 `dotnet build` 0 警告 0 错误。

## 2026-12-31 · 面板整体排版重做（第二轮）

- `launcher/index.html` 重排：左侧 280px 深色导航栏（角色立绘、在线状态、启动全部 / 停止、锚点分区 01–05、版本），主区米白纸底、3×2 运行状态格、语音模型行、带说明文字的入口卡、分组常用操作、三列运维核对、三格安装信息；配色由蓝色渐变改为暖纸底 + 深海军蓝 + 琥珀点缀，标题用衬线字体；同时修复 390px 窄屏（无横向溢出），新增 focus-visible 与 prefers-reduced-motion。JS 逻辑、按钮 data-act、DOM id 全部保留未改；删除了左栏里重复的「首次使用向导」文字链接（右上角保留）。
- 验证：无头 Edge 1440×2112 整页截图，pageerror 0、控制台错误 0；390×3521 窄屏截图，documentElement.scrollWidth 390=innerWidth，无横向溢出；新 `docs/demo/panel.html` 由新 `launcher/index.html` 重建（保留脱敏替换与 DEMO 数据，mock 在主脚本前）；`docs/screenshots/panel.png` 换成 1440×2112 整页新截图；README 截图区删除了描述截图的那一行文字，只保留图注与演示页说明；CHANGELOG 同步。
- 隔离面板 `PANEL_PORT=3299` 实测 `GET /` 200、内容含新 `rail-nav` 结构、`/api/state` 仍正常；不是真实 3210 面板。
- 未验证：真实 3210 面板上的 WebView2 窗口未截图对比（只做了 Edge 无头渲染）。

## 2026-12-31 · 面板内置安装/更新、启动前置补齐

- `node scripts/run-public-tests.mjs`：**32/32 个测试文件通过**（在 2026-12-28 的 31 个基础上加 `test-install-core.mjs`）。`test-install-core.mjs` 10/10；`test-setup-onboarding.mjs` 9/9（新增面板路径与密码保存）；`test-setup-http.mjs` 7/7。
- 隔离面板实测（`PANEL_PORT=3299`、`PANEL_HOST=127.0.0.1`，同一份公开仓库）：`GET /` 200、`GET /setup` 200；`/api/state` 返回 `hook`、`snowluma.webuiPort=5099`；`/api/install/info` 返回 `version=0.3.2`、读 GitHub 最新发布 `v0.3.1` 且不提示更新；`/api/panel-config` 返回路径回显。
- 隔离向导保存测试：保存 `panel.config.json`（qqExe/snowlumaDir/snowlumaWebuiPort）、`.snowluma-auth.json`（password），且密码不写入 `config.json`。
- 未验证：没有在真实 3210 面板上点「一键安装/修复」跑完整覆盖 + npm install（会动公开副本依赖与程序文件）；没有实测启动 QQ / SnowLuma / DSH（公开副本的 `panel.config.json` 指向占位路径 `C:/OneBot`）；exe 未重新构建（本机 dotnet SDK 10，缺 net8 Windows 桌面 targeting pack，由 GitHub Actions 构建）。
- 真实环境里 `hook:botonly` 的登录/连接逻辑与维护版一致，本次只是公开版文案改成「网关连接」并把端口改为可配置，未改调用顺序。

## 2026-12-31 · 公开截图与演示页更新

- `docs/screenshots/panel.png` 重新生成：用 Edge 无头模式打开 `docs/demo/panel.html`（示例数据），视口 1440×1700 整页截图，尺寸 1440×1700（原 1440×1000 只截到上半页），980,472 字节（该图已被下一轮「面板整体排版重做」的 1440×2112 整页截图替换）。图片里包含新的「程序安装与更新」卡（v0.3.2 / v0.3.2 已是最新 / Node v24.22.1 / 检查更新 / 一键安装/修复 / 打开发布页）和页面最底部的求星小字。
- `docs/demo/panel.html` 由 `launcher/index.html` 的文档结构重新生成，保留演示用的脱敏替换（去掉真实账号、使用「演示人格 · 演示环境」、隐藏「首次向导」入口），并新增 `window.DEMO_INSTALL` 示例数据与 `/api/install/*` 的假 fetch；演示 mock 放在主脚本之前，页面加载时 `refresh()` 与 `loadInstallInfo()` 直接拿到示例数据。无头渲染实测 `pageerror` 0、控制台错误 0。
- 演示页里点「检查更新」「一键安装 / 修复」只显示「演示环境：此按钮仅作展示，不会执行真实操作」，不会联网或改文件。

## 2026-12-28 · 历史记录（原文保留）

## 2026-12-28 · 向导、记忆迁移与安装器

- `scripts/test-setup-onboarding.mjs`：8/8 通过（Node 版本门槛、配置合并与脱敏、保存备份、记忆导出→导入 roundtrip、路径穿越/坏包拒绝、环境检测不泄露令牌）。
- `scripts/test-setup-http.mjs`：7/7 通过（临时端口路由：state/save/check/export/import 与 400/404）。
- 安装器在本机 `dotnet build -c Release` 与 `dotnet publish -r win-x64 --self-contained true -p:PublishSingleFile=true` 成功，产出 71,856,669 字节的单文件 exe。GitHub Actions `v0.3.1`（run 52150851092）已成功构建并发布 Release，附件：`xiongmao-qq-bot-setup.exe` 71,914,799 字节、`xiongmao-qq-bot-source.zip` 41,156,028 字节、`SHA256SUMS.txt`；exe 的 SHA-256 为 `e0f0bb41deedaaf4ec588279a78201fac3418442bd317eb1dabcaecadb3afdc9`。**未在全新 Windows 机器上实际点击安装，也未用该 exe 走通一次真实 QQ 收发**。首次 `v0.3.0` 的 Actions 因 `setup-node` 缓存要求 lockfile 而失败，已在 `v0.3.1` 去掉该缓存要求并成功。
- 本分支（rebase 到海岸暖居提交 `c0c9dc3` 之上）执行 `npm install` 后跑 `node scripts/run-public-tests.mjs`：**31/31 通过**（29 个既有文件 + 新增 2 个向导/记忆测试文件）。未登录 QQ，也没有连接真实 DSH。仓库没有随附 `package-lock.json`，需先 `npm install`；`npm ci` 在无 lock 文件时不会安装依赖。

## 复测方法

在克隆的仓库根目录用 PowerShell：

```powershell
npm install
if (!(Test-Path config.json)) { Copy-Item config.example.json config.json }
npm run test:offline
```

不要覆盖已有本机配置。`test-v2-wait.mjs` 会读当前配置的 `socialV2.wait.maxMs`；示例配置保留十分钟能力，维护实例实际是五分钟，请只对个人配置填写计划。公开副本测试使用已安装的依赖，其中 `js-yaml` 已在 [package.json](../package.json) 声明，但一个只装了部分依赖的旧副本必须补齐才能运行；本次在公开副本本地安装该已声明版本。未做全新系统上从零安装的端到端证明。

| 检查 | 结果 |
| --- | --- |
| [离线测试入口](../scripts/run-public-tests.mjs) | **29/29 个测试文件退出码 0**。原二十项仍为 20/20；九项新增/扩充后全部通过 |
| 并发回执与角色受众 | [test-conversation-contract.mjs](../scripts/test-conversation-contract.mjs)：换受众、拒投与撤回、分页及并发新消息、迟到回执、贴吧同 ID 和收口重送 |
| 记忆与日志预算 | [test-recall-contract.mjs](../scripts/test-recall-contract.mjs)：只读检索不写摘要、强化只动目标行、私有节点/陌生群过滤、完整条目限额、大序号只跳过连续已读区间、日志保留完整行 |
| 时间与备份周期 | [test-time-awareness.mjs](../scripts/test-time-awareness.mjs) 13 项，含同日只写 HH:mm、跨午夜给日期；[test-backup-window.mjs](../scripts/test-backup-window.mjs) 覆盖月末/跨年/闰日、空文件及完成标记 |
| MCP、角色及守卫 | [test-qq-model-view.mjs](../scripts/test-qq-model-view.mjs) 8 项含隔离子进程动态等待参数；[test-role-card.mjs](../scripts/test-role-card.mjs) 使用合成章节与公开示范卡，不读取私人角色；[test-tool-restrict-guard.mjs](../scripts/test-tool-restrict-guard.mjs) 5 项测试现行工具事件/批量两种契约与执行期拒绝 |
| 小屋与投屏 | [test-room-state-contract.mjs](../scripts/test-room-state-contract.mjs) 2 项；[test-room-frame.mjs](../scripts/test-room-frame.mjs) 1 项；实际截图与完整机械交互来自维护环境，不随公开副本自动重跑 |
| [公开截图](screenshots/room-coastal-overview.png) | 五张新版小屋图像从脱敏合成状态生成；PNG 尺寸为四张 1280×800 与一张 390×844。为外观和布局证据，不是在线证明 |

### 测试没有覆盖什么

- `npm run test:offline` 不包含真实 QQ、真实模型输出、计费、手机或网关连接。其他脚本有的会联络服务，不要将 `scripts/` 下每个文件当作离线回归。
- [语音系统自检](../scripts/test-voice-system.mjs)仍依赖未随仓提供的语音 GUI/私有预设源与旧目录，不能用于验收公开版。当前范围见[语音说明](VOICE.md)；`tts-warmup-wait` 仅验证等待模块。
- `test-preset-prompt.mjs`、`test-private-chat-tool-trim.mjs` 依赖本机预设或工具裁剪场景，不由公开套件运行；`test-gallery-dedup.mjs` 的旧脚本未纳入。角色/隐私规则之外的设置以现有公开示例和测试为准。
- 公开贴吧工具不会自动取桥接缓存原文；[测试](../scripts/test-conversation-contract.mjs)在临时目录显式写入，不附真实聊天或词库。未执行真实群聊中的人物识别质量测量。

## 小屋实测来自哪里

维护环境用 Edge 渲染器与 RTX 5060，本地模拟状态与业务接口，只继续加载静态页面文件。标准画质、1280×800 下，普通界面绘制调用从 304 减到 228（约 −25%），36 个帧间隔中位数均为 10.0 ms、P95 均约 10.1 ms，不能据绘制次数推算帧率。手机与桌面控件相交在对应固定样例由有旧项变为无重叠；没有真实聊天发送。详见[海岸暖居说明](COASTAL-HOME.md)与[更新日志](CHANGELOG.md)。

## 维护实例发布时记录（不是全新公开克隆）

- 2026-12-28，维护环境先过隔离回归，再备份并应用；桥接与控制面板后台重载后，QQ 账号在线、桥接与宿主就绪、群聊保持静默。其余服务进程未重启，实际路径和账号信息不写入此公开仓。
- 机器人健康体检在维护实例 43/43 通过。公开仓库没有实测自己的运行实例、真实语音合成或真人聊天。语音保护曾因维护机器内存压力触发；这不属于公开版离线测试，公开仓库也不随附该维护语音服务。
- 项目代码与示例数据没有包含维护者的真实账号、记忆、日志、私人角色、运行密钥或参考音频。查看和使用截图时不要把图中角色状态当成真实消息。