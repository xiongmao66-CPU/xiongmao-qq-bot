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
