# 更新记录

## 2026-12-31 · v0.3.6

- 安装器记住上次安装目录（`%LOCALAPPDATA%\xiongmao-qq-bot\installer-state.json`），再次打开 exe 自动回填，不用重填路径。
- 已安装的旧目录也下载最新源码覆盖更新（按受保护清单跳过 `config.json`、`data/`、`state/` 等用户数据），不再跳过下载。
- 安装完成后生成 `launcher/launch-panel.vbs` 并创建桌面快捷方式「鲲澜控制面板」，双击会按需拉起面板再打开。
- 面板右上角新增「独立窗口」按钮；`installer/apply-update.mjs` 与面板安装逻辑共用同一份受保护路径清单。

## 2026-12-31 · v0.3.5

- 面板新增「机器人 QQ 号」选择：可填号保存、从网关配置候选里选或点「自动识别」；`launcher/panel.config.json` 新增 `botQQ`，优先于 accessToken 自动匹配，向导也可填。
- 「启动全部」的向量服务启动前检测 `local-embed/node_modules` 依赖，缺失时自动 `npm install` 补装再启动。
- 面板「程序安装与更新」卡去掉「打开发布页」链接；更新截图 1440×2053；README alt 同步。

## 2026-12-31 · v0.3.4

- 删除面板「状态快照」区块，更新面板截图（1440×1852）。
- 「启动全部」只拉起机器人需要的服务（QQ、OneBot 网关、kl、向量服务、桥接）；语音模型改为可选，手动点「启用语音模型」才启动。
- 安装包未签名说明；上游来源致谢（五篇小黑盒文章、`Derpyu520/qq-bridge`）；README 末尾感谢句。

## 2026-12-31 · v0.3.3

- 公开版重新发版：把 2026-12-31 的面板整体排版重做（暖纸底 + 深海军蓝 + 琥珀点缀、左侧导航、3×2 状态格、入口卡片、三列运维、三格安装卡）、面板内置安装/更新、首启向导本机路径、页脚点星和重排后的整页面板截图（1440×2112）一起打进 v0.3.3 的 Release：setup.exe、source.zip、SHA256SUMS.txt。
- README 截图区删除了描述截图内容的说明行，只保留图注与演示页说明；面板底部求星小字保留。
- 版本号：package.json、installer、面板与演示页页脚统一到 0.3.3。

## 2026-12-31

### 公开版

- **面板内置安装/更新。** 控制面板新增「程序安装与更新」卡：检查 GitHub 最新 Release、一键安装/修复。逻辑在 `launcher/install-core.mjs`：下载 `xiongmao-qq-bot-source.zip` → 按 `SHA256SUMS.txt` 校验 SHA-256 → 解压 → 只覆盖程序文件（`config.json`、`data/`、`state/`、`roles/`、`audio/`、`node_modules/`、`launcher/` 下的密钥与配置、`.webview2/` 等受保护路径一律跳过）→ `npm install`。接口 `/api/install/info`、`/api/install/run`、`/api/install/status`；同时只允许一次安装。**只做代码覆盖，不替你重启正在运行的服务，也不下载/安装 Node.js。**
- **启动全部更完整。** 公开版补齐 `start.bat`、`launcher/launch-hidden.vbs`、`launcher/awake-guard.ps1`；没有 `tools/node.exe` 时自动用启动面板的 Node；DSH 路径改为环境变量/用户目录探测，不再写死维护者机器路径；网关管理端口可在 `panel.config.json` 配 `snowlumaWebuiPort`；网关管理密码可在向导里填（只存本机 `.snowluma-auth.json`）。`start:all` / `hook:botonly` / 后台重试逻辑与维护版一致，只是界面文案改成「网关连接」。
- **首次向导补本机路径。** 可填 QQ.exe、OneBot 网关目录、管理页端口和网关管理密码；保存时写 `launcher/panel.config.json`，并热更新面板内存里的路径配置。
- **页脚点星。** 控制面板最下方加一行求星小字，链接到项目主页。
- **面板整体排版重做。** `launcher/index.html`：左侧深色导航栏（角色立绘、在线状态、启动全部 / 停止、锚点分区 01–05、版本）；主区标题与「首次使用向导」按钮；运行状态卡改为 3×2 状态格；语音模型卡改为带边框的行；可视化入口改成带说明文字的卡片；常用操作、群聊与运行分组排列；运维核对三列按钮；安装与更新卡改为三格版本信息 + 主次按钮；配色从蓝色渐变改为暖纸底 + 深海军蓝 + 琥珀点缀，标题用衬线字体；同时修复 390px 窄屏布局（无横向溢出）。页面底部的求点星小字保留。
- **公开截图与演示页同步。** `docs/screenshots/panel.png` 换成重排版后的新面板整页截图；`docs/demo/panel.html` 同步新结构与安装卡示例数据，演示里两个安装按钮只提示、不联网。README 截图区删除了描述截图内容的说明行，只保留图注。
