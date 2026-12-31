# 验证记录 · 2026-12-31

**这一版的公开仓库副本通过了离线回归。** 32 个测试文件以 Node.js v24.22.1 运行、全部退出码为 0。此验证未登录真实 QQ、未启动维护实例、未从公开版发出任何消息。

## 2026-12-31 · v0.3.6：安装器记住路径 / 旧目录覆盖更新 / 桌面快捷方式 / 独立窗口入口

- 单元/回归：`node scripts/run-public-tests.mjs` 32/32 通过（含 `test-install-core.mjs` 14/14：新增路径记忆、覆盖保留、快捷方式脚本 3 项）。
- 构建：`dotnet build installer/XiongmaoSetup.csproj -c Release` 0 警告 0 错误。
- 快捷方式脚本经 PowerShell 语法解析通过；在临时目录实际生成 `.lnk`，TargetPath=`wscript.exe`、Arguments 指向 `launcher\\launch-panel.vbs`、WorkingDirectory 与图标正确。
- 隔离端口 3399 实测面板启动 `/` 200、`/api/open` 鉴权正常；页面含 `btnOpenWindow` 与 `fetch('/api/open')`。
- 未验证：未在真机跑完整 exe 端到端安装/覆盖；未在真实桌面留快捷方式。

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
