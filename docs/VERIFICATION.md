# 公开版验证记录

日期：2026-12-22。下面每一项都在这份公开副本（仓库根目录）上真实执行过；未执行或未通过的项目如实注明。

## 1. 语法与结构

| 检查 | 结果 |
|---|---|
| 逐个 node --check 全部 .js/.mjs/.cjs（排除第三方 vendor/three 等大型库文件） | 216 个文件，0 个语法错误 |
| 解析仓库中的 .json 文件 | 10 个，全部可解析 |
| 解析三个公开预设补丁（YAML） | 已由 clean 模板替换原始人设；行数 62/83/77 |

## 2. 离线单元测试（真实 Node v24.22.1，仓库根目录）

运行入口：node scripts/run-public-tests.mjs（即 npm run test:offline）

以下 18 个测试文件全部 exit 0（2026-12-26 追加 test-tts-warmup-wait.mjs；同日晚追加 test-diary-wake-schedule.mjs，需先 npm install 以加载 harness 依赖）：

- test-daily-budget.mjs（8/8）
- test-embeddings.mjs（8/8）
- test-image-gate.mjs（8/8）
- test-memory-decay.mjs（10/10）
- test-memory-due.mjs（10/10）
- test-memory-time.mjs（7/7）
- test-memory-provenance.mjs（5/5）
- test-model-chain.mjs（9/9）
- test-model-choice.mjs（9/9）
- test-send-dedupe.mjs（8/8）
- test-session-reset.mjs（13/13）
- test-wake-rules.mjs（39/39）
- test-wake-flood.mjs（9/9）
- test-relations-bump.mjs（16/16）
- test-v2-wait.mjs（通过；使用仓库根的示例 config.json）
- test-hardening.mjs（通过）
- test-tts-warmup-wait.mjs（10/10；2026-12-26 新增：后台 TTS 加载窗口等待逻辑）
- test-diary-wake-schedule.mjs（13/13；2026-12-26 新增：日记与自由时间独立调度，纯规则 + 临时 harness 集成 + 静态接线）

**未纳入公开离线套件的用例**（按「通过项才纳入」处理）：

- test-gallery-dedup.mjs：需要安装 @modelcontextprotocol/sdk 依赖后重跑（公开副本未执行 npm install）。
- test-memory-state.mjs：13/14 通过；剩余一条与原脱敏/键名有关，未修改源码去迁就测试。
- test-role-card.mjs：期望存在 roles/ 目录；公开仓库有意不含 role 文件（人格卡不公开）。
- test-preset-prompt.mjs、test-private-chat-tool-trim.mjs：断言依赖旧的私有预设文案或目录结构，与公开模板不匹配。

## 3. 隐私与合规扫描（文本文件）

扫描范围：仓库内所有 .js/.mjs/.cjs/.json/.yml/.yaml/.html/.css/.md/.bat/.cmd/.ps1/.vbs/.txt/.gitignore（排除 node_modules 与 .git，以及已移出仓库的临时浏览器目录）。

| 模式 | 结果 |
|---|---|
| 真实 QQ 号 / 群号 | 0 命中 |
| 含本机用户名的路径（C:/Users/Windows）或 D:/ 个人安装路径 | 0 命中 |
| 仅限本地的成人向技能名与正文 | 正文 0 命中；名称仅 docs/INSTANCE-PACK.md:82 一处说明性提及（明确不在镜像与仓库中） |
| 真实令牌（ghp_ / github_pat_ / 长 accessToken） | 0 命中 |
| 文档与页面的展示文案中的网关产品名（README、docs、launcher、public） | 已全部改为「OneBot 网关」等通用叫法（HTML/JS 注释里也不再出现） |

代码里仍保留网关 SDK 的包名、配置键名（如 @snowluma/sdk、config.snowluma）——这是有意为之：保留依赖与注入逻辑；这些不构成面向读者文档里的宣传。

## 4. 面板截图

- 用 msedge.exe --headless=new 打开 docs/demo/panel.html（真实面板 HTML + 注入的示例状态）。
- 输出 docs/screenshots/panel.png，1440×1000，约 669 KB；已目视检查：无真实号码、无聊天内容、无网关产品名。
- 截图是演示环境；顶部角色显示「演示人格 · v5」。

## 5. 实例镜像

- distribution/kl-1.0.0.dspack：2,624,965 字节，zip 容器可被 .NET ZipFile 打开，内含 4 个条目（dspack.json、manifest.json、两个 offline/*.tgz）。
- 外层 SHA-256：e622639afcd374a31fb2674398d06426e9ea6b93a197a81a1386e25110d54668
- manifest.json 解析成功；两个 offline tarball 的 SHA-256 逐项与 manifest 声明一致（详见 docs/INSTANCE-PACK.md）。
- 未执行：在全新的 DSH 实例里真实导入该镜像（环境仅有当前实例，且导出格式属 rc 版本）。

## 6. 未验证 / 限制

- 未运行 npm install，因此未运行需要完整 node_modules 的桥接集成测试（依赖 DSH、OneBot 网关、本地模型服务的探针）。
- 未在真实 QQ / OneBot 网关上跑端到端对话；公开仓库只验证到源码、面板演示页面与离线单元测试层。
- 预设公开版是通用模板，不是原私有设定的逐字版；原人格内容未公开。
