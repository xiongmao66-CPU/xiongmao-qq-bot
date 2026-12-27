# 实例镜像说明 · kl-1.0.0.dspack

`distribution/kl-1.0.0.dspack` 是 DeepSeek Harness 导出的一份 profile 实例镜像（dspack v3），仓库原样保存，未修改、未重新打包。它记录导出那一刻的 profile 清单，不是可直接套用的运行配置；[配置示例](../config.example.json)和[架构说明](ARCHITECTURE.md)才是公开版可核对的行为来源。积分测算和七条省 token 做法另见 [TOKEN-COST.md](TOKEN-COST.md)。

## 文件校验

| 项目 | 值 |
|---|---:|
| 大小 | 2,624,965 字节 |
| 文件头 | `PK`（zip 容器） |
| 外层 SHA-256 | `e622639afcd374a31fb2674398d06426e9ea6b93a197a81a1386e25110d54668` |

校验命令（PowerShell）：

```powershell
Get-FileHash .\distribution\kl-1.0.0.dspack -Algorithm SHA256
```

## 包内结构

解压后只有四个条目：`dspack.json`、`manifest.json`、`offline/dsh-junimo-0.2.0.tgz` 和 `offline/dsh-workspace-reconciler-1.0.0.tgz`。

- `dspack.json`：`{"format":"dspack","version":3}`
- `manifest.json`：`manifestVersion: 5`、`type: profile`、`name: kl`、`displayName: kl`、`version: 1.0.0`、`dshVersion: 0.2.2-rc.3`
- `bundles` 声明 12 项（含 DSH 自带的 2 项）；`dependencies` 声明下列 10 个依赖版本。

### 声明的 bundles（12）与离线包

`@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app` 由 DSH 自带；其余 10 项如下：

| 插件 | 镜像 `manifest.json` 声明 | 公开仓库可核对的内容 |
|---|---|---|
| qq-mode-console | 1.1.2 | [公开源码](../plugins/qq-mode-console/package.json)为 0.2.1-r1；需装进目标 DSH profile 后才生效 |
| qq-agent-presets | 1.1.2 | [公开源码](../plugins/qq-agent-presets/package.json)为 0.2.1-r1；随仓的是通用脱敏模板 |
| dsh-junimo | `file:offline/dsh-junimo-0.2.0.tgz`（0.2.0） | 离线 tarball 在包内；包内 `package.json` 声明 0.2.0、MIT |
| dsh-bili-eyes | 0.8.3 | B 站工具依赖，使用前单独确认插件和账号状态 |
| dsh-context | 0.90.1 | 仅版本声明，源码不在镜像 |
| dsh-free-search | 0.9.95 | 仅版本声明；公开桥接自己的搜索路由在 [web-search.js](../src/web-search.js) |
| dsh-connect-workbuddy | 5.43.0 | 仅版本声明，公开仓库未附源码 |
| dsh-whale-widget | 0.4.3 | 仅版本声明，源码不在镜像 |
| dsh-plugin-wallpaper-engine | 1.5.4 | 仅版本声明，源码不在镜像 |
| dsh-workspace-reconciler | `file:offline/dsh-workspace-reconciler-1.0.0.tgz`（1.0.0） | 离线 tarball 在包内；包内 `package.json` 声明 1.0.0、MIT |

两个离线包可以直接校验。其余八个依赖只记录版本，导入时还需从包源获取。

### 离线 tarball 的 SHA-256（对 manifest 复算）

| 离线包 | 包内文件 SHA-256 | 与 manifest 的 `offline.*.sha256` |
|---|---|---|
| dsh-junimo 0.2.0 | `c69702242320b2906b39b7de05c9735a7e1978fde34ed79fecc3bcb94a02b8ed` | 一致 |
| dsh-workspace-reconciler 1.0.0 | `fc1372570c362c3b86ad310b783a6d9e6503896edaf4b86ff59b46d84d3ef36d` | 一致 |

两个离线包内，`dsh-junimo` 含 LICENSE 与 README；`dsh-workspace-reconciler` 的 tarball 内未见独立 LICENSE 文件，只有 `package.json` 的 MIT 声明，详见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。

## 导入前先核对版本

镜像不含角色卡、私人技能、会话、记忆、聊天记录或令牌。仓库另附的两个 QQ 插件是 0.2.1-r1，和镜像声明的 1.1.2 不同。不要用这个快照覆盖正在使用的配置。

本次核对了压缩包结构、清单和两份离线包的哈希，未在新实例中导入，也未验证跨版本恢复。安装桥接依赖不会自动注册 DSH 插件，部署步骤见[快速开始](../README.md#快速开始)。

## 公开版的模式、预设与插件

清单里列了什么，不等于当前实例启用了什么。以下是公开仓库能看到的实现和配套条件：

### 模式（qq-mode-console）

公开版是无界面的 host 插件，导出 `qq-mode` 设置命名空间，含 `mode` 与 `ownerQQ` 两个可热改字段。`mode` 接受 `chat`、`closed-agent`、`reserved`、`reserved2`、`simulation`，默认 `reserved2`。控制面板通过 DSH 设置 API 写穿；写失败时只写本地 `state/mode.json`，下次轮询可能被 DSH 里的值覆盖。

依据：[cordis.patch.yml](../plugins/qq-mode-console/cordis.patch.yml)、[lib/index.js](../plugins/qq-mode-console/lib/index.js)。

### 预设（qq-agent-presets）

bundle 插入 6 个预设：`qq-chat`、`qq-chat-v2`、`qq-chat-v2-group`，以及运维 Agent 的 `qq-agent-readonly`（L1）、`qq-agent-workspace`（L2）、`qq-agent-full`（L3）。公开版的 persona 段是通用提示词，不含私人角色卡。

`qq-tool-restrict` 隐藏本地执行、文件类等工具，并在执行期用白名单兜底。私聊预设的 `private-chat-tool-trim` 把 junimo、bili、phone 三组和 4 个旧发送工具从模型可见清单隐藏，需要时由 `qq_load_tools(groups=[...])` 恢复；只在本会话有效，跨天重建或重启会话后要重新加载。群聊预设用 `group-tool-trim` 隐藏 junimo 与 phone；私聊另有 `private-vision-trim`、`private-tbgjx-trim`。运维预设中，L1 只放行只读工具，L2/L3 使用 operator 守卫并挂 `qq-approval-gate`：L2 对命令执行等要求审批，L3 对除只读外的工具调用都要求审批。压缩配置、轮换与预算属于各预设或运行实例自己的配置，不是镜像中声明的依赖版本。

依据：[private-chat-tool-trim.mjs](../plugins/qq-agent-presets/private-chat-tool-trim.mjs)、[group-tool-trim.mjs](../plugins/qq-agent-presets/group-tool-trim.mjs)、[qq-tool-restrict.mjs](../plugins/qq-agent-presets/qq-tool-restrict.mjs)、[presets 目录](../plugins/qq-agent-presets/presets/)。

### 网页搜索

公开桥接的 [src/web-search.js](../src/web-search.js) 在 `provider: auto` 时先试 DeepSeek；失败后尝试已安装的 `dsh-free-search` 的 anysearch 引擎；仍无结果再回退 Bing。都失败时抛出各步原因。`dsh-free-search` 在镜像里只是 manifest 声明；不能据此说镜像自带该插件，也不能把插件的引擎清单等同于桥接实际调用的路由。

本地向量检索属于独立服务，不靠镜像安装，见[启用向量召回](ARCHITECTURE.md#启用向量召回)。
