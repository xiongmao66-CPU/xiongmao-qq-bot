# 一键安装与首次向导

## Windows 一键安装包（exe）

1. 打开 Releases 页面（https://github.com/xiongmao66-CPU/xiongmao-qq-bot/releases/latest），下载 `xiongmao-qq-bot-setup.exe` 与 `SHA256SUMS.txt`。
2. 双击 exe。窗口会自动检测：
   - Node.js 版本（需要 >= 22.13.0，未安装时给出 nodejs.org 链接）
   - Git（可选，已有源码目录不需要）
   - 本机 DSH 端口 3080、OneBot HTTP 3000、OneBot WS 3001（可选项，启动对应服务后才会通过）
3. 选择安装目录（默认 `%LOCALAPPDATA%\xiongmao-qq-bot`），点击「安装并打开首次使用向导」。
4. 安装器下载 `xiongmao-qq-bot-source.zip`、运行 `npm install`，如果目录里还没有 `config.json` 就从示例复制一份，然后启动面板并打开 http://127.0.0.1:3210/setup 。
5. 在向导页填写 DSH 与 OneBot 连接信息，点「环境体检」，再点「保存配置」。

> exe 只做环境检测、下载源码、安装依赖和打开向导，不会修改 QQ、OneBot 网关或 DSH 的配置，也不会自动安装 Node.js 或 Git。没有 Node.js 时请先安装 Node.js 22 LTS。

## 首次使用向导（手动启动也可用）

已有 Node.js 时，在仓库根目录执行：

```powershell
npm install
npm run panel
```

然后打开 http://127.0.0.1:3210/setup 。控制面板右上角也有「首次向导」入口。

向导包含三块：

| 区域 | 做什么 | 写入哪里 |
| --- | --- | --- |
| 连接配置 | DSH 地址/provider/model/令牌，OneBot HTTP/WS 地址与令牌，管理员 QQ、私聊/群聊白名单、面板端口 | `config.json`（与示例合并，未知字段保留；已有令牌留空则不修改；旧配置先备份为 `config.json.bak-*`） |
| 环境体检 | 逐项显示 Node、config、DSH HTTP、OneBot HTTP/WS 端口、管理员、白名单、模型是否就绪 | 只读检测，不写文件 |
| 记忆导出 / 导入 | 导出 `data/记忆`、`data/日记`、`data/关系` 为单个 JSON 包；导入可合并或替换 | 导入前自动备份到 `state/memory-import-backups/<时间>/`；不会修改 config.json |

导出的 JSON 是 base64 明文，可能包含隐私，不要上传到公开仓库或发给别人。向导页只在本机回环地址服务中可用；面板本身仍按原有登录与令牌机制鉴权。

## 断线重连

桥接已经内建两层自动恢复，不需要额外配置：

- DSH 事件流（`src/dsh-client.js` / `src/bridge.js`）：WebSocket 或 DSH 重启后重新认证、重放已有会话的 `session/follow`、恢复进行中的回合，并对认证/临时错误退避重连（避免旧实现换会话后永远收不到回复）。
- SnowLuma / OneBot（`src/bridge.js` / `src/snowluma-conn.js`）：连接断开后由 SDK 自动退避重连；每次失败可重新发现当前账号的 HTTP/WS 令牌，令牌变化时热更新并立即重试。
- 验证：`node scripts/test-mux-reconnect.mjs`（离线，验证断线后 follow 重放）与 `node scripts/test-snowluma-conn.mjs`。

## 发布（维护者）

推送 `v*` tag 会触发 `.github/workflows/release.yml`：

```powershell
git tag v0.3.0
git push origin v0.3.0
```

工作流会构建自包含单文件 `xiongmao-qq-bot-setup.exe`、打包同 tag 的 `xiongmao-qq-bot-source.zip`、生成 `SHA256SUMS.txt` 并创建 GitHub Release。也可以手动在 Actions 里触发并填写已存在的 tag。
