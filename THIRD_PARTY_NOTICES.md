# 第三方组件与许可声明（THIRD_PARTY_NOTICES）

本仓库中的 **原始项目代码** 以根目录 [LICENSE](LICENSE) 的 MIT 许可发布（Copyright (c) 2026 Derpyu520 and qq-bridge / QSH contributors）。下列组件、素材与依赖由第三方提供，**各自适用其原始许可**，不并入本项目的 MIT 许可。安装或再分发前请逐项阅读。本文件按「随仓库再分发」与「仅作为依赖安装」分开列出。

## 1. 随仓库再分发的第三方代码与素材

| 组件 | 版本 / 位置 | 许可 | 版权与来源 | 备注 |
|---|---|---|---|---|
| Three.js | public/room/vendor/three.module.js、archive/public/viz/house/vendor/three.min.js（已归档，r128 压缩版） | MIT | Copyright © 2010-2021 Three.js Authors | 文件头部保留原始许可声明；完整正文另见 public/room/vendor/LICENSE-three.txt |
| Three.js examples：GLTFLoader、BufferGeometryUtils、RoundedBoxGeometry、EffectComposer/Pass 等 | public/room/vendor/、archive/public/viz/house/vendor/（已归档）、archive/public/viz/house/vendor/post/ | MIT | Three.js Authors | 上游 examples 目录中的同源示例代码，随 Three.js 以 MIT 分发；上游常见的最简许可声明为「Copyright © 2010-2021 Three.js Authors，SPDX-License-Identifier: MIT」 |
| dsh-junimo（DeepSeek Harness 的星露谷 MCP 组合包） | plugins/dsh-junimo/（package.json 0.2.0） | MIT | Copyright (c) 2026 mlkgrnt | LICENSE 文件保留在包目录内；来源 https://github.com/mlkgrnt/dsh-junimo ；内含的 bin/junimo-mcp.exe 来自 https://github.com/mlkgrnt/Junimo-MCP （由该插件 README 声明，本仓库不再分发其源码） |
| QQ 微信号相关插件：qq-agent-presets、qq-mode-console | plugins/qq-agent-presets/、plugins/qq-mode-console/（0.2.1-r1） | MIT | qq-bridge / QSH contributors | 包的 package.json 声明 license: MIT；本仓库沿用原项目 MIT 许可 |
| 3D 角色展示模型（da-feiyu.opt.glb） | public/room/assets/models/ | 由项目作者提供 | 原项目作者 | 见同目录 README.md；如对外再分发，请先确认素材来源与授权 |
| 宠物动画素材（dsh-pet / 蓝毛小女仆） | public/room/assets/pet/*.webm、*.png、sound/click-duck.wav | CC BY-NC-SA 4.0（素材）；代码部分 MIT | PC2005-cloud/dsh-pet（https://github.com/PC2005-cloud/dsh-pet） | 署名：蓝毛小女仆；仅限非商业使用，须署名并以相同方式共享；完整说明见 public/room/assets/pet/CREDITS.md |
| 自形象参考图（鲲澜-浪纹旗袍-全身.jpg）与角色头像 | assets/self-image/、launcher/assets/ | 项目自有素材（由仓库所有者提供） | 仓库所有者 | 仅用于非商业的展示；若要再分发请先确认授权 |

> Three.js 及 examples 代码的版权与许可归 Three.js Authors 所有；dsh-junimo 的版权归 mlkgrnt 所有；其余随仓库的第三方文件（如 vendor 目录里的文件）请按各文件自带的声明与上游仓库核对。

## 1.1 架构与可视化上游来源（致谢）

以下项目为本仓库提供了架构、模板或设计参考。除注明外，本项目在其基础上做了适配与改写，原项目不承担本仓库修改后的行为与授权后果。

| 来源 | 位置/体现 | 许可 | 借用了什么 |
|---|---|---|---|
| [pinganbbOvO/ai-companion-kit](https://github.com/pinganbbOvO/ai-companion-kit) | 桥接、面板与工具体系的早期架构 | MIT | 早期整体架构；之后的增删已使其不同于上游 |
| [mlkgrnt/dsh-junimo](https://github.com/mlkgrnt/dsh-junimo) | `plugins/dsh-junimo/` | MIT | DSH 星露谷插件与工具接入；原 LICENSE 保留在目录内 |
| [sh2234113/feiyu-room-template](https://github.com/sh2234113/feiyu-room-template) | `public/room/` | MIT（模型素材另核） | 3D 小屋前端架构与模板；本地对其改名、做性能补丁并补齐资源 |
| [y083245/dsh-memory-brain](https://github.com/y083245/dsh-memory-brain) | `public/brain.html` 等 | 上游未声明标准 SPDX（GitHub 归类为 Other） | 实时脑图页面与 `/api/brain/*` 设计参考，经本地补丁与改版后并入；早期版本也曾是 `qq-bridge` 0.5.2 的来源之一 |
| [Derpyu520/qq-bridge](https://github.com/Derpyu520/qq-bridge) | 早期桥接本体 | 上游未声明标准 SPDX（GitHub 归类 Other/NOASSERTION） | 早期 SnowLuma OneBot ↔ DeepSeek Harness 桥接程序；本仓库早期由其改名并大幅重写，上游仓库已归档 |

**早期框架与记忆经验的参考文章（小黑盒）**：

| 主题 | 文章 | 用到了什么 |
| --- | --- | --- |
| 早期搭建框架 | [从零养一只住在QQ里的AI小鲸鱼『真·傻瓜式操作』](https://api.xiaoheihe.cn/v3/bbs/app/api/web/share?h_camp=link&h_src=YXBwX3NoYXJl&link_id=3a68729c4e4b&new_post_share_style_v2=1) | 四件套搭建路线，以及 `pinganbbOvO/ai-companion-kit`、`Derpyu520/qq-bridge` 两个仓库 |
| 早期进阶玩法 | [进阶篇｜（日记 · 听歌 · 会主动找你 · 给她一台手机）](https://api.xiaoheihe.cn/v3/bbs/app/api/web/share?h_camp=link&h_src=YXBwX3NoYXJl&link_id=51c6729d32e0&new_post_share_style_v2=1) | 日记、听歌、主动找人、按人存记忆等玩法思路 |
| 记忆方法（五层） | [我找了让鲸鱼娘永生的方法，不再受上下文限制](https://api.xiaoheihe.cn/v3/bbs/app/api/web/share?h_camp=link&h_src=YXBwX3NoYXJl&link_id=778572b6486a&new_post_share_style_v2=1) | 五层记忆法、分层驻留压缩与命中记账 |
| 记忆方法（四层） | [还在担心你的小鲸鱼命不久矣？四层记忆框架让你的小鲸鱼永生！](https://api.xiaoheihe.cn/v3/bbs/app/api/web/share?h_camp=link&h_src=YXBwX3NoYXJl&link_id=ad0972b90668&new_post_share_style_v2=1) | 四层记忆框架、识海节点/图扩散/强化、每日巩固与周总结；`src/memory-graph.js` 开头的「四层记忆框架，2026-10-29 按小黑盒文章实现」指这篇 |
| 插件生态与玩法 | [安装插件给“小鲸鱼”deepseek完整的一生](https://api.xiaoheihe.cn/v3/bbs/app/api/web/share?h_camp=link&h_src=YXBwX3NoYXJl&link_id=a05172b8a44f&new_post_share_style_v2=1) | 主动聊天、表情包、QQ 空间、写日记给未来的自己、好感度等玩法参考 |

文章版权归原作者，本项目不复制其文字；文章提到的 DSH、SnowLuma、AstrBot、NapCat 及 DSH 插件市场记忆插件等第三方各自遵循原许可，本项目未打包其代码。

若你是上述项目作者并认为署名或授权需要调整，请开 issue 联系；若需再分发上游页面或素材，请同时遵守上游许可与素材自身的授权。

## 2. 通过 npm 安装、不再分发的依赖（各自遵循其许可）

下表是 `package.json` 列出的直接依赖；安装时 npm 会按各自许可下载，本仓库不复制它们的源码。

| 包 | package.json 版本声明 | 作者声明的许可 | 说明 |
|---|---|---|---|
| @deepseek-ai/dsh-host-apiproxy | 0.1.1-rc.2 | 见包内 LICENSE | DeepSeek Harness 宿主 API 代理；随 DSH 分发 |
| @deepseek-ai/schemastery | ^3.18.1 | 见包内 LICENSE | DeepSeek Harness 的 Schema 校验库 |
| @modelcontextprotocol/sdk | ^1.30.0 | MIT | Model Context Protocol 官方 TypeScript SDK |
| @snowluma/sdk | ^1.14.20 | 包内指向 LICENSE（npm 包未附独立文件） | OneBot v11 适配的 SDK；仅作为依赖安装 |
| @snowluma/mcp | ^1.14.20 | 同上 | 仅作为依赖安装；桥接源码目前未直接引用 |
| fzstd | ^0.1.1 | MIT | zstd 解压工具库 |
| js-yaml | ^4.3.2 | MIT | YAML 解析 |
| zod | ^4.4.3 | MIT | Schema 校验 |

`local-embed/package.json` 另依赖 `@huggingface/transformers`（Apache-2.0），其首次运行会下载 `Xenova/bge-small-zh-v1.5` 模型（模型许可见 Hugging Face 模型页）；模型缓存不入库。

`plugins/dsh-junimo` 与 `plugins/qq-mode-console` 还依赖 `@deepseek-ai/schemastery`、`@deepseek-ai/dsh-mcp-client` 等 DeepSeek Harness 官方包（不是本仓库代码，随宿主提供）。

## 3. 实例镜像（distribution/kl-1.0.0.dspack）中的第三方内容

该包由 DeepSeek Harness 导出，可能包含下列第三方 tarball / 依赖声明，均各自适用其原始许可：

- `offline/dsh-junimo-0.2.0.tgz` — MIT，Copyright (c) 2026 mlkgrnt（包内含 LICENSE 与 README）；
- `offline/dsh-workspace-reconciler-1.0.0.tgz` — 包内 package.json 声明 MIT，tarball 内未见独立 LICENSE 文件；按原样附带，未改动。使用时请向上游确认；
- 清单中还引用了 DSH 官方包与其他社区插件（详见 docs/INSTANCE-PACK.md）；镜像本身不打包它们的源码。

## 4. 许可合规提示（非法律意见）

- 本仓库只对自有代码授予 MIT 许可；第三方许可原文以各包内文件为准，本文件只是索引与汇总。
- CC BY-NC-SA 4.0 素材不可用于商业用途，也不得移除署名；如二次剪辑须以相同许可共享。
- 若需商业使用或再分发，请逐项联系上游作者；尤其是自形象、3D 模型与宠物素材。
- 镜像里的离线 tarball 为原样复制（未重新打包、未修改哈希）；校验值见 docs/INSTANCE-PACK.md。
