# archive/ —— 历史版本

这里存放的是**不再参与运行**、但保留作历史版本与回滚参考的文件。它们不参与任何运行时路径，archive/ 下的依赖、脚本与配置不会被加载。

保留原则：先归档、不直接删除；用 git mv 保留历史。需要回滚时从本目录移回原路径，或 git checkout <tag> -- <path> 取回。

## 归档内容（2026-12-23 重整，备份标记 pre-reorg-20261223）

| 路径 | 为什么归档 |
|---|---|
| public/viz/ | Lysmor 移植的「全量画像」「3D 大平层」两套旧可视化；用户 2026-11-27 起废弃，入口已改回 /brain 与 /room/；路由与面板动作已同步移除 |
| src/viz-api.mjs | 上面两套旧可视化的数据层 |
| src/brain-replay.js | 全仓库零引用 |
| src/core/session-router.mjs、src/core/session-router.test.mjs | 只被自身测试引用，未被任何入口加载 |
| plugins/qq-agent-presets/qq-native-team-filter.mjs | 未被任何预设引用 |
| public/room/garden-showcase.html | 无引用页面 |
| scripts/ 下约 40 个探针 / 一次性测试 | 零引用；只用于当年一次性排查，不进公开离线测试集 |

## 不在归档里（仍在使用）

- /room/（public/room）与 /brain（public/brain.html）是线上仍在用的页面，保留。
- src/mcp-*.js 由 mcp-http-host.js 动态加载；src/knowledge.js 被体检脚本引用；public/room/garden-* 仍被 room/app.js 引用。
- 公开离线测试入口 scripts/run-public-tests.mjs 及其清单中的测试保留在 scripts/，当前结果见[验证记录](../docs/VERIFICATION.md)。

## 回滚

整批回滚到重整前：git checkout pre-reorg-20261223 -- .（会覆盖此后改动，先确认干净工作区）。
